"use server";

import { revalidatePath } from "next/cache";

import { createAdminClient } from "@/app/lib/supabase/admin";
import { requireEstafetaAccess } from "@/app/lib/estafeta-access";
import {
  FICHA_PRINT_ENTITY,
  FICHA_SELLER_ENTITY,
} from "@/app/lib/ficha-print";
import {
  loadFichaMarks,
  loadFichaSellers,
} from "@/app/lib/ficha-marks";

type FichaResult =
  | { success: true }
  | { success: false; error?: string };

/*
 * Controle de "ficha de renovação já impressa". Fica registrado
 * no histórico (audit_logs, entity_type FICHA_PRINT_ENTITY): o
 * último registro do contrato diz se está impressa e quando.
 * Marca sozinho ao clicar em imprimir na ficha; na lista dá pra
 * marcar/desmarcar à mão. Só marca como impressa quando já tem o
 * vendedor responsável pela renovação.
 */
export async function setFichaPrinted(
  contractId: string,
  printed: boolean
): Promise<FichaResult> {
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

  if (printed) {
    const { assignments } = await loadFichaMarks(contract.id);

    if (!assignments.get(contract.id)) {
      return {
        success: false as const,
        error: "Escolha antes o vendedor da renovação.",
      };
    }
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
  revalidatePath("/meu-painel");

  return { success: true as const };
}

/*
 * Vendedor que recebeu a ficha para fazer a renovação (null =
 * ninguém). Também fica no histórico. O contrato atual não muda;
 * quando a renovação é registrada, o contrato novo (e a comissão)
 * nasce no nome desse vendedor (ver findRenewalSeller).
 */
export async function setFichaSeller(
  contractId: string,
  sellerId: string | null
): Promise<FichaResult> {
  const access = await requireEstafetaAccess();

  if (!contractId) {
    return { success: false as const };
  }

  const supabase = createAdminClient();

  const [{ data: contract }, sellers, marks] =
    await Promise.all([
      supabase
        .from("contracts")
        .select("id, title, client:clients(name)")
        .eq("id", contractId)
        .eq("company_id", access.estafetaCompany.id)
        .maybeSingle(),

      loadFichaSellers(access.estafetaCompany.id),

      loadFichaMarks(contractId),
    ]);

  const seller =
    sellers.find((option) => option.id === sellerId) ?? null;

  if (!contract) {
    return { success: false as const };
  }

  if (sellerId && !seller) {
    return {
      success: false as const,
      error: "Vendedor sem comissão configurada no O Estafeta.",
    };
  }

  if (!seller && marks.printedAt.get(contract.id)) {
    return {
      success: false as const,
      error: "Ficha impressa precisa ter um vendedor.",
    };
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
        ? `Ficha de renovação entregue para ${seller.name}: ${label}.`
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
  revalidatePath("/meu-painel");

  return { success: true as const };
}
