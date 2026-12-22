"use server";

import { revalidatePath } from "next/cache";

import { createAdminClient } from "@/app/lib/supabase/admin";
import { fetchAllRows } from "@/app/lib/fetch-all";

import {
  type AuditFields,
  diffFields,
  formatAuditMoney,
  listFields,
  loadUserName,
  recordAudit,
} from "@/app/lib/audit-changes";

import {
  isSameLead,
  kindLabel,
  statusLabel,
} from "./status";
import {
  requireCompanyAccess,
  requireModulePermission,
} from "@/app/lib/permissions";

type Failure = {
  success: false;
  error: string;
};

const VALID_STATUSES = [
  "none",
  "contacted",
  "closed",
  "declined",
] as const;

type LeadInput = {
  companyId: string;
  listId: string;
  clientName: string;
  sellerUserId?: string | null;
  value?: number | null;
  size?: string | null;
  status: string;
  billingNote?: string | null;

  /*
   * undefined = não mexe na coluna (tela sem o campo Tipo, ou
   * coluna ainda não criada no banco); "" / null = limpa.
   */
  kind?: string | null;
};

const VALID_KINDS = ["telao", "tv"];

function validateLead(input: LeadInput) {
  if (!input.clientName.trim()) {
    return "Informe o nome do cliente.";
  }

  if (
    input.kind &&
    !VALID_KINDS.includes(input.kind)
  ) {
    return "Tipo inválido.";
  }

  if (
    !VALID_STATUSES.includes(
      input.status as (typeof VALID_STATUSES)[number]
    )
  ) {
    return "Situação inválida.";
  }

  return null;
}

type LeadRow = {
  client_name: string;
  seller_user_id: string | null;
  value: number | string | null;
  size: string | null;
  status: string;
  billing_note: string | null;
  kind?: string | null;
};

// Linha do caderno em texto, pra auditoria.
async function leadAuditFields(
  lead: LeadRow
): Promise<AuditFields> {
  return {
    Cliente: lead.client_name,
    Vendedor: await loadUserName(lead.seller_user_id),
    Situação: statusLabel(lead.status),
    Valor: formatAuditMoney(lead.value),
    Tamanho: lead.size ?? "",
    Tipo: lead.kind ? kindLabel(lead.kind) : "",
    Observações: lead.billing_note ?? "",
  };
}

async function loadListName(
  adminDb: ReturnType<typeof createAdminClient>,
  listId: string
) {
  const { data } = await adminDb
    .from("prospecting_lists")
    .select("name")
    .eq("id", listId)
    .maybeSingle();

  return data?.name?.trim() ?? "";
}

/*
 * Bloqueia o mesmo cliente duas vezes no caderno (duas
 * vendedoras ligando pra mesma empresa). Devolve a mensagem de
 * erro, ou null se não há repetido.
 */
async function findDuplicateLead(
  adminDb: ReturnType<typeof createAdminClient>,
  listId: string,
  clientName: string,
  kind: string | null | undefined,
  ignoreLeadId?: string
) {
  const { data: leads } = await fetchAllRows((from, to) =>
    adminDb
      .from("prospecting_leads")
      .select("*")
      .eq("list_id", listId)
      .order("id")
      .range(from, to)
  );

  const duplicate = (
    (leads ?? []) as {
      id: string;
      client_name: string;
      seller_user_id: string | null;
      status: string;
      kind?: string | null;
    }[]
  ).find(
    (lead) =>
      lead.id !== ignoreLeadId &&
      isSameLead(
        { name: lead.client_name, kind: lead.kind },
        { name: clientName, kind }
      )
  );

  if (!duplicate) {
    return null;
  }

  let sellerName = "sem vendedor";

  if (duplicate.seller_user_id) {
    const { data: seller } = await adminDb
      .from("user_profiles")
      .select("name")
      .eq("id", duplicate.seller_user_id)
      .maybeSingle();

    sellerName = seller?.name ?? "outro vendedor";
  }

  return `"${duplicate.client_name}" já está neste caderno (${sellerName} · ${statusLabel(
    duplicate.status
  )}). Combine com quem já está atendendo em vez de cadastrar de novo.`;
}

export async function createProspectingLead(
  input: LeadInput
): Promise<
  | { success: true; leadId: string }
  | Failure
