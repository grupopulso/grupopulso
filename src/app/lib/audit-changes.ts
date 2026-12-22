import { createAdminClient } from "@/app/lib/supabase/admin";

/*
 * Registro na auditoria com o "antes → depois" já em texto
 * (new_data.changes), pra tela mostrar sem depender de cadastros
 * que podem mudar ou ser excluídos depois.
 *
 * Usa o admin client: só chamar depois de conferir a permissão.
 * Nada aqui pode derrubar a operação principal — erro só vai pro
 * log do servidor.
 */

// Rótulo do campo → valor já formatado ("" = vazio).
export type AuditFields = Record<string, string>;

const MAX_VALUE_LENGTH = 200;

function shorten(value: string) {
  const clean = value.trim().replace(/\s+/g, " ");

  return clean.length > MAX_VALUE_LENGTH
    ? `${clean.slice(0, MAX_VALUE_LENGTH)}…`
    : clean;
}

export function listFields(fields: AuditFields) {
  return Object.entries(fields)
    .filter(([, value]) => value)
    .map(([label, value]) => `${label}: ${shorten(value)}`);
}

export function diffFields(
  before: AuditFields,
  after: AuditFields
) {
  return Object.keys(after)
    .filter((label) => (before[label] ?? "") !== after[label])
    .map(
      (label) =>
        `${label}: ${shorten(before[label] ?? "") || "vazio"} → ${
          shorten(after[label]) || "vazio"
        }`
    );
}

export async function recordAudit(input: {
  userId: string;
  module: "contracts" | "prospecting";
  action: "create" | "update" | "delete";
  entityType: "contract" | "prospecting_lead" | "prospecting_list";
  entityId: string;
  description: string;
  changes?: string[];
}) {
  try {
    const { error } = await createAdminClient()
      .from("audit_logs")
      .insert({
        user_id: input.userId,
        module: input.module,
        action: input.action,
        entity_type: input.entityType,
        entity_id: input.entityId,
        description: input.description,
        new_data: input.changes
          ? { changes: input.changes }
          : null,
      });

    if (error) {
      console.error("Erro ao registrar auditoria:", error);
    }
  } catch (error) {
    console.error("Erro ao registrar auditoria:", error);
  }
}

export function formatAuditMoney(
  value: number | string | null | undefined
) {
  return value === null || value === undefined || value === ""
    ? ""
    : new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: "BRL",
      }).format(Number(value));
}

function formatDate(value: string | null | undefined) {
  return value
    ? value.slice(0, 10).split("-").reverse().join("/")
    : "";
}

function nameOf(value: unknown) {
  const row = Array.isArray(value) ? value[0] : value;

  return (row as { name?: string | null } | null)?.name ?? "";
}

export async function loadUserName(
  userId: string | null | undefined
) {
  if (!userId) return "";

  const { data } = await createAdminClient()
    .from("user_profiles")
    .select("name")
    .eq("id", userId)
    .maybeSingle();

  return data?.name ?? "Usuário removido";
}

const FREQUENCY_LABELS: Record<string, string> = {
  one_time: "Única",
  monthly: "Mensal",
  quarterly: "Trimestral",
  semiannual: "Semestral",
  annual: "Anual",
  custom: "Personalizada",
};

export type ContractSnapshot = {
  // Contrato "Assinatura #1955" de João da Silva
  label: string;
  fields: AuditFields;
  // Datas e valores das parcelas, só pra saber se mudaram.
  schedule: string;
};

/*
 * Retrato do contrato pra auditoria. null = não existe (ou não
 * deu pra ler; o motivo vai pro log do servidor).
 */
export async function snapshotContract(
  contractId: string
): Promise<ContractSnapshot | null> {
  if (!contractId) return null;

  try {
    const { data, error } = await createAdminClient()
      .from("contracts")
      .select(`
        title,
        responsible_user_id,
        start_date,
        end_date,
        value,
        billing_frequency,
        auto_renew,
        invoice_mode,
        installments,
        first_due_date,
        notes,
        client:clients (name),
        company:companies (name),
        product:products (name),
        payment_method:payment_methods (name),
        contract_tvs (tv:pottencializa_tvs (name)),
        contract_installments (installment_number, due_date, amount)
      `)
      .eq("id", contractId)
      .maybeSingle();

    if (error) {
      console.error("Erro ao ler contrato pra auditoria:", error);
      return null;
    }

    if (!data) return null;

    const client = nameOf(data.client);

    const schedule = (data.contract_installments ?? [])
      .slice()
      .sort(
        (a, b) =>
          Number(a.installment_number) -
          Number(b.installment_number)
      )
      .map((row) => `${row.due_date}=${Number(row.amount)}`)
      .join(";");

    return {
      label: `Contrato "${data.title}"${
        client ? ` de ${client}` : ""
      }`,
      schedule,
      fields: {
        Cliente: client,
        Título: data.title ?? "",
        Empresa: nameOf(data.company),
        Produto: nameOf(data.product),
        Responsável: await loadUserName(
          data.responsible_user_id
        ),
        Início: formatDate(data.start_date),
        Fim: formatDate(data.end_date),
        Valor: formatAuditMoney(data.value),
        Cobrança:
          FREQUENCY_LABELS[data.billing_frequency ?? ""] ??
          data.billing_frequency ??
          "",
        Pagamento: nameOf(data.payment_method),
        Parcelas: String(data.installments ?? ""),
        "1º vencimento": formatDate(data.first_due_date),
        "Nota fiscal":
          data.invoice_mode === "per_installment"
            ? "Por parcela"
            : "Única",
        "Renovação automática": data.auto_renew ? "sim" : "não",
        TVs: (data.contract_tvs ?? [])
          .map((row) => nameOf(row.tv))
          .filter(Boolean)
          .sort()
          .join(", "),
        Observações: data.notes ?? "",
      },
    };
  } catch (error) {
    console.error("Erro ao ler contrato pra auditoria:", error);
    return null;
  }
}

export function diffContracts(
  before: ContractSnapshot,
  after: ContractSnapshot
) {
  const changes = diffFields(before.fields, after.fields);

  /*
   * Mudou só data/valor de parcela (sem mexer no total, na
   * quantidade ou no 1º vencimento): os campos acima não mostram.
   */
  const alreadyExplained = [
    "Valor",
    "Parcelas",
    "1º vencimento",
  ].some(
    (label) => before.fields[label] !== after.fields[label]
  );

  if (before.schedule !== after.schedule && !alreadyExplained) {
    changes.push("Datas ou valores das parcelas alterados");
  }

  return changes;
}
