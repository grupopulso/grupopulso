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
  addMonthsClamped,
  isValidDateOnly,
} from "@/app/lib/date-utils";

import {
  addStopsInGeographicOrder,
} from "@/app/lib/delivery-route";

import {
  listFields,
  recordAudit,
  snapshotContract,
} from "@/app/lib/audit-changes";

import {
  findRenewalSeller,
} from "@/app/lib/ficha-marks";

const POTTENCIALIZA_COMPANY_ID =
  "9d08d74c-c5fe-48c9-b0c5-382cea273d99";

/*
 * Contrato de TV Indoor (Pottencializa) tem exclusividade: a
 * empresa só fica com 50% do valor recebido (o resto é repassado
 * pra quem hospeda as TVs). A comissão da vendedora é calculada
 * só sobre esses 50%, não sobre o valor total do contrato
 * (regra combinada com o cliente em 28/09).
 */
const TV_INDOOR_PRODUCT_ID =
  "968e4198-c946-4ea3-abf0-a8b2521b7474";

const TV_INDOOR_COMMISSION_BASE_FACTOR = 0.5;

type BillingFrequency =
  | "one_time"
  | "monthly"
  | "quarterly"
  | "semiannual"
  | "annual"
  | "custom";

type CreateContractInput = {
  clientId: string;

  companyId: string;

  productId?:
    | string
    | null;

  title: string;

  startDate: string;

  endDate?:
    | string
    | null;

  value: number;

  /*
   * Cortesia: o cliente ganha a assinatura/contrato. Não
   * gera parcelas, financeiro nem comissão — só o registro
   * do contrato com valor 0.
   */
  courtesy?: boolean;

  billingFrequency:
    BillingFrequency;

  paymentMethodId: string;

  /*
   * Única = 1 nota fiscal para o contrato inteiro. Por
   * parcela = 1 nota fiscal para cada parcela.
   */
  invoiceMode?:
    | "single"
    | "per_installment";

  installments: number;

  installmentValues?: number[];

  /*
   * Datas de vencimento de cada parcela ("YYYY-MM-DD").
   * Quando ausente, cai no cálculo mensal a partir de
   * firstDueDate (compatibilidade).
   */
  installmentDues?: string[];

  firstDueDate: string;

  autoRenew: boolean;

  tvIds?: string[];

  /*
   * Rota de entrega opcional. Quando informada, o cliente
   * (com o endereço principal) é adicionado a essa rota.
   */
  deliveryRouteId?:
    | string
    | null;

  notes?:
    | string
    | null;

  /*
   * Responsável pelo contrato (vendedor). Só admin e
   * gestores podem informar outro usuário — caso
   * contrário, é sempre quem está logado.
   */
  responsibleUserId?:
    | string
    | null;

  /*
   * Contrato de origem, quando é uma renovação: a ficha pode
   * estar com um vendedor, que vira o responsável mesmo se
   * outra pessoa der a baixa.
   */
  renewalOfContractId?:
    | string
    | null;
};

/*
 * =====================================================
 * CRIAR CONTRATO
 * =====================================================
 */

export async function createContract(
  input:
    CreateContractInput
) {
  const access =
    await requireModulePermission(
      "contracts",
      "create"
    );

  const result =
    await saveNewContract(input);

  if (
    result.success &&
    result.contractId
  ) {
    const created =
      await snapshotContract(
        result.contractId
      );

    await recordAudit({
      userId: access.user.id,
      module: "contracts",
      action: "create",
      entityType: "contract",
      entityId: result.contractId,
      description: `${
        created?.label ??
        `Contrato "${input.title.trim()}"`
      } foi cadastrado.`,
      changes: created
        ? listFields(created.fields)
        : undefined,
    });
  }

  return result;
}

