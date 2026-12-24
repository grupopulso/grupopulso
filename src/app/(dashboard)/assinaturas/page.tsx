import { fetchAllRows } from "@/app/lib/fetch-all";
import Link from "next/link";
import { FilePlus2 } from "lucide-react";

import { createClient } from "@/app/lib/supabase/server";
import {
  requireEstafetaAccess,
} from "@/app/lib/estafeta-access";
import {
  CONTRACT_STATUS_LABELS,
  CONTRACT_STATUS_STYLES,
  getContractStatus,
} from "@/app/lib/contract-status";

import { createAdminClient } from "@/app/lib/supabase/admin";

import {
  canAccessModule,
} from "@/app/lib/permissions";
import {
  isSubscription,
  subscriptionNumber,
} from "@/app/lib/subscription";

import CancelContractButton from "../contratos/[id]/cancel-contract-button";
import RenewContractButton from "../contratos/[id]/renew-contract-button";

import {
  formatFichaDate,
  getRenewalInfo,
} from "@/app/lib/ficha-print";
import {
  loadFichaMarks,
  loadFichaSellers,
} from "@/app/lib/ficha-marks";
import {
  addressCity,
  NO_CITY,
  OTHER_CITY,
} from "@/app/lib/city-name";
import {
  type AddressGroup,
  groupValues,
  neighborhoodKey,
  streetKey,
} from "@/app/lib/address-groups";
import FichaActions from "./ficha-actions";
import CitySelect from "./city-select";

