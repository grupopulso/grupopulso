"use client";

import { useEffect, useRef, useState } from "react";

import type { FichaSeller } from "@/app/lib/ficha-print";

/*
 * Janelinha que obriga a escolher o vendedor responsável pela
 * renovação antes de abrir/imprimir a ficha. `onConfirm` devolve
 * a mensagem de erro, ou null quando deu certo.
 */
export default function SellerDialog({
  sellers,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  sellers: FichaSeller[];
  confirmLabel: string;
  onConfirm: (seller: FichaSeller) => Promise<string | null>;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [selectedId, setSelectedId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;

    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }, []);

  const selected = sellers.find(
    (seller) => seller.id === selectedId
  );

  async function confirm() {
    if (!selected || saving) {
      return;
    }

    setSaving(true);
    setError(null);

    const message = await onConfirm(selected).catch(
      () => "Não salvou, tente de novo."
    );

    if (message) {
      setError(message);
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onCancel={(event) => {
        if (saving) {
          event.preventDefault();
        }
      }}
      aria-labelledby="seller-dialog-title"
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-6 text-left shadow-xl backdrop:bg-slate-900/50 print:hidden"
    >
      <h2
        id="seller-dialog-title"
        className="text-lg font-semibold text-slate-900"
      >
        Quem vai fazer esta renovação?
      </h2>

      <p className="mt-1 text-sm text-slate-500">
        Quando a renovação for registrada, ela e a comissão vão
        para o vendedor marcado aqui.
      </p>

      <div className="mt-4 max-h-[50vh] space-y-2 overflow-y-auto">
        {sellers.map((seller) => (
          <label
            key={seller.id}
            className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-2.5 text-sm font-medium transition ${
              seller.id === selectedId
                ? "border-[#15704f] bg-[#15704f]/5 text-slate-900"
                : "border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <input
              type="radio"
              name="ficha-seller"
              value={seller.id}
              checked={seller.id === selectedId}
              disabled={saving}
              onChange={() => setSelectedId(seller.id)}
              className="h-4 w-4 accent-[#15704f]"
            />

            {seller.name}
          </label>
        ))}

        {!sellers.length && (
          <p className="text-sm text-amber-700">
            Nenhum vendedor com comissão configurada no O
            Estafeta.
          </p>
        )}
      </div>

      {error && (
        <p className="mt-3 text-sm text-red-600">{error}</p>
      )}

      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
        >
          Cancelar
        </button>

        <button
          type="button"
          onClick={confirm}
          disabled={!selected || saving}
          className="h-10 rounded-xl bg-[#15704f] px-4 text-sm font-semibold text-white transition hover:bg-[#105c41] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? "Salvando..." : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