async function saveNewContract(
  input:
    CreateContractInput
) {
  const access =
    await requireModulePermission(
      "contracts",
      "create"
    );

  const isCourtesy = Boolean(
    input.courtesy
  );

  const authClient =
    await createClient();

  /*
   * =====================================================
   * USUÁRIO AUTENTICADO
   * =====================================================
   */

  const {
    data: {
      user,
    },
    error:
      userError,
  } =
    await authClient.auth
      .getUser();

  if (
    userError ||
    !user
  ) {
    return {
      success: false,

      error:
        "Usuário não autenticado.",
    };
  }

  let responsibleUserId =
    user.id;

  /*
   * Toda a escrita do contrato (contrato + parcelas +
   * comissões + lançamentos financeiros) roda com o
   * cliente administrativo. O acesso já foi validado
   * por `requireModulePermission("contracts","create")`
   * e por `requireCompanyAccess` logo abaixo. Isso permite
   * que um vendedor SEM acesso ao módulo financeiro
   * consiga criar o contrato, mesmo que ele gere
   * lançamentos em `financial_entries` (bloqueado por RLS
   * para esse usuário).
   */
  const supabase = createAdminClient();

  /*
   * Admin e gestores podem cadastrar o contrato em nome de
   * outro usuário (ex.: gestor lançando uma venda feita por
   * um admin), informando `responsibleUserId`. Qualquer
   * outro usuário sempre aparece como responsável por si
   * mesmo — o campo é ignorado nesse caso.
   */
  const canAssignResponsible =
    access.profile.role === "admin" ||
    access.profile.role === "manager";

  if (
    canAssignResponsible &&
    input.responsibleUserId &&
    input.responsibleUserId !==
      responsibleUserId
  ) {
    const {
      data: chosenResponsible,
      error: chosenResponsibleError,
    } = await supabase
      .from("user_profiles")
      .select("id, active")
      .eq(
        "id",
        input.responsibleUserId
      )
      .maybeSingle();

    if (
      chosenResponsibleError ||
      !chosenResponsible ||
      !chosenResponsible.active
    ) {
      return {
        success: false,

        error:
          "Selecione um responsável ativo para o contrato.",
      };
    }

    responsibleUserId =
      chosenResponsible.id;
  }

  /*
   * Renovação dada baixa por quem não pode escolher o
   * responsável: vale o vendedor que está com a ficha (o
   * contrato de origem precisa ser do mesmo cliente e empresa).
   */
  if (
    !canAssignResponsible &&
    input.renewalOfContractId
  ) {
    const {
      data: sourceContract,
    } = await supabase
      .from("contracts")
      .select("id")
      .eq(
        "id",
        input.renewalOfContractId
      )
      .eq("client_id", input.clientId)
      .eq("company_id", input.companyId)
      .maybeSingle();

    const fichaSeller = sourceContract
      ? await findRenewalSeller(
          sourceContract.id,
          input.companyId
        )
      : null;

    if (fichaSeller) {
      responsibleUserId = fichaSeller.id;
    }
  }

  /*
   * =====================================================
   * VALIDAÇÕES BÁSICAS
   * =====================================================
   */

  if (
    !input.clientId
  ) {
    return {
      success: false,

      error:
        "Selecione um cliente.",
    };
  }

  if (
    !input.companyId
  ) {
    return {
      success: false,

      error:
        "Selecione uma empresa.",
    };
  }

  /*
   * Escopo de empresa: o company_id vem do formulário, então
   * confirma que o usuário realmente tem vínculo com essa
   * empresa antes de criar o contrato (admin sempre passa).
   */
  await requireCompanyAccess(
    input.companyId
  );

  if (
    !input.title.trim()
  ) {
    return {
      success: false,

      error:
        "Informe o título do contrato.",
    };
  }

  if (
    !input.startDate
  ) {
    return {
      success: false,

      error:
        "Informe a data de início.",
    };
  }

  if (
    !input.firstDueDate
  ) {
    return {
      success: false,

      error:
        "Informe o primeiro vencimento.",
    };
  }

  if (
    !isCourtesy &&
    !input.paymentMethodId
  ) {
    return {
      success: false,

      error:
        "Selecione a forma de pagamento.",
    };
  }

  if (
    !isCourtesy &&
    (
      !Number.isInteger(
        input.installments
      ) ||
      input.installments <
        1
    )
  ) {
    return {
      success: false,

      error:
        "Informe uma quantidade válida de parcelas.",
    };
  }

  if (
    !isCourtesy &&
    (
      !Number.isFinite(
        input.value
      ) ||
      input.value <
        0
    )
  ) {
    return {
      success: false,

      error:
        "Informe um valor válido.",
    };
  }

  const contractValue = isCourtesy
    ? 0
    : input.value;

  /*
   * =====================================================
   * VALIDAR PARCELAS
   * =====================================================
   */

  let validatedInstallmentValues:
    number[] = [];

  let validatedInstallmentDues:
    string[] = [];

  if (
    !isCourtesy &&
    input.installmentValues &&
    input.installmentValues.length >
      0
  ) {
    if (
      input.installmentValues.length !==
      input.installments
    ) {
      return {
        success: false,

        error:
          "A quantidade de valores não corresponde à quantidade de parcelas.",
      };
    }

    validatedInstallmentValues =
      input.installmentValues.map(
        (
          amount
        ) =>
          roundMoney(
            Number(
              amount
            )
          )
      );

    const invalidInstallment =
      validatedInstallmentValues.some(
        (
          amount
        ) =>
          !Number.isFinite(
            amount
          ) ||
          amount <
            0
      );

    if (
      invalidInstallment
    ) {
      return {
        success: false,

        error:
          "Todas as parcelas precisam possuir um valor válido (0 ou maior).",
      };
    }

    const installmentsTotal =
      roundMoney(
        validatedInstallmentValues.reduce(
          (
            total,
            amount
          ) =>
            total +
            amount,
          0
        )
      );

    if (
      Math.abs(
        installmentsTotal -
          roundMoney(
            input.value
          )
      ) >=
      0.01
    ) {
      return {
        success: false,

        error:
          "A soma das parcelas precisa ser igual ao valor do contrato.",
      };
    }
  } else if (!isCourtesy) {
    /*
     * Compatibilidade com chamadas
     * que ainda não enviem os valores
     * individuais das parcelas.
     */

    validatedInstallmentValues =
      distributeAmount(
        input.value,
        input.installments
      );
  }

  /*
   * =====================================================
   * VALIDAR DATAS DAS PARCELAS
   * =====================================================
   */

  if (
    !isCourtesy &&
    input.installmentDues &&
    input.installmentDues.length > 0
  ) {
    if (
      input.installmentDues.length !==
      input.installments
    ) {
      return {
        success: false,

        error:
          "A quantidade de datas não corresponde à quantidade de parcelas.",
      };
    }

    const invalidDue =
      input.installmentDues.some(
        (due) => !isValidDateOnly(due)
      );

    if (invalidDue) {
      return {
        success: false,

        error:
          "Há uma data de parcela inválida.",
      };
    }

    validatedInstallmentDues =
      input.installmentDues.slice();
  } else if (!isCourtesy) {
    validatedInstallmentDues =
      Array.from(
        {
          length: input.installments,
        },
        (_, index) =>
          addMonthsClamped(
            input.firstDueDate,
            index
          )
      );
  }

  /*
   * =====================================================
   * EMPRESA
   * =====================================================
   */

  const {
    data:
      company,
    error:
      companyError,
  } =
    await supabase
      .from(
        "companies"
      )
      .select(`
        id,
        name,
        active
      `)
      .eq(
        "id",
        input.companyId
      )
      .maybeSingle();

  if (
    companyError ||
    !company ||
    !company.active
  ) {
    return {
      success: false,

      error:
        "Empresa inválida ou inativa.",
    };
  }

  /*
   * =====================================================
   * CLIENTE
   * =====================================================
   */

  const {
    data:
      client,
    error:
      clientError,
  } =
    await supabase
      .from(
        "clients"
      )
      .select(`
        id,
        name,
        active
      `)
      .eq(
        "id",
        input.clientId
      )
      .maybeSingle();

  if (
    clientError ||
    !client ||
    client.active ===
      false
  ) {
    return {
      success: false,

      error:
        "Cliente inválido ou inativo.",
    };
  }

  /*
   * =====================================================
   * CONFIGURAÇÃO PADRÃO DE COMISSÃO
   * =====================================================
   */

  const {
    data:
      responsibleSetting,
    error:
      responsibleSettingError,
  } =
    await supabase
      .from(
        "seller_settings"
      )
      .select(`
        commission_percentage
      `)
      .eq(
        "user_id",
        responsibleUserId
      )
      .eq(
        "company_id",
        input.companyId
      )
      .eq(
        "active",
        true
      )
      .maybeSingle();

  if (
    !isCourtesy &&
    (
      responsibleSettingError ||
      !responsibleSetting
    )
  ) {
    return {
      success: false,

      error:
        "Seu usuário não está configurado para receber comissão nesta empresa.",
    };
  }

  const sellerDefaultPercentage =
    Number(
      responsibleSetting
        ?.commission_percentage ??
        0
    );

  if (
    !Number.isFinite(
      sellerDefaultPercentage
    ) ||
    sellerDefaultPercentage <
      0 ||
    sellerDefaultPercentage >
      100
  ) {
    return {
      success: false,

      error:
        "O percentual padrão de comissão do usuário é inválido.",
    };
  }

  /*
   * =====================================================
   * PRODUTO / COMISSÃO
   * =====================================================
   *
   * REGRA:
   *
   * Sem produto
   * → comissão padrão do vendedor.
   *
   * Produto com NULL
   * → comissão padrão do vendedor.
   *
   * Produto com 0
   * → não gera comissão principal.
   *
   * Produto com percentual
   * → usa percentual do produto.
   */

  let validatedProductId:
    string | null =
    null;

  let productName:
    string | null =
    null;

  let commissionPercentage =
    sellerDefaultPercentage;

  if (
    input.productId
  ) {
    const {
      data:
        product,
      error:
        productError,
    } =
      await supabase
        .from(
          "products"
        )
        .select(`
          id,
          company_id,
          name,
          commission_percentage,
          active
        `)
        .eq(
          "id",
          input.productId
        )
        .eq(
          "company_id",
          input.companyId
        )
        .maybeSingle();

    if (
      productError ||
      !product ||
      !product.active
    ) {
      return {
        success: false,

        error:
          "Produto ou serviço inválido.",
      };
    }

    validatedProductId =
      product.id;

    productName =
      product.name;

    if (
      product
        .commission_percentage !==
      null
    ) {
      commissionPercentage =
        Number(
          product
            .commission_percentage
        );
    }
  }

  if (
    !Number.isFinite(
      commissionPercentage
    ) ||
    commissionPercentage <
      0 ||
    commissionPercentage >
      100
  ) {
    return {
      success: false,

      error:
        "Percentual de comissão inválido.",
    };
  }

  /*
   * TV Indoor: comissão calculada sobre 50% do valor (ver
   * TV_INDOOR_COMMISSION_BASE_FACTOR acima).
   */
  const commissionBaseFactor =
    validatedProductId ===
    TV_INDOOR_PRODUCT_ID
      ? TV_INDOOR_COMMISSION_BASE_FACTOR
      : 1;

  const commissionBaseAmount =
    roundMoney(
      input.value *
        commissionBaseFactor
    );

  const commissionAmount =
    isCourtesy
      ? 0
      : roundMoney(
          commissionBaseAmount *
            (
              commissionPercentage /
              100
            )
        );

  /*
   * =====================================================
   * VALIDAR TVs
   * =====================================================
   */

  let validTvIds:
    string[] =
    [];

  if (
    input.companyId ===
    POTTENCIALIZA_COMPANY_ID
  ) {
    const requestedTvIds =
      [
        ...new Set(
          input.tvIds ??
            []
        ),
      ];

    if (
      requestedTvIds.length >
      0
    ) {
      const {
        data:
          validTvs,
        error:
          tvError,
      } =
        await supabase
          .from(
            "pottencializa_tvs"
          )
          .select(`
            id
          `)
          .eq(
            "company_id",
            POTTENCIALIZA_COMPANY_ID
          )
          .eq(
            "active",
            true
          )
          .in(
            "id",
            requestedTvIds
          );

      if (
        tvError
      ) {
        console.error(
          "Erro ao validar TVs:",
          tvError
        );

        return {
          success: false,

          error:
            "Não foi possível validar as TVs selecionadas.",
        };
      }

      validTvIds =
        (
          validTvs ??
          []
        ).map(
          (
            tv
          ) =>
            tv.id
        );

      if (
        validTvIds.length !==
        requestedTvIds.length
      ) {
        return {
          success: false,

          error:
            "Uma ou mais TVs selecionadas são inválidas ou estão inativas.",
        };
      }
    }
  }

  /*
   * =====================================================
   * FORMA DE PAGAMENTO
   * =====================================================
   */

  let paymentMethod: {
    id: string;
    name: string;
  } | null = null;

  if (!isCourtesy) {
    const {
      data:
        paymentMethodRow,
      error:
        paymentMethodError,
    } =
      await supabase
        .from(
          "payment_methods"
        )
        .select(`
          id,
          name,
          active
        `)
        .eq(
          "id",
          input.paymentMethodId
        )
        .eq(
          "active",
          true
        )
        .maybeSingle();

    if (
      paymentMethodError ||
      !paymentMethodRow
    ) {
      return {
        success: false,

        error:
          "Forma de pagamento inválida.",
      };
    }

    paymentMethod = paymentMethodRow;
  }

  /*
   * =====================================================
   * CRIAR CONTRATO
   * =====================================================
   *
   * IMPORTANTE:
   *
   * O contrato NÃO recebe nenhuma
   * informação sobre edição.
   *
   * O vínculo com jornal/caderno/
   * posição será feito posteriormente,
   * dentro da edição.
   */

  const {
    data:
      contract,
    error:
      contractError,
  } =
    await supabase
      .from(
        "contracts"
      )
      .insert({
        client_id:
          input.clientId,

        company_id:
          input.companyId,

        product_id:
          validatedProductId,

        responsible_user_id:
          responsibleUserId,

        title:
          input.title.trim(),

        start_date:
          input.startDate,

        end_date:
          input.endDate ||
          null,

        value:
          contractValue,

        billing_frequency:
          input.billingFrequency,

        status:
          "active",

        auto_renew:
          input.autoRenew,

        payment_method_id:
          isCourtesy
            ? null
            : input.paymentMethodId,

        invoice_mode:
          input.invoiceMode ===
          "per_installment"
            ? "per_installment"
            : "single",

        installments:
          isCourtesy
            ? 1
            : input.installments,

        first_due_date:
          isCourtesy
            ? input.startDate
            : input.firstDueDate,

        notes:
          [
            input.notes?.trim() || null,
            isCourtesy
              ? "Cortesia — assinatura sem cobrança."
              : null,
          ]
            .filter(Boolean)
            .join(" ") || null,
      })
      .select(`
        id
      `)
      .single();

  if (
    contractError ||
    !contract
  ) {
    console.error(
      "Erro ao criar contrato:",
      contractError
    );

    return {
      success: false,

      error:
        contractError
          ?.message ??
        "Não foi possível criar o contrato.",
    };
  }

  /*
   * =====================================================
   * COMISSÕES
   * =====================================================
   */

  const commissionRows: {
    contract_id:
      string;

    beneficiary_user_id:
      string;

    source_user_id:
      string;

    percentage:
      number;

    base_amount:
      number;

    amount:
      number;

    amount_released:
      number;

    amount_paid:
      number;

    status:
      string;

    paid_at:
      string | null;
  }[] =
    [];

  /*
   * COMISSÃO PRINCIPAL
   */

  if (
    commissionPercentage >
      0 &&
    commissionAmount >
      0
  ) {
    commissionRows.push({
      contract_id:
        contract.id,

      beneficiary_user_id:
        responsibleUserId,

      source_user_id:
        responsibleUserId,

      percentage:
        commissionPercentage,

      base_amount:
        commissionBaseAmount,

      amount:
        commissionAmount,

      amount_released:
        0,

      amount_paid:
        0,

      status:
        "pending",

      paid_at:
        null,
    });
  }

  /*
   * =====================================================
   * OVERRIDES
   * =====================================================
   */

  const {
    data:
      overrideRules,
    error:
      overrideRulesError,
  } =
    await supabase
      .from(
        "seller_override_rules"
      )
      .select(`
        beneficiary_user_id,
        percentage
      `)
      .eq(
        "company_id",
        input.companyId
      )
      .eq(
        "source_user_id",
        responsibleUserId
      )
      .eq(
        "active",
        true
      );

  if (
    overrideRulesError
  ) {
    console.error(
      "Erro ao carregar overrides:",
      overrideRulesError
    );

    await rollbackContract(
      supabase,
      contract.id
    );

    return {
      success: false,

      error:
        "Não foi possível consultar as regras adicionais de comissão.",
    };
  }

  for (
    const rule of
      isCourtesy
        ? []
        : overrideRules ??
          []
  ) {
    const percentage =
      Number(
        rule.percentage ??
          0
      );

    if (
      !Number.isFinite(
        percentage
      ) ||
      percentage <=
        0 ||
      rule
        .beneficiary_user_id ===
        responsibleUserId
    ) {
      continue;
    }

    const amount =
      roundMoney(
        commissionBaseAmount *
          (
            percentage /
            100
          )
      );

    if (
      amount <=
      0
    ) {
      continue;
    }

    commissionRows.push({
      contract_id:
        contract.id,

      beneficiary_user_id:
        rule
          .beneficiary_user_id,

      source_user_id:
        responsibleUserId,

      percentage,

      base_amount:
        commissionBaseAmount,

      amount,

      amount_released:
        0,

      amount_paid:
        0,

      status:
        "pending",

      paid_at:
        null,
    });
  }

  /*
   * =====================================================
   * GRAVAR COMISSÕES
   * =====================================================
   */

  if (
    commissionRows.length >
    0
  ) {
    const {
      error:
        commissionError,
    } =
      await supabase
        .from(
          "contract_commissions"
        )
        .insert(
          commissionRows
        );

    if (
      commissionError
    ) {
      console.error(
        "Erro ao gerar comissões:",
        commissionError
      );

      await rollbackContract(
        supabase,
        contract.id
      );

      return {
        success: false,

        error:
          commissionError.message,
      };
    }
  }

  /*
   * =====================================================
   * VINCULAR TVs
   * =====================================================
   */

  if (
    input.companyId ===
      POTTENCIALIZA_COMPANY_ID &&
    validTvIds.length >
      0
  ) {
    const {
      error:
        tvLinkError,
    } =
      await supabase
        .from(
          "contract_tvs"
        )
        .insert(
          validTvIds.map(
            (
              tvId
            ) => ({
              contract_id:
                contract.id,

              tv_id:
                tvId,
            })
          )
        );

    if (
      tvLinkError
    ) {
      console.error(
        "Erro ao vincular TVs:",
        tvLinkError
      );

      await rollbackContract(
        supabase,
        contract.id
      );

      return {
        success: false,

        error:
          tvLinkError.message,
      };
    }
  }

  /*
   * =====================================================
   * FINANCEIRO / PARCELAS
   * =====================================================
   */

  const today =
    new Date()
      .toISOString()
      .slice(
        0,
        10
      );

  try {
    for (
      let index =
        0;
      !isCourtesy &&
      index <
        input.installments;
      index++
    ) {
      const installmentNumber =
        index +
        1;

      const dueDate =
        validatedInstallmentDues[
          index
        ];

      const amount =
        validatedInstallmentValues[
          index
        ];

      const financialStatus =
        dueDate <
        today
          ? "overdue"
          : "pending";

      /*
       * FINANCEIRO
       */

      const {
        data:
          financialEntry,
        error:
          financialError,
      } =
        await supabase
          .from(
            "financial_entries"
          )
          .insert({
            company_id:
              input.companyId,

            type:
              "income",

            client_id:
              input.clientId,

            supplier_id:
              null,

            contract_id:
              contract.id,

            product_id:
              validatedProductId,

            category_id:
              null,

            cost_center_id:
              null,

            financial_account_id:
              null,

            description:
              `${input.title.trim()} - Parcela ${installmentNumber}/${input.installments}`,

            document_number:
              null,

            competence_date:
              input.startDate,

            issue_date:
              today,

            due_date:
              dueDate,

            amount,

            amount_paid:
              0,

            interest:
              0,

            fine:
              0,

            discount:
              0,

            status:
              financialStatus,

            recurring:
              false,

            recurrence_frequency:
              null,

            invoice_issued:
              false,

            invoice_number:
              null,

            invoice_issued_at:
              null,

            charge_sent:
              false,

            charge_sent_at:
              null,

            notes:
              [
                `Parcela ${installmentNumber}/${input.installments} do contrato ${contract.id}.`,

                `Forma de pagamento: ${paymentMethod?.name ?? "—"}.`,

                productName
                  ? `Produto/serviço: ${productName}.`
                  : null,
              ]
                .filter(
                  Boolean
                )
                .join(
                  " "
                ),
          })
          .select(`
            id
          `)
          .single();

      if (
        financialError ||
        !financialEntry
      ) {
        throw new Error(
          financialError
            ?.message ??
            `Erro ao gerar a parcela ${installmentNumber}.`
        );
      }

      /*
       * PARCELA DO CONTRATO
       */

      const {
        error:
          installmentError,
      } =
        await supabase
          .from(
            "contract_installments"
          )
          .insert({
            contract_id:
              contract.id,

            installment_number:
              installmentNumber,

            due_date:
              dueDate,

            amount,

            financial_entry_id:
              financialEntry.id,
          });

      if (
        installmentError
      ) {
        throw new Error(
          installmentError.message
        );
      }
    }
  } catch (
    error
  ) {
    console.error(
      "Erro ao gerar parcelas:",
      error
    );

    /*
     * Limpa financeiro criado
     * antes do rollback.
     */

    const {
      error:
        financialCleanupError,
    } =
      await supabase
        .from(
          "financial_entries"
        )
        .delete()
        .eq(
          "contract_id",
          contract.id
        );

    if (
      financialCleanupError
    ) {
      console.error(
        "Erro ao limpar financeiro:",
        financialCleanupError
      );
    }

    await rollbackContract(
      supabase,
      contract.id
    );

    return {
      success: false,

      error:
        error instanceof
        Error
          ? `Não foi possível concluir o contrato: ${error.message}`
          : "Não foi possível gerar as parcelas do contrato.",
    };
  }

  /*
   * =====================================================
   * ROTA DE ENTREGA (opcional)
   * =====================================================
   *
   * Falha aqui NÃO desfaz o contrato — só registra no log.
   * O cliente pode ser adicionado à rota manualmente depois.
   */

  if (input.deliveryRouteId) {
    try {
      const {
        data: route,
      } = await supabase
        .from("delivery_routes")
        .select("id, company_id, active")
        .eq("id", input.deliveryRouteId)
        .maybeSingle();

      if (
        route &&
        route.company_id ===
          input.companyId &&
        route.active !== false
      ) {
        const {
          data: primaryAddress,
        } = await supabase
          .from("client_addresses")
          .select(
            "id, is_primary, street, number"
          )
          .eq("client_id", input.clientId)
          .order("is_primary", {
            ascending: false,
          })
          .limit(1)
          .maybeSingle();

        const { added, errors } =
          await addStopsInGeographicOrder(
            supabase,
            route.id,
            [
              {
                clientId: input.clientId,
                addressId:
                  primaryAddress?.id ??
                  null,
                street:
                  primaryAddress?.street ??
                  null,
                number:
                  primaryAddress?.number ??
                  null,
              },
            ]
          );

        if (errors.length > 0) {
          console.error(
            "Contrato criado, mas houve erro ao vincular/reordenar a rota:",
            errors
          );
        }

        if (added > 0) {
          revalidatePath(
            `/rotas/${route.id}`
          );
          revalidatePath(
            `/rotas/${route.id}/assinantes`
          );
          revalidatePath(
            `/rotas/${route.id}/imprimir`
          );
        }
      }
    } catch (routeError) {
      console.error(
        "Erro ao vincular cliente à rota de entrega:",
        routeError
      );
    }
  }

  /*
   * =====================================================
   * REVALIDAÇÃO
   * =====================================================
   */

  revalidatePath(
    "/contratos"
  );

  revalidatePath(
    `/contratos/${contract.id}`
  );

  revalidatePath(
    `/clientes/${input.clientId}`
  );

  revalidatePath(
    "/financeiro"
  );

  revalidatePath(
    "/financeiro/receber"
  );

  revalidatePath(
    "/comissoes"
  );

  return {
    success: true,

    contractId:
      contract.id,
  };
}