> {
  const access = await requireModulePermission(
    "prospecting",
    "create"
  );

  await requireCompanyAccess(
    input.companyId
  );

  const validationError =
    validateLead(input);

  if (validationError) {
    return {
      success: false,
      error: validationError,
    };
  }

  const adminDb = createAdminClient();

  const duplicateError = await findDuplicateLead(
    adminDb,
    input.listId,
    input.clientName,
    input.kind
  );

  if (duplicateError) {
    return {
      success: false,
      error: duplicateError,
    };
  }

  const { data, error } =
    await adminDb
      .from("prospecting_leads")
      .insert({
        list_id: input.listId,
        client_name:
          input.clientName.trim(),
        seller_user_id:
          input.sellerUserId ||
          null,
        value:
          input.value ?? null,
        size:
          input.size?.trim() ||
          null,
        status: input.status,
        billing_note:
          input.billingNote?.trim() ||
          null,
        ...(input.kind
          ? { kind: input.kind }
          : {}),
      })
      .select("*")
      .single();

  if (error || !data) {
    console.error(
      "Erro ao criar prospecção:",
      error
    );

    return {
      success: false,
      error:
        error?.message ??
        "Não foi possível adicionar o cliente.",
    };
  }

  await recordAudit({
    userId: access.user.id,
    module: "prospecting",
    action: "create",
    entityType: "prospecting_lead",
    entityId: data.id,
    description: `Prospecção: ${data.client_name} adicionado ao caderno "${await loadListName(
      adminDb,
      input.listId
    )}".`,
    changes: listFields(
      await leadAuditFields(data as LeadRow)
    ),
  });

  revalidatePath(
    `/prospeccao/${input.companyId}/${input.listId}`
  );

  return {
    success: true,
    leadId: data.id,
  };
}

export async function updateProspectingLead(
  leadId: string,
  input: LeadInput
): Promise<{ success: true } | Failure> {
  const access = await requireModulePermission(
    "prospecting",
    "edit"
  );

  await requireCompanyAccess(
    input.companyId
  );

  const validationError =
    validateLead(input);

  if (validationError) {
    return {
      success: false,
      error: validationError,
    };
  }

  const adminDb = createAdminClient();

  /*
   * Só confere repetido se o nome (ou o tipo) mudou — assim
   * repetidos antigos ainda podem ter os outros campos editados.
   */
  const { data: current } = await adminDb
    .from("prospecting_leads")
    .select("*")
    .eq("id", leadId)
    .eq("list_id", input.listId)
    .maybeSingle();

  const currentLead = current as LeadRow | null;

  const nameOrKindChanged =
    !currentLead ||
    !isSameLead(
      {
        name: currentLead.client_name,
        kind: currentLead.kind ?? null,
      },
      {
        name: input.clientName,
        kind:
          input.kind !== undefined
            ? input.kind
            : currentLead.kind ?? null,
      }
    ) ||
    (input.kind !== undefined &&
      (input.kind || null) !== (currentLead.kind ?? null));

  if (nameOrKindChanged) {
    const duplicateError = await findDuplicateLead(
      adminDb,
      input.listId,
      input.clientName,
      input.kind !== undefined
        ? input.kind
        : currentLead?.kind ?? null,
      leadId
    );

    if (duplicateError) {
      return {
        success: false,
        error: duplicateError,
      };
    }
  }

  const { data: updated, error } = await adminDb
    .from("prospecting_leads")
    .update({
      client_name:
        input.clientName.trim(),
      seller_user_id:
        input.sellerUserId || null,
      value: input.value ?? null,
      size:
        input.size?.trim() || null,
      status: input.status,
      billing_note:
        input.billingNote?.trim() ||
        null,
      ...(input.kind !== undefined
        ? { kind: input.kind || null }
        : {}),
      updated_at:
        new Date().toISOString(),
    })
    .eq("id", leadId)
    .eq("list_id", input.listId)
    .select("*")
    .maybeSingle();

  if (error) {
    return {
      success: false,
      error: error.message,
    };
  }

  if (currentLead && updated) {
    const [before, after] = await Promise.all([
      leadAuditFields(currentLead),
      leadAuditFields(updated as LeadRow),
    ]);

    const changes = diffFields(before, after);

    if (changes.length > 0) {
      await recordAudit({
        userId: access.user.id,
        module: "prospecting",
        action: "update",
        entityType: "prospecting_lead",
        entityId: leadId,
        description: `Prospecção: ${after.Cliente} alterado no caderno "${await loadListName(
          adminDb,
          input.listId
        )}".`,
        changes,
      });
    }
  }

  revalidatePath(
    `/prospeccao/${input.companyId}/${input.listId}`
  );

  return { success: true };
}

