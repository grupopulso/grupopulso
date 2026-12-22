"use server";

import { revalidatePath } from "next/cache";

import { createAdminClient } from "@/app/lib/supabase/admin";
import { requireEstafetaAccess } from "@/app/lib/estafeta-access";
import {
  FICHA_PRINT_ENTITY,
  FICHA_SELLER_ENTITY,
} from "@/app/lib/ficha-print";

/*
 * Controle de "ficha de renovação já impressa". Fica registrado
 * no histórico (audit_logs, entity_type FICHA_PRINT_ENTITY): o
 * último registro do contrato diz se está impressa e quando.
 * Marca sozinho ao clicar em imprimir na ficha; na lista dá pra
 * marcar/desmarcar à mão.
 */
export async function setFichaPrinted(
  contractId: string,
  printed: boolean
) {
  const access = await requireEstafetaAccess();

  if (!contractId) {
    return { success: false as const };
  }

  const supabase = createAdminClient();

  const { data: contract } = await supabase
    .from("contracts")
    .select("id, title")
    .eq("id", contractId)
    .eq("company_id", access.estafetaCompany.id)
    .maybeSingle();

  if (!contract) {
    return { success: false as const };
  }

  /*
   * Grava direto com o admin client: a marca não pode se perder
   * por regra de acesso do histórico.
   */
  const { error } = await supabase
    .from("audit_logs")
    .insert({
      user_id: access.profile.id,
      module: "subscriptions",
      action: "update",
      entity_type: FICHA_PRINT_ENTITY,
      entity_id: contract.id,
      description: printed
        ? `Ficha de renovação impressa: ${contract.title}.`
        : `Ficha de renovação desmarcada como impressa: ${contract.title}.`,
      new_data: { printed },
    });

  if (error) {
    console.error("Erro ao marcar ficha impressa:", error);

    return { success: false as const };
  }

  revalidatePath("/assinaturas");

  return { success: true as const };
}

/*
 * Vendedor que recebeu a ficha para fazer a renovação (null =
 * ninguém). Também fica no histórico; não altera o responsável
 * do contrato nem as comissões.
 */
export async function setFichaSeller(
  contractId: string,
  sellerId: string | null
) {
  const access = await requireEstafetaAccess();

  if (!contractId) {
    return { success: false as const };
  }

  const supabase = createAdminClient();

  const [{ data: contract }, { data: seller }] =
    await Promise.all([
      supabase
        .from("contracts")
        .select("id, title, client:clients(name)")
        .eq("id", contractId)
        .eq("company_id", access.estafetaCompany.id)
        .maybeSingle(),

      sellerId
        ? supabase
            .from("user_profiles")
            .select("id, name")
            .eq("id", sellerId)
            .eq("active", true)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

  if (!contract || (sellerId && !seller)) {
    return { success: false as const };
  }

  const client = (
    Array.isArray(contract.client)
      ? contract.client[0]
      : contract.client
  ) as { name: string | null } | null | undefined;

  const label = [client?.name, contract.title]
    .filter(Boolean)
    .join(" - ");

  const { error } = await supabase
    .from("audit_logs")
    .insert({
      user_id: access.profile.id,
      module: "subscriptions",
      action: "update",
      entity_type: FICHA_SELLER_ENTITY,
      entity_id: contract.id,
      description: seller
        ? `Ficha de renovação entregue para ${seller.name ?? "vendedor"}: ${label}.`
        : `Ficha de renovação sem vendedor: ${label}.`,
      new_data: {
        seller_user_id: seller?.id ?? null,
        seller_name: seller?.name ?? null,
      },
    });

  if (error) {
    console.error("Erro ao marcar vendedor da ficha:", error);

    return { success: false as const };
  }

  revalidatePath("/assinaturas");

  return { success: true as const };
}
