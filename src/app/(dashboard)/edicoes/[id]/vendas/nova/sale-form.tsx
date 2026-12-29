"use client";

import {
  useEffect,
  useMemo,
  useState,
  useTransition,
} from "react";

import {
  BadgePercent,
  CreditCard,
  FilePlus2,
  Lock,
  Plus,
  Save,
  Trash2,
  UserPlus,
} from "lucide-react";

import {
  useRouter,
} from "next/navigation";

import {
  createEditionSale,
  createWalkInClient,
} from "../actions";

import {
  buildDueDates,
  distributeAmount,
} from "@/app/lib/date-utils";

type Client = {
  id: string;
  name: string;
};

type Seller = {
  id: string;
  name: string | null;
  commissionPercentage: number;
};

type Product = {
  id: string;
  name: string;
  defaultPrice: number | null;
  commissionPercentage: number | null;
};

type Position = {
  id: string;
  positionCode: string;
  name: string;
  capacity: number | null;
  soldCount: number;
  manuallyBlocked: boolean;
  blockedReason: string | null;
  exhausted: boolean;
};

type Section = {
  id: string;
  name: string;
  description: string | null;
  salesGoal: number;
  positions: Position[];
};

type PaymentMethod = {
  id: string;
  name: string;
  code: string;
};

type SaleItem = {
  localId: string;

  productId: string;

  sectionId: string;

  adPositionId: string;

  description: string;

  sizeDescription: string;

  quantity: number;

  unitPrice: string;

  notes: string;
};

type Props = {
  editionId: string;

  clients: Client[];

  sellers: Seller[];

  products: Product[];

  sections: Section[];

  generalPositions: Position[];

  paymentMethods: PaymentMethod[];

  initialSellerId?: string;

  sellerLocked?: boolean;

  /* Caderno já escolhido nos anúncios */
  initialSectionId?: string;
};

function createEmptyItem(
  sectionId = ""
): SaleItem {
  return {
    localId:
      crypto.randomUUID(),

    productId:
      "",

    sectionId,

    adPositionId:
      "",

    description:
      "",

    sizeDescription:
      "",

    quantity:
      1,

    unitPrice:
      "",

    notes:
      "",
  };
}

