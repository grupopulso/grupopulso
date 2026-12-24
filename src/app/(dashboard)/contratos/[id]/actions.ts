"use server";

import {
  revalidatePath,
} from "next/cache";

import {
  createClient,
} from "@/app/lib/supabase/server";

import {
  createAdminClient,
} from "@/app/lib/supabase/admin";

import {
  requireCompanyAccess,
  requireModulePermission,
} from "@/app/lib/permissions";

import {
  addDays,
  addMonthsClamped,
  diffInDays,
} from "@/app/lib/date-utils";

import {
  createAuditLog,
} from "@/app/lib/audit";

import {
  listFields,
  recordAudit,
  snapshotContract,
} from "@/app/lib/audit-changes";

import {
  findRenewalSeller,
} from "@/app/lib/ficha-marks";

import type {
  FichaSeller,
} from "@/app/lib/ficha-print";

export type RenewalPrefill = {
  sourceContractId: string;
  clientId: string;
  companyId: string;
  productId: string | null;
  title: string;
  value: number;
  billingFrequency: string;
  paymentMethodId: string | null;
  installments: number;
  autoRenew: boolean;
  notes: string;
  startDate: string;
  endDate: string;
  firstDueDate: string;
  responsibleUserId: string | null;

  /*
   * Contrato de origem cancelado: em vez de renovar, reativa.
   * O antigo fica como está e a nova vigência começa hoje.
   */
  reactivation: boolean;

  /*
   * Vendedor que está com a ficha de renovação (assinaturas). A
   * renovação e a comissão nascem no nome dele.
   */
  fichaSeller: FichaSeller | null;
};

export async function deleteContract(
  contractId: string
) {
  const access =
    await requireModulePermission(
      "contracts",
      "delete"
    );

  const supabase =
    await createClient();

  if (!contractId) {
    return {
      success: false,
      error:
        "Contrato inválido.",
    };
  }

  /*
   * Escopo de empresa: busca o contrato e confirma que o
   * usuário tem acesso à empresa dele antes de excluir
   * (permissão "contracts.delete" sozinha permitia excluir
   * contrato de qualquer empresa só sabendo o id).
   */

  const {
    data: contractScope,
    error:
      contractScopeError,
  } = await supabase
    .from(
      "contracts"
    )
    .select(`
      id,
      company_id
    `)
    .eq(
      "id",
      contractId
    )
    .maybeSingle();

  if (
    contractScopeError ||
    !contractScope
  ) {
    return {
      success: false,
      error:
        "Contrato não encontrado.",
    };
  }

  await requireCompanyAccess(
    contractScope.company_id
  );

  /*
   * Verificar se existem
   * movimentações financeiras
   * efetivamente pagas/recebidas.
   */

  const {
    data: entries,
    error: entriesError,
  } = await supabase
    .from(
      "financial_entries"
    )
    .select(`
      id,
      amount_paid
    `)
    .eq(
      "contract_id",
      contractId
    );

  if (entriesError) {
    return {
      success: false,
      error:
        entriesError.message,
    };
  }

  const hasPayments =
    (entries ?? []).some(
      (entry) =>
        Number(
          entry.amount_paid
        ) > 0
    );

  if (hasPayments) {
    return {
      success: false,
      error:
        "Este contrato possui pagamentos ou recebimentos registrados e não pode ser excluído. Cancele o contrato para preservar o histórico financeiro.",
    };
  }

  /*
   * Excluir parcelas primeiro.
   */

  const {
    error:
      installmentsError,
  } = await supabase
    .from(
      "contract_installments"
    )
    .delete()
    .eq(
      "contract_id",
      contractId
    );

  if (
    installmentsError
  ) {
    return {
      success: false,
      error:
        installmentsError.message,
    };
  }

  /*
   * Excluir lançamentos
   * financeiros ainda não pagos.
   */

  const {
    error:
      financialError,
  } = await supabase
    .from(
      "financial_entries"
    )
    .delete()
    .eq(
      "contract_id",
      contractId
    );

  if (
    financialError
  ) {
    return {
      success: false,
      error:
        financialError.message,
    };
  }

  /*
   * Excluir contrato.
   */

  const deletedContract =
    await snapshotContract(
      contractId
    );

  const {
    data: deletedRows,
    error:
      contractError,
  } = await supabase
    .from(
      "contracts"
    )
    .delete()
    .eq(
      "id",
      contractId
    )
    .select("id");

  if (
    contractError
  ) {
    return {
      success: false,
      error:
        contractError.message,
    };
  }

  // Só registra se o banco excluiu mesmo.
  if (deletedRows?.length) {
    await recordAudit({
      userId: access.user.id,
      module: "contracts",
      action: "delete",
      entityType: "contract",
      entityId: contractId,
      description: `${
        deletedContract?.label ??
        "Contrato"
      } foi excluído.`,
      changes: deletedContract
        ? listFields(
            deletedContract.fields
          )
        : undefined,
    });
  }

  revalidatePath(
    "/contratos"
  );

  revalidatePath(
    "/financeiro"
  );

  return {
    success: true,
  };
}


