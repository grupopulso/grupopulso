/*
 * =====================================================
 * DESEMPENHO DE VENDEDOR (pra comparar com a meta)
 * =====================================================
 *
 * "Quanto o vendedor vendeu" usa a MESMA lógica de
 * competência do faturamento das empresas (ver
 * src/app/lib/competence-date.ts) — não a data em que a
 * venda/comissão foi registrada. Isso significa: parcela
 * de contrato recorrente conta no mês de competência (que
 * depende da empresa — início do contrato pro Estafeta,
 * vencimento em atraso pras outras), item único conta no
 * mês da venda.
 *
 * Exceção: ASSINATURA conta inteira no mês em que foi vendida
 * ou renovada no sistema. A renovação costuma ser feita com
 * início retroativo e 1ª parcela no mês seguinte; pela
 * competência ela cairia em outro mês (até no ano seguinte) e
 * sumia do desempenho de quem renovou.
 *
 * Pra saber QUEM vendeu cada lançamento financeiro (não
 * existe essa coluna direto em financial_entries):
 *   - lançamento de contrato (contract_id preenchido): o
 *     vendedor é quem gerou a comissão do contrato
 *     (contract_commissions.source_user_id — 1 linha por
 *     contrato, é o vendedor de origem). Contrato que não gera
 *     comissão (ex.: agência) usa o responsável do contrato.
 *   - lançamento de venda avulsa de edição (sem contrato):
 *     rastreia edition_sale_installments.financial_entry_id
 *     -> sale_id -> edition_sales.seller_user_id.
 */

import { fetchAllRows } from "@/app/lib/fetch-all";
import {
  competenceQueryRangeForYear,
  getEntryCompetenceMonth,
} from "@/app/lib/competence-date";
import { isSubscription } from "@/app/lib/subscription";

export type SaleKind =
  | "edition"
  | "subscription"
  | "contract";

export type SellerCompetenceRecord = {
  userId: string;
  companyId: string;
  year: number;
  month: number;
  amount: number;
  kind: SaleKind;
};

type ContractRef = {
  title: string;
  billing_frequency: string | null;
  start_date: string | null;
  created_at: string;
  responsible_user_id: string | null;
  legacy_subscription_number: string | null;
  product:
    | { type: string | null }
    | { type: string | null }[]
    | null;
};

export async function fetchSellerCompetenceRecords(
  supabase: any,
  params: {
    userIds: string[];
    companyIds: string[];
    year: number;
  }
): Promise<
  SellerCompetenceRecord[]
> {
  if (
    params.userIds.length === 0 ||
    params.companyIds.length === 0
  ) {
    return [];
  }

  const dueRange =
    competenceQueryRangeForYear(
      params.year
    );

  type EntryRow = {
    id: string;
    company_id: string;
    due_date: string;
    competence_date: string | null;
    amount: number | string;
    status: string;
    contract_id: string | null;
    contract:
      | ContractRef
      | ContractRef[]
      | null;
  };

  const entriesFetch =
  fetchAllRows<EntryRow>((from, to) =>
    supabase
      .from("financial_entries")
      .select(`
        id,
        company_id,
        due_date,
        competence_date,
        amount,
        status,
        contract_id,

        contract:contracts (
          title,
          billing_frequency,
          start_date,
          created_at,
          responsible_user_id,
          legacy_subscription_number,

          product:products (
            type
          )
        )
      `)
      .eq("type", "income")
      .neq("status", "cancelled")
      .gte(
        "due_date",
        dueRange.start
      )
      .lte(
        "due_date",
        dueRange.end
      )
      .in(
        "company_id",
        params.companyIds
      )
      .order("id")
      .range(from, to)
  );

  const [
    companiesResult,
    commissionsResult,
    installmentsResult,
    entriesResult,
  ] = await Promise.all([
    supabase
      .from("companies")
      .select("id, slug")
      .in("id", params.companyIds),

    /*
     * Sem filtrar por vendedor: se a comissão é de outra
     * pessoa, o contrato não pode cair no responsável.
     */
    fetchAllRows<{
      contract_id: string;
      source_user_id: string | null;
    }>((from, to) =>
      supabase
        .from("contract_commissions")
        .select(
          "contract_id, source_user_id"
        )
        .order("id")
        .range(from, to)
    ),

    fetchAllRows<{
      financial_entry_id: string | null;
      sale:
        | { seller_user_id: string }
        | { seller_user_id: string }[]
        | null;
    }>((from, to) =>
      supabase
        .from(
          "edition_sale_installments"
        )
        .select(`
          financial_entry_id,

          sale:edition_sales!inner (
            seller_user_id
          )
        `)
        .in(
          "sale.seller_user_id",
          params.userIds
        )
        .order("id")
        .range(from, to)
    ),

    entriesFetch,
  ]);

  const slugByCompany = new Map<
    string,
    string | null
  >(
    (
      companiesResult.data ?? []
    ).map((company: any) => [
      company.id,
      company.slug,
    ])
  );

  const sellerByContract = new Map<
    string,
    string
  >();

  for (const row of commissionsResult.data) {
    if (row.source_user_id) {
      sellerByContract.set(
        row.contract_id,
        row.source_user_id
      );
    }
  }

  const sellerByEntry = new Map<
    string,
    string
  >();

  for (const row of installmentsResult.data) {
    const sale = getFirst(row.sale);

    if (
      row.financial_entry_id &&
      sale
    ) {
      sellerByEntry.set(
        row.financial_entry_id,
        sale.seller_user_id
      );
    }
  }

  const requestedUsers = new Set(
    params.userIds
  );

  const records: SellerCompetenceRecord[] =
    [];

  for (const entry of entriesResult.data ??
    []) {
    const contract = getFirst(
      entry.contract
    );

    const sellerUserId =
      entry.contract_id
        ? sellerByContract.get(
            entry.contract_id
          ) ??
          contract?.responsible_user_id
        : sellerByEntry.get(entry.id);

    if (
      !sellerUserId ||
      !requestedUsers.has(sellerUserId)
    ) {
      continue;
    }

    const subscription =
      contract !== null &&
      isSubscription({
        productType:
          getFirst(contract.product)
            ?.type,
        legacyNumber:
          contract.legacy_subscription_number,
        title: contract.title,
      });

    const competence = subscription
      ? saleMonth(contract.created_at)
      : getEntryCompetenceMonth({
        dueDate: entry.due_date,
        competenceDate:
          entry.competence_date,
        billingFrequency:
          contract?.billing_frequency ??
          null,
        contractStartDate:
          contract?.start_date ??
          null,
        companySlug:
          slugByCompany.get(
            entry.company_id
          ) ?? null,
      });

    if (
      !competence ||
      competence.year !==
        params.year
    ) {
      continue;
    }

    records.push({
      userId: sellerUserId,
      companyId: entry.company_id,
      year: competence.year,
      month: competence.month,
      amount: Number(
        entry.amount ?? 0
      ),
      kind: subscription
        ? "subscription"
        : contract
          ? "contract"
          : "edition",
    });
  }

  return records;
}

/*
 * Mês da venda no horário de Brasília (created_at vem em UTC).
 */
function saleMonth(createdAt: string) {
  const [year, month] =
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .format(new Date(createdAt))
      .split("-")
      .map(Number);

  return { year, month };
}

function getFirst<T>(
  value:
    | T
    | T[]
    | null
    | undefined
): T | null {
  if (!value) {
    return null;
  }

  return Array.isArray(value)
    ? (value[0] ?? null)
    : value;
}