export function SaleForm({
  editionId,
  clients,
  sellers,
  products,
  sections,
  generalPositions,
  paymentMethods,
  initialSellerId = "",
  sellerLocked = false,
  initialSectionId = "",
}: Props) {
  const router =
    useRouter();

  const [
    clientId,
    setClientId,
  ] =
    useState("");

  /*
   * Lista local: o cliente avulso criado aqui entra nela e já
   * fica selecionado, sem recarregar a página.
   */
  const [
    clientOptions,
    setClientOptions,
  ] = useState(clients);

  const [walkInOpen, setWalkInOpen] =
    useState(false);

  const [walkInName, setWalkInName] =
    useState("");

  const [walkInPhone, setWalkInPhone] =
    useState("");

  const [walkInDocument, setWalkInDocument] =
    useState("");

  const [walkInError, setWalkInError] =
    useState("");

  const [walkInSaving, setWalkInSaving] =
    useState(false);

  async function handleCreateWalkIn() {
    if (walkInSaving) {
      return;
    }

    if (walkInName.trim().length < 2) {
      setWalkInError("Informe o nome do cliente.");

      return;
    }

    setWalkInSaving(true);
    setWalkInError("");

    try {
      const result = await createWalkInClient({
        name: walkInName,
        phone: walkInPhone || null,
        cpfCnpj: walkInDocument || null,
      });

      if (!result.success) {
        setWalkInError(result.message);

        return;
      }

      setClientOptions((current) =>
        [...current, result.client].sort((a, b) =>
          a.name.localeCompare(b.name, "pt-BR")
        )
      );

      setClientId(result.client.id);
      setWalkInOpen(false);
      setWalkInName("");
      setWalkInPhone("");
      setWalkInDocument("");
    } catch (err) {
      console.error("Erro ao cadastrar cliente avulso:", err);

      setWalkInError(
        "Não foi possível cadastrar. Tente novamente."
      );
    } finally {
      setWalkInSaving(false);
    }
  }

  const [
    sellerUserId,
    setSellerUserId,
  ] =
    useState(
      initialSellerId
    );

  const [
    paymentMethodId,
    setPaymentMethodId,
  ] =
    useState("");

  const [
    installments,
    setInstallments,
  ] =
    useState(1);

  const [
    intervalDays,
    setIntervalDays,
  ] =
    useState(0);

  const [
    firstDueDate,
    setFirstDueDate,
  ] =
    useState("");

  const [
    schedule,
    setSchedule,
  ] =
    useState<
      {
        dueDate: string;
        amount: string;
      }[]
    >([]);

  const [
    notes,
    setNotes,
  ] =
    useState("");

  const [
    items,
    setItems,
  ] =
    useState<
      SaleItem[]
    >([
      createEmptyItem(
        initialSectionId
      ),
    ]);

  const [
    message,
    setMessage,
  ] =
    useState<{
      type:
        | "error"
        | "success";

      text: string;
    } | null>(
      null
    );

  const [
    isPending,
    startTransition,
  ] =
    useTransition();

  /*
   * =====================================================
   * VENDEDOR
   * =====================================================
   */

  const selectedSeller =
    sellers.find(
      (
        seller
      ) =>
        seller.id ===
        sellerUserId
    );

  const sellerCommissionPercentage =
    selectedSeller
      ?.commissionPercentage ??
    0;

  /*
   * =====================================================
   * TOTAIS
   * =====================================================
   */

  const subtotal =
    useMemo(
      () =>
        roundMoney(
          items.reduce(
            (
              total,
              item
            ) =>
              total +
              getItemTotal(
                item
              ),
            0
          )
        ),
      [
        items,
      ]
    );

  /*
   * Comissão agora é calculada
   * anúncio por anúncio.
   *
   * Produto com comissão definida:
   * usa comissão do produto.
   *
   * Produto com null:
   * usa comissão padrão do vendedor.
   *
   * Produto com 0:
   * não gera comissão.
   */

  const commissionAmount =
    useMemo(
      () =>
        roundMoney(
          items.reduce(
            (
              total,
              item
            ) => {
              const product =
                products.find(
                  (
                    product
                  ) =>
                    product.id ===
                    item.productId
                );

              const percentage =
                getItemCommissionPercentage(
                  product,
                  sellerCommissionPercentage
                );

              return (
                total +
                getItemTotal(
                  item
                ) *
                  (
                    percentage /
                    100
                  )
              );
            },
            0
          )
        ),
      [
        items,
        products,
        sellerCommissionPercentage,
      ]
    );

  /*
   * Percentual efetivo da venda.
   *
   * Exemplo:
   * venda = R$ 5.000
   * comissão = R$ 600
   *
   * taxa efetiva = 12%
   */

  const effectiveCommissionPercentage =
    subtotal >
    0
      ? roundPercentage(
          (
            commissionAmount /
            subtotal
          ) *
            100
        )
      : 0;

  /*
   * Recalcula o carnê (datas + valores) quando muda o
   * total, a quantidade, o 1º vencimento ou o intervalo.
   * Ajustes manuais em uma parcela permanecem até o
   * próximo recálculo.
   */
  useEffect(
    () => {
      const count = Math.max(
        installments,
        1
      );

      const amounts =
        subtotal > 0
          ? distributeAmount(
              subtotal,
              count
            )
          : Array.from(
              { length: count },
              () => 0
            );

      const dueDates = buildDueDates(
        firstDueDate,
        count,
        intervalDays
      );

      setSchedule(
        Array.from(
          { length: count },
          (_, index) => ({
            dueDate:
              dueDates[index] ?? "",
            amount: formatInputMoney(
              amounts[index] ?? 0
            ),
          })
        )
      );
    },
    [
      subtotal,
      installments,
      firstDueDate,
      intervalDays,
    ]
  );

  const scheduleTotal = roundMoney(
    schedule.reduce(
      (total, row) =>
        total + parseMoney(row.amount),
      0
    )
  );

  const scheduleBalanced =
    subtotal > 0 &&
    Math.abs(
      scheduleTotal - subtotal
    ) < 0.01;

  function updateScheduleRow(
    index: number,
    field: "dueDate" | "amount",
    value: string
  ) {
    setSchedule((current) =>
      current.map((row, itemIndex) =>
        itemIndex === index
          ? { ...row, [field]: value }
          : row
      )
    );
  }

  /*
   * =====================================================
   * ITENS
   * =====================================================
   */

  function updateItem(
    localId: string,
    field:
      keyof SaleItem,
    value:
      string | number
  ) {
    setItems(
      (
        current
      ) =>
        current.map(
          (
            item
          ) =>
            item.localId ===
            localId
              ? {
                  ...item,

                  [field]:
                    value,
                }
              : item
        )
    );
  }

  /*
   * =====================================================
   * PRODUTO
   * =====================================================
   */

  function changeProduct(
    localId: string,
    productId: string
  ) {
    const product =
      products.find(
        (
          product
        ) =>
          product.id ===
          productId
      );

    setItems(
      (
        current
      ) =>
        current.map(
          (
            item
          ) => {
            if (
              item.localId !==
              localId
            ) {
              return item;
            }

            /*
             * Ao selecionar o produto,
             * podemos preencher automaticamente
             * o nome e o valor padrão.
             *
             * Não sobrescrevemos caso o usuário
             * já tenha preenchido manualmente.
             */

            return {
              ...item,

              productId,

              description:
                item.description.trim()
                  ? item.description
                  : product?.name ??
                    "",

              unitPrice:
                item.unitPrice.trim()
                  ? item.unitPrice
                  : product?.defaultPrice !==
                      null &&
                    product?.defaultPrice !==
                      undefined
                  ? formatInputMoney(
                      product.defaultPrice
                    )
                  : "",
            };
          }
        )
    );

    setMessage(
      null
    );
  }

  function changeSection(
    localId: string,
    sectionId: string
  ) {
    setItems(
      (
        current
      ) =>
        current.map(
          (
            item
          ) =>
            item.localId ===
            localId
              ? {
                  ...item,

                  sectionId,

                  /*
                   * A posição anterior
                   * pode pertencer a
                   * outro contexto.
                   */

                  adPositionId:
                    "",
                }
              : item
        )
    );
  }

  function addItem() {
    setItems(
      (
        current
      ) => [
        ...current,

        createEmptyItem(
          initialSectionId
        ),
      ]
    );

    setMessage(
      null
    );
  }

  function removeItem(
    localId: string
  ) {
    if (
      items.length ===
      1
    ) {
      setMessage({
        type:
          "error",

        text:
          "A venda precisa ter pelo menos um anúncio.",
      });

      return;
    }

    setItems(
      (
        current
      ) =>
        current.filter(
          (
            item
          ) =>
            item.localId !==
            localId
        )
    );
  }

  /*
   * =====================================================
   * SALVAR
   * =====================================================
   */

  function handleSubmit(
    event:
      React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    setMessage(
      null
    );

    if (
      !clientId
    ) {
      setMessage({
        type:
          "error",

        text:
          "Selecione o cliente.",
      });

      return;
    }

    if (
      !sellerUserId
    ) {
      setMessage({
        type:
          "error",

        text:
          "Selecione o vendedor.",
      });

      return;
    }

    if (
      !paymentMethodId
    ) {
      setMessage({
        type:
          "error",

        text:
          "Selecione a forma de pagamento.",
      });

      return;
    }

    if (
      !Number.isInteger(
        installments
      ) ||
      installments <
        1
    ) {
      setMessage({
        type:
          "error",

        text:
          "Informe uma quantidade válida de parcelas.",
      });

      return;
    }

    if (
      !firstDueDate
    ) {
      setMessage({
        type:
          "error",

        text:
          "Informe o primeiro vencimento.",
      });

      return;
    }

    for (
      let index = 0;
      index <
      items.length;
      index++
    ) {
      const item =
        items[
          index
        ];

      /*
       * PRODUTO AGORA É OBRIGATÓRIO.
       */

      if (
        !item.productId
      ) {
        setMessage({
          type:
            "error",

          text:
            `Selecione o produto ou serviço do anúncio ${index + 1}.`,
        });

        return;
      }

      const product =
        products.find(
          (
            product
          ) =>
            product.id ===
            item.productId
        );

      if (
        !product
      ) {
        setMessage({
          type:
            "error",

          text:
            `O produto ou serviço do anúncio ${index + 1} não é válido.`,
        });

        return;
      }

      if (
        !item.description
          .trim()
      ) {
        setMessage({
          type:
            "error",

          text:
            `Informe a descrição do anúncio ${index + 1}.`,
        });

        return;
      }

      /*
       * CADERNO NÃO É
       * OBRIGATÓRIO.
       */

      if (
        !item.adPositionId
      ) {
        setMessage({
          type:
            "error",

          text:
            `Selecione a posição do anúncio ${index + 1}.`,
        });

        return;
      }

      if (
        !item.sizeDescription
          .trim()
      ) {
        setMessage({
          type:
            "error",

          text:
            `Informe o tamanho do anúncio ${index + 1}.`,
        });

        return;
      }

      if (
        item.quantity <
        1
      ) {
        setMessage({
          type:
            "error",

          text:
            `Informe uma quantidade válida no anúncio ${index + 1}.`,
        });

        return;
      }

      const unitPrice =
        parseMoney(
          item.unitPrice
        );

      if (
        !Number.isFinite(
          unitPrice
        ) ||
        unitPrice <
          0
      ) {
        setMessage({
          type:
            "error",

          text:
            `Informe um valor válido no anúncio ${index + 1}.`,
        });

        return;
      }

      const selectedSection =
        item.sectionId
          ? sections.find(
              (
                section
              ) =>
                section.id ===
                item.sectionId
            )
          : null;

      const availablePositions =
        selectedSection
          ?.positions ??
        generalPositions;

      const position =
        availablePositions.find(
          (
            position
          ) =>
            position.id ===
            item.adPositionId
        );

      if (
        !position
      ) {
        setMessage({
          type:
            "error",

          text:
            `A posição do anúncio ${index + 1} não é válida.`,
        });

        return;
      }

      if (
        position.manuallyBlocked
      ) {
        setMessage({
          type:
            "error",

          text:
            `A posição "${position.name}" está bloqueada.`,
        });

        return;
      }

      if (
        position.exhausted
      ) {
        setMessage({
          type:
            "error",

          text:
            `A posição "${position.name}" está esgotada.`,
        });

        return;
      }
    }

    /*
     * Venda de valor zero (permuta/cortesia): não tem parcelas
     * nem conta a receber, então não valida o parcelamento.
     */
    const zeroValue =
      subtotal <= 0;

    if (
      !zeroValue &&
      (schedule.length !==
        installments ||
        schedule.some(
          (row) => !row.dueDate
        ))
    ) {
      setMessage({
        type: "error",
        text: "Informe a data de vencimento de todas as parcelas.",
      });

      return;
    }

    if (!zeroValue && !scheduleBalanced) {
      setMessage({
        type: "error",
        text: `A soma das parcelas precisa ser ${formatCurrency(
          subtotal
        )}.`,
      });

      return;
    }

    startTransition(
      async () => {
        const result =
          await createEditionSale({
            editionId,

            clientId,

            sellerUserId,

            paymentMethodId,

            installments,

            firstDueDate,

            installmentSchedule:
              zeroValue
                ? []
                : schedule.map((row) => ({
                    dueDate: row.dueDate,
                    amount: parseMoney(
                      row.amount
                    ),
                  })),

            notes:
              notes.trim() ||
              null,

            items:
              items.map(
                (
                  item
                ) => ({
                  productId:
                    item.productId,

                  sectionId:
                    item.sectionId ||
                    null,

                  adPositionId:
                    item.adPositionId,

                  description:
                    item.description.trim(),

                  sizeDescription:
                    item.sizeDescription.trim(),

                  quantity:
                    item.quantity,

                  unitPrice:
                    parseMoney(
                      item.unitPrice
                    ),

                  notes:
                    item.notes.trim() ||
                    null,
                })
              ),
          });

        if (
          !result.success
        ) {
          setMessage({
            type:
              "error",

            text:
              result.message ??
              "Não foi possível registrar a venda.",
          });

          return;
        }

        router.push(
          initialSectionId
            ? `/edicoes/${editionId}#caderno-${initialSectionId}`
            : `/edicoes/${editionId}`
        );

        router.refresh();
      }
    );
  }

  return (
    <form
      onSubmit={
        handleSubmit
      }
      className="mt-8"
    >
      {/* =================================================
          DADOS
         ================================================= */}

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="font-semibold text-slate-900">
          Dados da venda
        </h2>

        <p className="mt-1 text-sm text-slate-500">
          Selecione o cliente e o responsável pela venda.
        </p>

        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <div>
            <label className="text-sm font-medium text-slate-700">
              Cliente
            </label>

            <select
              value={
                clientId
              }
              onChange={(
                event
              ) =>
                setClientId(
                  event.target
                    .value
                )
              }
              className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none transition focus:border-[#15704f]"
            >
              <option value="">
                Selecione o cliente
              </option>

              {clientOptions.map(
                (
                  client
                ) => (
                  <option
                    key={
                      client.id
                    }
                    value={
                      client.id
                    }
                  >
                    {
                      client.name
                    }
                  </option>
                )
              )}
            </select>

            {!walkInOpen ? (
              <button
                type="button"
                onClick={() => {
                  setWalkInError("");
                  setWalkInOpen(true);
                }}
                className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-[#15704f] hover:underline"
              >
                <UserPlus className="h-4 w-4" />
                Cliente avulso (sem cadastro completo)
              </button>
            ) : (
              <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50/50 p-4">
                <p className="text-sm font-medium text-slate-800">
                  Cliente avulso
                </p>

                <p className="mt-0.5 text-xs text-slate-500">
                  Pra quem anuncia uma vez só. Só o nome é
                  obrigatório; dá pra completar o cadastro
                  depois em Clientes.
                </p>

                <div className="mt-3 space-y-2">
                  <input
                    type="text"
                    value={walkInName}
                    onChange={(event) =>
                      setWalkInName(event.target.value)
                    }
                    disabled={walkInSaving}
                    maxLength={200}
                    placeholder="Nome do cliente *"
                    aria-label="Nome do cliente avulso"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none transition focus:border-[#15704f]"
                  />

                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={walkInPhone}
                      onChange={(event) =>
                        setWalkInPhone(event.target.value)
                      }
                      disabled={walkInSaving}
                      maxLength={40}
                      placeholder="Telefone (opcional)"
                      aria-label="Telefone do cliente avulso"
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none transition focus:border-[#15704f]"
                    />

                    <input
                      type="text"
                      value={walkInDocument}
                      onChange={(event) =>
                        setWalkInDocument(event.target.value)
                      }
                      disabled={walkInSaving}
                      maxLength={30}
                      placeholder="CPF/CNPJ (opcional)"
                      aria-label="CPF ou CNPJ do cliente avulso"
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none transition focus:border-[#15704f]"
                    />
                  </div>
                </div>

                {walkInError && (
                  <p className="mt-2 text-sm text-red-600">
                    {walkInError}
                  </p>
                )}

                <div className="mt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setWalkInOpen(false)}
                    disabled={walkInSaving}
                    className="h-9 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Cancelar
                  </button>

                  <button
                    type="button"
                    onClick={handleCreateWalkIn}
                    disabled={walkInSaving}
                    className="h-9 rounded-xl bg-[#15704f] px-4 text-sm font-semibold text-white hover:bg-[#105c41] disabled:opacity-60"
                  >
                    {walkInSaving
                      ? "Salvando..."
                      : "Usar este cliente"}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="text-sm font-medium text-slate-700">
              Vendedor
            </label>

            <select
              value={
                sellerUserId
              }
              disabled={
                sellerLocked
              }
              onChange={(
                event
              ) =>
                setSellerUserId(
                  event.target
                    .value
                )
              }
              className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none transition focus:border-[#15704f] disabled:cursor-not-allowed disabled:bg-slate-50"
            >
              <option value="">
                Selecione o vendedor
              </option>

              {sellers.map(
                (
                  seller
                ) => (
                  <option
                    key={
                      seller.id
                    }
                    value={
                      seller.id
                    }
                  >
                    {seller.name ??
                      "Vendedor"}
                  </option>
                )
              )}
            </select>

            {selectedSeller && (
              <p className="mt-1 text-xs text-slate-400">
                Comissão padrão do vendedor:{" "}
                {formatPercentage(
                  selectedSeller
                    .commissionPercentage
                )}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* =================================================
          ANÚNCIOS
         ================================================= */}

      <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 px-6 py-5 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <FilePlus2 className="h-5 w-5 text-[#15704f]" />

              <h2 className="font-semibold text-slate-900">
                Anúncios da venda
              </h2>
            </div>

            <p className="mt-1 text-sm text-slate-500">
              Cada anúncio pode possuir uma regra de comissão diferente conforme o produto ou serviço.
            </p>
          </div>

          <button
            type="button"
            onClick={
              addItem
            }
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600 transition hover:border-[#15704f] hover:text-[#15704f]"
          >
            <Plus className="h-4 w-4" />

            Adicionar anúncio
          </button>
        </div>

        <div className="space-y-5 p-6">
          {items.map(
            (
              item,
              index
            ) => {
              const itemTotal =
                getItemTotal(
                  item
                );

              const selectedProduct =
                products.find(
                  (
                    product
                  ) =>
                    product.id ===
                    item.productId
                );

              const itemCommissionPercentage =
                getItemCommissionPercentage(
                  selectedProduct,
                  sellerCommissionPercentage
                );

              const itemCommissionAmount =
                roundMoney(
                  itemTotal *
                    (
                      itemCommissionPercentage /
                      100
                    )
                );

              const selectedSection =
                item.sectionId
                  ? sections.find(
                      (
                        section
                      ) =>
                        section.id ===
                        item.sectionId
                    )
                  : null;

              const positions =
                selectedSection
                  ?.positions ??
                generalPositions;

              const selectedPosition =
                positions.find(
                  (
                    position
                  ) =>
                    position.id ===
                    item.adPositionId
                );

              return (
                <div
                  key={
                    item.localId
                  }
                  className="rounded-2xl border border-slate-200"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-5 py-4">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        Anúncio{" "}
                        {
                          index +
                          1
                        }
                      </p>

                      <p className="mt-0.5 text-xs text-slate-400">
                        {itemTotal >
                        0
                          ? formatCurrency(
                              itemTotal
                            )
                          : "Informe os dados do anúncio"}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        removeItem(
                          item.localId
                        )
                      }
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="p-5">
                    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">

                      {/* PRODUTO */}

                      <div>
                        <label className="text-sm font-medium text-slate-700">
                          Produto ou serviço
                        </label>

                        <select
                          value={
                            item.productId
                          }
                          onChange={(
                            event
                          ) =>
                            changeProduct(
                              item.localId,
                              event.target
                                .value
                            )
                          }
                          className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#15704f]"
                        >
                          <option value="">
                            Selecione
                          </option>

                          {products.map(
                            (
                              product
                            ) => (
                              <option
                                key={
                                  product.id
                                }
                                value={
                                  product.id
                                }
                              >
                                {
                                  product.name
                                }
                              </option>
                            )
                          )}
                        </select>

                        {selectedProduct && (
                          <div className="mt-2 rounded-lg bg-slate-50 px-3 py-2">
                            <p className="text-xs text-slate-500">
                              Comissão:{" "}
                              <span className="font-semibold text-slate-700">
                                {formatPercentage(
                                  itemCommissionPercentage
                                )}
                              </span>

                              {selectedProduct.commissionPercentage ===
                              null
                                ? " — padrão do vendedor"
                                : selectedProduct.commissionPercentage ===
                                  0
                                ? " — sem comissão"
                                : " — definida no produto"}
                            </p>
                          </div>
                        )}
                      </div>

                      {/* DESCRIÇÃO */}

                      <div className="md:col-span-1 xl:col-span-2">
                        <label className="text-sm font-medium text-slate-700">
                          Descrição do anúncio
                        </label>

                        <input
                          type="text"
                          value={
                            item.description
                          }
                          onChange={(
                            event
                          ) =>
                            updateItem(
                              item.localId,
                              "description",
                              event.target
                                .value
                            )
                          }
                          placeholder="Ex.: Anúncio institucional"
                          className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#15704f]"
                        />
                      </div>

                      {/* CADERNO */}

                      <div>
                        <label className="text-sm font-medium text-slate-700">
                          Caderno
                          <span className="ml-1 font-normal text-slate-400">
                            (opcional)
                          </span>
                        </label>

                        <select
                          value={
                            item.sectionId
                          }
                          onChange={(
                            event
                          ) =>
                            changeSection(
                              item.localId,
                              event.target
                                .value
                            )
                          }
                          className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#15704f]"
                        >
                          <option value="">
                            Sem caderno — geral da edição
                          </option>

                          {sections.map(
                            (
                              section
                            ) => (
                              <option
                                key={
                                  section.id
                                }
                                value={
                                  section.id
                                }
                              >
                                {
                                  section.name
                                }
                              </option>
                            )
                          )}
                        </select>

                        {selectedSection ? (
                          selectedSection.salesGoal >
                            0 && (
                            <p className="mt-1 text-xs text-slate-400">
                              Meta do caderno:{" "}
                              {formatCurrency(
                                selectedSection.salesGoal
                              )}
                            </p>
                          )
                        ) : (
                          <p className="mt-1 text-xs text-slate-400">
                            O valor contará somente na meta total da edição.
                          </p>
                        )}
                      </div>

                      {/* POSIÇÃO */}

                      <div>
                        <label className="text-sm font-medium text-slate-700">
                          Posição
                        </label>

                        <select
                          value={
                            item.adPositionId
                          }
                          onChange={(
                            event
                          ) =>
                            updateItem(
                              item.localId,
                              "adPositionId",
                              event.target
                                .value
                            )
                          }
                          className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#15704f]"
                        >
                          <option value="">
                            Selecione a posição
                          </option>

                          {positions.map(
                            (
                              position
                            ) => {
                              const unavailable =
                                position.manuallyBlocked ||
                                position.exhausted;

                              let suffix =
                                "";

                              if (
                                position.manuallyBlocked
                              ) {
                                suffix =
                                  " — bloqueada";
                              } else if (
                                position.exhausted
                              ) {
                                suffix =
                                  " — esgotada";
                              } else if (
                                position.capacity !==
                                null
                              ) {
                                suffix =
                                  ` — ${position.soldCount}/${position.capacity} utilizado`;
                              }

                              return (
                                <option
                                  key={
                                    position.id
                                  }
                                  value={
                                    position.id
                                  }
                                  disabled={
                                    unavailable
                                  }
                                >
                                  {position.name}
                                  {suffix}
                                </option>
                              );
                            }
                          )}
                        </select>

                        {positions.length ===
                          0 && (
                          <p className="mt-1 text-xs font-medium text-amber-600">
                            Nenhuma posição disponível neste contexto.
                          </p>
                        )}

                        {selectedPosition && (
                          <div className="mt-2">
                            {selectedPosition.manuallyBlocked ? (
                              <p className="flex items-center gap-1 text-xs font-medium text-red-600">
                                <Lock className="h-3 w-3" />

                                Posição bloqueada
                              </p>
                            ) : selectedPosition.capacity !==
                              null ? (
                              <p className="text-xs text-slate-400">
                                Disponibilidade:{" "}
                                {Math.max(
                                  0,
                                  selectedPosition.capacity -
                                    selectedPosition.soldCount
                                )}{" "}
                                de{" "}
                                {
                                  selectedPosition.capacity
                                }
                              </p>
                            ) : (
                              <p className="text-xs text-emerald-600">
                                Capacidade ilimitada
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      {/* TAMANHO */}

                      <div>
                        <label className="text-sm font-medium text-slate-700">
                          Tamanho
                        </label>

                        <input
                          type="text"
                          value={
                            item.sizeDescription
                          }
                          onChange={(
                            event
                          ) =>
                            updateItem(
                              item.localId,
                              "sizeDescription",
                              event.target
                                .value
                            )
                          }
                          placeholder="Ex.: 26 x 32 cm, página inteira..."
                          className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#15704f]"
                        />

                        <p className="mt-1 text-xs text-slate-400">
                          Digite livremente o tamanho ou formato.
                        </p>
                      </div>

                      {/* QUANTIDADE */}

                      <div>
                        <label className="text-sm font-medium text-slate-700">
                          Quantidade
                        </label>

                        <input
                          type="number"
                          min={
                            1
                          }
                          value={
                            item.quantity
                          }
                          onChange={(
                            event
                          ) =>
                            updateItem(
                              item.localId,
                              "quantity",
                              Math.max(
                                1,
                                Number(
                                  event.target
                                    .value
                                ) ||
                                  1
                              )
                            )
                          }
                          className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#15704f]"
                        />
                      </div>

                      {/* VALOR UNITÁRIO */}

                      <div>
                        <label className="text-sm font-medium text-slate-700">
                          Valor unitário
                        </label>

                        <div className="relative mt-2">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">
                            R$
                          </span>

                          <input
                            type="text"
                            inputMode="decimal"
                            value={
                              item.unitPrice
                            }
                            onChange={(
                              event
                            ) =>
                              updateItem(
                                item.localId,
                                "unitPrice",
                                event.target
                                  .value
                              )
                            }
                            placeholder="0,00"
                            className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm text-slate-700 outline-none focus:border-[#15704f]"
                          />
                        </div>
                      </div>

                      {/* TOTAL */}

                      <div>
                        <label className="text-sm font-medium text-slate-700">
                          Total do anúncio
                        </label>

                        <div className="mt-2 flex h-11 items-center rounded-xl bg-slate-50 px-3">
                          <span className="text-sm font-semibold text-slate-900">
                            {formatCurrency(
                              itemTotal
                            )}
                          </span>
                        </div>
                      </div>

                      {/* COMISSÃO DO ITEM */}

                      <div>
                        <label className="text-sm font-medium text-slate-700">
                          Comissão prevista
                        </label>

                        <div className="mt-2 flex h-11 items-center justify-between rounded-xl bg-emerald-50 px-3">
                          <span className="text-sm font-semibold text-emerald-800">
                            {formatCurrency(
                              itemCommissionAmount
                            )}
                          </span>

                          <span className="text-xs font-medium text-emerald-700">
                            {formatPercentage(
                              itemCommissionPercentage
                            )}
                          </span>
                        </div>
                      </div>

                      {/* OBSERVAÇÕES */}

                      <div className="md:col-span-2 xl:col-span-3">
                        <label className="text-sm font-medium text-slate-700">
                          Observações do anúncio
                        </label>

                        <textarea
                          rows={
                            3
                          }
                          value={
                            item.notes
                          }
                          onChange={(
                            event
                          ) =>
                            updateItem(
                              item.localId,
                              "notes",
                              event.target
                                .value
                            )
                          }
                          placeholder="Detalhes adicionais..."
                          className="mt-2 w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-700 outline-none focus:border-[#15704f]"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            }
          )}

          <button
            type="button"
            onClick={
              addItem
            }
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 px-4 py-4 text-sm font-semibold text-slate-500 transition hover:border-[#15704f] hover:bg-emerald-50/30 hover:text-[#15704f]"
          >
            <Plus className="h-4 w-4" />

            Adicionar outro anúncio
          </button>
        </div>
      </section>

      {/* =================================================
          PAGAMENTO
         ================================================= */}

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-2">
          <CreditCard className="h-5 w-5 text-[#15704f]" />

          <h2 className="font-semibold text-slate-900">
            Condições de pagamento
          </h2>
        </div>

        <p className="mt-1 text-sm text-slate-500">
          Esses dados serão usados para gerar automaticamente a conta a receber no financeiro.
          {subtotal <= 0 &&
            " Com total R$ 0,00 (permuta ou cortesia) a venda é registrada sem conta a receber e sem comissão."}
        </p>

        <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          <div>
            <label className="text-sm font-medium text-slate-700">
              Forma de pagamento
            </label>

            <select
              value={
                paymentMethodId
              }
              onChange={(
                event
              ) =>
                setPaymentMethodId(
                  event.target
                    .value
                )
              }
              className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#15704f]"
            >
              <option value="">
                Selecione
              </option>

              {paymentMethods.map(
                (
                  method
                ) => (
                  <option
                    key={
                      method.id
                    }
                    value={
                      method.id
                    }
                  >
                    {
                      method.name
                    }
                  </option>
                )
              )}
            </select>
          </div>

          <div>
            <label className="text-sm font-medium text-slate-700">
              Número de parcelas
            </label>

            <input
              type="number"
              min={
                1
              }
              value={
                installments
              }
              onChange={(
                event
              ) =>
                setInstallments(
                  Math.max(
                    1,
                    Number(
                      event.target
                        .value
                    ) ||
                      1
                  )
                )
              }
              className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#15704f]"
            />
          </div>

          <div>
            <label className="text-sm font-medium text-slate-700">
              Primeiro vencimento
            </label>

            <input
              type="date"
              value={
                firstDueDate
              }
              onChange={(
                event
              ) =>
                setFirstDueDate(
                  event.target
                    .value
                )
              }
              className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#15704f]"
            />
          </div>

          <div>
            <label className="text-sm font-medium text-slate-700">
              Intervalo entre parcelas (dias) — 0 = mesmo dia de cada mês
            </label>

            <input
              type="number"
              min={0}
              max={365}
              value={intervalDays}
              onChange={(event) =>
                setIntervalDays(
                  Math.max(
                    0,
                    Number(
                      event.target.value
                    ) || 0
                  )
                )
              }
              className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#15704f]"
            />
          </div>
        </div>

        {subtotal > 0 && (
          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-col justify-between gap-1 sm:flex-row sm:items-center">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Parcelas — datas e valores
              </p>

              <p
                className={`text-sm font-semibold ${
                  scheduleBalanced
                    ? "text-emerald-700"
                    : "text-red-600"
                }`}
              >
                Soma:{" "}
                {formatCurrency(
                  scheduleTotal
                )}
              </p>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {schedule.map(
                (row, index) => (
                  <div
                    key={index}
                    className="rounded-lg border border-slate-200 bg-white p-3"
                  >
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                      Parcela {index + 1}
                    </p>

                    <input
                      type="date"
                      value={row.dueDate}
                      onChange={(event) =>
                        updateScheduleRow(
                          index,
                          "dueDate",
                          event.target.value
                        )
                      }
                      className="mt-2 h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700 outline-none focus:border-[#15704f]"
                    />

                    <div className="relative mt-2">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                        R$
                      </span>

                      <input
                        inputMode="decimal"
                        value={row.amount}
                        onChange={(event) =>
                          updateScheduleRow(
                            index,
                            "amount",
                            event.target.value
                          )
                        }
                        className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2 text-sm text-slate-700 outline-none focus:border-[#15704f]"
                      />
                    </div>
                  </div>
                )
              )}
            </div>

            {!scheduleBalanced && (
              <p className="mt-3 text-xs font-medium text-red-600">
                A soma das parcelas precisa ser {formatCurrency(subtotal)}.
              </p>
            )}
          </div>
        )}
      </section>

      {/* =================================================
          OBSERVAÇÕES
         ================================================= */}

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="font-semibold text-slate-900">
          Observações da venda
        </h2>

        <textarea
          rows={
            4
          }
          value={
            notes
          }
          onChange={(
            event
          ) =>
            setNotes(
              event.target
                .value
            )
          }
          placeholder="Condições comerciais, combinações com o cliente, informações para produção..."
          className="mt-4 w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-700 outline-none focus:border-[#15704f]"
        />
      </section>

      {/* =================================================
          RESUMO
         ================================================= */}

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
        <div className="grid gap-4 md:grid-cols-3">
          <Summary
            label="Anúncios"
            value={String(
              items.length
            )}
          />

          <Summary
            label="Total da venda"
            value={formatCurrency(
              subtotal
            )}
          />

          <Summary
            label={`Comissão prevista (${formatPercentage(
              effectiveCommissionPercentage
            )} efetiva)`}
            value={formatCurrency(
              commissionAmount
            )}
            icon
          />
        </div>

        <div className="mt-6 border-t border-slate-100 pt-6">
          {message && (
            <div
              className={`mb-5 rounded-xl px-4 py-3 text-sm ${
                message.type ===
                "success"
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-red-50 text-red-700"
              }`}
            >
              {
                message.text
              }
            </div>
          )}

          <div className="flex flex-col-reverse justify-between gap-3 sm:flex-row sm:items-center">
            <p className="text-xs leading-5 text-slate-400">
              A comissão é calculada conforme a regra de cada produto e será liberada proporcionalmente aos recebimentos.
            </p>

            <button
              type="submit"
              disabled={isPending}
              className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#15704f] px-6 text-sm font-semibold text-white transition hover:bg-[#105c41] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Save className="h-4 w-4" />

              {isPending
                ? "Registrando..."
                : "Confirmar venda"}
            </button>
          </div>
        </div>
      </section>
    </form>
  );
}

/*
 * =====================================================
 * RESUMO
 * =====================================================
 */

function Summary({
  label,
  value,
  icon = false,
}: {
  label: string;

  value: string;

  icon?: boolean;
}) {
  return (
    <div className="rounded-xl bg-slate-50 p-4">
      <div className="flex items-center gap-2">
        {icon && (
          <BadgePercent className="h-4 w-4 text-[#15704f]" />
        )}

        <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
          {
            label
          }
        </p>
      </div>

      <p className="mt-2 text-xl font-semibold text-slate-900">
        {
          value
        }
      </p>
    </div>
  );
}

/*
 * =====================================================
 * COMISSÃO DO ITEM
 * =====================================================
 */

function getItemCommissionPercentage(
  product:
    Product |
    undefined,
  sellerPercentage:
    number
) {
  if (
    !product
  ) {
    return sellerPercentage;
  }

  /*
   * IMPORTANTE:
   *
   * null = usa padrão do vendedor
   * 0 = sem comissão
   * > 0 = comissão do produto
   */

  if (
    product.commissionPercentage ===
    null
  ) {
    return sellerPercentage;
  }

  return Number(
    product.commissionPercentage
  );
}

/*
 * =====================================================
 * TOTAL DO ITEM
 * =====================================================
 */

function getItemTotal(
  item:
    SaleItem
) {
  return roundMoney(
    item.quantity *
      parseMoney(
        item.unitPrice
      )
  );
}

/*
 * =====================================================
 * DINHEIRO
 * =====================================================
 */

function parseMoney(
  value:
    string
) {
  const clean =
    value
      .trim()
      .replace(
        /\s/g,
        ""
      );

  if (
    !clean
  ) {
    return 0;
  }

  if (
    clean.includes(
      ","
    )
  ) {
    return (
      Number(
        clean
          .replace(
            /\./g,
            ""
          )
          .replace(
            ",",
            "."
          )
      ) ||
      0
    );
  }

  return (
    Number(
      clean
    ) ||
    0
  );
}

function formatInputMoney(
  value:
    number
) {
  return new Intl.NumberFormat(
    "pt-BR",
    {
      minimumFractionDigits:
        2,

      maximumFractionDigits:
        2,
    }
  ).format(
    value
  );
}

function roundMoney(
  value:
    number
) {
  return (
    Math.round(
      (
        value +
        Number.EPSILON
      ) *
        100
    ) /
    100
  );
}

function roundPercentage(
  value:
    number
) {
  return (
    Math.round(
      (
        value +
        Number.EPSILON
      ) *
        10000
    ) /
    10000
  );
}

function formatCurrency(
  value:
    number
) {
  return new Intl.NumberFormat(
    "pt-BR",
    {
      style:
        "currency",

      currency:
        "BRL",
    }
  ).format(
    value
  );
}

function formatPercentage(
  value:
    number
) {
  return (
    new Intl.NumberFormat(
      "pt-BR",
      {
        maximumFractionDigits:
          2,
      }
    ).format(
      value
    ) +
    "%"
  );
}