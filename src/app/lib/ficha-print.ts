/*
 * Tipo do registro em audit_logs que marca a ficha de renovação
 * da assinatura como impressa (ver assinaturas/actions.ts).
 */
export const FICHA_PRINT_ENTITY = "contract_ficha_print";

/*
 * Vendedor que recebeu a ficha para fazer a renovação. Mesmo
 * esquema: o último registro do contrato é o que vale.
 */
export const FICHA_SELLER_ENTITY = "contract_ficha_seller";

export type FichaSeller = {
  id: string;
  name: string;
};

export type FichaAssignment = {
  sellerId: string;
  sellerName: string;
  assignedAt: string;
};

/*
 * Renovação já feita, lida das observações do contrato antigo
 * ("Renovado em 2026-12-22 pelo contrato <id>").
 */
export function getRenewalInfo(
  notes: string | null | undefined
) {
  // A última vale: a renovação pode ter sido apagada e refeita.
  const match = [
    ...(notes ?? "").matchAll(
      /Renovado em (\d{4}-\d{2}-\d{2}) pelo contrato ([0-9a-f-]{36})/gi
    ),
  ].at(-1);

  return match
    ? { renewedOn: match[1], newContractId: match[2] }
    : null;
}

export function formatFichaDate(value: string) {
  // Data pura (sem hora) não pode mudar de dia pelo fuso.
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);

  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: dateOnly ? "UTC" : "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  }).format(new Date(value));
}
