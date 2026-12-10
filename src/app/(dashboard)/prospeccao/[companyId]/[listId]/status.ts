export const STATUS_OPTIONS = [
  { value: "none", label: "Sem contato" },
  { value: "contacted", label: "Contato feito" },
  { value: "closed", label: "Fechou o anúncio" },
  { value: "declined", label: "Não quer anunciar" },
] as const;

export const STATUS_ROW_CLASSES: Record<
  string,
  string
> = {
  none: "bg-white",
  contacted: "bg-amber-100",
  closed: "bg-emerald-100",
  declined: "bg-red-100",
};

export const STATUS_BADGE_CLASSES: Record<
  string,
  string
> = {
  none: "bg-slate-100 text-slate-500",
  contacted: "bg-amber-200 text-amber-800",
  closed: "bg-emerald-200 text-emerald-800",
  declined: "bg-red-200 text-red-800",
};

/*
 * Tipo do ponto (só na prospecção da Pottencializa, que tem telões
 * e TVs numa lista única). Valor vazio = não informado.
 */
export const KIND_OPTIONS = [
  { value: "telao", label: "Telão" },
  { value: "tv", label: "TV" },
] as const;

export const KIND_BADGE_CLASSES: Record<
  string,
  string
> = {
  telao: "bg-indigo-100 text-indigo-700",
  tv: "bg-sky-100 text-sky-700",
};

export function kindLabel(
  kind: string | null
) {
  return (
    KIND_OPTIONS.find(
      (option) => option.value === kind
    )?.label ?? "—"
  );
}

export function statusLabel(status: string) {
  return (
    STATUS_OPTIONS.find(
      (option) => option.value === status
    )?.label ?? status
  );
}

/*
 * Nome "comparável" do cliente, pra achar repetido no caderno:
 * sem acento, maiúscula/minúscula, pontuação, espaços e sufixos
 * de empresa ("Padaria Sabor & Cia Ltda" = "padaria sabor e cia").
 */
const COMPANY_SUFFIXES = new Set([
  "ltda",
  "me",
  "epp",
  "eireli",
  "sa",
  "mei",
  "cia",
]);

export function normalizeLeadName(name: string) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " e ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((word) => word && !COMPANY_SUFFIXES.has(word))
    .join("");
}

/*
 * Mesmo cliente no mesmo caderno. Em caderno com Telão/TV, o
 * mesmo cliente pode aparecer uma vez para cada tipo.
 */
export function isSameLead(
  a: { name: string; kind?: string | null },
  b: { name: string; kind?: string | null }
) {
  const nameA = normalizeLeadName(a.name);

  if (!nameA || nameA !== normalizeLeadName(b.name)) {
    return false;
  }

  return !a.kind || !b.kind || a.kind === b.kind;
}
