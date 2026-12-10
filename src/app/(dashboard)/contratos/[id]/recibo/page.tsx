import { notFound } from "next/navigation";

import { createClient } from "@/app/lib/supabase/server";
import {
  requireCompanyAccess,
  requireModulePermission,
} from "@/app/lib/permissions";

import ContractDocument, {
  type ContractDocumentData,
} from "./contract-document";
import { getContractTemplate } from "./contract-templates";

type PageProps = {
  params: Promise<{ id: string }>;
};

const MONTHS = [
  "JANEIRO",
  "FEVEREIRO",
  "MARÇO",
  "ABRIL",
  "MAIO",
  "JUNHO",
  "JULHO",
  "AGOSTO",
  "SETEMBRO",
  "OUTUBRO",
  "NOVEMBRO",
  "DEZEMBRO",
];

export default async function ContractReceiptPage({
  params,
}: PageProps) {
  await requireModulePermission("contracts", "view");

  const { id } = await params;

  const supabase = await createClient();

  const { data: contract, error } = await supabase
    .from("contracts")
    .select(`
      id,
      company_id,
      title,
      start_date,
      end_date,
      value,
      installments,
      responsible_user_id,

      client:clients (
        id,
        name,
        cpf_cnpj,
        phone,
        whatsapp
      ),

      company:companies (
        id,
        name,
        legal_name,
        cnpj,
        slug,
        logo_url
      ),

      product:products (
        id,
        name,
        description
      ),

      payment_method:payment_methods (
        id,
        name
      )
    `)
    .eq("id", id)
    .maybeSingle();

  if (error || !contract) {
    if (error) {
      console.error("Erro ao buscar contrato:", error);
    }

    notFound();
  }

  /*
   * O documento expõe dados do contrato e do cliente: exige
   * vínculo com a empresa do contrato (admin sempre passa).
   */
  await requireCompanyAccess(contract.company_id);

  const [
    { data: installments },
    { data: contractTvs },
    { data: responsible },
    { data: publications },
  ] = await Promise.all([
    supabase
      .from("contract_installments")
      .select("installment_number, amount")
      .eq("contract_id", id)
      .order("installment_number", { ascending: true }),
    supabase
      .from("contract_tvs")
      .select(`
        tv:pottencializa_tvs (
          name,
          location
        )
      `)
      .eq("contract_id", id),
    contract.responsible_user_id
      ? supabase
          .from("user_profiles")
          .select("name")
          .eq("id", contract.responsible_user_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    // Datas de inserção (edições já vinculadas ao contrato).
    supabase
      .from("contract_edition_publications")
      .select(`
        edition:newspaper_editions (
          name,
          publication_date
        )
      `)
      .eq("contract_id", id)
      .eq("active", true),
  ]);

  const client = getFirst(contract.client);
  const company = getFirst(contract.company);
  const template = getContractTemplate(company?.slug);
  const product = getFirst(contract.product);
  const paymentMethod = getFirst(contract.payment_method);

  const tvs = (contractTvs ?? [])
    .map((item) => getFirst(item.tv))
    .filter((tv): tv is NonNullable<typeof tv> =>
      Boolean(tv)
    );

  /*
   * Parcela: o documento mostra o valor de cada parcela, não o
   * total (pedido da Atthus — o total "assusta").
   */
  const installmentCount =
    contract.installments ||
    installments?.length ||
    1;

  const amounts = (installments ?? []).map((item) =>
    Number(item.amount)
  );

  const installmentAmount =
    amounts[0] ??
    roundMoney(Number(contract.value) / installmentCount);

  const sameAmount = amounts.every(
    (amount) => amount === installmentAmount
  );

  const months = contract.end_date
    ? monthsBetween(contract.start_date, contract.end_date)
    : null;

  /*
   * Texto das observações, no formato do modelo.
   */
  const parcelText =
    installmentCount === 1
      ? `mediante o pagamento de 1 (uma) parcela no valor de ${formatMoneyWithWords(
          installmentAmount
        )}`
      : `mediante o pagamento de ${installmentCount} (${numberToWords(
          installmentCount,
          "feminine"
        )}) parcelas mensais e consecutivas ${
          sameAmount
            ? `no valor de ${formatMoneyWithWords(
                installmentAmount
              )} cada`
            : `conforme o carnê de cobrança, a primeira no valor de ${formatMoneyWithWords(
                installmentAmount
              )}`
        }`;

  const autoObservation = `O presente contrato terá vigência ${
    months
      ? `de ${months} (${numberToWords(months, "masculine")}) ${
          months === 1 ? "mês" : "meses"
        }`
      : "por prazo indeterminado"
  }, com início na data de sua assinatura, ${parcelText}${
    paymentMethod?.name
      ? `, por meio de ${paymentMethod.name.toLowerCase()}`
      : ""
  }.`;

  const productName =
    product?.name || contract.title;

  const serviceLines = [
    product?.description?.trim() || productName,
  ];

  const tvsText = tvs
    .map((tv) =>
      tv.location ? `${tv.name} (${tv.location})` : tv.name
    )
    .join(", ");

  if (tvsText) {
    serviceLines.push(`Pontos de exibição: ${tvsText}`);
  }

  /*
   * O Estafeta: tabela Serviços | Datas inserção (mín. 4
   * linhas). Datas = edições já vinculadas ao contrato.
   */
  const insertionDates = (publications ?? [])
    .map((row) => getFirst(row.edition))
    .filter(
      (edition): edition is NonNullable<typeof edition> =>
        Boolean(edition?.publication_date)
    )
    .sort((a, b) =>
      a.publication_date.localeCompare(b.publication_date)
    )
    .map(
      (edition) =>
        `${formatDate(edition.publication_date)} – ${edition.name}`
    );

  const serviceRowCount = Math.max(4, insertionDates.length);

  const serviceRows = Array.from(
    { length: serviceRowCount },
    (_, index) => ({
      service:
        index === 0
          ? product?.description?.trim() || productName
          : "",
      date: insertionDates[index] ?? "",
    })
  );

  const [startYear, startMonth] = contract.start_date
    .split("-")
    .map(Number);

  const data: ContractDocumentData = {
    template: template.key,
    accent: template.accent,
    band: template.band,
    titleGradient: template.titleGradient ?? null,
    serviceMode: template.serviceMode,
    investmentTitle: template.investmentTitle,
    companyName: company?.name ?? "Grupo Pulso",
    companyLegalName:
      company?.legal_name ||
      template.legalName ||
      company?.name ||
      "",
    companyCnpj: company?.cnpj || template.cnpj || "",
    logoUrl: company?.logo_url || template.logo,
    monthLabel: `${MONTHS[startMonth - 1] ?? ""} | ${startYear}`,
    clientName: client?.name ?? "",
    clientDocument: client?.cpf_cnpj ?? "",
    clientPhone: client?.phone || client?.whatsapp || "",
    service: serviceLines.join("\n"),
    serviceRows,
    period: `${formatDate(contract.start_date)}${
      contract.end_date
        ? ` a ${formatDate(contract.end_date)}`
        : ""
    } · ${installmentCount}x de ${formatMoney(
      installmentAmount
    )}${paymentMethod?.name ? ` · ${paymentMethod.name}` : ""}`,
    startShort: formatShortDate(contract.start_date),
    endShort: contract.end_date
      ? formatShortDate(contract.end_date)
      : "—",
    investment: formatNumber(installmentAmount),
    investmentSuffix: installmentCount > 1 ? "/Mês" : "",
    paymentMethod: paymentMethod?.name ?? "",
    planLine: template.showPlanLine
      ? `Plano: ${productName}${
          tvsText ? ` · Pontos: ${tvsText}` : ""
        }`
      : "",
    terms: template.terms,
    observation:
      template.observation === "auto" ? autoObservation : "",
    sellerName: responsible?.name ?? "",
  };

  return (
    <ContractDocument
      contractId={contract.id}
      data={data}
    />
  );
}

/*
 * =====================================================
 * UTILITÁRIOS
 * =====================================================
 */

function getFirst<T>(
  value: T | T[] | null | undefined
): T | null {
  if (!value) return null;

  return Array.isArray(value) ? value[0] ?? null : value;
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatDate(value: string) {
  const [y, m, d] = value.split("-");

  return `${d}/${m}/${y}`;
}

function formatShortDate(value: string) {
  const [y, m, d] = value.split("-");

  return `${d}/${m}/${y.slice(2)}`;
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatMoney(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value);
}

/*
 * Meses inteiros entre as datas (01/11/2026 → 01/11/2027 = 12;
 * 01/11/2026 → 31/10/2027 também = 12).
 */
function monthsBetween(start: string, end: string) {
  const [sy, sm, sd] = start.split("-").map(Number);
  const [ey, em, ed] = end.split("-").map(Number);

  let months = (ey - sy) * 12 + (em - sm);

  if (ed - sd >= 15) {
    months += 1;
  } else if (ed - sd <= -15) {
    months -= 1;
  }

  return Math.max(months, 1);
}

/*
 * "R$ 1.198,00 (mil cento e noventa e oito reais)".
 */
function formatMoneyWithWords(value: number) {
  const cents = Math.round(value * 100);
  const reais = Math.floor(cents / 100);
  const centavos = cents % 100;

  const parts: string[] = [];

  if (reais > 0) {
    parts.push(
      `${numberToWords(reais, "masculine")}${
        reais % 1000000 === 0 ? " de" : ""
      } ${reais === 1 ? "real" : "reais"}`
    );
  }

  if (centavos > 0) {
    parts.push(
      `${numberToWords(centavos, "masculine")} ${
        centavos === 1 ? "centavo" : "centavos"
      }`
    );
  }

  return `${formatMoney(value)} (${
    parts.join(" e ") || "zero reais"
  })`;
}

const UNITS_M = [
  "zero",
  "um",
  "dois",
  "três",
  "quatro",
  "cinco",
  "seis",
  "sete",
  "oito",
  "nove",
];

const UNITS_F = [
  "zero",
  "uma",
  "duas",
  "três",
  "quatro",
  "cinco",
  "seis",
  "sete",
  "oito",
  "nove",
];

const TEENS = [
  "dez",
  "onze",
  "doze",
  "treze",
  "quatorze",
  "quinze",
  "dezesseis",
  "dezessete",
  "dezoito",
  "dezenove",
];

const TENS = [
  "",
  "",
  "vinte",
  "trinta",
  "quarenta",
  "cinquenta",
  "sessenta",
  "setenta",
  "oitenta",
  "noventa",
];

const HUNDREDS_M = [
  "",
  "cento",
  "duzentos",
  "trezentos",
  "quatrocentos",
  "quinhentos",
  "seiscentos",
  "setecentos",
  "oitocentos",
  "novecentos",
];

const HUNDREDS_F = [
  "",
  "cento",
  "duzentas",
  "trezentas",
  "quatrocentas",
  "quinhentas",
  "seiscentas",
  "setecentas",
  "oitocentas",
  "novecentas",
];

function belowThousand(
  value: number,
  gender: "masculine" | "feminine"
) {
  if (value === 0) return "";
  if (value === 100) return "cem";

  const units = gender === "feminine" ? UNITS_F : UNITS_M;
  const hundreds =
    gender === "feminine" ? HUNDREDS_F : HUNDREDS_M;

  const h = Math.floor(value / 100);
  const rest = value % 100;

  const words: string[] = [];

  if (h > 0) words.push(hundreds[h]);

  if (rest >= 20) {
    const t = Math.floor(rest / 10);
    const u = rest % 10;

    words.push(u ? `${TENS[t]} e ${units[u]}` : TENS[t]);
  } else if (rest >= 10) {
    words.push(TEENS[rest - 10]);
  } else if (rest > 0) {
    words.push(units[rest]);
  }

  return words.join(" e ");
}

function numberToWords(
  value: number,
  gender: "masculine" | "feminine"
): string {
  const n = Math.floor(Math.abs(value));

  if (n === 0) return "zero";

  const millions = Math.floor(n / 1000000);
  const thousands = Math.floor((n % 1000000) / 1000);
  const rest = n % 1000;

  const groups: string[] = [];

  if (millions > 0) {
    groups.push(
      millions === 1
        ? "um milhão"
        : `${belowThousand(millions, "masculine")} milhões`
    );
  }

  if (thousands > 0) {
    groups.push(
      thousands === 1
        ? "mil"
        : `${belowThousand(thousands, gender)} mil`
    );
  }

  if (rest > 0) {
    groups.push(belowThousand(rest, gender));
  }

  if (groups.length === 1) return groups[0];

  /*
   * "e" antes do último grupo quando ele é < 100 ou centena
   * redonda (mil e duzentos; mil cento e noventa e oito).
   */
  const last = groups.pop()!;

  const joinWithE =
    rest > 0 && (rest < 100 || rest % 100 === 0);

  return `${groups.join(" ")}${joinWithE ? " e " : " "}${last}`;
}