/*
 * =====================================================
 * CANCELAR CONTRATO
 * =====================================================
 *
 * Diferente de excluir: preserva todo o histórico
 * financeiro (parcelas já pagas, comissões já pagas). Só
 * marca o contrato como cancelado e para de cobrar o que
 * ainda não foi pago — parcelas com saldo em aberto e a
 * comissão do contrato (se ainda não paga) vão para
 * "cancelled", igual a qualquer outro lançamento cancelado
 * (não entram mais em nenhum relatório/meta).
 */
export async function cancelContract(
  contractId: string
) {
  await requireModulePermission(
    "contracts",
    "edit"
  );

  const supabase =
    await createClient();

  if (!contractId) {
    return {
      success: false,
      error:
        "Contrato inválido.",
    };
  }

  const {
    data: contract,
    error: contractError,
  } = await supabase
    .from("contracts")
    .select(`
      id,
      company_id,
      status,
      title
    `)
    .eq("id", contractId)
    .maybeSingle();

  if (contractError || !contract) {
    return {
      success: false,
      error:
        "Contrato não encontrado.",
    };
  }

  await requireCompanyAccess(
    contract.company_id
  );

  if (contract.status === "cancelled") {
    return {
      success: false,
      error:
        "Este contrato já está cancelado.",
    };
  }

  const { error: updateError } =
    await supabase
      .from("contracts")
      .update({
        status: "cancelled",
        updated_at:
          new Date().toISOString(),
      })
      .eq("id", contractId);

  if (updateError) {
    return {
      success: false,
      error: updateError.message,
    };
  }

  /*
   * Cancela as parcelas ainda não pagas por completo — o que
   * já foi pago/recebido fica intacto no histórico.
   */
  const { data: entries } =
    await supabase
      .from("financial_entries")
      .select(`
        id,
        amount,
        amount_paid,
        status
      `)
      .eq("contract_id", contractId);

  const entryIdsToCancel = (
    entries ?? []
  )
    .filter(
      (entry) =>
        entry.status !== "cancelled" &&
        Number(entry.amount_paid ?? 0) <
          Number(entry.amount ?? 0)
    )
    .map((entry) => entry.id);

  if (entryIdsToCancel.length > 0) {
    await supabase
      .from("financial_entries")
      .update({
        status: "cancelled",
        updated_at:
          new Date().toISOString(),
      })
      .in("id", entryIdsToCancel);
  }

  /*
   * Cancela a comissão do contrato se ainda não foi paga.
   */
  await supabase
    .from("contract_commissions")
    .update({
      status: "cancelled",
      updated_at:
        new Date().toISOString(),
    })
    .eq("contract_id", contractId)
    .neq("status", "paid")
    .neq("status", "cancelled");

  await createAuditLog({
    module: "contracts",
    action: "update",
    entityType: "contract",
    entityId: contractId,
    description:
      `Contrato "${contract.title}" cancelado.`,
    newData: {
      status: "cancelled",
    },
  });

  revalidatePath(
    `/contratos/${contractId}`
  );

  revalidatePath("/contratos");

  revalidatePath("/financeiro");

  revalidatePath("/assinaturas");

  revalidatePath("/comissoes");

  revalidatePath("/meu-painel");

  return { success: true };
}