/*
 * =====================================================
 * ROLLBACK
 * =====================================================
 */

async function rollbackContract(
  supabase: ReturnType<
    typeof createAdminClient
  >,
  contractId:
    string
) {
  /*
   * TVs
   */

  const {
    error:
      tvError,
  } =
    await supabase
      .from(
        "contract_tvs"
      )
      .delete()
      .eq(
        "contract_id",
        contractId
      );

  if (
    tvError
  ) {
    console.error(
      "Erro ao limpar TVs no rollback:",
      tvError
    );
  }

  /*
   * COMISSÕES
   */

  const {
    error:
      commissionError,
  } =
    await supabase
      .from(
        "contract_commissions"
      )
      .delete()
      .eq(
        "contract_id",
        contractId
      );

  if (
    commissionError
  ) {
    console.error(
      "Erro ao limpar comissões no rollback:",
      commissionError
    );
  }

  /*
   * PARCELAS
   */

  const {
    error:
      installmentError,
  } =
    await supabase
      .from(
        "contract_installments"
      )
      .delete()
      .eq(
        "contract_id",
        contractId
      );

  if (
    installmentError
  ) {
    console.error(
      "Erro ao limpar parcelas no rollback:",
      installmentError
    );
  }

  /*
   * CONTRATO
   */

  const {
    error:
      contractError,
  } =
    await supabase
      .from(
        "contracts"
      )
      .delete()
      .eq(
        "id",
        contractId
      );

  if (
    contractError
  ) {
    console.error(
      "Erro ao remover contrato no rollback:",
      contractError
    );
  }
}

