/*
 * Modelos do "Contrato de Serviço" por empresa (enviados pelo
 * Alexandre em 07–10/12/2026). Tudo sai preenchido e pode ser
 * alterado na tela antes de imprimir.
 */

export type ContractTemplateKey =
  | "atthus"
  | "estafeta"
  | "pottencializa";

export type TermsBlock = {
  title?: string;
  items: string[];
};

export type ContractTemplate = {
  key: ContractTemplateKey;
  // Caminho em /public; o logo_url do cadastro tem prioridade.
  logo: string | null;
  // Cor de texto/bordas e do fundo das faixas/etiquetas.
  accent: string;
  band: string;
  // Título com degradê (Pottencializa).
  titleGradient?: string;
  /*
   * text  = bloco "Serviço contratado e período" (Atthus)
   * table = tabela Serviços | Datas inserção (O Estafeta)
   * none  = sem bloco de serviço (Pottencializa)
   */
  serviceMode: "text" | "table" | "none";
  // Faixa com início, fim, investimento e forma de pagamento.
  investmentTitle: string | null;
  showPlanLine: boolean;
  terms: TermsBlock[];
  // auto = frase de vigência/parcelas; empty = em branco.
  observation: "auto" | "empty";
  legalName?: string;
  cnpj?: string;
};

const PULSO_LEGAL_NAME =
  "PULSO SOLUÇÕES EM COMUNICAÇÃO E CULTURA LTDA";

const PULSO_CNPJ = "59.549.786/0001-43";

const ATTHUS: ContractTemplate = {
  key: "atthus",
  logo: "/logos/atthus.png",
  accent: "#F08A00",
  band: "#F08A00",
  serviceMode: "text",
  investmentTitle: null,
  showPlanLine: false,
  terms: [
    {
      items: [
        "Os valores apresentados contemplam desconto para contratos com vigência mínima de 12 (doze) meses.",
        "Em caso de rescisão antecipada, o CONTRATANTE perderá o benefício concedido, sendo devida a diferença entre o valor promocional e o valor de tabela.",
        "O cancelamento do contrato acarretará multa de 10% sobre o saldo remanescente do período contratado.",
        "É de responsabilidade do CONTRATANTE fornecer as informações e materiais necessários para a produção do anúncio.",
        "Quando a criação do anúncio for realizada pela CONTRATADA, estarão incluídas até 03 (três) refações sem custo adicional.",
      ],
    },
  ],
  observation: "auto",
  legalName: PULSO_LEGAL_NAME,
  cnpj: PULSO_CNPJ,
};

const ESTAFETA: ContractTemplate = {
  key: "estafeta",
  logo: "/logos/estafeta.png",
  accent: "#14694F",
  band: "#0E9A47",
  serviceMode: "table",
  investmentTitle: "Período e investimento",
  showPlanLine: false,
  terms: [
    {
      items: [
        "Os valores apresentados contemplam desconto para contratos com vigência mínima de 6 (seis) meses.",
        "Em caso de rescisão antecipada, o CONTRATANTE perderá o benefício concedido, sendo devida a diferença entre o valor promocional e o valor de tabela.",
        "O cancelamento do contrato acarretará multa de 10% sobre o saldo remanescente do período contratado.",
        "É de responsabilidade do CONTRATANTE fornecer as informações e materiais necessários para a produção do anúncio.",
        "Quando a criação do anúncio for realizada pela CONTRATADA, estarão incluídas até 03 (três) refações sem custo adicional.",
      ],
    },
  ],
  observation: "empty",
  legalName: PULSO_LEGAL_NAME,
  cnpj: PULSO_CNPJ,
};

const POTTENCIALIZA: ContractTemplate = {
  key: "pottencializa",
  logo: "/logos/pottencializa.png",
  accent: "#1F7FB8",
  band: "linear-gradient(90deg, #1E8FD0 0%, #2DB3A6 55%, #7CC242 100%)",
  titleGradient:
    "linear-gradient(90deg, #1E8FD0 0%, #2DB3A6 55%, #7CC242 100%)",
  serviceMode: "none",
  investmentTitle: "Plano e investimento",
  showPlanLine: true,
  terms: [
    {
      title: "Montagem de material publicitário:",
      items: [
        "O valor refere-se à criação do material com base nas imagens e vídeos fornecidos pelo CONTRATANTE. Caso seja necessária captação de imagens ou produção de vídeo exclusivo, será cobrado o valor adicional de R$ 98,00 por hora.",
      ],
    },
    {
      title: "Alterações:",
      items: [
        "Estão incluídas até 03 (três) refações do material final. Alterações adicionais poderão ser cobradas à parte.",
      ],
    },
    {
      title: "Normas e legislação:",
      items: [
        "A produção e veiculação dos materiais seguirão as normas do CENP e a legislação brasileira vigente, incluindo eventuais restrições aplicáveis ao conteúdo anunciado.",
      ],
    },
    {
      title: "Rescisão:",
      items: [
        "Em caso de rescisão antecipada do contrato, será aplicada multa de 10% sobre o valor restante a ser pago.",
      ],
    },
  ],
  observation: "empty",
};

export function getContractTemplate(
  companySlug: string | null | undefined
): ContractTemplate {
  if (companySlug === "o-estafeta") return ESTAFETA;
  if (companySlug === "pottencializa") return POTTENCIALIZA;

  return ATTHUS;
}