/*
 * =====================================================
 * RENOVAR CONTRATO
 * =====================================================
 *
 * O fluxo de renovação agora abre o formulário de contrato
 * já pré-preenchido (/contratos/[id]/renovar). O usuário
 * pode ajustar valor, produto, responsável (é sempre quem
 * está criando), datas e parcelas antes de confirmar.
 *
 * getRenewalPrefill() monta os dados sugeridos e aplica as
 * travas (permissão, escopo de empresa, contrato já renovado,
 * vigência inconsistente). Contrato cancelado passa pelo mesmo
 * caminho como REATIVAÇÃO: nasce um contrato novo a partir de
 * hoje e o cancelado continua no histórico.
 *
 * linkRenewalContracts() é chamado após a criação para
 * registrar no contrato original a referência ao novo
 * contrato (o novo já nasce com a referência ao antigo
 * embutida em `notes`).
 *
 * O vínculo entre os dois contratos vive apenas no campo
 * `notes` de cada um (sem coluna nova no banco).
 */

export async function getRenewalPrefill(
  contractId: string
): Promise<
  | { success: true; prefill: RenewalPrefill }
  | {
      success: false;
      error: string;
      alreadyRenewedId?: string;
      missingClientId?: string;
    }
> {
  await requireModulePermission(
    "contracts",
    "create"
  );

  /*
   * Prefill de renovação: leitura via service role para
   * não depender de o vendedor ter o módulo financeiro /
   * `contracts.view` amplo. O escopo de empresa é checado
   * abaixo com `requireCompanyAccess`.
   */
  const supabase = createAdminClient();

  if (!contractId) {
    return {
      success: false,
      error: "Contrato inválido.",
    };
  }

  const {
    data: oldContract,
    error: contractError,
  } = await supabase
    .from("contracts")
    .select(`
      id,
      client_id,
      company_id,
      product_id,
      title,
      start_date,
      end_date,
      value,
      billing_frequency,
      status,
      auto_renew,
      payment_method_id,
      installments,
      first_due_date,
      notes,
      responsible_user_id
    `)
    .eq("id", contractId)
    .maybeSingle();

  if (contractError || !oldContract) {
    return {
      success: false,
      error: "Contrato não encontrado.",
    };
  }

  await requireCompanyAccess(
    oldContract.company_id
  );

  const reactivation =
    oldContract.status === "cancelled";

  /*
   * "Já renovado" = existe OUTRO contrato que nasceu como
   * renovação DESTE (as notas dele contêm exatamente
   * "Renovação do contrato <id>").
   *
   * Não basta procurar o id nas notas: o contrato de origem
   * também passa a citar o id do novo contrato ("Renovado ...
   * pelo contrato <novo>"), o que fazia o novo contrato ser
   * tratado como "já renovado" apontando de volta para o
   * antigo.
   */
  const { data: existingRenewal } =
    await supabase
      .from("contracts")
      .select("id")
      .neq("id", contractId)
      .ilike(
        "notes",
        `%Renovação do contrato ${contractId}%`
      )
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

  if (existingRenewal) {
    return {
      success: false,
      error: reactivation
        ? "Este contrato já foi reativado anteriormente."
        : "Este contrato já foi renovado anteriormente.",
      alreadyRenewedId: existingRenewal.id,
    };
  }

  if (
    oldContract.end_date &&
    oldContract.end_date <=
      oldContract.start_date
  ) {
    return {
      success: false,
      error: `A vigência deste contrato está inconsistente (fim ${oldContract.end_date} não é depois do início ${oldContract.start_date}). Corrija a data de término em "Editar contrato" antes de ${reactivation ? "reativar" : "renovar"}.`,
    };
  }

  /*
   * Cadastro do cliente incompleto: não deixa renovar sem
   * CPF/CNPJ e sem número do endereço.
   */
  const {
    data: client,
  } = await supabase
    .from("clients")
    .select(`
      id,
      cpf_cnpj
    `)
    .eq("id", oldContract.client_id)
    .maybeSingle();

  const { data: clientAddresses } =
    await supabase
      .from("client_addresses")
      .select("number")
      .eq(
        "client_id",
        oldContract.client_id
      );

  const hasDocument = Boolean(
    client?.cpf_cnpj?.trim()
  );

  const hasAddressNumber = (
    clientAddresses ?? []
  ).some((address) =>
    Boolean(
      address.number?.trim()
    )
  );

  if (!hasDocument || !hasAddressNumber) {
    const missing = [
      !hasDocument
        ? "CPF/CNPJ"
        : null,
      !hasAddressNumber
        ? "número do endereço"
        : null,
    ].filter(
      (item): item is string =>
        Boolean(item)
    );

    return {
      success: false,
      error: `Complete o cadastro do cliente antes de ${reactivation ? "reativar" : "renovar"} (falta: ${missing.join(", ")}).`,
      missingClientId:
        oldContract.client_id,
    };
  }

  /*
   * Nova vigência: replica a duração da atual a partir do
   * dia seguinte ao término. Sem data de término, usa a
   * última parcela gerada (ou o 1º vencimento / início) e
   * a mesma quantidade de parcelas em meses.
   */

  let newStartDate: string;
  let newEndDate: string;

  if (oldContract.end_date) {
    const durationDays = diffInDays(
      oldContract.start_date,
      oldContract.end_date
    );

    newStartDate = reactivation
      ? todayInBrazil()
      : addDays(oldContract.end_date, 1);

    newEndDate = addDays(
      newStartDate,
      durationDays
    );
  } else {
    const { data: lastInstallment } =
      await supabase
        .from("contract_installments")
        .select("due_date")
        .eq("contract_id", contractId)
        .order("due_date", {
          ascending: false,
        })
        .limit(1)
        .maybeSingle();

    const baseDate =
      lastInstallment?.due_date ??
      oldContract.first_due_date ??
      oldContract.start_date;

    newStartDate = reactivation
      ? todayInBrazil()
      : addDays(baseDate, 1);

    newEndDate = addMonthsClamped(
      newStartDate,
      Math.max(
        oldContract.installments - 1,
        0
      )
    );
  }

  const fichaSeller = await findRenewalSeller(
    oldContract.id,
    oldContract.company_id
  );

  const baseNotes = (oldContract.notes ?? "").trim();

  const prefillNotes = [
    baseNotes,
    `Renovação do contrato ${oldContract.id}.`,
  ]
    .filter(Boolean)
    .join(" ");

  return {
    success: true,
    prefill: {
      sourceContractId: oldContract.id,
      clientId: oldContract.client_id,
      companyId: oldContract.company_id,
      productId: oldContract.product_id,
      title: oldContract.title,
      value: Number(oldContract.value),
      billingFrequency:
        oldContract.billing_frequency,
      paymentMethodId:
        oldContract.payment_method_id,
      installments:
        oldContract.installments,
      autoRenew: oldContract.auto_renew,
      notes: prefillNotes,
      startDate: newStartDate,
      endDate: newEndDate,
      firstDueDate: newStartDate,
      responsibleUserId:
        fichaSeller?.id ??
        oldContract.responsible_user_id,
      reactivation,
      fichaSeller,
    },
  };
}

