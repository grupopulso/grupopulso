import { createAdminClient } from "@/app/lib/supabase/admin";
import { COMPANY_PLACEHOLDER_SELLER_NAMES } from "@/app/lib/company-placeholder-sellers";
import { fetchAllRows } from "@/app/lib/fetch-all";
import {
  FICHA_PRINT_ENTITY,
  FICHA_SELLER_ENTITY,
  type FichaAssignment,
  type FichaSeller,
} from "@/app/lib/ficha-print";

/*
 * Situação das fichas de renovação (impressa quando, com qual
 * vendedor), lida do histórico: vale o último registro de cada
 * contrato. Roda com o admin client — quem chama precisa conferir
 * o acesso antes.
 */
export async function loadFichaMarks(contractId?: string) {
  const adminDb = createAdminClient();

  const loadLogs = (entityType: string) =>
    fetchAllRows((from, to) => {
      let query = adminDb
        .from("audit_logs")
        .select("entity_id, new_data, created_at")
        .eq("entity_type", entityType);

      if (contractId) {
        query = query.eq("entity_id", contractId);
      }

      return query
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to);
    });

  const [printLogs, sellerLogs] = await Promise.all([
    loadLogs(FICHA_PRINT_ENTITY),
    loadLogs(FICHA_SELLER_ENTITY),
  ]);

  const loadError = printLogs.error ?? sellerLogs.error;

  if (loadError) {
    console.error(
      "Erro ao carregar as fichas de renovação:",
      loadError
    );
  }

  const printedAt = new Map<string, string | null>();

  for (const log of printLogs.data) {
    if (!log.entity_id || printedAt.has(log.entity_id)) {
      continue;
    }

    const printed = (
      log.new_data as { printed?: boolean } | null
    )?.printed;

    printedAt.set(
      log.entity_id,
      printed ? log.created_at : null
    );
  }

  const assignments = new Map<
    string,
    FichaAssignment | null
  >();

  for (const log of sellerLogs.data) {
    if (!log.entity_id || assignments.has(log.entity_id)) {
      continue;
    }

    const data = log.new_data as {
      seller_user_id?: string | null;
      seller_name?: string | null;
    } | null;

    assignments.set(
      log.entity_id,
      data?.seller_user_id
        ? {
            sellerId: data.seller_user_id,
            sellerName: data.seller_name ?? "Vendedor",
            assignedAt: log.created_at,
          }
        : null
    );
  }

  return { printedAt, assignments };
}

/*
 * Quem pode ficar responsável por uma renovação: usuário ativo e
 * com comissão configurada na empresa. Sem essa configuração o
 * contrato renovado não pode ser criado no nome da pessoa.
 */
export async function loadFichaSellers(
  companyId: string
): Promise<FichaSeller[]> {
  const adminDb = createAdminClient();

  const [settings, users] = await Promise.all([
    adminDb
      .from("seller_settings")
      .select("user_id")
      .eq("company_id", companyId)
      .eq("active", true),

    adminDb
      .from("user_profiles")
      .select("id, name")
      .eq("active", true)
      .order("name"),
  ]);

  if (settings.error || users.error) {
    console.error(
      "Erro ao carregar os vendedores da renovação:",
      settings.error ?? users.error
    );
  }

  const sellerIds = new Set(
    (settings.data ?? []).map((row) => row.user_id)
  );

  const placeholders = new Set(
    Object.values(COMPANY_PLACEHOLDER_SELLER_NAMES)
  );

  return (users.data ?? [])
    .filter(
      (user) =>
        sellerIds.has(user.id) &&
        !placeholders.has(user.name ?? "")
    )
    .map((user) => ({
      id: user.id,
      name: user.name ?? "Usuário sem nome",
    }));
}

/*
 * Vendedor que está com a ficha e ainda pode assumir a renovação
 * (null = ninguém marcado, ou a pessoa saiu).
 */
export async function findRenewalSeller(
  contractId: string,
  companyId: string
): Promise<FichaSeller | null> {
  const [{ assignments }, sellers] = await Promise.all([
    loadFichaMarks(contractId),
    loadFichaSellers(companyId),
  ]);

  const assignment = assignments.get(contractId);

  return (
    sellers.find(
      (seller) => seller.id === assignment?.sellerId
    ) ?? null
  );
}
