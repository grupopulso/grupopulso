"use client";

import { useMemo, useState } from "react";

import { Printer } from "lucide-react";

import ColumnClearBar from "./column-clear-bar";
import LeadRow from "./lead-row";
import type { BulkClearFields } from "./actions";
import {
  kindLabel,
  KIND_OPTIONS,
  STATUS_OPTIONS,
  statusLabel,
} from "./status";

type Seller = {
  id: string;
  name: string | null;
};

type Lead = {
  id: string;
  client_name: string;
  seller_user_id: string | null;
  value: number | string | null;
  size: string | null;
  status: string;
  billing_note: string | null;
  kind?: string | null;
};

const NO_COLUMNS: BulkClearFields = {
  seller: false,
  value: false,
  size: false,
  status: false,
  billingNote: false,
};

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

export default function LeadsTable({
  companyId,
  listId,
  listName = "",
  leads,
  sellers,
  showKind = false,
  children,
}: {
  companyId: string;
  listId: string;
  listName?: string;
  leads: Lead[];
  sellers: Seller[];
  showKind?: boolean;
  children?: React.ReactNode;
}) {
  const [search, setSearch] = useState("");
  const [sellerFilter, setSellerFilter] =
    useState("");
  const [statusFilter, setStatusFilter] =
    useState("");
  const [kindFilter, setKindFilter] =
    useState("");

  /*
   * Colunas marcadas pra apagar (no cabeçalho). Vale para todas
   * as linhas que estão na tela (respeita os filtros).
   */
  const [columns, setColumns] =
    useState<BulkClearFields>(NO_COLUMNS);

  function toggleColumn(key: keyof BulkClearFields) {
    setColumns((current) => ({
      ...current,
      [key]: !current[key],
    }));
  }

  const columnCheckbox = (
    key: keyof BulkClearFields,
    label: string
  ) => (
    <input
      type="checkbox"
      checked={columns[key]}
      onChange={() => toggleColumn(key)}
      title={`Marcar a coluna ${label} para apagar`}
      aria-label={`Marcar a coluna ${label} para apagar`}
      className="mr-2 h-3.5 w-3.5 cursor-pointer align-middle accent-[#15704f]"
    />
  );

  const filteredLeads = useMemo(() => {
    const term = normalize(search);

    return leads.filter((lead) => {
      /*
       * A busca olha o nome e também as observações (é lá que
       * ficam contato, data da cobrança, etc.).
       */
      const matchesSearch =
        !term ||
        normalize(
          lead.client_name
        ).includes(term) ||
        normalize(
          lead.billing_note ?? ""
        ).includes(term);

      const matchesSeller =
        !sellerFilter ||
        lead.seller_user_id ===
          sellerFilter;

      const matchesStatus =
        !statusFilter ||
        lead.status === statusFilter;

      const matchesKind =
        !kindFilter ||
        lead.kind === kindFilter;

      return (
        matchesSearch &&
        matchesSeller &&
        matchesStatus &&
        matchesKind
      );
    });
  }, [
    leads,
    search,
    sellerFilter,
    statusFilter,
    kindFilter,
  ]);

  const hasActiveFilters =
    Boolean(search) ||
    Boolean(sellerFilter) ||
    Boolean(statusFilter) ||
    Boolean(kindFilter);

  const sellerNameById = new Map(
    sellers.map((seller) => [
      seller.id,
      seller.name ?? "Vendedor",
    ])
  );

  /*
   * Resumo dos filtros pro cabeçalho da impressão.
   */
  const printFilters = [
    sellerFilter
      ? `Vendedor: ${sellerNameById.get(sellerFilter) ?? "—"}`
      : "Todos os vendedores",
    statusFilter
      ? `Situação: ${statusLabel(statusFilter)}`
      : "Todas as situações",
    kindFilter ? `Tipo: ${kindLabel(kindFilter)}` : "",
    search ? `Busca: "${search}"` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const printedSoldTotal = filteredLeads
    .filter((lead) => lead.status === "closed")
    .reduce(
      (sum, lead) => sum + Number(lead.value ?? 0),
      0
    );

  return (
    <>
      <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 print:hidden">
        <input
          value={search}
          onChange={(event) =>
            setSearch(
              event.target.value
            )
          }
          placeholder="Buscar cliente ou observação..."
          className="input h-10 flex-1 min-w-[200px]"
        />

        {showKind && (
          <select
            value={kindFilter}
            onChange={(event) =>
              setKindFilter(
                event.target.value
              )
            }
            className="input h-10"
          >
            <option value="">
              Telão e TV
            </option>

            {KIND_OPTIONS.map((option) => (
              <option
                key={option.value}
                value={option.value}
              >
                {option.label}
              </option>
            ))}
          </select>
        )}

        <select
          value={sellerFilter}
          onChange={(event) =>
            setSellerFilter(
              event.target.value
            )
          }
          className="input h-10"
        >
          <option value="">
            Todos os vendedores
          </option>

          {sellers.map((seller) => (
            <option
              key={seller.id}
              value={seller.id}
            >
              {seller.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(event) =>
            setStatusFilter(
              event.target.value
            )
          }
          className="input h-10"
        >
          <option value="">
            Todas as situações
          </option>

          {STATUS_OPTIONS.map(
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

        {hasActiveFilters && (
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setSellerFilter("");
              setStatusFilter("");
              setKindFilter("");
            }}
            className="text-sm font-medium text-slate-500 hover:text-slate-900"
          >
            Limpar filtros
          </button>
        )}

        <span className="text-xs text-slate-400">
          {filteredLeads.length} de{" "}
          {leads.length} cliente(s)
        </span>

        <button
          type="button"
          onClick={() => window.print()}
          disabled={filteredLeads.length === 0}
          title="Imprime (ou salva em PDF) só os clientes que estão na tela, com os filtros escolhidos"
          className="ml-auto inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:border-[#15704f] hover:text-[#15704f] disabled:opacity-50"
        >
          <Printer className="h-4 w-4" />
          Imprimir / PDF
        </button>
      </div>

      <div className="print:hidden">{children}</div>

      <div className="print:hidden">
      <ColumnClearBar
        companyId={companyId}
        listId={listId}
        columns={columns}
        leadIds={filteredLeads.map((lead) => lead.id)}
        totalCount={leads.length}
        filtered={hasActiveFilters}
        onDone={() => setColumns(NO_COLUMNS)}
      />
      </div>

      {/* IMPRESSÃO: só os clientes filtrados, compacto. */}
      <section className="hidden print:block">
        <div className="flex items-end justify-between border-b-2 border-slate-800 pb-2">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Prospecção
            </p>
            <h2 className="text-lg font-bold text-slate-900">
              {listName}
            </h2>
            <p className="text-[11px] text-slate-600">
              {printFilters}
            </p>
          </div>

          <p className="text-right text-[10px] text-slate-500">
            {filteredLeads.length} cliente(s)
            <br />
            Impresso em{" "}
            {new Intl.DateTimeFormat("pt-BR").format(
              new Date()
            )}
          </p>
        </div>

        <table className="mt-2 w-full border-collapse text-left text-[10px] leading-tight">
          <thead>
            <tr className="border-b border-slate-400">
              <PrintHeader>Cliente</PrintHeader>
              {showKind && <PrintHeader>Tipo</PrintHeader>}
              {!sellerFilter && (
                <PrintHeader>Vendedor</PrintHeader>
              )}
              <PrintHeader>Valor</PrintHeader>
              <PrintHeader>Tam.</PrintHeader>
              <PrintHeader>Situação</PrintHeader>
              <PrintHeader>Observações</PrintHeader>
              <PrintHeader>Anotações</PrintHeader>
            </tr>
          </thead>

          <tbody>
            {filteredLeads.map((lead) => (
              <tr
                key={lead.id}
                className="border-b border-slate-200"
              >
                <td className="py-1 pr-2 font-semibold">
                  {lead.client_name}
                </td>
                {showKind && (
                  <td className="py-1 pr-2">
                    {lead.kind ? kindLabel(lead.kind) : ""}
                  </td>
                )}
                {!sellerFilter && (
                  <td className="py-1 pr-2">
                    {lead.seller_user_id
                      ? sellerNameById.get(
                          lead.seller_user_id
                        ) ?? ""
                      : ""}
                  </td>
                )}
                <td className="whitespace-nowrap py-1 pr-2">
                  {lead.value !== null &&
                  lead.value !== "" &&
                  Number(lead.value) > 0
                    ? formatMoney(Number(lead.value))
                    : ""}
                </td>
                <td className="py-1 pr-2">
                  {lead.size ?? ""}
                </td>
                <td className="whitespace-nowrap py-1 pr-2">
                  {statusLabel(lead.status)}
                </td>
                <td className="whitespace-pre-wrap py-1 pr-2">
                  {lead.billing_note ?? ""}
                </td>
                <td className="w-[22%] py-1" />
              </tr>
            ))}
          </tbody>
        </table>

        {printedSoldTotal > 0 && (
          <p className="mt-2 text-right text-[11px] font-semibold text-slate-800">
            Total fechado: {formatMoney(printedSoldTotal)}
          </p>
        )}
      </section>

      <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white print:hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-slate-50">
              <tr>
                <Header>Cliente</Header>
                {showKind && (
                  <Header>Tipo</Header>
                )}
                <Header>
                  {columnCheckbox("seller", "Vendedor")}
                  Vendedor
                </Header>
                <Header>
                  {columnCheckbox("value", "Valor")}
                  Valor
                </Header>
                <Header>
                  {columnCheckbox("size", "Tamanho")}
                  Tamanho
                </Header>
                <Header>
                  {columnCheckbox("status", "Situação")}
                  Situação
                </Header>
                <Header>
                  {columnCheckbox(
                    "billingNote",
                    "Observações"
                  )}
                  Observações
                </Header>
                <Header>{""}</Header>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {filteredLeads.map(
                (lead) => (
                  <LeadRow
                    key={`${lead.id}:${lead.status}:${lead.seller_user_id ?? ""}:${lead.value ?? ""}:${lead.size ?? ""}:${lead.billing_note ?? ""}`}
                    companyId={
                      companyId
                    }
                    listId={listId}
                    lead={lead}
                    sellers={sellers}
                    showKind={showKind}
                  />
                )
              )}

              {filteredLeads.length ===
                0 && (
                <tr>
                  <td
                    colSpan={showKind ? 8 : 7}
                    className="px-4 py-12 text-center text-sm text-slate-400"
                  >
                    {leads.length === 0
                      ? "Nenhum cliente adicionado ainda."
                      : "Nenhum cliente encontrado para esse filtro."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function PrintHeader({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <th className="py-1 pr-2 text-[9px] font-bold uppercase text-slate-600">
      {children}
    </th>
  );
}

function formatMoney(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value);
}

function Header({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <th className="whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
      {children}
    </th>
  );
}