export async function linkRenewalContracts(
  oldContractId: string,
  newContractId: string
) {
  await requireModulePermission(
    "contracts",
    "create"
  );

  /*
   * Registro do vínculo de renovação no contrato antigo:
   * update via service role (o vendedor pode não ter
   * `contracts.edit`). Escopo de empresa checado abaixo.
   */
  const supabase = createAdminClient();

  if (!oldContractId || !newContractId) {
    return {
      success: false,
      error: "Contratos inválidos.",
    };
  }

  const {
    data: oldContract,
    error: oldError,
  } = await supabase
    .from("contracts")
    .select("id, company_id, notes")
    .eq("id", oldContractId)
    .maybeSingle();

  if (oldError || !oldContract) {
    return {
      success: false,
      error:
        "Contrato original não encontrado.",
    };
  }

  await requireCompanyAccess(
    oldContract.company_id
  );

  const alreadyLinked = (
    oldContract.notes ?? ""
  ).includes(newContractId);

  if (!alreadyLinked) {
    const updatedNotes = [
      (oldContract.notes ?? "").trim(),
      `Renovado em ${todayString()} pelo contrato ${newContractId}.`,
    ]
      .filter(Boolean)
      .join(" ");

    const { error: updateError } =
      await supabase
        .from("contracts")
        .update({ notes: updatedNotes })
        .eq("id", oldContractId);

    if (updateError) {
      console.error(
        "Erro ao registrar referência de renovação no contrato original:",
        updateError
      );
    }
  }

  revalidatePath("/contratos");
  revalidatePath(
    `/contratos/${oldContractId}`
  );
  revalidatePath(
    `/contratos/${newContractId}`
  );
  revalidatePath("/assinaturas");
  revalidatePath("/meu-painel");

  return { success: true };
}

