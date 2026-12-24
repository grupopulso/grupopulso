"use client";

import { useCallback, useState } from "react";

/*
 * Valor do contrato: dá para digitar o TOTAL (e o sistema divide
 * nas parcelas) ou o valor da PARCELA (e o sistema multiplica).
 * O último campo digitado é o que manda; o outro é calculado.
 */
type Basis = "total" | "installment";

type Typed = {
  text: string;
  basis: Basis;
};

export function useContractValue(
  initial: {
    value: number;
    installments: number;
    billingFrequency: string;
  } | null,
  installments: number
) {
  const [typed, setTyped] = useState<Typed>(() =>
    initial
      ? initialTyped(initial)
      : { text: "", basis: "total" }
  );

  const amount = parseMoney(typed.text);
  const blank = typed.text.trim() === "";

  /* total do contrato, no formato do campo */
  const value =
    typed.basis === "total" || blank
      ? typed.text
      : formatMoney(amount * installments);

  const installmentAmount =
    typed.basis === "installment" || blank
      ? typed.text
      : formatMoney(amount / Math.max(installments, 1));

  const setTotal = useCallback(
    (text: string) =>
      setTyped({ text, basis: "total" }),
    []
  );

  const setInstallmentAmount = useCallback(
    (text: string) =>
      setTyped({ text, basis: "installment" }),
    []
  );

  return {
    value,
    installmentAmount,
    basis: typed.basis,
    setTotal,
    setInstallmentAmount,
  };
}

/*
 * Contrato mensal é combinado por mês: mudar a quantidade de
 * parcelas mantém a mensalidade. Nos demais (ex.: assinatura
 * anual) o combinado é o total, que se divide.
 */
function initialTyped({
  value,
  installments,
  billingFrequency,
}: {
  value: number;
  installments: number;
  billingFrequency: string;
}): Typed {
  const count = Math.max(installments, 1);
  const cents = Math.round(value * 100);

  return billingFrequency === "monthly" &&
    cents % count === 0
    ? {
        text: formatMoney(value / count),
        basis: "installment",
      }
    : { text: formatMoney(value), basis: "total" };
}

export function ContractValueFields({
  value,
  installmentAmount,
  basis,
  installments,
  courtesy = false,
  onTotalChange,
  onInstallmentChange,
}: {
  value: string;
  installmentAmount: string;
  basis: Basis;
  installments: number;
  courtesy?: boolean;
  onTotalChange: (text: string) => void;
  onInstallmentChange: (text: string) => void;
}) {
  const inputClass =
    "input disabled:bg-slate-50 disabled:text-slate-400";

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-700">
            Valor total
          </span>

          <input
            value={courtesy ? "0,00 (cortesia)" : value}
            onChange={(event) =>
              onTotalChange(event.target.value)
            }
            placeholder="0,00"
            inputMode="decimal"
            required={!courtesy}
            disabled={courtesy}
            className={inputClass}
          />
        </label>

        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-700">
            Valor da parcela
          </span>

          <input
            value={
              courtesy ? "0,00 (cortesia)" : installmentAmount
            }
            onChange={(event) =>
              onInstallmentChange(event.target.value)
            }
            placeholder="0,00"
            inputMode="decimal"
            required={!courtesy}
            disabled={courtesy}
            className={inputClass}
          />
        </label>
      </div>

      {!courtesy && (
        <p className="mt-2 text-sm text-slate-500">
          {basis === "total" && installments === 1
            ? "Mudando a quantidade de parcelas, o total é dividido sozinho."
            : basis === "total"
              ? `O total é dividido em ${installments}x. Os centavos que sobram entram nas primeiras parcelas.`
              : `Total = valor da parcela × ${installments}. Para dividir, digite o valor total.`}
        </p>
      )}
    </div>
  );
}

/*
 * Aviso de quando as parcelas ajustadas na mão não somam o valor
 * do contrato, com a saída de usar a soma como novo total.
 */
export function InstallmentsMismatch({
  total,
  sum,
  onUseSum,
}: {
  total: number;
  sum: number;
  onUseSum: () => void;
}) {
  return (
    <div className="mt-4 flex flex-col gap-3 rounded-xl border border-red-100 bg-red-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm font-medium text-red-700">
        As parcelas somam R$ {formatMoney(sum)}, mas o total do
        contrato é R$ {formatMoney(total)}.
      </p>

      <button
        type="button"
        onClick={onUseSum}
        className="shrink-0 rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-100"
      >
        Mudar o total para R$ {formatMoney(sum)}
      </button>
    </div>
  );
}

/*
 * Aceita "1.900,00", "1900,00", "1.900" e "190.50".
 */
export function parseMoney(value: string) {
  const clean = value.replace(/\s/g, "");

  const normalized =
    clean.includes(",") ||
    /^\d{1,3}(\.\d{3})+$/.test(clean)
      ? clean.replace(/\./g, "").replace(",", ".")
      : clean;

  return Number(normalized) || 0;
}

export function formatMoney(value: number) {
  return (
    Math.round((value + Number.EPSILON) * 100) / 100
  ).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