export async function deleteProspectingLead(
  companyId: string,
  listId: string,
  leadId: string
): Promise<{ success: true } | Failure> {
  const access = await requireModulePermission(
    "prospecting",
    "delete"
  );

  await requireCompanyAccess(companyId);

  const adminDb = createAdminClient();

  const { data: deleted, error } = await adminDb
    .from("prospecting_leads")
    .delete()
    .eq("id", leadId)
    .eq("list_id", listId)
    .select("*")
    .maybeSingle();

  if (error) {
    return {
      success: false,
      error: error.message,
    };
  }

  if (deleted) {
    await recordAudit({
      userId: access.user.id,
      module: "prospecting",
      action: "delete",
      entityType: "prospecting_lead",
      entityId: leadId,
      description: `Prospecção: ${deleted.client_name} excluído do caderno "${await loadListName(
        adminDb,
        listId
      )}".`,
      changes: listFields(
        await leadAuditFields(deleted as LeadRow)
      ),
    });
  }

  revalidatePath(
    `/prospeccao/${companyId}/${listId}`
  );

  return { success: true };
}

export type BulkClearFields = {
  seller: boolean;
  value: boolean;
  size: boolean;
  status: boolean;
  billingNote: boolean;
};

const BULK_CHUNK = 200;

function chunk<T>(items: T[], size: number) {
  const out: T[][] = [];

  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }

  return out;
}

/*
 * Limpa de uma vez os dados das linhas marcadas (ex.: caderno
 * duplicado pro ano seguinte): vendedor, valor, tamanho,
 * situação ("Sem contato") e observações — o nome do cliente
 * fica.
 */
export async function bulkClearProspectingLeads(
  companyId: string,
  listId: string,
  leadIds: string[],
  fields: BulkClearFields
): Promise<
  { success: true; count: number } | Failure
> {
  const access = await requireModulePermission(
    "prospecting",
    "edit"
  );

  await requireCompanyAccess(companyId);

  const ids = Array.from(new Set(leadIds));

  if (ids.length === 0) {
    return {
      success: false,
      error: "Selecione pelo menos uma linha.",
    };
  }

  const update: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (fields.seller) update.seller_user_id = null;
  if (fields.value) update.value = null;
  if (fields.size) update.size = null;
  if (fields.status) update.status = "none";
  if (fields.billingNote) update.billing_note = null;

  if (Object.keys(update).length === 1) {
    return {
      success: false,
      error: "Marque o que deve ser apagado.",
    };
  }

  const adminDb = createAdminClient();

  const clearedColumns = [
    fields.seller && "Vendedor",
    fields.value && "Valor",
    fields.size && "Tamanho",
    fields.status && "Situação",
    fields.billingNote && "Observações",
  ].filter(Boolean);

  let clearedCount = 0;

  // Também chamado se parar no meio: conta só o que foi limpo.
  const recordClear = async () => {
    if (clearedCount === 0) return;

    await recordAudit({
      userId: access.user.id,
      module: "prospecting",
      action: "update",
      entityType: "prospecting_list",
      entityId: listId,
      description: `Prospecção: colunas limpas em ${clearedCount} cliente(s) do caderno "${await loadListName(
        adminDb,
        listId
      )}".`,
      changes: [
        `Colunas apagadas: ${clearedColumns.join(", ")}`,
      ],
    });
  };

  for (const part of chunk(ids, BULK_CHUNK)) {
    const { data: cleared, error } = await adminDb
      .from("prospecting_leads")
      .update(update)
      .eq("list_id", listId)
      .in("id", part)
      .select("id");

    clearedCount += cleared?.length ?? 0;

    if (error) {
      await recordClear();

      revalidatePath(
        `/prospeccao/${companyId}/${listId}`
      );

      return {
        success: false,
        error: error.message,
      };
    }
  }

  await recordClear();

  revalidatePath(
    `/prospeccao/${companyId}/${listId}`
  );
  revalidatePath(`/prospeccao/${companyId}`);

  return { success: true, count: ids.length };
}