/*
 * =====================================================
 * TROCAR RESPONSÁVEL PELO CONTRATO
 * =====================================================
 *
 * Só admin e gestores podem reatribuir — caso alguém
 * cadastre um contrato em nome de outra pessoa por engano.
 * A comissão vai junto: enquanto nada dela foi pago (nem está
 * em pagamento), é refeita para o novo responsável com as
 * mesmas regras da criação do contrato (percentual do produto
 * ou do vendedor + adicionais dele), mantendo o quanto já foi
 * liberado pelos recebimentos. Se já houve pagamento, só o
 * responsável muda e a comissão fica como está (ajuste manual
 * em Comissões).
 */

export async function updateContractResponsible(
  contractId: string,
  newResponsibleUserId: string
) {
  const access =
    await requireModulePermission(
      "contracts",
      "edit"
    );

  if (
    access.profile.role !== "admin" &&
    access.profile.role !== "manager"
  ) {
    return {
      success: false,
      error:
        "Só administradores e gestores podem trocar o responsável pelo contrato.",
    };
  }

  if (!contractId || !newResponsibleUserId) {
    return {
      success: false,
      error: "Dados inválidos.",
    };
  }

  const supabase =
    await createClient();

  const { data: contract, error: contractError } =
    await supabase
      .from("contracts")
      .select("id, company_id, title, responsible_user_id, value, product_id")
      .eq("id", contractId)
      .maybeSingle();

  if (contractError || !contract) {
    return {
      success: false,
      error: "Contrato não encontrado.",
    };
  }

  await requireCompanyAccess(
    contract.company_id
  );

  const adminDb = createAdminClient();

  const { data: newResponsible, error: profileError } =
    await adminDb
      .from("user_profiles")
      .select("id, name, active")
      .eq("id", newResponsibleUserId)
      .maybeSingle();

  if (
    profileError ||
    !newResponsible ||
    !newResponsible.active
  ) {
    return {
      success: false,
      error:
        "Selecione um usuário ativo para ser o novo responsável.",
    };
  }

  /*
   * Mesmo responsável: só segue se a comissão ainda estiver
   * com outra pessoa (responsável trocado antes da comissão
   * acompanhar) — escolher de novo o mesmo nome acerta.
   */
  if (
    contract.responsible_user_id ===
    newResponsibleUserId
  ) {
    const { data: current } = await adminDb
      .from("contract_commissions")
      .select("source_user_id")
      .eq("contract_id", contractId)
      .neq("status", "cancelled");

    const outOfSync = (current ?? []).some(
      (item) =>
        item.source_user_id !== newResponsibleUserId
    );

    if (!outOfSync) {
      return { success: true };
    }
  }

  const { error: updateError } =
    await adminDb
      .from("contracts")
      .update({
        responsible_user_id:
          newResponsibleUserId,
      })
      .eq("id", contractId);

  if (updateError) {
    console.error(
      "Erro ao trocar responsável do contrato:",
      updateError
    );

    return {
      success: false,
      error: updateError.message,
    };
  }

  const commissionResult =
    await reassignContractCommissions(
      adminDb,
      {
        id: contract.id,
        companyId: contract.company_id,
        value: Number(contract.value ?? 0),
        productId: contract.product_id,
      },
      newResponsibleUserId
    );

  await createAuditLog({
    module: "contracts",
    action: "update",
    entityType: "contract",
    entityId: contractId,
    description: `Responsável do contrato ${contract.title} foi alterado para ${newResponsible.name ?? "outro usuário"}. ${commissionResult.summary}`,
    oldData: {
      responsible_user_id:
        contract.responsible_user_id,
    },
    newData: {
      responsible_user_id:
        newResponsibleUserId,
    },
  });

  revalidatePath(
    `/contratos/${contractId}`
  );
  revalidatePath("/meu-painel");
  revalidatePath("/comissoes");

  return {
    success: true,
    warning: commissionResult.warning,
  };
}

