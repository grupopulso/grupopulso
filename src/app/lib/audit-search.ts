import { createAdminClient } from "@/app/lib/supabase/admin";
import {
  FICHA_PRINT_ENTITY,
  FICHA_SELLER_ENTITY,
} from "@/app/lib/ficha-print";

export type SearchableLog = {
  entity_type: string | null;
  entity_id: string | null;
  description: string;
  old_data: unknown;
  new_data: unknown;
};

/*
 * Tipos de registro ligados a um cliente por outra tabela. A
 * descrição deles nem sempre traz o nome ("Contrato #001955
 * cancelado"), então o nome vem do cadastro.
 */
const CLIENT_SOURCES: Record<
  string,
  "contracts" | "edition_sales" | "financial_entries"
> = {
  contract: "contracts",
  [FICHA_PRINT_ENTITY]: "contracts",
  [FICHA_SELLER_ENTITY]: "contracts",
  edition_sale: "edition_sales",
  financial_entry: "financial_entries",
};

const CHUNK_SIZE = 200;

/*
 * id do contrato/venda/lançamento → nome do cliente. Só chamar
 * depois de conferir o acesso (usa o admin client).
 */
export async function loadLogClientNames(logs: SearchableLog[]) {
  const idsByTable = new Map<string, Set<string>>();

  for (const log of logs) {
    const table = CLIENT_SOURCES[log.entity_type ?? ""];

    if (!table || !log.entity_id) continue;

    const ids = idsByTable.get(table) ?? new Set<string>();

    ids.add(log.entity_id);
    idsByTable.set(table, ids);
  }

  const adminDb = createAdminClient();
  const names = new Map<string, string>();

  await Promise.all(
    [...idsByTable].flatMap(([table, idSet]) => {
      const ids = [...idSet];

      return Array.from(
        { length: Math.ceil(ids.length / CHUNK_SIZE) },
        async (_, index) => {
          const { data, error } = await adminDb
            .from(table)
            .select("id, client:clients(name)")
            .in(
              "id",
              ids.slice(
                index * CHUNK_SIZE,
                (index + 1) * CHUNK_SIZE
              )
            );

          if (error) {
            console.error(
              "Erro ao buscar clientes da auditoria:",
              error
            );
          }

          for (const row of data ?? []) {
            const client = (
              Array.isArray(row.client)
                ? row.client[0]
                : row.client
            ) as { name: string | null } | null | undefined;

            if (client?.name) {
              names.set(row.id as string, client.name);
            }
          }
        }
      );
    })
  );

  return names;
}

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function asRecord(value: unknown) {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

/*
 * Todas as palavras digitadas precisam aparecer na descrição ou
 * no nome do cliente (atual ou o de antes de uma alteração).
 * Ignora acento e maiúscula.
 */
export function logMatchesSearch(
  log: SearchableLog,
  clientName: string | undefined,
  search: string
) {
  const text = normalize(
    [
      log.description,
      clientName,
      asRecord(log.old_data)?.name,
      asRecord(log.new_data)?.name,
      // Nome antigo de quem foi renomeado, vendedor, etc.
      ...(logChanges(log) ?? []),
    ]
      .filter((part) => typeof part === "string")
      .join(" ")
  );

  return normalize(search)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => text.includes(word));
}

const CLIENT_FIELDS: [label: string, keys: string[]][] = [
  ["Nome", ["name"]],
  ["CPF/CNPJ", ["cpf_cnpj", "cpfCnpj"]],
  ["Telefone", ["phone"]],
  ["WhatsApp", ["whatsapp"]],
  ["E-mail", ["email"]],
  ["Ativo", ["active"]],
];

function fieldValue(
  data: Record<string, unknown>,
  keys: string[]
) {
  const key = keys.find((name) => name in data);

  if (!key) return undefined;

  const value = data[key];

  if (typeof value === "boolean") return value ? "sim" : "não";

  return value === null || value === undefined
    ? ""
    : String(value).trim();
}

/*
 * O que foi preenchido (cadastro) ou mudou (alteração). Contrato
 * e prospecção já gravam a lista pronta (lib/audit-changes); a
 * de cliente é montada aqui. null = registro sem esse detalhe.
 */
export function logChanges(
  log: SearchableLog
) {
  const next = asRecord(log.new_data);

  if (Array.isArray(next?.changes)) {
    return next.changes.filter(
      (change): change is string =>
        typeof change === "string"
    );
  }

  if (log.entity_type !== "client" || !next) return null;

  const previous = asRecord(log.old_data);
  const changes: string[] = [];

  for (const [label, keys] of CLIENT_FIELDS) {
    const after = fieldValue(next, keys);

    if (after === undefined) continue;

    if (!previous) {
      if (after) changes.push(`${label}: ${after}`);
      continue;
    }

    const before = fieldValue(previous, keys);

    if (before !== undefined && before !== after) {
      changes.push(
        `${label}: ${before || "vazio"} → ${after || "vazio"}`
      );
    }
  }

  return changes;
}