/*
 * =====================================================
 * DISTRIBUIR VALOR DAS PARCELAS
 * =====================================================
 */

function distributeAmount(
  total:
    number,
  installments:
    number
) {
  const totalInCents =
    Math.round(
      total *
        100
    );

  const base =
    Math.floor(
      totalInCents /
        installments
    );

  const remainder =
    totalInCents %
    installments;

  return Array.from(
    {
      length:
        installments,
    },
    (
      _,
      index
    ) => {
      const cents =
        base +
        (
          index <
          remainder
            ? 1
            : 0
        );

      return (
        cents /
        100
      );
    }
  );
}

/*
 * =====================================================
 * ARREDONDAMENTO
 * =====================================================
 */

function roundMoney(
  value:
    number
) {
  return (
    Math.round(
      (
        Number(
          value
        ) +
        Number.EPSILON
      ) *
        100
    ) /
    100
  );
}

/*
 * =====================================================
 * FORMAS DE PAGAMENTO PARA O CONTRATO
 * =====================================================
 *
 * O vendedor não tem acesso ao módulo financeiro, então
 * a leitura direta de `payment_methods` no navegador é
 * bloqueada por RLS. Aqui devolvemos as formas de
 * recebimento ativas via service role, exigindo apenas
 * permissão de criar contrato.
 */