const TV_INDOOR_PRODUCT_ID =
  "968e4198-c946-4ea3-abf0-a8b2521b7474";

const TV_INDOOR_COMMISSION_BASE_FACTOR = 0.5;

/*
 * Refaz as comissões do contrato para o novo responsável (ver
 * updateContractResponsible). Não mexe se alguma comissão já
 * tem pagamento ou está em pagamento.
 */
async function reassignContractCommissions(
  adminDb: ReturnType<typeof createAdminClient>,
  contract: {
    id: string;
    companyId: string;
    value: number;
    productId: string | null;
  },
  newUserId: string
): Promise<{
  summary: string;
  warning?: string;
}> {
  const { data: commissions, error } =
    await adminDb
      .from("contract_commissions")
      .select("*")
      .eq("contract_id", contract.id);

  if (error) {
    return {
      summary: "Comissão não alterada (erro ao consultar).",
      warning:
        "O responsável foi trocado, mas não foi possível mover a comissão. Confira em Comissões.",
    };
  }

  const active = (commissions ?? []).filter(
    (item) => item.status !== "cancelled"
  );

  const activeIds = active.map((item) => item.id);

  const { data: payments } =
    activeIds.length > 0
      ? await adminDb
          .from("contract_commission_payments")
          .select("id")
          .in("commission_id", activeIds)
          .limit(1)
      : { data: [] };

  const hasPayment =
    (payments ?? []).length > 0 ||
    active.some(
      (item) => Number(item.amount_paid ?? 0) > 0
    );

  if (hasPayment) {
    return {
      summary:
        "Comissão mantida: já tinha pagamento gerado.",
      warning:
        "O responsável foi trocado, mas a comissão já tem pagamento gerado e continua com quem estava. Ajuste em Comissões se precisar.",
    };
  }

  /*
   * Base: a das comissões atuais (já acompanha mudança de
   * valor); sem comissão, o valor do contrato (TV Indoor: 50%).
   */
  const baseAmount = roundMoney(
    active.length > 0
      ? Number(active[0].base_amount ?? 0)
      : contract.value *
          (contract.productId === TV_INDOOR_PRODUCT_ID
            ? TV_INDOOR_COMMISSION_BASE_FACTOR
            : 1)
  );

  // Quanto já foi liberado pelos recebimentos do cliente.
  const reference = active.find(
    (item) => Number(item.amount ?? 0) > 0
  );

  const releasedRatio = reference
    ? Math.min(
        Math.max(
          Number(reference.amount_released ?? 0) /
            Number(reference.amount),
          0
        ),
        1
      )
    : 0;

  /*
   * Percentual principal: o do produto, se tiver; senão o do
   * vendedor na empresa (sem configuração = sem comissão).
   */
  let principalPercentage: number | null = null;

  if (contract.productId) {
    const { data: product } = await adminDb
      .from("products")
      .select("commission_percentage")
      .eq("id", contract.productId)
      .maybeSingle();

    if (
      product &&
      product.commission_percentage !== null
    ) {
      principalPercentage = Number(
        product.commission_percentage
      );
    }
  }

  if (principalPercentage === null) {
    const { data: setting } = await adminDb
      .from("seller_settings")
      .select("commission_percentage")
      .eq("user_id", newUserId)
      .eq("company_id", contract.companyId)
      .eq("active", true)
      .maybeSingle();

    principalPercentage = Number(
      setting?.commission_percentage ?? 0
    );
  }

  const { data: overrideRules } = await adminDb
    .from("seller_override_rules")
    .select("beneficiary_user_id, percentage")
    .eq("company_id", contract.companyId)
    .eq("source_user_id", newUserId)
    .eq("active", true);

  const now = new Date().toISOString();

  const buildRow = (
    beneficiaryUserId: string,
    percentage: number
  ) => {
    const amount = roundMoney(
      baseAmount * (percentage / 100)
    );

    const released =
      releasedRatio >= 1
        ? amount
        : roundMoney(amount * releasedRatio);

    return {
      contract_id: contract.id,
      beneficiary_user_id: beneficiaryUserId,
      source_user_id: newUserId,
      percentage,
      base_amount: baseAmount,
      amount,
      amount_released: released,
      amount_paid: 0,
      status: released > 0 ? "generated" : "pending",
      paid_at: null,
      created_at: now,
      updated_at: now,
    };
  };

  const newRows: ReturnType<typeof buildRow>[] = [];

  if (
    baseAmount > 0 &&
    Number.isFinite(principalPercentage) &&
    principalPercentage > 0
  ) {
    newRows.push(
      buildRow(newUserId, principalPercentage)
    );
  }

  for (const rule of baseAmount > 0
    ? overrideRules ?? []
    : []) {
    const percentage = Number(rule.percentage ?? 0);

    if (
      !Number.isFinite(percentage) ||
      percentage <= 0 ||
      rule.beneficiary_user_id === newUserId
    ) {
      continue;
    }

    newRows.push(
      buildRow(rule.beneficiary_user_id, percentage)
    );
  }

  const filteredRows = newRows.filter(
    (row) => row.amount > 0
  );

  if (activeIds.length > 0) {
    const { error: deleteError } = await adminDb
      .from("contract_commissions")
      .delete()
      .in("id", activeIds);

    if (deleteError) {
      return {
        summary: "Comissão não alterada (erro ao remover a antiga).",
        warning:
          "O responsável foi trocado, mas não foi possível mover a comissão. Confira em Comissões.",
      };
    }
  }

  if (filteredRows.length > 0) {
    const { error: insertError } = await adminDb
      .from("contract_commissions")
      .insert(filteredRows);

    if (insertError) {
      // Devolve as comissões como estavam.
      if (active.length > 0) {
        await adminDb
          .from("contract_commissions")
          .insert(active);
      }

      return {
        summary: "Comissão não alterada (erro ao gravar a nova).",
        warning:
          "O responsável foi trocado, mas não foi possível mover a comissão. Confira em Comissões.",
      };
    }
  }

  const describe = (
    rows: {
      percentage: number | string;
      amount: number | string;
    }[]
  ) =>
    rows.length > 0
      ? rows
          .map(
            (row) =>
              `${Number(row.percentage)}% = R$ ${Number(
                row.amount
              ).toFixed(2)}`
          )
          .join(", ")
      : "nenhuma";

  return {
    summary: `Comissão refeita para o novo responsável (antes: ${describe(
      active
    )}; agora: ${describe(filteredRows)}).`,
    warning:
      filteredRows.length === 0 && active.length > 0
        ? "O novo responsável não tem comissão configurada nesta empresa, então este contrato ficou sem comissão."
        : undefined,
  };
}

function roundMoney(value: number) {
  return (
    Math.round((value + Number.EPSILON) * 100) / 100
  );
}

/*
 * =====================================================
 * UTILITÁRIOS DE DATA
 * =====================================================
 */

function todayInBrazil() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
}

function todayString() {
  return new Date()
    .toISOString()
    .slice(0, 10);
}