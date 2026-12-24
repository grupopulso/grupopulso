/*
 * Assinaturas vindas do sistema antigo não têm produto, só o
 * código. A renovação delas não herda o código, mas mantém o
 * título "Assinatura O Estafeta #001234".
 */
const SUBSCRIPTION_TITLE =
  /^Assinatura O Estafeta #(\d+)/i;

export function isSubscription({
  productType,
  legacyNumber,
  title,
}: {
  productType: string | null | undefined;
  legacyNumber: string | null | undefined;
  title: string;
}) {
  return (
    productType === "subscription" ||
    Boolean(legacyNumber) ||
    SUBSCRIPTION_TITLE.test(title)
  );
}

export function subscriptionNumber(contract: {
  legacy_subscription_number: string | null;
  title: string;
}) {
  return (
    contract.legacy_subscription_number ??
    contract.title.match(SUBSCRIPTION_TITLE)?.[1] ??
    null
  );
}
