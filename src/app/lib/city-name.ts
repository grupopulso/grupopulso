/*
 * Cidade "limpa" a partir do campo city dos endereços.
 *
 * Os endereços importados do sistema antigo vieram com lixo
 * colado na cidade ("VERANÓPOLIS JORNAL", "COTIPORÃ SUELI",
 * "543441 VERANÓPOLIS 6032", "VERAN JOR"...). Aqui tira número,
 * "jornal" e nome de vendedor e reconhece a cidade pelo começo.
 * Não altera o banco: é só para mostrar e filtrar.
 */

export const NO_CITY = "Não informada";
export const OTHER_CITY = "Outras";

// Palavras que não são cidade (canal de venda / vendedor).
const NOISE = new Set([
  "JORNAL",
  "JORNA",
  "JORN",
  "JOR",
  "JO",
  "J",
  "ES",
  "EST",
  "E",
  "LELY",
  "LEL",
  "MA",
  "MAR",
  "M",
  "ALEX",
  "ALEXAND",
  "AL",
  "LEANDRO",
  "LEAND",
  "LEAN",
  "LEA",
  "GAL",
  "SUELI",
  "SUE",
  "S",
]);

// [cidade, teste sobre o texto limpo sem espaços]
const CITIES: [string, (joined: string) => boolean][] = [
  ["Fagundes Varela", (j) => j.startsWith("FAGUNDES")],
  ["Cotiporã", (j) => j.startsWith("COTIPOR")],
  [
    "Vila Flores",
    (j) => /^VIL[A-Z]?A?FL/.test(j) || j.startsWith("VILAFLORES"),
  ],
  ["Nova Prata", (j) => j.startsWith("NOVAPRATA")],
  ["Porto Alegre", (j) => j.startsWith("PORTOALEGRE")],
  ["Caxias do Sul", (j) => j.startsWith("CAXIAS")],
  ["Garibaldi", (j) => j.startsWith("GARIBALDI")],
  ["São Paulo", (j) => j === "SAOPAULO"],
  ["Rio de Janeiro", (j) => j.startsWith("RIODEJANEIRO")],
  ["Santo Ângelo", (j) => j.startsWith("SANTOANGELO")],
  ["Rondonópolis", (j) => j.startsWith("RONDONOPOLIS")],
  ["Brasília", (j) => j.startsWith("BRASILIA")],
  ["Xanxerê", (j) => j.startsWith("XANXERE")],
  // Veranópolis por último: aceita abreviações ("VE", "VERA").
  ["Veranópolis", (j) => /^V[B]?E(R|$)/.test(j)],
];

export function canonicalCity(raw: string | null | undefined) {
  const cleaned = (raw ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z ]+/g, " ")
    .split(/\s+/)
    .filter((word) => word && !NOISE.has(word));

  if (cleaned.length === 0) {
    return NO_CITY;
  }

  const joined = cleaned.join("");

  return (
    CITIES.find(([, test]) => test(joined))?.[0] ?? OTHER_CITY
  );
}

/*
 * Cidade de um endereço. Quando a cidade veio vazia ou não
 * reconhecida, o sistema antigo costumava ter posto a cidade em
 * outro campo (bairro, número...); a "reference" junta tudo e a
 * cidade costuma ser o último pedaço.
 */
export function addressCity(address: {
  city?: string | null;
  neighborhood?: string | null;
  reference?: string | null;
}) {
  const fromCity = canonicalCity(address.city);

  if (fromCity !== NO_CITY && fromCity !== OTHER_CITY) {
    return fromCity;
  }

  const lastReferencePart =
    (address.reference ?? "").split(",").pop() ?? "";

  for (const candidate of [
    address.neighborhood,
    lastReferencePart,
  ]) {
    const city = canonicalCity(candidate);

    if (city !== NO_CITY && city !== OTHER_CITY) {
      return city;
    }
  }

  return fromCity;
}