export type ContractPaymentMethod = {
  id: string;
  name: string;
  code: string;
  use_for: string;
};

export async function getContractPaymentMethods(): Promise<
  ContractPaymentMethod[]
> {
  await requireModulePermission(
    "contracts",
    "create"
  );

  const adminDb = createAdminClient();

  const { data, error } = await adminDb
    .from("payment_methods")
    .select(`
      id,
      name,
      code,
      use_for
    `)
    .eq("active", true)
    .in("use_for", ["income", "both"])
    .order("name");

  if (error) {
    console.error(
      "Erro ao carregar formas de pagamento:",
      error
    );

    return [];
  }

  return (data ?? []) as ContractPaymentMethod[];
}

/*
 * =====================================================
 * DADOS DE REFERÊNCIA DO FORMULÁRIO DE CONTRATO
 * =====================================================
 *
 * Clientes, empresas, produtos, formas de pagamento, TVs,
 * rotas e configs de comissão do vendedor logado.
 *
 * Tudo via service role: o vendedor precisa apenas de
 * `contracts.create`. Sem isso, as RLS de `products`,
 * `payment_methods`, `delivery_routes` etc. (que exigem
 * os módulos financial / products / routes) deixariam as
 * listas vazias. O escopo de empresa é aplicado aqui
 * manualmente para não-admins.
 */
