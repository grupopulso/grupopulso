"use client";

import {
  useOptimistic,
  useState,
  useTransition,
} from "react";

import { useRouter } from "next/navigation";

import {
  type FichaAssignment,
  type FichaSeller,
  formatFichaDate,
} from "@/app/lib/ficha-print";

import { setFichaPrinted, setFichaSeller } from "./actions";
import SellerDialog from "./seller-dialog";

/*
 * Ficha de renovação na lista: abrir ("Recibo"), marcar como
 * impressa e com qual vendedor está. Sem vendedor marcado, abrir
 * ou marcar como impressa pede primeiro quem vai renovar.
 */
export default function FichaActions({
  contractId,
  sellers,
  assignment,
  printedAt,
}: {
  contractId: string;
  sellers: FichaSeller[];
  assignment: FichaAssignment | null;
  printedAt: string | null;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [asking, setAsking] = useState<
    "open" | "print" | null
  >(null);

  const [current, setCurrent] = useOptimistic(
    { assignment, printedAt },
    (
      state,
      change: Partial<{
        assignment: FichaAssignment | null;
        printedAt: string | null;
      }>
    ) => ({ ...state, ...change })
  );

  const fichaHref = `/contratos/${contractId}/recibo-assinatura`;
  const printed = Boolean(current.printedAt);

  // Quem saiu só aparece onde já estava marcado.
  const options =
    current.assignment &&
    !sellers.some(
      (seller) => seller.id === current.assignment?.sellerId
    )
      ? [
          ...sellers,
          {
            id: current.assignment.sellerId,
            name: current.assignment.sellerName,
          },
        ]
      : sellers;

  function changePrinted(next: boolean) {
    setError(null);

    startTransition(async () => {
      setCurrent({
        printedAt: next ? new Date().toISOString() : null,
      });

      const result = await setFichaPrinted(
        contractId,
        next
      ).catch(() => null);

      if (!result?.success) {
        setError(result?.error ?? "Não salvou, tente de novo.");
      }
    });
  }

  function changeSeller(sellerId: string) {
    const seller = options.find(
      (option) => option.id === sellerId
    );

    setError(null);

    startTransition(async () => {
      setCurrent({
        assignment: seller
          ? {
              sellerId: seller.id,
              sellerName: seller.name,
              assignedAt: new Date().toISOString(),
            }
          : null,
      });

      const result = await setFichaSeller(
        contractId,
        seller?.id ?? null
      ).catch(() => null);

      if (!result?.success) {
        setError(result?.error ?? "Não salvou, tente de novo.");
      }
    });
  }

  async function confirmSeller(seller: FichaSeller) {
    /*
     * A aba precisa nascer dentro do clique, senão o navegador
     * bloqueia como pop-up; o endereço entra depois de salvar.
     */
    const tab =
      asking === "open" ? window.open("", "_blank") : null;

    const saved = await setFichaSeller(
      contractId,
      seller.id
    ).catch(() => null);

    if (!saved?.success) {
      tab?.close();

      return saved?.error ?? "Não salvou, tente de novo.";
    }

    if (asking === "print") {
      const marked = await setFichaPrinted(
        contractId,
        true
      ).catch(() => null);

      if (!marked?.success) {
        return marked?.error ?? "Não salvou, tente de novo.";
      }
    } else if (tab) {
      tab.location.href = fichaHref;
    } else {
      router.push(fichaHref);
    }

    setError(null);
    setAsking(null);

    return null;
  }

  return (
    <>
      <a
        href={fichaHref}
        target="_blank"
        rel="noreferrer"
        onClick={(event) => {
          if (!current.assignment) {
            event.preventDefault();
            setAsking("open");
          }
        }}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
      >
        Recibo
      </a>

      <label
        className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition ${
          printed
            ? "border-sky-200 bg-sky-50 text-sky-800"
            : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
        } ${isPending ? "opacity-60" : ""}`}
        title="Marca que a ficha de renovação já foi impressa (marca sozinho ao imprimir)"
      >
        <input
          type="checkbox"
          checked={printed}
          disabled={isPending}
          onChange={(event) => {
            const next = event.target.checked;

            if (next && !current.assignment) {
              setAsking("print");
              return;
            }

            changePrinted(next);
          }}
          className="h-3.5 w-3.5 accent-sky-700"
        />

        {current.printedAt
          ? `Impressa ${formatFichaDate(current.printedAt)}`
          : "Impressa"}
      </label>

      <span className="inline-flex flex-col">
        <select
          value={current.assignment?.sellerId ?? ""}
          disabled={isPending}
          aria-label="Vendedor responsável pela renovação"
          title="Vendedor que está com a ficha: a renovação e a comissão vão para ele"
          onChange={(event) => changeSeller(event.target.value)}
          className={`h-8 max-w-[11rem] rounded-lg border px-2 text-xs font-semibold outline-none transition focus:border-[#15704f] ${
            current.assignment
              ? "border-amber-200 bg-amber-50 text-amber-800"
              : "border-slate-200 bg-white text-slate-500"
          } ${isPending ? "opacity-60" : ""}`}
        >
          {/* Impressa não pode ficar sem vendedor. */}
          <option
            value=""
            disabled={printed && Boolean(current.assignment)}
          >
            Entregue para...
          </option>

          {options.map((seller) => (
            <option key={seller.id} value={seller.id}>
              {seller.name}
            </option>
          ))}
        </select>

        {error ? (
          <span className="mt-0.5 max-w-[11rem] text-[11px] text-red-600">
            {error}
          </span>
        ) : (
          current.assignment && (
            <span className="mt-0.5 text-[11px] text-slate-500">
              Entregue em{" "}
              {formatFichaDate(current.assignment.assignedAt)}
            </span>
          )
        )}
      </span>

      {asking && (
        <SellerDialog
          sellers={sellers}
          confirmLabel={
            asking === "open"
              ? "Abrir ficha"
              : "Marcar como impressa"
          }
          onConfirm={confirmSeller}
          onClose={() => setAsking(null)}
        />
      )}
    </>
  );
}
