"use server";

import { revalidatePath } from "next/cache";

import { createAdminClient } from "@/app/lib/supabase/admin";
import { requireEstafetaAccess } from "@/app/lib/estafeta-access";
import { FICHA_PRINT_ENTITY } from "@/app/lib/ficha-print";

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
