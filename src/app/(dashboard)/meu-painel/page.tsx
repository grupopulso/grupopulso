import { fetchAllRows } from "@/app/lib/fetch-all";
import Link from "next/link";

import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  FileText,
  HandCoins,
  RefreshCw,
  ShoppingCart,
  TrendingUp,
} from "lucide-react";

import { createClient } from "@/app/lib/supabase/server";
import { createAdminClient } from "@/app/lib/supabase/admin";
import {
  requireAuthenticatedUser,
} from "@/app/lib/permissions";
import {
  CONTRACT_STATUS_LABELS,
  CONTRACT_STATUS_STYLES,
  getContractStatus,
} from "@/app/lib/contract-status";
import {
  calculateEntryOpenAmount,
  getFinancialEntryStatus,
} from "@/app/lib/financial-entry-status";
import {
  fetchSellerCompetenceRecords,
} from "@/app/lib/seller-performance";
import { loadFichaMarks } from "@/app/lib/ficha-marks";
import {
  formatFichaDate,
  getRenewalInfo,
} from "@/app/lib/ficha-print";

import SellerPicker from "./seller-picker";

type NamedRef = {
  id: string;
  name: string | null;
};

function getFirst<T>(
  value: T | T[] | null | undefined
): T | null {
  if (!value) return null;
  return Array.isArray(value)
    ? value[0] ?? null
    : value;
}

function todayString() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