export type ContractFormData = {
  clients: {
    id: string;
    name: string;
    client_companies:
      | { company_id: string; status: string }[]
      | null;
  }[];
  companies: { id: string; name: string }[];
  products: {
    id: string;
    company_id: string;
    name: string;
    default_price: number | null;
    billing_frequency: string | null;
    commission_percentage:
      | number
      | string
      | null;
  }[];
  paymentMethods: ContractPaymentMethod[];
  tvs: {
    id: string;
    name: string;
    location: string | null;
  }[];
  routes: {
    id: string;
    name: string;
    company_id: string;
    region: string | null;
  }[];
  sellerSettings: {
    user_id: string;
    company_id: string;
    commission_percentage: number | string;
  }[];

  /*
   * Só preenchido para admin/gestor: opções de
   * responsável pelo contrato + se ele pode escolher
   * outra pessoa além de si mesmo.
   */
  currentUserId: string;
  canAssignResponsible: boolean;
  responsibleOptions: {
    id: string;
    name: string | null;
  }[];
};

/*
 * O Supabase/PostgREST limita cada select a 1000 linhas por
 * padrão. Com mais de 1000 clientes ativos, um .select() sem
 * paginação corta silenciosamente os últimos em ordem alfabética
 * (ex: "TURISMO SIVIERO" não aparecia na busca de cliente ao
 * renovar contrato - bug reportado em 30/09). Busca em páginas
 * até esgotar os resultados.
 */
