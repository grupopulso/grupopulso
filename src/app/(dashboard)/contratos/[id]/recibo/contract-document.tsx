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

import type {
  ContractTemplateKey,
  TermsBlock,
} from "./contract-templates";

export type ContractDocumentData = {
  template: ContractTemplateKey;
  accent: string;
  band: string;
  titleGradient: string | null;
  serviceMode: "text" | "table" | "none";
  investmentTitle: string | null;
  companyName: string;
  companyLegalName: string;
  companyCnpj: string;
  logoUrl: string | null;
  monthLabel: string;
  clientName: string;
  clientDocument: string;
  clientPhone: string;
  service: string;
  serviceRows: { service: string; date: string }[];
  period: string;
  startShort: string;
  endShort: string;
  investment: string;
  investmentSuffix: string;
  paymentMethod: string;
  planLine: string;
  terms: TermsBlock[];
  observation: string;
  sellerName: string;
};

/*
 * Contrato de serviço para imprimir/gerar PDF, no modelo de cada
 * empresa (ver contract-templates.ts): dados do cliente, serviço,
 * período/investimento, termos, observações e assinaturas — sem
 * o valor total nem a lista de parcelas. Vem preenchido com o
 * cadastro, e qualquer texto pode ser alterado clicando nele
 * antes de imprimir (nada é salvo).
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

  const vars = {
    "--accent": data.accent,
    "--band": data.band,
  } as CSSProperties;

  return (
    <main
      style={vars}
      className="min-h-screen bg-slate-100 p-4 sm:p-8 print:min-h-0 print:bg-white print:p-0"
    >
      <style>{`
        @page { size: A4; margin: 10mm; }
        @media print {
          html, body { background: #fff !important; }
          [contenteditable] { outline: none !important; }
          .doc * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
        .doc [contenteditable]:hover { background: rgba(0,0,0,0.03); }
        .doc [contenteditable]:focus { outline: 2px dashed var(--accent); outline-offset: 2px; }
        .doc ul li::marker { color: var(--accent); }
        .band-bg { background: var(--band); }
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
                className="max-h-20 max-w-[170px] object-contain"
              />
            ) : (
              <Editable className="text-2xl font-black uppercase leading-tight">
                {data.companyName}
              </Editable>
            )}
          </div>

          <h1
            className={`text-center text-3xl font-black uppercase leading-none tracking-tight sm:text-4xl ${
              data.titleGradient
                ? "bg-clip-text text-transparent"
                : ""
            }`}
            style={
              data.titleGradient
                ? { backgroundImage: data.titleGradient }
                : undefined
            }
          >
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
        {data.serviceMode === "text" && (
          <Frame title="Serviço contratado e período">
            <Editable className="whitespace-pre-line px-2 py-2 text-center text-base leading-relaxed text-slate-800">
              {data.service}
            </Editable>

            <Editable className="mt-2 text-center text-xs font-semibold uppercase tracking-wide">
              {data.period}
            </Editable>
          </Frame>
        )}

        {data.serviceMode === "table" && (
          <Frame title="Serviço contratado">
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              <p className="text-center text-xs font-bold uppercase">
                Serviços
              </p>
              <p className="text-center text-xs font-bold uppercase">
                Datas inserção
              </p>

              {data.serviceRows.map((row, index) => (
                <ServiceRow
                  key={index}
                  service={row.service}
                  date={row.date}
                />
              ))}
            </div>
          </Frame>
        )}

        {/* PERÍODO / PLANO E INVESTIMENTO */}
        {data.investmentTitle && (
          <section className="relative mt-8 break-inside-avoid">
            <div className="absolute -top-3.5 left-0 right-0 z-10 flex justify-center">
              <Pill>{data.investmentTitle}</Pill>
            </div>

            <div className="band-bg rounded-sm px-5 pb-4 pt-6 text-white">
              {data.planLine && (
                <Editable className="mb-3 text-center text-sm font-semibold uppercase tracking-wide">
                  {data.planLine}
                </Editable>
              )}

              <div className="grid grid-cols-3 gap-3">
                <BandBox label="Início">
                  <Editable className="text-3xl font-semibold leading-none">
                    {data.startShort}
                  </Editable>
                </BandBox>

                <BandBox label="Fim">
                  <Editable className="text-3xl font-semibold leading-none">
                    {data.endShort}
                  </Editable>
                </BandBox>

                <BandBox label="Investimento">
                  <div className="flex items-baseline justify-center gap-1">
                    <span className="text-sm">R$</span>
                    <Editable className="text-3xl font-semibold leading-none">
                      {data.investment}
                    </Editable>
                    {data.investmentSuffix && (
                      <span className="text-sm">
                        {data.investmentSuffix}
                      </span>
                    )}
                  </div>
                </BandBox>
              </div>

              <div className="mt-3 flex items-baseline gap-1 border border-dashed border-white/80 px-3 py-1.5 text-xs font-semibold uppercase">
                <span className="shrink-0">Forma de pagamento:</span>
                <Editable className="flex-1">
                  {data.paymentMethod}
                </Editable>
              </div>
            </div>
          </section>
        )}

        {/* TERMOS */}
        <Divider title="Termos" />

        <div
          contentEditable
          suppressContentEditableWarning
          className="space-y-1 px-6 py-3 text-[13px] leading-snug"
        >
          {data.terms.map((block, index) => (
            <div key={index}>
              {block.title && (
                <p className="font-bold">{block.title}</p>
              )}

              <ul className="list-disc space-y-1 pl-5">
                {block.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="border-t-2 border-[var(--accent)]" />

        {/* OBSERVAÇÕES */}
        <Frame title="Observações">
          <Editable className="min-h-[3.5rem] px-2 py-1 text-center text-xs font-semibold uppercase leading-relaxed">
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
    <span className="band-bg rounded-full px-4 py-1 text-sm uppercase text-white">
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

function ServiceRow({
  service,
  date,
}: {
  service: string;
  date: string;
}) {
  return (
    <>
      <Editable className="border border-[var(--accent)] px-3 py-1.5 text-center text-sm text-slate-800">
        {service}
      </Editable>
      <Editable className="border border-[var(--accent)] px-3 py-1.5 text-center text-sm text-slate-800">
        {date}
      </Editable>
    </>
  );
}

function BandBox({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 border border-dashed border-white/80 px-2 py-3 text-center">
      {children}
      <span className="text-base">{label}</span>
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

      {/* Altura fixa: as etiquetas ficam alinhadas. */}
      <div className="flex min-h-[3.25rem] w-full flex-col">
        <Editable className="mt-1 min-h-[1.25rem] w-full text-xs font-medium text-slate-700">
          {name}
        </Editable>

        {detail ? (
          <Editable className="w-full text-[10px] text-slate-500">
            {detail}
          </Editable>
        ) : null}
      </div>

      <div className="mt-2">
        <Pill>{label}</Pill>
      </div>
    </div>
  );
}
