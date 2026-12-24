"use client";

import {
  useState,
} from "react";

import {
  useRouter,
} from "next/navigation";

import {
  Ban,
  X,
} from "lucide-react";

import {
  cancelContract,
} from "./actions";

type Props = {
  contractId: string;
  contractTitle: string;

  /* lista de assinaturas: botão pequeno e nome do assinante */
  subscriberName?: string;
  compact?: boolean;
};

export default function CancelContractButton({
  contractId,
  contractTitle,
  subscriberName,
  compact = false,
}: Props) {
  const noun = compact
    ? "assinatura"
    : "contrato";


  const router =
    useRouter();

  const [
    open,
    setOpen,
  ] =
    useState(false);

  const [
    loading,
    setLoading,
  ] =
    useState(false);

  const [
    error,
    setError,
  ] =
    useState("");

  async function handleCancel() {
    if (loading) {
      return;
    }

    setLoading(true);
    setError("");

    const result =
      await cancelContract(
        contractId
      );

    if (
      !result.success
    ) {
      setError(
        result.error ??
          "Não foi possível cancelar o contrato."
      );

      setLoading(false);

      return;
    }

    setLoading(false);
    setOpen(false);

    router.refresh();
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() =>
          setOpen(true)
        }
        className={
          compact
            ? "inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-200 bg-white px-3 text-xs font-semibold text-amber-700 transition hover:bg-amber-50"
            : "inline-flex h-11 items-center gap-2 rounded-xl border border-amber-200 bg-white px-4 text-sm font-semibold text-amber-700 transition hover:bg-amber-50"
        }
      >
        <Ban
          className={
            compact
              ? "h-3.5 w-3.5"
              : "h-4 w-4"
          }
        />

        {compact
          ? "Cancelar"
          : "Cancelar contrato"}
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Tem certeza que deseja cancelar?
            </h2>

            <p className="mt-2 text-sm leading-6 text-slate-500">
              Você está prestes a cancelar
              <strong className="font-semibold text-slate-700">
                {" "}
                {contractTitle}
              </strong>
              {subscriberName
                ? `, de ${subscriberName}`
                : ""}
              .
            </p>
          </div>

          <button
            type="button"
            disabled={
              loading
            }
            onClick={() =>
              setOpen(false)
            }
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-amber-100 bg-amber-50 p-4 text-sm text-amber-700">
          O histórico é preservado — parcelas e comissões já pagas não são alteradas. As parcelas em aberto e a comissão que ainda não foi paga serão canceladas. Se o cliente voltar, dá para reativar depois.
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-600">
            {error}
          </div>
        )}

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            disabled={
              loading
            }
            onClick={() =>
              setOpen(false)
            }
            className="h-11 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
          >
            Não, voltar
          </button>

          <button
            type="button"
            disabled={
              loading
            }
            onClick={
              handleCancel
            }
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-amber-600 px-4 text-sm font-semibold text-white transition hover:bg-amber-700 disabled:opacity-60"
          >
            <Ban className="h-4 w-4" />

            {loading
              ? "Cancelando..."
              : `Sim, cancelar ${noun}`}
          </button>
        </div>
      </div>
    </div>
  );
}