async function fetchAllActiveClients(
  adminDb: ReturnType<typeof createAdminClient>
) {
  const pageSize = 1000;

  let allRows: ContractFormData["clients"] =
    [];

  let offset = 0;

  while (true) {
    const { data, error } =
      await adminDb
        .from("clients")
        .select(`
          id,
          name,
          client_companies (
            company_id,
            status
          )
        `)
        .eq("active", true)
        .order("name")
        .range(
          offset,
          offset + pageSize - 1
        );

    if (error) {
      return {
        data: allRows,
        error,
      };
    }

    allRows = allRows.concat(
      (data ??
        []) as ContractFormData["clients"]
    );

    if (
      !data ||
      data.length < pageSize
    ) {
      break;
    }

    offset += pageSize;
  }

  return {
    data: allRows,
    error: null,
  };
}

export async function getContractFormData(): Promise<ContractFormData> {
  const access = await requireModulePermission(
    "contracts",
    "create"
  );

  const isAdmin =
    access.profile.role === "admin";

  const canAssignResponsible =
    access.profile.role === "admin" ||
    access.profile.role === "manager";

  const scopedCompanyIds = isAdmin
    ? null
    : access.companyIds;

  const adminDb = createAdminClient();

  const [
    clientsResult,
    companiesResult,
    productsResult,
    paymentMethodsResult,
    tvsResult,
    routesResult,
    sellerSettingsResult,
    responsibleOptionsResult,
  ] = await Promise.all([
    fetchAllActiveClients(adminDb),

    adminDb
      .from("companies")
      .select(`
        id,
        name
      `)
      .eq("active", true)
      .order("name"),

    adminDb
      .from("products")
      .select(`
        id,
        company_id,
        name,
        default_price,
        billing_frequency,
        commission_percentage
      `)
      .eq("active", true)
      .order("name"),

    adminDb
      .from("payment_methods")
      .select(`
        id,
        name,
        code,
        use_for
      `)
      .eq("active", true)
      .in("use_for", ["income", "both"])
      .order("name"),

    adminDb
      .from("pottencializa_tvs")
      .select(`
        id,
        name,
        location
      `)
      .eq(
        "company_id",
        POTTENCIALIZA_COMPANY_ID
      )
      .eq("active", true)
      .order("name"),

    adminDb
      .from("delivery_routes")
      .select(`
        id,
        name,
        company_id,
        region
      `)
      .eq("active", true)
      .order("name"),

    canAssignResponsible
      ? adminDb
          .from("seller_settings")
          .select(`
            user_id,
            company_id,
            commission_percentage
          `)
          .eq("active", true)
      : adminDb
          .from("seller_settings")
          .select(`
            user_id,
            company_id,
            commission_percentage
          `)
          .eq("user_id", access.user.id)
          .eq("active", true),

    canAssignResponsible
      ? adminDb
          .from("user_profiles")
          .select("id, name")
          .eq("active", true)
          .order("name")
      : Promise.resolve({
          data: [],
          error: null,
        }),
  ]);

  for (const [label, result] of [
    ["clientes", clientsResult],
    ["empresas", companiesResult],
    ["produtos", productsResult],
    ["formas de pagamento", paymentMethodsResult],
    ["TVs", tvsResult],
    ["rotas", routesResult],
    ["comissões", sellerSettingsResult],
    ["responsáveis", responsibleOptionsResult],
  ] as const) {
    if (result.error) {
      console.error(
        `Erro ao carregar ${label} do formulário de contrato:`,
        result.error
      );
    }
  }

  const inScope = (companyId: string) =>
    !scopedCompanyIds ||
    scopedCompanyIds.includes(companyId);

  const clients = (
    (clientsResult.data ?? []) as ContractFormData["clients"]
  ).filter(
    (client) =>
      !scopedCompanyIds ||
      (client.client_companies ?? []).some(
        (relation) =>
          scopedCompanyIds.includes(
            relation.company_id
          )
      )
  );

  const companies = (
    (companiesResult.data ?? []) as ContractFormData["companies"]
  ).filter((company) => inScope(company.id));

  const products = (
    (productsResult.data ?? []) as ContractFormData["products"]
  ).filter((product) =>
    inScope(product.company_id)
  );

  const routes = (
    (routesResult.data ?? []) as ContractFormData["routes"]
  ).filter((route) => inScope(route.company_id));

  return {
    clients,
    companies,
    products,
    paymentMethods: (paymentMethodsResult.data ??
      []) as ContractPaymentMethod[],
    tvs: (tvsResult.data ??
      []) as ContractFormData["tvs"],
    routes,
    sellerSettings: (sellerSettingsResult.data ??
      []) as ContractFormData["sellerSettings"],
    currentUserId: access.user.id,
    canAssignResponsible,
    responsibleOptions:
      (responsibleOptionsResult.data ??
        []) as ContractFormData["responsibleOptions"],
  };
}