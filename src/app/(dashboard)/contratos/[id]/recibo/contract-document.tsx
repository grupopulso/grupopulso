"use client";

import {
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import Link from "next/link";

import {
  ArrowLeft,
  CalendarDays,
  Printer,
  RotateCcw,
} from "lucide-react";

export type ContractDocumentData = {
  companyName: string;
  companyLegalName: string;
  companyCnpj: string;
  logoUrl: string | null;
  accentColor: string;
  monthLabel: string;
  clientName: string;
  clientDocument: string;
  clientPhone: string;
  service: string;
  period: string;
  terms: string[];
  observation: string;
  sellerName: string;
};

/*
 * Contrato de serviço para imprimir/gerar PDF, no modelo da
 * Atthus: dados do cliente, serviço, termos, observações e
 * assinaturas — sem o valor total nem a lista de parcelas.
 * Vem preenchido com o cadastro, e qualquer texto pode ser
 * alterado clicando nele antes de imprimir (nada é salvo).
 */
export default function ContractDocument({
  contractId,
  data,
}: {
  contractId: string;
  data: ContractDocumentData;
}) {
  // Trocar a key recria o documento com os textos originais.
  const [version, setVersion] = useState(0);

  const accent = { "--accent": data.accentColor } as CSSProperties;

  return (
    <main
      style={accent}
      className="min-h-screen bg-slate-100 p-4 sm:p-8 print:min-h-0 print:bg-white print:p-0"
    >
      <style>{`
        @page { size: A4; margin: 10mm; }
        @media print {
          html, body { background: #fff !important; }
          [contenteditable] { outline: none !important; }
        }
        .doc [contenteditable]:hover { background: rgba(0,0,0,0.03); }
        .doc [contenteditable]:focus { outline: 2px dashed var(--accent); outline-offset: 2px; background: #fff; }
        .doc ul li::marker { color: var(--accent); }
      `}</style>

      <div className="mx-auto mb-4 flex max-w-[210mm] flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between print:hidden">
        <p className="text-sm text-slate-600">
          Clique em qualquer texto para alterar antes de imprimir
          — nada é salvo. A descrição do serviço vem do cadastro do
          produto.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/contratos/${contractId}`}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-600 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar
          </Link>

          <button
            type="button"
            onClick={() => setVersion((current) => current + 1)}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-600 hover:bg-slate-50"
          >
            <RotateCcw className="h-4 w-4" />
            Desfazer alterações
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#15704f] px-4 text-sm font-semibold text-white hover:bg-[#105c41]"
          >
            <Printer className="h-4 w-4" />
            Gerar PDF / Imprimir
          </button>
        </div>
      </div>

      <article
        key={version}
        className="doc mx-auto max-w-[210mm] bg-white px-8 py-8 text-[var(--accent)] shadow-sm print:max-w-none print:p-0 print:shadow-none"
      >
        {/* CABEÇALHO */}
        <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
          <div>
            {data.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={data.logoUrl}
                alt={data.companyName}
                className="max-h-20 max-w-[180px] object-contain"
              />
            ) : (
              <Editable className="text-2xl font-black uppercase leading-tight">
                {data.companyName}
              </Editable>
            )}
          </div>

          <h1 className="text-center text-3xl font-black uppercase leading-none tracking-tight sm:text-4xl">
            Contrato
            <br />
            de serviço
          </h1>

          <div className="flex justify-end">
            <div className="inline-flex items-center gap-2 rounded-xl border-2 border-[var(--accent)] px-3 py-2 text-sm font-semibold">
              <CalendarDays className="h-5 w-5" />
              <Editable>{data.monthLabel}</Editable>
            </div>
          </div>
        </header>

        {/* DADOS DO CLIENTE */}
        <Frame title="Dados do cliente">
          <div className="space-y-1.5">
            <Field label="Razão social">{data.clientName}</Field>
            <Field label="CPF / CNPJ">{data.clientDocument}</Field>
            <div className="grid grid-cols-2 gap-1.5">
              <Field label="Redes sociais">{""}</Field>
              <Field label="Telefone">{data.clientPhone}</Field>
            </div>
          </div>
        </Frame>

        {/* SERVIÇO */}
        <Frame title="Serviço contratado e período">
          <Editable className="whitespace-pre-line px-2 py-2 text-center text-base leading-relaxed text-slate-800">
            {data.service}
          </Editable>

          <Editable className="mt-2 text-center text-xs font-semibold uppercase tracking-wide">
            {data.period}
          </Editable>
        </Frame>

        {/* TERMOS */}
        <Divider title="Termos" />

        <ul
          contentEditable
          suppressContentEditableWarning
          className="list-disc space-y-1 px-10 py-3 text-[13px] leading-snug"
        >
          {data.terms.map((term) => (
            <li key={term}>{term}</li>
          ))}
        </ul>

        <div className="border-t-2 border-[var(--accent)]" />

        {/* OBSERVAÇÕES */}
        <Frame title="Observações">
          <Editable className="px-2 py-1 text-center text-xs font-semibold uppercase leading-relaxed">
            {data.observation}
          </Editable>
        </Frame>

        {/* ASSINATURAS */}
        <section className="mt-16 grid grid-cols-3 gap-6 break-inside-avoid print:mt-20">
          <Signature
            label="Vendedor"
            name={data.sellerName}
          />
          <Signature
            label="Contratada"
            name={data.companyLegalName}
            detail={
              data.companyCnpj
                ? `CNPJ ${data.companyCnpj}`
                : ""
            }
          />
          <Signature
            label="Contratante"
            name={data.clientName}
            detail={data.clientDocument}
          />
        </section>
      </article>
    </main>
  );
}

function Editable({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      contentEditable
      suppressContentEditableWarning
      className={`min-h-[1em] rounded ${className}`}
    >
      {children}
    </div>
  );
}

function Pill({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full bg-[var(--accent)] px-4 py-1 text-sm uppercase text-white">
      {children}
    </span>
  );
}

function Frame({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="relative mt-8 break-inside-avoid rounded-sm border-2 border-[var(--accent)] px-5 pb-4 pt-6">
      <div className="absolute -top-3.5 left-0 right-0 flex justify-center">
        <Pill>{title}</Pill>
      </div>

      {children}
    </section>
  );
}

function Divider({ title }: { title: string }) {
  return (
    <div className="relative mt-8 border-t-2 border-[var(--accent)]">
      <div className="absolute -top-3.5 left-0 right-0 flex justify-center">
        <Pill>{title}</Pill>
      </div>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-baseline gap-1 border border-[var(--accent)] px-3 py-1.5 text-xs font-semibold uppercase">
      <span className="shrink-0">{label}:</span>
      <Editable className="flex-1 text-slate-800">
        {children}
      </Editable>
    </div>
  );
}

function Signature({
  label,
  name,
  detail,
}: {
  label: string;
  name: string;
  detail?: string;
}) {
  return (
    <div className="flex flex-col items-center text-center">
      <div className="w-full border-t border-slate-400" />

      <Editable className="mt-1 min-h-[1.25rem] w-full text-xs font-medium text-slate-700">
        {name}
      </Editable>

      {detail ? (
        <Editable className="w-full text-[10px] text-slate-500">
          {detail}
        </Editable>
      ) : null}

      <div className="mt-2">
        <Pill>{label}</Pill>
      </div>
    </div>
  );
}
