"use client";

import {
  useOptimistic,
  useState,
  useTransition,
} from "react";

import { setFichaSeller } from "./actions";

export type FichaSeller = {
  id: string;
  name: string;
};

type Assignment = {
  sellerId: string;
  assignedAt: string;
};

/*
 * Vendedor que recebeu a ficha para fazer a renovação. É só o
 * controle de entrega: não muda o responsável do contrato nem a
 * comissão.
 */
export default function FichaSellerSelect({
  contractId,
  sellers,
  assignment,
}: {
  contractId: string;
  sellers: FichaSeller[];
  assignment: Assignment | null;
}) {
  const [isPending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  const [current, setCurrent] = useOptimistic(
    assignment,
    (_current, next: Assignment | null) => next
  );

  return (
    <span className="inline-flex flex-col">
      <select
        value={current?.sellerId ?? ""}
        disabled={isPending}
        aria-label="Vendedor que recebeu a ficha de renovação"
        title="Para qual vendedor a ficha de renovação foi entregue (não muda o responsável do contrato)"
        onChange={(event) => {
          const sellerId = event.target.value;

          setFailed(false);

          startTransition(async () => {
            setCurrent(
              sellerId
                ? {
                    sellerId,
                    assignedAt: new Date().toISOString(),
                  }
                : null
            );

            const result = await setFichaSeller(
              contractId,
              sellerId || null
            ).catch(() => ({ success: false }));

            if (!result.success) {
              setFailed(true);
            }
          });
        }}
        className={`h-8 max-w-[11rem] rounded-lg border px-2 text-xs font-semibold outline-none transition focus:border-[#15704f] ${
          current
            ? "border-amber-200 bg-amber-50 text-amber-800"
            : "border-slate-200 bg-white text-slate-500"
        } ${isPending ? "opacity-60" : ""}`}
      >
        <option value="">Entregue para...</option>

        {sellers.map((seller) => (
          <option key={seller.id} value={seller.id}>
            {seller.name}
          </option>
        ))}
      </select>

      {failed ? (
        <span className="mt-0.5 text-[11px] text-red-600">
          Não salvou, tente de novo.
        </span>
      ) : (
        current && (
          <span className="mt-0.5 text-[11px] text-slate-500">
            Entregue em {formatShortDate(current.assignedAt)}
          </span>
        )
      )}
    </span>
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