function daysBetween(
  fromISO: string,
  toISO: string
) {
  const from = new Date(
    `${fromISO}T12:00:00`
  ).getTime();
  const to = new Date(
    `${toISO}T12:00:00`
  ).getTime();
  return Math.round(
    (to - from) / (1000 * 60 * 60 * 24)
  );
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value);
}

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00Z`));
}

const MONTH_LABELS = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

function formatDateOnly(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

type PageProps = {
  searchParams: Promise<{
    vendedor?: string;
    mes?: string;
    ano?: string;
    periodo?: string;
  }>;
};

export default async function MeuPainelPage({
  searchParams,
}: PageProps) {
  const access =
    await requireAuthenticatedUser();

  const isAdmin =
    access.profile.role === "admin";

  const { vendedor, mes, ano, periodo } =
    await searchParams;

  const today = todayString();

  /*
   * =========================
   * PERÍODO (mensal/anual, igual ao dashboard)
   * =========================
   */

  const realNow = new Date();

  const isAnnual = periodo === "ano";

  const parsedYear = Number(ano);
  const parsedMonth = Number(mes);

  const year =
    Number.isInteger(parsedYear) &&
    parsedYear >= 2000 &&
    parsedYear <= 2100
      ? parsedYear
      : realNow.getFullYear();

  const month =
    Number.isInteger(parsedMonth) &&
    parsedMonth >= 1 &&
    parsedMonth <= 12
      ? parsedMonth
      : realNow.getMonth() + 1;

  const periodStart = formatDateOnly(
    isAnnual
      ? new Date(year, 0, 1)
      : new Date(year, month - 1, 1)
  );

  const periodEndInclusive = formatDateOnly(
    isAnnual
      ? new Date(year, 11, 31)
      : new Date(year, month, 0)
  );

  const periodEndExclusive = formatDateOnly(
    isAnnual
      ? new Date(year + 1, 0, 1)
      : new Date(year, month, 1)
  );

  function buildPeriodHref(
    params: Record<string, string | undefined>
  ) {
    const query = new URLSearchParams();

    if (vendedor) {
      query.set("vendedor", vendedor);
    }

    for (const [key, value] of Object.entries(
      params
    )) {
      if (value) {
        query.set(key, value);
      }
    }

    const qs = query.toString();

    return qs
      ? `/meu-painel?${qs}`
      : "/meu-painel";
  }

  const prevMonth =
    month === 1 ? 12 : month - 1;

  const prevMonthYear =
    month === 1 ? year - 1 : year;

  const nextMonth =
    month === 12 ? 1 : month + 1;

  const nextMonthYear =
    month === 12 ? year + 1 : year;

  const period = {
    isAnnual,

    label: isAnnual
      ? `Ano ${year}`
      : `${MONTH_LABELS[month - 1]} ${year}`,

    isCurrent: isAnnual
      ? year === realNow.getFullYear()
      : year === realNow.getFullYear() &&
        month === realNow.getMonth() + 1,

    prevHref: isAnnual
      ? buildPeriodHref({
          periodo: "ano",
          ano: String(year - 1),
        })
      : buildPeriodHref({
          ano: String(prevMonthYear),
          mes: String(prevMonth),
        }),

    nextHref: isAnnual
      ? buildPeriodHref({
          periodo: "ano",
          ano: String(year + 1),
        })
      : buildPeriodHref({
          ano: String(nextMonthYear),
          mes: String(nextMonth),
        }),

    resetHref: isAnnual
      ? buildPeriodHref({ periodo: "ano" })
      : buildPeriodHref({}),

    monthlyHref: buildPeriodHref({
      ano: String(year),
      mes: String(month),
    }),

    annualHref: buildPeriodHref({
      periodo: "ano",
      ano: String(year),
    }),
  };

  const supabase = await createClient();

  /*
   * Admin pode acompanhar o painel de outro vendedor via
   * ?vendedor=<id>. Para os demais, é sempre o próprio.
   */
  let sellerOptions: {
    id: string;
    name: string | null;
  }[] = [];

  if (isAdmin) {
    const { data } = await supabase
      .from("user_profiles")
      .select("id, name")
      .eq("active", true)
      .order("name");

    sellerOptions = data ?? [];
  }

  const userId =
    isAdmin &&
    vendedor &&
    sellerOptions.some(
      (option) => option.id === vendedor
    )
      ? vendedor
      : access.user.id;

  const viewingOther = userId !== access.user.id;

  const viewingName =
    sellerOptions.find(
      (option) => option.id === userId
    )?.name ?? null;

  /*
   * =========================
   * CONSULTAS EM PARALELO
   * =========================
   *
   * Vendas, comissões e vínculos de vendedor não dependem dos
   * contratos — disparam já, junto com eles (antes era tudo
   * uma consulta depois da outra). Promise.resolve() força o
   * builder do Supabase a iniciar a requisição imediatamente.
   */

  const adminDb = createAdminClient();

  const fichasPromise = loadSellerFichas(userId);

  const salesPromise = Promise.resolve(
    supabase
    .from("edition_sales")
    .select(
      `
      id,
      status,
      total_amount,
      created_at,
      edition:newspaper_editions ( id, name ),
      client:clients ( id, name )
    `
    )
    .eq("seller_user_id", userId)
    .gte("created_at", periodStart)
    .lt("created_at", periodEndExclusive)
    .order("created_at", {
      ascending: false,
    })
  );

  const commissionsPromise = Promise.all([
    adminDb
      .from("sale_commissions")
      .select(
        `
        id,
        sale_id,
        commission_type,
        percentage,
        base_amount,
        amount,
        amount_released,
        amount_paid,
        status,
        created_at,
        sale:edition_sales (
          id,
          client:clients ( id, name ),
          edition:newspaper_editions ( id, name )
        )
      `
      )
      .eq("beneficiary_user_id", userId)
      .gte("created_at", periodStart)
      .lt("created_at", periodEndExclusive)
      .order("created_at", { ascending: false }),

    adminDb
      .from("contract_commissions")
      .select(
        `
        id,
        contract_id,
        percentage,
        base_amount,
        amount,
        amount_released,
        amount_paid,
        status,
        created_at,
        contract:contracts (
          id,
          title,
          client:clients ( id, name )
        )
      `
      )
      .eq("beneficiary_user_id", userId)
      .gte("created_at", periodStart)
      .lt("created_at", periodEndExclusive)
      .order("created_at", { ascending: false }),
  ]);

  const myActiveSettingsPromise = Promise.resolve(
    supabase
      .from("seller_settings")
      .select("company_id")
      .eq("user_id", userId)
      .eq("active", true)
  );

  const allSettingsPromise = isAdmin
    ? Promise.resolve(
        adminDb
        .from("seller_settings")
        .select(`
          user_id,
          company_id,
          company:companies ( id, name, color )
        `)
        .eq("active", true)
        .order("created_at")
      )
    : null;

  /*
   * =========================
   * MEUS CONTRATOS
   * =========================
   */

  const { data: contractsRaw } =
    await supabase
      .from("contracts")
      .select(
        `
        id,
        title,
        start_date,
        end_date,
        value,
        status,
        auto_renew,
        legacy_subscription_number,
        notes,
        client:clients ( id, name ),
        company:companies ( id, name, color )
      `
      )
      .eq("responsible_user_id", userId);

  const myContracts = (
    contractsRaw ?? []
  ).map((contract) => {
    const computedStatus = getContractStatus({
      status: contract.status,
      start_date: contract.start_date,
      end_date: contract.end_date,
      notes: contract.notes,
    });

    const alreadyRenewed = (
      contract.notes ?? ""
    ).includes("pelo contrato");

    return {
      id: contract.id,
      title: contract.title,
      value: Number(contract.value ?? 0),
      startDate: contract.start_date,
      endDate: contract.end_date,
      autoRenew: contract.auto_renew,
      isSubscription: Boolean(
        contract.legacy_subscription_number
      ),
      client: getFirst<NamedRef>(
        contract.client
      ),
      company: getFirst<NamedRef>(
        contract.company
      ),
      computedStatus,
      alreadyRenewed,
    };
  });

  const contractIds = myContracts.map(
    (contract) => contract.id
  );

  const activeContracts = myContracts.filter(
    (contract) =>
      contract.computedStatus === "active"
  );

  const expiringContracts = myContracts
    .filter(
      (contract) =>
        contract.computedStatus === "expiring"
    )
    .sort((a, b) =>
      String(a.endDate ?? "").localeCompare(
        String(b.endDate ?? "")
      )
    );

  const expiredContracts = myContracts
    .filter(
      (contract) =>
        contract.computedStatus === "expired"
    )
    .sort((a, b) =>
      String(b.endDate ?? "").localeCompare(
        String(a.endDate ?? "")
      )
    );

  const renewable = [
    ...expiringContracts,
    ...expiredContracts,
  ].filter(
    (contract) => !contract.alreadyRenewed
  );

  /*
   * =========================
   * COBRANÇAS ATRASADAS (dos meus contratos)
   * =========================
   */

  let overdueEntries: {
    id: string;
    contractId: string;
    contractTitle: string;
    clientName: string;
    dueDate: string;
    openAmount: number;
    daysLate: number;
  }[] = [];

  if (contractIds.length > 0) {
    const { data: entriesRaw } =
      await fetchAllRows((from, to) =>
        supabase
          .from("financial_entries")
          .select(
            `
          id,
          contract_id,
          description,
          due_date,
          amount,
          amount_paid,
          interest,
          fine,
          discount,
          status,
          client:clients ( id, name )
        `
          )
          .in("contract_id", contractIds)
          .eq("type", "income")
          .neq("status", "cancelled")
          .gte("due_date", periodStart)
          .lte("due_date", periodEndInclusive)
          .order("id")
          .range(from, to)
      );

    const contractTitleById = new Map(
      myContracts.map((contract) => [
        contract.id,
        contract.title,
      ])
    );

    overdueEntries = (entriesRaw ?? [])
      .filter((entry) => {
        const computed =
          getFinancialEntryStatus({
            due_date: entry.due_date,
            amount: entry.amount,
            amount_paid: entry.amount_paid,
            interest: entry.interest,
            fine: entry.fine,
            discount: entry.discount,
            status: entry.status,
          });

        return (
          computed === "overdue" ||
          (computed === "partial" &&
            entry.due_date < today)
        );
      })
      .map((entry) => {
        const client = getFirst<NamedRef>(
          entry.client
        );

        return {
          id: entry.id,
          contractId: entry.contract_id,
          contractTitle:
            contractTitleById.get(
              entry.contract_id
            ) ??
            entry.description ??
            "Contrato",
          clientName:
            client?.name ?? "—",
          dueDate: entry.due_date,
          openAmount:
            calculateEntryOpenAmount({
              amount: entry.amount,
              amount_paid:
                entry.amount_paid,
              interest: entry.interest,
              fine: entry.fine,
              discount: entry.discount,
            }),
          daysLate: daysBetween(
            entry.due_date,
            today
          ),
        };
      })
      .sort(
        (a, b) => b.daysLate - a.daysLate
      );
  }

  const overdueTotal = overdueEntries.reduce(
    (total, entry) =>
      total + entry.openAmount,
    0
  );

  const overdueByClient = overdueEntries.reduce<
    Map<string, number>
  >((map, entry) => {
    map.set(
      entry.clientName,
      (map.get(entry.clientName) ?? 0) + 1
    );
    return map;
  }, new Map());

  /*
   * =========================
   * MINHAS VENDAS DE EDIÇÃO
   * =========================
   */

  const { data: salesRaw } = await salesPromise;

  const mySales = (salesRaw ?? []).map(
    (sale) => ({
      id: sale.id,
      status: sale.status,
      total: Number(sale.total_amount ?? 0),
      createdAt: sale.created_at,
      edition: getFirst<NamedRef>(
        sale.edition
      ),
      client: getFirst<NamedRef>(
        sale.client
      ),
    })
  );

  const confirmedSalesTotal = mySales
    .filter(
      (sale) => sale.status === "confirmed"
    )
    .reduce(
      (total, sale) => total + sale.total,
      0
    );

  /*
   * =========================
   * FICHAS DE RENOVAÇÃO COM O VENDEDOR
   * =========================
   */

  const fichas = await fichasPromise;

  const pendingFichas = fichas.filter(
    (ficha) => !ficha.renewal
  );

  const renewedFichas = fichas.filter(
    (ficha) =>
      ficha.renewal &&
      ficha.renewal.renewedOn >= periodStart &&
      ficha.renewal.renewedOn < periodEndExclusive
  );

  /*
   * =========================
   * MINHAS COMISSÕES
   * =========================
   *
   * Via service role: `sale_commissions` /
   * `contract_commissions` têm RLS por módulo financeiro,
   * que o vendedor não tem. A leitura já é escopada pelo
   * `beneficiary_user_id = userId` — para quem não é admin,
   * `userId` só pode ser o próprio usuário (ver acima).
   */

  const [
    saleCommissionsResult,
    contractCommissionsResult,
  ] = await commissionsPromise;

  type MyCommission = {
    id: string;
    origin: "sale" | "contract";
    label: string;
    clientName: string;
    percentage: number;
    amount: number;
    amountPaid: number;
    status: string;
    createdAt: string;
  };

  const myCommissions: MyCommission[] = [
    ...(
      saleCommissionsResult.data ?? []
    ).map((commission) => {
      const sale = getFirst(
        commission.sale
      );

      const client = getFirst<NamedRef>(
        sale?.client
      );

      const edition = getFirst<NamedRef>(
        sale?.edition
      );

      return {
        id: commission.id,
        origin: "sale" as const,
        label:
          edition?.name ??
          "Venda de publicidade",
        clientName: client?.name ?? "—",
        percentage: Number(
          commission.percentage ?? 0
        ),
        amount: Number(
          commission.amount ?? 0
        ),
        amountPaid: Number(
          commission.amount_paid ?? 0
        ),
        status: commission.status,
        createdAt: commission.created_at,
      };
    }),

    ...(
      contractCommissionsResult.data ?? []
    ).map((commission) => {
      const contract = getFirst(
        commission.contract
      );

      const client = getFirst<NamedRef>(
        contract?.client
      );

      return {
        id: commission.id,
        origin: "contract" as const,
        label: contract?.title ?? "Contrato",
        clientName: client?.name ?? "—",
        percentage: Number(
          commission.percentage ?? 0
        ),
        amount: Number(
          commission.amount ?? 0
        ),
        amountPaid: Number(
          commission.amount_paid ?? 0
        ),
        status: commission.status,
        createdAt: commission.created_at,
      };
    }),
  ].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );

  const commissionTotals = myCommissions.reduce(
    (totals, commission) => {
      totals.total += commission.amount;

      if (commission.status === "paid") {
        totals.paid += commission.amount;
      } else if (
        commission.status === "cancelled"
      ) {
        // não entra nos totais
      } else {
        totals.pending += commission.amount;
      }

      return totals;
    },
    { total: 0, pending: 0, paid: 0 }
  );

  /*
   * =========================
   * MINHA META
   * =========================
   *
   * Meta única mensal por vendedor — não por empresa. Vendas
   * em qualquer empresa em que ele esteja ativo contam pra
   * mesma meta. Anual = soma das 12 metas mensais, igual ao
   * critério de /metas.
   */

  const { data: myActiveSettings } =
    await myActiveSettingsPromise;

  const myCompanyIds = [
    ...new Set(
      (myActiveSettings ?? []).map(
        (setting) => setting.company_id
      )
    ),
  ];

  const isSeller =
    myCompanyIds.length > 0;

  let myGoal: number | null = null;
  let mySold = 0;

  if (isSeller) {
    let goalsQuery = supabase
      .from("seller_goals")
      .select(`
        month,
        target_amount
      `)
      .eq("user_id", userId)
      .eq("year", year);

    goalsQuery = isAnnual
      ? goalsQuery
          .gte("month", 1)
          .lte("month", 12)
      : goalsQuery.eq("month", month);

    // Meta e vendido não dependem um do outro: em paralelo.
    const myRecordsPromise =
      fetchSellerCompetenceRecords(
        adminDb,
        {
          userIds: [userId],
          companyIds: myCompanyIds,
          year,
        }
      );

    const { data: myGoals } =
      await goalsQuery;

    if (myGoals && myGoals.length > 0) {
      myGoal = myGoals.reduce(
        (total, goal) =>
          total +
          Number(
            goal.target_amount ?? 0
          ),
        0
      );
    }

    const myRecords =
      await myRecordsPromise;

    mySold = myRecords.reduce(
      (total, record) =>
        isAnnual ||
        record.month === month
          ? total + record.amount
          : total,
      0
    );
  }

  const myGoalProgress =
    myGoal && myGoal > 0
      ? mySold / myGoal
      : null;

  /*
   * =========================
   * TODOS OS VENDEDORES (só admin)
   * =========================
   *
   * Mesma lógica do relatório "Desempenho dos vendedores"
   * (/relatorios/vendedores): total vendido no período por
   * competência — não é a soma bruta das vendas do período.
   */

  type SellerCompanyRef = {
    id: string;
    name: string;
    color: string | null;
  };

  type SellerRow = {
    userId: string;
    name: string;
    companies: SellerCompanyRef[];
    goal: number;
    sold: number;
  };

  let allSellers: SellerRow[] = [];

  if (isAdmin) {
    const { data: allSettings } =
      await allSettingsPromise!;

    const allSellerUserIds = [
      ...new Set(
        (allSettings ?? []).map(
          (setting) => setting.user_id
        )
      ),
    ];

    const { data: allProfiles } =
      allSellerUserIds.length > 0
        ? await adminDb
            .from("user_profiles")
            .select("id, name")
            .in("id", allSellerUserIds)
            // Quem saiu (usuário inativo) não aparece na lista.
            .eq("active", true)
        : { data: [] };

    const allProfileById = new Map(
      (allProfiles ?? []).map(
        (profile) => [profile.id, profile]
      )
    );

    const allCompaniesByUser = new Map<
      string,
      SellerCompanyRef[]
    >();

    for (const setting of allSettings ??
      []) {
      const company =
        getFirst<SellerCompanyRef>(
          setting.company
        );

      if (!company) {
        continue;
      }

      const current =
        allCompaniesByUser.get(
          setting.user_id
        ) ?? [];

      current.push(company);

      allCompaniesByUser.set(
        setting.user_id,
        current
      );
    }

    const activeSellers = allSellerUserIds
      .map((id) => ({
        userId: id,
        profile:
          allProfileById.get(id) ??
          null,
        companies:
          allCompaniesByUser.get(id) ??
          [],
      }))
      .filter(
        (seller) =>
          seller.profile &&
          seller.companies.length > 0
      );

    const allUserIds = activeSellers.map(
      (seller) => seller.userId
    );

    const allCompanyIds = [
      ...new Set(
        activeSellers.flatMap(
          (seller) =>
            seller.companies.map(
              (company) => company.id
            )
        )
      ),
    ];

    const goalByUserMonth = new Map<
      string,
      number
    >();

    const allRecordsPromise =
      fetchSellerCompetenceRecords(
        adminDb,
        {
          userIds: allUserIds,
          companyIds: allCompanyIds,
          year,
        }
      );

    if (allUserIds.length > 0) {
      const { data: goals } =
        await adminDb
          .from("seller_goals")
          .select(`
            user_id,
            month,
            target_amount
          `)
          .eq("year", year)
          .in("user_id", allUserIds);

      for (const goal of goals ??
        []) {
        goalByUserMonth.set(
          `${goal.user_id}:${goal.month}`,
          Number(
            goal.target_amount ?? 0
          )
        );
      }
    }

    const soldByUserMonth = new Map<
      string,
      number
    >();

    const allRecords =
      await allRecordsPromise;

    for (const record of allRecords) {
      const key = `${record.userId}:${record.month}`;

      soldByUserMonth.set(
        key,
        (soldByUserMonth.get(key) ??
          0) + record.amount
      );
    }

    const monthsToSum = isAnnual
      ? Array.from(
          { length: 12 },
          (_, index) => index + 1
        )
      : [month];

    allSellers = activeSellers
      .map((seller) => {
        const goal = monthsToSum.reduce(
          (total, monthNumber) =>
            total +
            (goalByUserMonth.get(
              `${seller.userId}:${monthNumber}`
            ) ?? 0),
          0
        );

        const sold = monthsToSum.reduce(
          (total, monthNumber) =>
            total +
            (soldByUserMonth.get(
              `${seller.userId}:${monthNumber}`
            ) ?? 0),
          0
        );

        return {
          userId: seller.userId,
          name:
            seller.profile?.name ??
            "Vendedor",
          companies:
            seller.companies,
          goal,
          sold,
        };
      })
      .sort(
        (a, b) => b.sold - a.sold
      );
  }

  return (
    <main className="min-h-screen bg-[#f5f7f6] p-8">
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#15704f]/10">
              <TrendingUp className="h-5 w-5 text-[#15704f]" />
            </div>

            <div>
              <h1 className="text-2xl font-semibold text-slate-900">
                {viewingOther
                  ? `Painel de ${
                      viewingName ??
                      "vendedor"
                    }`
                  : "Meu painel"}
              </h1>

              <p className="mt-1 text-sm text-slate-500">
                {viewingOther
                  ? "Você está acompanhando o painel de outro vendedor."
                  : "Seus contratos e vendas — acompanhamento, renovações e cobranças em atraso."}
              </p>
            </div>
          </div>

          <div className="flex flex-col items-stretch gap-3 sm:items-end">
            {isAdmin && (
              <SellerPicker
                sellers={sellerOptions}
                currentUserId={
                  access.user.id
                }
                selectedId={userId}
              />
            )}

            {/* SELETOR DE PERÍODO */}

            <div className="flex flex-col items-stretch gap-2 sm:items-end">
              <div className="inline-flex self-end rounded-xl border border-slate-200 bg-white p-1">
                <Link
                  href={period.monthlyHref}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    !period.isAnnual
                      ? "bg-[#15704f] text-white"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  Mensal
                </Link>

                <Link
                  href={period.annualHref}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    period.isAnnual
                      ? "bg-[#15704f] text-white"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  Anual
                </Link>
              </div>

              <div className="flex items-center gap-2">
                <Link
                  href={period.prevHref}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-[#15704f]/40 hover:text-[#15704f]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Link>

                <div className="min-w-[160px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-center">
                  <p className="text-sm font-semibold text-slate-900">
                    {period.label}
                  </p>

                  {!period.isCurrent && (
                    <Link
                      href={period.resetHref}
                      className="text-[11px] font-medium text-[#15704f] hover:underline"
                    >
                      Voltar para o atual
                    </Link>
                  )}
                </div>

                <Link
                  href={period.nextHref}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-[#15704f]/40 hover:text-[#15704f]"
                >
                  <ChevronRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* RESUMO */}

        <div className="mt-7 grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-5">
          <SummaryCard
            icon={FileText}
            label="Contratos ativos"
            value={String(
              activeContracts.length
            )}
          />

          <SummaryCard
            icon={CalendarClock}
            label="A vencer (30 dias)"
            value={String(
              expiringContracts.length
            )}
            tone={
              expiringContracts.length > 0
                ? "amber"
                : "default"
            }
          />

          <SummaryCard
            icon={AlertTriangle}
            label="Vencidos"
            value={String(
              expiredContracts.length
            )}
            tone={
              expiredContracts.length > 0
                ? "red"
                : "default"
            }
          />

          <SummaryCard
            icon={AlertTriangle}
            label={
              period.isAnnual
                ? "Cobranças em atraso no ano"
                : "Cobranças em atraso no mês"
            }
            value={formatCurrency(
              overdueTotal
            )}
            hint={`${overdueEntries.length} parcela(s) · ${overdueByClient.size} cliente(s)`}
            tone={
              overdueTotal > 0
                ? "red"
                : "default"
            }
          />

          <SummaryCard
            icon={HandCoins}
            label={
              period.isAnnual
                ? "Comissões a receber no ano"
                : "Comissões a receber no mês"
            }
            value={formatCurrency(
              commissionTotals.pending
            )}
            hint={`${formatCurrency(
              commissionTotals.paid
            )} já pago`}
          />
        </div>

        {/* MINHA META */}

        {isSeller && (
          <Panel
            title="Minha meta"
            subtitle={
              period.isAnnual
                ? "Quanto você vendeu no ano (nas empresas em que atua) contra a meta definida pelo administrador."
                : "Quanto você vendeu no mês (nas empresas em que atua) contra a meta definida pelo administrador."
            }
          >
            <SellerGoalSummaryCard
              target={myGoal}
              sold={mySold}
              progress={
                myGoalProgress
              }
            />
          </Panel>
        )}

        {/* VENDIDO POR VENDEDOR (só admin) */}

        {isAdmin && allSellers.length > 0 && (
          <Panel
            title="Vendido por vendedor"
            subtitle={`Total vendido em ${period.label} (mesma lógica do relatório de desempenho — competência, não a soma bruta das vendas do período).`}
          >
            <div className="space-y-3">
              {allSellers.map((seller) => {
                const percent =
                  seller.goal > 0
                    ? (seller.sold /
                        seller.goal) *
                      100
                    : null;

                return (
                  <div
                    key={seller.userId}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/meu-painel?vendedor=${seller.userId}${
                          isAnnual
                            ? `&periodo=ano&ano=${year}`
                            : `&ano=${year}&mes=${month}`
                        }`}
                        className="text-sm font-semibold text-slate-900 hover:text-[#15704f]"
                      >
                        {seller.name}
                      </Link>

                      {seller.companies.map(
                        (company) => (
                          <span
                            key={
                              company.id
                            }
                            className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] text-slate-500"
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{
                                backgroundColor:
                                  company.color ??
                                  "#94a3b8",
                              }}
                            />
                            {
                              company.name
                            }
                          </span>
                        )
                      )}
                    </div>

                    <div className="text-right">
                      <p className="text-sm font-semibold text-slate-900">
                        {formatCurrency(
                          seller.sold
                        )}
                      </p>

                      {seller.goal > 0 && (
                        <p
                          className={`text-xs font-medium ${
                            percent !==
                              null &&
                            percent >= 100
                              ? "text-emerald-600"
                              : "text-amber-600"
                          }`}
                        >
                          meta{" "}
                          {formatCurrency(
                            seller.goal
                          )}
                          {" · "}
                          {percent !==
                          null
                            ? `${percent.toFixed(
                                1
                              )}%`
                            : "—"}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <p className="mt-4 text-xs text-slate-400">
              Só aparecem os usuários ativos. Quando alguém sair,
              desmarque &quot;Usuário ativo&quot; no cadastro dele em{" "}
              <Link
                href="/configuracoes/usuarios"
                className="font-medium text-[#15704f] hover:underline"
              >
                Configurações → Usuários
              </Link>
              .
            </p>
          </Panel>
        )}

        {/* FICHAS DE RENOVAÇÃO */}

        {fichas.length > 0 && (
          <Panel
            title="Fichas de renovação do jornal"
            subtitle={`${pendingFichas.length} para renovar · ${renewedFichas.length} ${
              renewedFichas.length === 1
                ? "renovada"
                : "renovadas"
            } em ${period.label}.`}
          >
            {pendingFichas.length + renewedFichas.length ===
            0 ? (
              <EmptyRow text="Nenhuma ficha pendente nem renovada neste período." />
            ) : (
              <div className="divide-y divide-slate-100">
                {[...pendingFichas, ...renewedFichas].map(
                  (ficha) => (
                    <div
                      key={ficha.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-4"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/contratos/${ficha.id}`}
                          className="text-sm font-semibold text-slate-900 hover:text-[#15704f]"
                        >
                          {ficha.clientName}
                        </Link>

                        <p className="mt-1 text-xs text-slate-500">
                          {ficha.title}
                          {" · vence em "}
                          {formatDate(ficha.endDate)}
                          {" · recebida em "}
                          {formatFichaDate(ficha.assignedAt)}
                          {ficha.printedAt
                            ? ` · impressa em ${formatFichaDate(
                                ficha.printedAt
                              )}`
                            : " · ainda não impressa"}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-700">
                          {formatCurrency(ficha.value)}
                        </span>

                        {ficha.renewal ? (
                          <Link
                            href={`/contratos/${ficha.renewal.newContractId}`}
                            className="inline-flex h-9 items-center rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                          >
                            Renovada em{" "}
                            {formatFichaDate(
                              ficha.renewal.renewedOn
                            )}
                          </Link>
                        ) : (
                          <Link
                            href={`/contratos/${ficha.id}/renovar`}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#15704f] px-3 text-xs font-semibold text-white transition hover:bg-[#105c41]"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Renovar
                          </Link>
                        )}
                      </div>
                    </div>
                  )
                )}
              </div>
            )}
          </Panel>
        )}

        {/* RENOVAÇÕES / A VENCER */}

        <Panel
          title="Para renovar / a vencer"
          subtitle="Contratos vencidos ou vencendo nos próximos 30 dias que ainda não foram renovados."
        >
          {renewable.length === 0 ? (
            <EmptyRow text="Nenhum contrato precisando de renovação agora." />
          ) : (
            <div className="divide-y divide-slate-100">
              {renewable.map((contract) => {
                const days = contract.endDate
                  ? daysBetween(
                      today,
                      contract.endDate
                    )
                  : null;

                return (
                  <div
                    key={contract.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-4"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/contratos/${contract.id}`}
                          className="text-sm font-semibold text-slate-900 hover:text-[#15704f]"
                        >
                          {contract.title}
                        </Link>

                        <StatusPill
                          status={
                            contract.computedStatus
                          }
                        />
                      </div>

                      <p className="mt-1 text-xs text-slate-500">
                        {contract.client
                          ?.name ?? "—"}
                        {" · "}
                        {contract.company
                          ?.name ?? "—"}
                        {" · vigência até "}
                        {formatDate(
                          contract.endDate
                        )}
                        {days !== null &&
                          (days >= 0
                            ? ` (faltam ${days} dias)`
                            : ` (venceu há ${Math.abs(
                                days
                              )} dias)`)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-700">
                        {formatCurrency(
                          contract.value
                        )}
                      </span>

                      <Link
                        href={`/contratos/${contract.id}/renovar`}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#15704f] px-3 text-xs font-semibold text-white transition hover:bg-[#105c41]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Renovar
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>

        {/* COBRANÇAS ATRASADAS */}

        <Panel
          title="Cobranças em atraso"
          subtitle={`Parcelas vencidas dos contratos sob sua responsabilidade, com vencimento em ${period.label}.`}
        >
          {overdueEntries.length === 0 ? (
            <EmptyRow text="Nenhuma cobrança em atraso. 👍" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-xs uppercase tracking-wide text-slate-400">
                    <th className="pb-2 pr-4">
                      Cliente
                    </th>
                    <th className="pb-2 pr-4">
                      Contrato
                    </th>
                    <th className="pb-2 pr-4">
                      Vencimento
                    </th>
                    <th className="pb-2 pr-4">
                      Atraso
                    </th>
                    <th className="pb-2 pr-4 text-right">
                      Em aberto
                    </th>
                    <th className="pb-2" />
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {overdueEntries.map(
                    (entry) => (
                      <tr key={entry.id}>
                        <td className="py-3 pr-4 font-medium text-slate-800">
                          {entry.clientName}
                        </td>
                        <td className="py-3 pr-4 text-slate-600">
                          {
                            entry.contractTitle
                          }
                        </td>
                        <td className="py-3 pr-4 text-slate-600">
                          {formatDate(
                            entry.dueDate
                          )}
                        </td>
                        <td className="py-3 pr-4 font-semibold text-red-600">
                          {entry.daysLate}{" "}
                          dias
                        </td>
                        <td className="py-3 pr-4 text-right font-semibold text-slate-900">
                          {formatCurrency(
                            entry.openAmount
                          )}
                        </td>
                        <td className="py-3 text-right">
                          <Link
                            href={`/financeiro/${entry.id}`}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#15704f] hover:underline"
                          >
                            Abrir
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        {/* MEUS CONTRATOS */}

        <Panel
          title="Meus contratos"
          subtitle={`${myContracts.length} contrato(s) sob sua responsabilidade.`}
        >
          {myContracts.length === 0 ? (
            <EmptyRow text="Você ainda não é responsável por nenhum contrato." />
          ) : (
            <div className="divide-y divide-slate-100">
              {myContracts
                .slice()
                .sort((a, b) =>
                  String(
                    a.endDate ?? "9999"
                  ).localeCompare(
                    String(
                      b.endDate ?? "9999"
                    )
                  )
                )
                .map((contract) => (
                  <div
                    key={contract.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/contratos/${contract.id}`}
                          className="text-sm font-medium text-slate-800 hover:text-[#15704f]"
                        >
                          {contract.title}
                        </Link>

                        <StatusPill
                          status={
                            contract.computedStatus
                          }
                        />

                        {contract.isSubscription && (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                            assinatura
                          </span>
                        )}
                      </div>

                      <p className="mt-1 text-xs text-slate-500">
                        {contract.client
                          ?.name ?? "—"}
                        {" · "}
                        {contract.company
                          ?.name ?? "—"}
                      </p>
                    </div>

                    <span className="text-sm font-semibold text-slate-700">
                      {formatCurrency(
                        contract.value
                      )}
                    </span>
                  </div>
                ))}
            </div>
          )}
        </Panel>

        {/* MINHAS VENDAS DE EDIÇÃO */}

        <Panel
          title="Minhas vendas de publicidade"
          subtitle={`${mySales.length} venda(s) em ${period.label} · ${formatCurrency(
            confirmedSalesTotal
          )} confirmado.`}
        >
          {mySales.length === 0 ? (
            <EmptyRow text="Você ainda não registrou vendas de publicidade." />
          ) : (
            <div className="divide-y divide-slate-100">
              {mySales.map((sale) => (
                <div
                  key={sale.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-800">
                      <ShoppingCart className="mr-1.5 inline h-3.5 w-3.5 text-slate-400" />
                      {sale.client?.name ??
                        "Cliente"}
                    </p>

                    <p className="mt-1 text-xs text-slate-500">
                      {sale.edition?.name ??
                        "Edição"}
                      {" · "}
                      {formatDate(
                        String(
                          sale.createdAt
                        ).slice(0, 10)
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <SaleStatusPill
                      status={sale.status}
                    />

                    <span className="text-sm font-semibold text-slate-700">
                      {formatCurrency(
                        sale.total
                      )}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        {/* MINHAS COMISSÕES */}

        <Panel
          title="Minhas comissões"
          subtitle={`Em ${period.label}: ${formatCurrency(
            commissionTotals.pending
          )} a receber · ${formatCurrency(
            commissionTotals.paid
          )} já pago.`}
        >
          {myCommissions.length === 0 ? (
            <EmptyRow text="Você ainda não tem comissões registradas." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-xs uppercase tracking-wide text-slate-400">
                    <th className="pb-2 pr-4">
                      Origem
                    </th>
                    <th className="pb-2 pr-4">
                      Cliente
                    </th>
                    <th className="pb-2 pr-4">
                      %
                    </th>
                    <th className="pb-2 pr-4 text-right">
                      Valor
                    </th>
                    <th className="pb-2">
                      Status
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {myCommissions.map(
                    (commission) => (
                      <tr key={commission.id}>
                        <td className="py-3 pr-4">
                          <p className="font-medium text-slate-800">
                            {commission.label}
                          </p>

                          <p className="text-xs text-slate-400">
                            {commission.origin ===
                            "sale"
                              ? "Publicidade"
                              : "Contrato"}
                            {" · "}
                            {formatDate(
                              String(
                                commission.createdAt
                              ).slice(0, 10)
                            )}
                          </p>
                        </td>

                        <td className="py-3 pr-4 text-slate-600">
                          {commission.clientName}
                        </td>

                        <td className="py-3 pr-4 text-slate-600">
                          {commission.percentage.toFixed(
                            2
                          )}
                          %
                        </td>

                        <td className="py-3 pr-4 text-right font-semibold text-slate-900">
                          {formatCurrency(
                            commission.amount
                          )}
                        </td>

                        <td className="py-3">
                          <CommissionStatusPill
                            status={
                              commission.status
                            }
                          />
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </main>
  );
}

function SummaryCard({
  icon: Icon,
  label,
  value,
  hint,
  tone = "default",
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "amber" | "red";
}) {
  const valueClass =
    tone === "red"
      ? "text-red-700"
      : tone === "amber"
        ? "text-amber-700"
        : "text-slate-900";

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-slate-500">
            {label}
          </p>

          <p
            className={`mt-2 text-2xl font-semibold ${valueClass}`}
          >
            {value}
          </p>

          {hint && (
            <p className="mt-1 text-xs text-slate-400">
              {hint}
            </p>
          )}
        </div>

        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#15704f]/10 text-[#15704f]">
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </div>
  );
}

function SellerGoalSummaryCard({
  target,
  sold,
  progress,
}: {
  target: number | null;
  sold: number;
  progress: number | null;
}) {
  const percent =
    progress !== null
      ? Math.round(progress * 1000) / 10
      : null;

  const clampedPercent =
    percent !== null
      ? Math.min(Math.max(percent, 0), 100)
      : 0;

  const remaining =
    target !== null
      ? Math.max(target - sold, 0)
      : null;

  const barClass =
    progress === null
      ? "bg-slate-300"
      : progress >= 1
        ? "bg-emerald-500"
        : progress >= 0.7
          ? "bg-amber-400"
          : "bg-red-400";

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      {target === null ? (
        <p className="text-sm font-medium text-slate-500">
          Meta não definida para este período
        </p>
      ) : (
        <>
          <div className="flex items-end justify-between">
            <p className="text-2xl font-semibold text-slate-900">
              {formatCurrency(sold)}
            </p>

            <p className="text-xs text-slate-400">
              de {formatCurrency(target)}
            </p>
          </div>

          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className={`h-full rounded-full ${barClass}`}
              style={{
                width: `${clampedPercent}%`,
              }}
            />
          </div>

          <div className="mt-1.5 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700">
              {percent !== null
                ? `${new Intl.NumberFormat(
                    "pt-BR",
                    {
                      maximumFractionDigits: 1,
                    }
                  ).format(percent)}%`
                : "—"}
            </span>

            <span className="text-slate-400">
              {remaining && remaining > 0
                ? `faltam ${formatCurrency(
                    remaining
                  )}`
                : "meta atingida"}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

/*
 * Assinaturas cuja ficha de renovação está com o vendedor. Via
 * service role: o contrato antigo pode ser de outro responsável.
 * `userId` já foi conferido (só admin vê o painel de outro).
 */
async function loadSellerFichas(userId: string) {
  const adminDb = createAdminClient();

  const { printedAt, assignments } = await loadFichaMarks();

  const ids = [...assignments]
    .filter(
      ([, assignment]) => assignment?.sellerId === userId
    )
    .map(([contractId]) => contractId);

  const loadByIds = async (contractIds: string[]) => {
    const chunks = await Promise.all(
      Array.from(
        { length: Math.ceil(contractIds.length / 100) },
        (_, index) =>
          adminDb
            .from("contracts")
            .select(
              "id, title, end_date, value, status, notes, client:clients ( id, name )"
            )
            .in(
              "id",
              contractIds.slice(index * 100, (index + 1) * 100)
            )
      )
    );

    return chunks.flatMap(({ data, error }) => {
      if (error) {
        console.error(
          "Erro ao carregar as fichas do vendedor:",
          error
        );
      }

      return data ?? [];
    });
  };

  const contracts = await loadByIds(ids);

  // Renovação apagada depois não conta como feita.
  const renewals = new Set(
    (
      await loadByIds(
        contracts.flatMap((contract) => {
          const info = getRenewalInfo(contract.notes);

          return info ? [info.newContractId] : [];
        })
      )
    ).map((contract) => contract.id)
  );

  return contracts
    .filter((contract) => contract.status !== "cancelled")
    .map((contract) => {
      const info = getRenewalInfo(contract.notes);

      return {
        id: contract.id,
        title: contract.title,
        clientName:
          getFirst<NamedRef>(contract.client)?.name ?? "—",
        endDate: contract.end_date,
        value: Number(contract.value ?? 0),
        assignedAt:
          assignments.get(contract.id)?.assignedAt ?? "",
        printedAt: printedAt.get(contract.id) ?? null,
        renewal:
          info && renewals.has(info.newContractId)
            ? info
            : null,
      };
    })
    .sort((a, b) =>
      String(a.endDate ?? "").localeCompare(
        String(b.endDate ?? "")
      )
    );
}

function Panel({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
      <h2 className="font-semibold text-slate-900">
        {title}
      </h2>

      {subtitle && (
        <p className="mt-1 text-sm text-slate-500">
          {subtitle}
        </p>
      )}

      <div className="mt-4">{children}</div>
    </section>
  );
}

function EmptyRow({ text }: { text: string }) {
  return (
    <p className="py-6 text-center text-sm text-slate-400">
      {text}
    </p>
  );
}

function StatusPill({
  status,
}: {
  status: keyof typeof CONTRACT_STATUS_LABELS;
}) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${CONTRACT_STATUS_STYLES[status]}`}
    >
      {CONTRACT_STATUS_LABELS[status]}
    </span>
  );
}

function SaleStatusPill({
  status,
}: {
  status: string;
}) {
  const map: Record<
    string,
    { label: string; className: string }
  > = {
    confirmed: {
      label: "Confirmada",
      className:
        "bg-emerald-50 text-emerald-700",
    },
    draft: {
      label: "Rascunho",
      className: "bg-slate-100 text-slate-500",
    },
    cancelled: {
      label: "Cancelada",
      className: "bg-red-50 text-red-600",
    },
  };

  const item = map[status] ?? {
    label: status,
    className: "bg-slate-100 text-slate-500",
  };

  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${item.className}`}
    >
      {item.label}
    </span>
  );
}

function CommissionStatusPill({
  status,
}: {
  status: string;
}) {
  const map: Record<
    string,
    { label: string; className: string }
  > = {
    pending: {
      label: "Pendente",
      className:
        "bg-amber-50 text-amber-700",
    },
    generated: {
      label: "Liberada",
      className:
        "bg-blue-50 text-blue-700",
    },
    paid: {
      label: "Paga",
      className:
        "bg-emerald-50 text-emerald-700",
    },
    cancelled: {
      label: "Cancelada",
      className: "bg-red-50 text-red-600",
    },
  };

  const item = map[status] ?? {
    label: status,
    className: "bg-slate-100 text-slate-500",
  };

  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${item.className}`}
    >
      {item.label}
    </span>
  );
}
