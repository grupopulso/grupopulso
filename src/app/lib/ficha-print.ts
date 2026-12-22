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