const MONTH_OPTIONS = [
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

const PAGE_SIZE = 20;

// Aba das fichas impressas que ainda não têm vendedor.
const NO_SELLER = "sem";

type ContractStatusFilter =
  | "all"
  | ReturnType<typeof getContractStatus>;

const STATUS_FILTER_OPTIONS: {
  value: ContractStatusFilter;
  label: string;
}[] = [
  { value: "all", label: "Todos os status" },
  { value: "active", label: CONTRACT_STATUS_LABELS.active },
  { value: "expiring", label: CONTRACT_STATUS_LABELS.expiring },
  { value: "expired", label: CONTRACT_STATUS_LABELS.expired },
  { value: "cancelled", label: CONTRACT_STATUS_LABELS.cancelled },
  { value: "renewed", label: CONTRACT_STATUS_LABELS.renewed },
];

type PageProps = {
  searchParams: Promise<{
    page?: string;
    status?: string;
    q?: string;
    mes?: string;
    impressa?: string;
    cidade?: string;
    bairro?: string;
    rua?: string;
    vendedor?: string;
  }>;
};

export default async function AssinaturasPage({
  searchParams,
}: PageProps) {
  const access =
    await requireEstafetaAccess();

  // Mesma permissão que o cancelamento exige no servidor.
  const canCancel = canAccessModule(
    access,
    "contracts",
    "edit"
  );

  const {
    page: pageParam,
    status: statusParam,
    q: qParam,
    mes: monthParam,
    impressa: printedParam,
    cidade: cityParam,
    bairro: neighborhoodParam,
    rua: streetParam,
    vendedor: sellerParam,
  } = await searchParams;

  const supabase =
    await createClient();

  const statusFilter: ContractStatusFilter =
    STATUS_FILTER_OPTIONS.some(
      (option) => option.value === statusParam
    )
      ? (statusParam as ContractStatusFilter)
      : "all";

  const search =
    (qParam ?? "").trim();

  // Mês do vencimento (1–12), de qualquer ano.
  const monthFilter = (() => {
    const value = Number(monthParam);

    return Number.isInteger(value) &&
      value >= 1 &&
      value <= 12
      ? value
      : null;
  })();

  const printedFilter =
    printedParam === "sim" || printedParam === "nao"
      ? printedParam
      : null;

  const cityFilter = (cityParam ?? "").trim();

  // Valores "Cidade|CHAVE" (o mesmo nome de bairro/rua pode
  // existir em mais de uma cidade).
  const neighborhoodFilter = (neighborhoodParam ?? "").trim();
  const streetFilter = (streetParam ?? "").trim();

  // Id do vendedor que está com a ficha, ou NO_SELLER.
  const sellerFilter = (sellerParam ?? "").trim();

  const hasFilters = Boolean(
    search ||
      statusFilter !== "all" ||
      monthFilter ||
      printedFilter ||
      cityFilter ||
      neighborhoodFilter ||
      streetFilter ||
      sellerFilter
  );

  /*
   * Fichas de renovação: quando foi impressa, com qual vendedor
   * está e quem pode receber.
   */
  const [
    {
      printedAt: printedAtByContract,
      assignments: fichaSellerByContract,
    },
    fichaSellers,
  ] = await Promise.all([
    loadFichaMarks(),
    loadFichaSellers(access.estafetaCompany.id),
  ]);

  /*
   * Escopo fixo no O Estafeta — assinaturas não
   * seguem o seletor global de empresa, igual às
   * demais telas exclusivas do jornal (ex.: /edicoes).
   */

  const { data: contractsData, error } =
    await fetchAllRows((from, to) =>
      supabase
        .from("contracts")
        .select(`
          id,
          title,
          start_date,
          end_date,
          value,
          billing_frequency,
          status,
          auto_renew,
          legacy_subscription_number,
          notes,

          client:clients (
            id,
            name
          ),

          product:products (
            id,
            name,
            type
          )
        `)
        .eq(
          "company_id",
          access.estafetaCompany.id
        )
        .order("created_at", {
          ascending: false,
        })
        .order("id")
        .range(from, to)
    );

  if (error) {
    console.error(
      "Erro ao buscar assinaturas:",
      error
    );
  }

  /*
   * Filtro de "é assinatura": nem todo contrato do
   * O Estafeta é assinatura de jornal (também há
   * publicidade). As assinaturas importadas do
   * legado não têm produto vinculado (product_id
   * null), então o filtro não pode depender só do
   * tipo do produto — usa também o código legado (e, nas
   * renovações delas, o título "Assinatura O Estafeta #...").
   */

  const allContracts = (
    contractsData ?? []
  ).filter((contract) => {
    const product = getFirst(
      contract.product
    );

    return isSubscription({
      productType: product?.type,
      legacyNumber:
        contract.legacy_subscription_number,
      title: contract.title,
    });
  });

  /*
   * Endereço principal de cada assinante (para mostrar na lista
   * e filtrar por cidade sem abrir um por um). Admin client:
   * acesso ao O Estafeta já foi conferido acima.
   */
  const subscriberIds = [
    ...new Set(
      allContracts
        .map((contract) => getFirst(contract.client)?.id)
        .filter((id): id is string => Boolean(id))
    ),
  ];

  type SubscriberAddress = {
    client_id: string;
    street: string | null;
    number: string | null;
    complement: string | null;
    neighborhood: string | null;
    city: string | null;
    reference: string | null;
    is_primary: boolean | null;
  };

  const addressChunks = await Promise.all(
    Array.from(
      { length: Math.ceil(subscriberIds.length / 200) },
      (_, index) =>
        createAdminClient()
          .from("client_addresses")
          .select(
            "client_id, street, number, complement, neighborhood, city, reference, is_primary"
          )
          .in(
            "client_id",
            subscriberIds.slice(index * 200, index * 200 + 200)
          )
    )
  );

  // Um endereço por assinante (o principal).
  const primaryAddressByClient = new Map<string, SubscriberAddress>();

  for (const address of addressChunks.flatMap(
    (chunk) => (chunk.data ?? []) as SubscriberAddress[]
  )) {
    if (
      primaryAddressByClient.has(address.client_id) &&
      !address.is_primary
    ) {
      continue;
    }

    primaryAddressByClient.set(address.client_id, address);
  }

  /*
   * Bairros e ruas agrupados por cidade (junta grafias
   * diferentes do mesmo lugar — ver lib/address-groups).
   */
  const addressesByCity = new Map<string, SubscriberAddress[]>();

  for (const address of primaryAddressByClient.values()) {
    const city = addressCity(address);

    addressesByCity.set(city, [
      ...(addressesByCity.get(city) ?? []),
      address,
    ]);
  }

  const neighborhoodOptions: [string, AddressGroup[]][] = [];
  const streetOptions: [string, AddressGroup[]][] = [];

  const addressByClient = new Map<
    string,
    {
      line: string;
      city: string;
      neighborhood: string | null;
      street: string | null;
    }
  >();

  const byLabel = (a: AddressGroup, b: AddressGroup) =>
    a.label.localeCompare(b.label, "pt-BR");

  for (const [city, cityAddresses] of addressesByCity) {
    const neighborhoods = groupValues(
      cityAddresses.map((address) => ({
        key: neighborhoodKey(address.neighborhood),
        raw: address.neighborhood ?? "",
      }))
    );

    const streets = groupValues(
      cityAddresses.map((address) => ({
        key: streetKey(address.street),
        raw: address.street ?? "",
      }))
    );

    if (neighborhoods.groups.length > 0) {
      neighborhoodOptions.push([
        city,
        [...neighborhoods.groups].sort(byLabel),
      ]);
    }

    if (streets.groups.length > 0) {
      streetOptions.push([city, [...streets.groups].sort(byLabel)]);
    }

    for (const address of cityAddresses) {
      const neighborhoodGroup = neighborhoods.groupOf.get(
        neighborhoodKey(address.neighborhood)
      );

      const streetGroup = streets.groupOf.get(
        streetKey(address.street)
      );

      addressByClient.set(address.client_id, {
        line: formatAddressLine(address),
        city,
        neighborhood: neighborhoodGroup
          ? `${city}|${neighborhoodGroup}`
          : null,
        street: streetGroup ? `${city}|${streetGroup}` : null,
      });
    }
  }

  // Cidades com mais assinantes primeiro nos grupos de opções.
  const cityRank = (city: string) =>
    -(addressesByCity.get(city)?.length ?? 0);

  neighborhoodOptions.sort((a, b) => cityRank(a[0]) - cityRank(b[0]));
  streetOptions.sort((a, b) => cityRank(a[0]) - cityRank(b[0]));

  function formatAddressLine(address: SubscriberAddress) {
    return [
      [address.street, address.number]
        .map((part) => part?.trim())
        .filter((part) => part && part !== "0" && part !== "-")
        .join(", "),
      address.complement?.trim(),
      address.neighborhood?.trim(),
    ]
      .filter((part) => part && part !== "-")
      .join(" – ");
  }

  function contractAddress(contract: {
    client: unknown;
  }) {
    const clientId = getFirst(
      contract.client as { id: string } | { id: string }[] | null
    )?.id;

    return clientId ? addressByClient.get(clientId) ?? null : null;
  }

  /*
   * Contratos que ainda existem: renovação excluída depois não
   * conta (dá pra renovar de novo).
   */
  const { data: existingContracts } = await fetchAllRows(
    (from, to) =>
      createAdminClient()
        .from("contracts")
        .select("id")
        .eq("company_id", access.estafetaCompany.id)
        .order("id")
        .range(from, to)
  );

  const existingIds = new Set(
    existingContracts.map((contract) => contract.id)
  );

  const renewalOf = (contract: { notes: string | null }) => {
    const info = getRenewalInfo(contract.notes);

    return info && existingIds.has(info.newContractId)
      ? info
      : null;
  };

  /*
   * Antiga que já tem outra no lugar: vencida e renovada, ou
   * cancelada e reativada.
   */
  const isReplaced = (
    contract: (typeof allContracts)[number]
  ) =>
    getContractStatus(contract) === "renewed" ||
    (contract.status === "cancelled" &&
      Boolean(renewalOf(contract)));

  /*
   * Opções do filtro de cidade (assinaturas atuais, sem as já
   * renovadas), da que tem mais assinantes para a que tem menos;
   * "Outras" e "Não informada" no fim.
   */
  const cityCounts = new Map<string, number>();

  for (const contract of allContracts) {
    if (isReplaced(contract)) {
      continue;
    }

    const city = contractAddress(contract)?.city ?? NO_CITY;

    cityCounts.set(city, (cityCounts.get(city) ?? 0) + 1);
  }

  const cityOptions = [...cityCounts.entries()].sort((a, b) => {
    const rank = (city: string) =>
      city === OTHER_CITY ? 1 : city === NO_CITY ? 2 : 0;

    return (
      rank(a[0]) - rank(b[0]) ||
      b[1] - a[1] ||
      a[0].localeCompare(b[0], "pt-BR")
    );
  });

  /*
   * Abas por vendedor: quantas fichas cada um ainda tem para
   * renovar (as já renovadas aparecem na aba, mas não contam).
   */
  const isPendingRenewal = (
    contract: (typeof allContracts)[number]
  ) =>
    contract.status !== "cancelled" &&
    !renewalOf(contract);

  const matchesSeller = (
    contract: (typeof allContracts)[number],
    seller: string
  ) => {
    const assignment = fichaSellerByContract.get(contract.id);

    return seller === NO_SELLER
      ? !assignment &&
          Boolean(printedAtByContract.get(contract.id)) &&
          isPendingRenewal(contract)
      : assignment?.sellerId === seller;
  };

  const sellerNames = new Map(
    fichaSellers.map((seller) => [seller.id, seller.name])
  );

  // Quem saiu continua com aba enquanto tiver ficha.
  for (const contract of allContracts) {
    const assignment = fichaSellerByContract.get(contract.id);

    if (assignment && !sellerNames.has(assignment.sellerId)) {
      sellerNames.set(
        assignment.sellerId,
        assignment.sellerName
      );
    }
  }

  const sellerTabs = [
    ...[...sellerNames].map(([id, name]) => ({ id, name })),
    { id: NO_SELLER, name: "Impressas sem vendedor" },
  ].map((tab) => {
    const own = allContracts.filter((contract) =>
      matchesSeller(contract, tab.id)
    );

    const pending = own.filter(isPendingRenewal).length;

    return {
      ...tab,
      pending,
      renewed: own.filter((contract) =>
        Boolean(renewalOf(contract))
      ).length,
    };
  });

  const activeSellerTab =
    sellerTabs.find((tab) => tab.id === sellerFilter) ?? null;

  const normalizedSearch =
    search.toLocaleLowerCase("pt-BR");

  /*
   * Em "Todos os status" a assinatura antiga que já foi renovada
   * ou reativada fica escondida (só aparece a atual); ela continua
   * no filtro "Renovado"/"Cancelado" e no cadastro do cliente.
   */
  const searchedContracts =
    allContracts.filter((contract) => {
      const client = getFirst(
        contract.client
      );

      const matchesSearch =
        !normalizedSearch ||
        contract.title
          .toLocaleLowerCase("pt-BR")
          .includes(normalizedSearch) ||
        (client?.name ?? "")
          .toLocaleLowerCase("pt-BR")
          .includes(normalizedSearch) ||
        (subscriptionNumber(contract) ?? "")
          .toLocaleLowerCase("pt-BR")
          .includes(normalizedSearch) ||
        (contractAddress(contract)?.line ?? "")
          .toLocaleLowerCase("pt-BR")
          .includes(normalizedSearch);

      if (!matchesSearch) {
        return false;
      }

      if (
        cityFilter &&
        (contractAddress(contract)?.city ?? NO_CITY) !==
          cityFilter
      ) {
        return false;
      }

      if (
        neighborhoodFilter &&
        contractAddress(contract)?.neighborhood !==
          neighborhoodFilter
      ) {
        return false;
      }

      if (
        streetFilter &&
        contractAddress(contract)?.street !== streetFilter
      ) {
        return false;
      }

      if (
        monthFilter &&
        Number(
          (contract.end_date ?? "").slice(5, 7)
        ) !== monthFilter
      ) {
        return false;
      }

      if (
        sellerFilter &&
        !matchesSeller(contract, sellerFilter)
      ) {
        return false;
      }

      if (printedFilter) {
        const printed = Boolean(
          printedAtByContract.get(contract.id)
        );

        if (printed !== (printedFilter === "sim")) {
          return false;
        }
      }

      return true;
    });

  const hiddenRenewedCount =
    statusFilter === "all" && !sellerFilter
      ? searchedContracts.filter(
          (contract) =>
            getContractStatus(contract) ===
            "renewed"
        ).length
      : 0;

  const filteredContracts =
    searchedContracts.filter((contract) => {
      const contractStatus =
        getContractStatus(contract);

      // Na aba do vendedor a já renovada também aparece.
      return statusFilter === "all"
        ? Boolean(sellerFilter) ||
            !isReplaced(contract)
        : contractStatus === statusFilter;
    });

  // Na aba do vendedor, primeiro o que falta renovar.
  if (sellerFilter) {
    filteredContracts.sort(
      (a, b) =>
        Number(isPendingRenewal(b)) -
        Number(isPendingRenewal(a))
    );
  }

  const totalContracts =
    filteredContracts.length;

  const totalPages = Math.max(
    1,
    Math.ceil(totalContracts / PAGE_SIZE)
  );

  const requestedPage =
    Number(pageParam ?? "1");

  const currentPage = Math.min(
    Math.max(
      Number.isFinite(requestedPage) &&
        requestedPage > 0
        ? requestedPage
        : 1,
      1
    ),
    totalPages
  );

  const pageStart =
    (currentPage - 1) * PAGE_SIZE;

  const contracts =
    filteredContracts.slice(
      pageStart,
      pageStart + PAGE_SIZE
    );

  const buildPageHref = (
    targetPage: number
  ) => {
    const params = new URLSearchParams();

    if (statusFilter !== "all") {
      params.set("status", statusFilter);
    }

    if (search) {
      params.set("q", search);
    }

    if (monthFilter) {
      params.set("mes", String(monthFilter));
    }

    if (printedFilter) {
      params.set("impressa", printedFilter);
    }

    if (cityFilter) {
      params.set("cidade", cityFilter);
    }

    if (neighborhoodFilter) {
      params.set("bairro", neighborhoodFilter);
    }

    if (streetFilter) {
      params.set("rua", streetFilter);
    }

    if (sellerFilter) {
      params.set("vendedor", sellerFilter);
    }

    if (targetPage > 1) {
      params.set(
        "page",
        String(targetPage)
      );
    }

    const queryString =
      params.toString();

    return queryString
      ? `/assinaturas?${queryString}`
      : "/assinaturas";
  };

  return (
    <main className="min-h-screen bg-[#f5f7f6] p-8">
      <div className="mx-auto max-w-7xl">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">
              Assinaturas — O Estafeta
            </h1>

            <p className="mt-1 text-sm text-slate-500">
              Assinantes do jornal, vencimentos e renovações.
            </p>
          </div>

          <Link
            href="/contratos/novo"
            className="flex h-11 items-center gap-2 rounded-xl bg-[#15704f] px-4 text-sm font-semibold text-white transition hover:bg-[#105c41]"
          >
            <FilePlus2 className="h-4 w-4" />
            Nova assinatura
          </Link>
        </div>

        <nav
          aria-label="Fichas de renovação por vendedor"
          className="mt-6"
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Fichas com cada vendedor
          </p>

          <div className="mt-2 flex flex-wrap gap-2">
            {[
              {
                id: "",
                name: "Todas as assinaturas",
                pending: null,
              },
              ...sellerTabs.filter(
                (tab) =>
                  tab.id !== NO_SELLER ||
                  tab.pending > 0 ||
                  sellerFilter === NO_SELLER
              ),
            ].map((tab) => {
              const selected = tab.id === sellerFilter;

              return (
                <Link
                  key={tab.id || "todas"}
                  href={
                    tab.id
                      ? `/assinaturas?vendedor=${tab.id}`
                      : "/assinaturas"
                  }
                  aria-current={selected ? "page" : undefined}
                  className={`inline-flex h-9 items-center gap-2 rounded-xl border px-3 text-sm font-semibold transition ${
                    selected
                      ? "border-[#15704f] bg-[#15704f] text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:border-[#15704f]/40"
                  }`}
                >
                  {tab.name}

                  {tab.pending !== null && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${
                        selected
                          ? "bg-white/20"
                          : tab.pending > 0
                            ? "bg-amber-100 text-amber-800"
                            : "bg-slate-100 text-slate-400"
                      }`}
                    >
                      {tab.pending}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>

          {activeSellerTab && (
            <p className="mt-2 text-sm text-slate-600">
              {activeSellerTab.id === NO_SELLER
                ? "Fichas impressas antes de o vendedor ser obrigatório. Marque em cada uma com quem ela está."
                : `${activeSellerTab.name}: ${activeSellerTab.pending} para renovar, ${activeSellerTab.renewed} já ${
                    activeSellerTab.renewed === 1
                      ? "renovada"
                      : "renovadas"
                  }.`}
            </p>
          )}
        </nav>

        <form
          method="get"
          className="mt-5 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:flex-wrap sm:items-center"
        >
          {sellerFilter && (
            <input
              type="hidden"
              name="vendedor"
              value={sellerFilter}
            />
          )}

          <input
            type="search"
            name="q"
            defaultValue={search}
            placeholder="Buscar por assinante, código ou endereço..."
            className="h-11 min-w-[16rem] flex-1 rounded-xl border border-slate-200 px-4 text-sm text-slate-700 outline-none focus:border-[#15704f]"
          />

          <select
            name="status"
            defaultValue={statusFilter}
            className="h-11 rounded-xl border border-slate-200 px-4 text-sm text-slate-700 outline-none focus:border-[#15704f]"
          >
            {STATUS_FILTER_OPTIONS.map(
              (option) => (
                <option
                  key={option.value}
                  value={option.value}
                >
                  {option.label}
                </option>
              )
            )}
          </select>

          <select
            name="mes"
            defaultValue={monthFilter ? String(monthFilter) : ""}
            aria-label="Mês do vencimento"
            className="h-11 rounded-xl border border-slate-200 px-4 text-sm text-slate-700 outline-none focus:border-[#15704f]"
          >
            <option value="">Todos os meses</option>

            {MONTH_OPTIONS.map((label, index) => (
              <option key={label} value={index + 1}>
                Vence em {label.toLowerCase()}
              </option>
            ))}
          </select>

          <CitySelect
            defaultValue={cityFilter}
            options={cityOptions}
          />

          <select
            name="bairro"
            defaultValue={neighborhoodFilter}
            aria-label="Bairro"
            className="h-11 max-w-[14rem] rounded-xl border border-slate-200 px-4 text-sm text-slate-700 outline-none focus:border-[#15704f]"
          >
            <option value="">Todos os bairros</option>

            {neighborhoodOptions
              .filter(([city]) => !cityFilter || city === cityFilter)
              .map(([city, groups]) => (
                <optgroup key={city} label={city}>
                  {groups.map((group) => (
                    <option
                      key={group.key}
                      value={`${city}|${group.key}`}
                    >
                      {group.label} ({group.count})
                    </option>
                  ))}
                </optgroup>
              ))}
          </select>

          <select
            name="rua"
            defaultValue={streetFilter}
            aria-label="Rua"
            className="h-11 max-w-[14rem] rounded-xl border border-slate-200 px-4 text-sm text-slate-700 outline-none focus:border-[#15704f]"
          >
            <option value="">Todas as ruas</option>

            {streetOptions
              .filter(([city]) => !cityFilter || city === cityFilter)
              .map(([city, groups]) => (
                <optgroup key={city} label={city}>
                  {groups.map((group) => (
                    <option
                      key={group.key}
                      value={`${city}|${group.key}`}
                    >
                      {group.label} ({group.count})
                    </option>
                  ))}
                </optgroup>
              ))}
          </select>

          <select
            name="impressa"
            defaultValue={printedFilter ?? ""}
            aria-label="Ficha impressa"
            className="h-11 rounded-xl border border-slate-200 px-4 text-sm text-slate-700 outline-none focus:border-[#15704f]"
          >
            <option value="">Impressa ou não</option>
            <option value="nao">Ficha não impressa</option>
            <option value="sim">Ficha já impressa</option>
          </select>

          <button
            type="submit"
            className="h-11 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white transition hover:bg-slate-700"
          >
            Filtrar
          </button>

          {hasFilters && (
            <Link
              href="/assinaturas"
              className="text-sm font-medium text-slate-500 hover:text-slate-900 sm:px-2"
            >
              Limpar filtros
            </Link>
          )}
        </form>

        {hiddenRenewedCount > 0 && (
          <p className="mt-3 text-xs text-slate-500">
            {hiddenRenewedCount === 1
              ? "1 assinatura antiga já renovada não aparece aqui"
              : `${hiddenRenewedCount} assinaturas antigas já renovadas não aparecem aqui`}{" "}
            (só a renovação atual).{" "}
            <Link
              href={`/assinaturas?status=renewed${
                search
                  ? `&q=${encodeURIComponent(search)}`
                  : ""
              }`}
              className="font-medium text-[#15704f] hover:underline"
            >
              Ver renovadas
            </Link>
          </p>
        )}

        <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50">
                <tr>
                  <TableHeader>
                    Assinante
                  </TableHeader>

                  <TableHeader>
                    Código
                  </TableHeader>

                  <TableHeader>
                    Vigência
                  </TableHeader>

                  <TableHeader>
                    Valor
                  </TableHeader>

                  <TableHeader>
                    Status
                  </TableHeader>

                  <TableHeader>
                    Ações
                  </TableHeader>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {contracts.map((contract) => {
                  const client = getFirst(
                    contract.client
                  );

                  const status =
                    getContractStatus(
                      contract
                    );

                  const printedAt =
                    printedAtByContract.get(
                      contract.id
                    ) ?? null;

                  const address =
                    contractAddress(contract);

                  const fichaSeller =
                    fichaSellerByContract.get(
                      contract.id
                    ) ?? null;

                  const renewal = renewalOf(contract);

                  return (
                    <tr
                      key={contract.id}
                      className={`transition ${
                        printedAt
                          ? "bg-sky-50/70 hover:bg-sky-50"
                          : "hover:bg-slate-50"
                      }`}
                    >
                      <td className="px-5 py-4">
                        {client ? (
                          <Link
                            href={`/clientes/${client.id}`}
                            className="text-sm font-semibold text-slate-900 hover:text-[#15704f]"
                          >
                            {client.name}
                          </Link>
                        ) : (
                          <span className="text-sm font-semibold text-slate-400">
                            —
                          </span>
                        )}

                        <Link
                          href={`/contratos/${contract.id}`}
                          className="mt-1 block text-xs font-medium text-[#15704f] hover:underline"
                        >
                          {contract.title}
                        </Link>

                        {address ? (
                          <p className="mt-1 max-w-sm text-xs text-slate-500">
                            {address.line || "Endereço sem rua"}
                            {address.city !== NO_CITY && (
                              <span className="font-semibold text-slate-600">
                                {" "}
                                ·{" "}
                                {address.city === OTHER_CITY
                                  ? "Outra cidade"
                                  : address.city}
                              </span>
                            )}
                          </p>
                        ) : (
                          <p className="mt-1 text-xs text-slate-400">
                            Sem endereço cadastrado
                          </p>
                        )}
                      </td>

                      <td className="px-5 py-4 text-sm text-slate-600">
                        {subscriptionNumber(contract) ??
                          "—"}
                      </td>

                      <td className="px-5 py-4">
                        <p className="text-sm text-slate-700">
                          {formatDate(
                            contract.start_date
                          )}
                        </p>

                        <p className="mt-1 text-xs text-slate-400">
                          até{" "}
                          {contract.end_date
                            ? formatDate(
                                contract.end_date
                              )
                            : "sem término"}
                        </p>
                      </td>

                      <td className="px-5 py-4">
                        <p className="text-sm font-semibold text-slate-900">
                          {formatCurrency(
                            Number(
                              contract.value
                            )
                          )}
                        </p>

                        <p className="mt-1 text-xs text-slate-400">
                          {getBillingLabel(
                            contract.billing_frequency
                          )}
                        </p>
                      </td>

                      <td className="px-5 py-4">
                        <StatusBadge
                          status={status}
                        />
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex flex-wrap items-center gap-2">
                          {renewal ? (
                            <Link
                              href={`/contratos/${renewal.newContractId}`}
                              className="inline-flex h-8 items-center rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                            >
                              {status === "cancelled"
                                ? "Reativada em"
                                : "Renovada em"}{" "}
                              {formatFichaDate(renewal.renewedOn)}
                            </Link>
                          ) : (
                            <RenewContractButton
                              contractId={
                                contract.id
                              }
                              contractTitle={
                                contract.title
                              }
                              reactivate={
                                status === "cancelled"
                              }
                              compact
                            />
                          )}

                          {canCancel &&
                            !renewal &&
                            status !== "cancelled" && (
                              <CancelContractButton
                                contractId={
                                  contract.id
                                }
                                contractTitle={
                                  contract.title
                                }
                                subscriberName={
                                  client?.name
                                }
                                compact
                              />
                            )}

                          <FichaActions
                            contractId={contract.id}
                            sellers={fichaSellers}
                            assignment={fichaSeller}
                            printedAt={printedAt}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {!contracts.length && (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-5 py-12 text-center text-sm text-slate-400"
                    >
                      {totalContracts === 0 &&
                      hasFilters
                        ? "Nenhuma assinatura encontrada para esse filtro."
                        : "Nenhuma assinatura cadastrada."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-3 border-t border-slate-100 px-5 py-4 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between">
            <span>
              {totalContracts === 0
                ? "Nenhuma assinatura"
                : `Mostrando ${pageStart + 1}–${Math.min(
                    pageStart + PAGE_SIZE,
                    totalContracts
                  )} de ${totalContracts} assinatura${
                    totalContracts === 1 ? "" : "s"
                  }`}
            </span>

            <div className="flex items-center gap-2">
              {currentPage > 1 ? (
                <Link
                  href={buildPageHref(
                    currentPage - 1
                  )}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:border-[#15704f]/40 hover:text-[#15704f]"
                >
                  Anterior
                </Link>
              ) : (
                <span className="rounded-lg border border-slate-100 px-3 py-1.5 font-medium text-slate-300">
                  Anterior
                </span>
              )}

              <span className="px-2">
                Página {currentPage} de{" "}
                {totalPages}
              </span>

              {currentPage < totalPages ? (
                <Link
                  href={buildPageHref(
                    currentPage + 1
                  )}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:border-[#15704f]/40 hover:text-[#15704f]"
                >
                  Próxima
                </Link>
              ) : (
                <span className="rounded-lg border border-slate-100 px-3 py-1.5 font-medium text-slate-300">
                  Próxima
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

function TableHeader({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <th className="px-5 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
      {children}
    </th>
  );
}

function StatusBadge({
  status,
}: {
  status: ReturnType<typeof getContractStatus>;
}) {
  return (
    <span
      className={`rounded-full px-2.5 py-1 text-xs font-medium ${CONTRACT_STATUS_STYLES[status]}`}
    >
      {CONTRACT_STATUS_LABELS[status]}
    </span>
  );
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
    ? value[0] ?? null
    : value;
}

function formatDate(
  date: string | null
) {
  if (!date) {
    return "—";
  }

  const parsed = new Date(
    `${date}T12:00:00`
  );

  if (
    Number.isNaN(
      parsed.getTime()
    )
  ) {
    return "—";
  }

  return new Intl.DateTimeFormat(
    "pt-BR"
  ).format(parsed);
}

function formatCurrency(
  value: number | null
) {
  return new Intl.NumberFormat(
    "pt-BR",
    {
      style: "currency",
      currency: "BRL",
    }
  ).format(value ?? 0);
}

function getBillingLabel(
  frequency: string | null
) {
  const labels: Record<string, string> = {
    one_time:
      "Único",
    monthly:
      "Mensal",
    quarterly:
      "Trimestral",
    semiannual:
      "Semestral",
    annual:
      "Anual",
    custom:
      "Personalizado",
  };

  return frequency
    ? labels[frequency] ??
        frequency
    : "—";
}
