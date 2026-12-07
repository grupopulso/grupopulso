"use client";

import { useOptimistic, useTransition } from "react";

import { setFichaPrinted } from "./actions";

/*
 * Quadradinho "Impressa" da ficha de renovação, com a data da
 * última impressão.
 */
export default function PrintedToggle({
  contractId,
  printedAt,
}: {
  contractId: string;
  printedAt: string | null;
}) {
  const [isPending, startTransition] = useTransition();

  const [optimistic, setOptimistic] = useOptimistic(
    printedAt,
    (_current, next: string | null) => next
  );

  const printed = Boolean(optimistic);

  return (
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

          startTransition(async () => {
            setOptimistic(
              next ? new Date().toISOString() : null
            );

            await setFichaPrinted(contractId, next);
          });
        }}
        className="h-3.5 w-3.5 accent-sky-700"
      />

      {printed && optimistic
        ? `Impressa ${formatShortDate(optimistic)}`
        : "Impressa"}
    </label>
  );
}

function formatShortDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  }).format(new Date(value));
}
