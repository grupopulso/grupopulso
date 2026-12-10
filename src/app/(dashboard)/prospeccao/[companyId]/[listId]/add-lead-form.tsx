"use client";

import {
  FormEvent,
  useMemo,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import { createProspectingLead } from "./actions";
import {
  isSameLead,
  kindLabel,
  KIND_OPTIONS,
  normalizeLeadName,
  STATUS_OPTIONS,
  statusLabel,
} from "./status";

export type ExistingLead = {
  id: string;
  name: string;
  sellerName: string;
  status: string;
  kind: string | null;
};

type Seller = {
  id: string;
  name: string | null;
};

function parseMoney(value: string) {
  if (!value.trim()) return null;

  const parsed = Number(
    value
      .replace(/\./g, "")
      .replace(",", ".")
  );

  return Number.isFinite(parsed)
    ? parsed
    : null;
}

export default function AddLeadForm({
  companyId,
  listId,
  sellers,
  existing = [],
  showKind = false,
}: {
  companyId: string;
  listId: string;
  sellers: Seller[];
  existing?: ExistingLead[];
  showKind?: boolean;
}) {
  const router = useRouter();

  const [kind, setKind] = useState("");

  const [clientName, setClientName] =
    useState("");

  const [sellerUserId, setSellerUserId] =
    useState("");

  const [value, setValue] = useState("");
  const [size, setSize] = useState("");

  const [status, setStatus] = useState(
    "none"
  );

  const [billingNote, setBillingNote] =
    useState("");

  const [error, setError] = useState("");

  const [isPending, startTransition] =
    useTransition();

  /*
   * Enquanto digita o nome, mostra quem já está no caderno com
   * nome parecido; nome igual bloqueia o botão (o servidor
   * também bloqueia).
   */
  const typed = normalizeLeadName(clientName);

  const matches = useMemo(() => {
    if (typed.length < 3) {
      return [];
    }

    return existing
      .filter((lead) =>
        normalizeLeadName(lead.name).includes(typed)
      )
      .slice(0, 8);
  }, [existing, typed]);

  const duplicate = useMemo(
    () =>
      typed
        ? existing.find((lead) =>
            isSameLead(
              { name: lead.name, kind: lead.kind },
              {
                name: clientName,
                kind: showKind ? kind || null : null,
              }
            )
          ) ?? null
        : null,
    [existing, typed, clientName, kind, showKind]
  );

  function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    setError("");

    if (duplicate) {
      setError(
        `"${duplicate.name}" já está neste caderno (${duplicate.sellerName} · ${statusLabel(
          duplicate.status
        )}).`
      );
      return;
    }

    startTransition(async () => {
      const result =
        await createProspectingLead({
          companyId,
          listId,
          clientName,
          sellerUserId:
            sellerUserId || null,
          value: parseMoney(value),
          size,
          status,
          billingNote,
          kind: showKind
            ? kind || null
            : undefined,
        });

      if (!result.success) {
        setError(result.error);
        return;
      }

      setClientName("");
      setSellerUserId("");
      setValue("");
      setSize("");
      setStatus("none");
      setBillingNote("");
      setKind("");

      router.refresh();
    });
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white p-4"
    >
      <div
        className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${
          showKind
            ? "lg:grid-cols-7"
            : "lg:grid-cols-6"
        }`}
      >
        <input
          required
          value={clientName}
          onChange={(event) =>
            setClientName(
              event.target.value
            )
          }
          placeholder="Nome do cliente"
          autoComplete="off"
          className={`input h-10 lg:col-span-2 ${
            duplicate ? "!border-red-400" : ""
          }`}
        />

        {showKind && (
          <select
            value={kind}
            onChange={(event) =>
              setKind(event.target.value)
            }
            className="input h-10"
          >
            <option value="">
              Telão ou TV...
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
          value={sellerUserId}
          onChange={(event) =>
            setSellerUserId(
              event.target.value
            )
          }
          className="input h-10"
        >
          <option value="">
            Vendedor...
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

        <input
          value={value}
          onChange={(event) =>
            setValue(
              event.target.value
            )
          }
          placeholder="Valor"
          className="input h-10"
        />

        <input
          value={size}
          onChange={(event) =>
            setSize(
              event.target.value
            )
          }
          placeholder="Tamanho"
          className="input h-10"
        />

        <select
          value={status}
          onChange={(event) =>
            setStatus(
              event.target.value
            )
          }
          className="input h-10"
        >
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
      </div>

      {matches.length > 0 && (
        <div
          className={`mt-2 rounded-xl border px-3 py-2 text-xs ${
            duplicate
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-amber-200 bg-amber-50 text-amber-800"
          }`}
        >
          <p className="font-semibold">
            {duplicate
              ? "Esse cliente já está neste caderno — não dá para cadastrar de novo:"
              : "Já tem cliente parecido neste caderno — confira antes de cadastrar:"}
          </p>

          <ul className="mt-1 space-y-0.5">
            {matches.map((lead) => (
              <li key={lead.id}>
                <strong>{lead.name}</strong>
                {lead.kind ? ` (${kindLabel(lead.kind)})` : ""} —{" "}
                {lead.sellerName} · {statusLabel(lead.status)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-start gap-3">
        <textarea
          value={billingNote}
          onChange={(event) =>
            setBillingNote(
              event.target.value
            )
          }
          rows={2}
          placeholder="Observações (opcional): quando foi feita a cobrança, quando entrou, contato..."
          className="input min-w-[240px] flex-1"
        />

        <button
          type="submit"
          disabled={isPending || Boolean(duplicate)}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#15704f] px-4 text-sm font-semibold text-white disabled:opacity-60"
        >
          <Plus className="h-4 w-4" />
          {isPending
            ? "Adicionando..."
            : "Adicionar cliente"}
        </button>

        {error && (
          <span className="text-xs text-red-600">
            {error}
          </span>
        )}
      </div>
    </form>
  );
}
