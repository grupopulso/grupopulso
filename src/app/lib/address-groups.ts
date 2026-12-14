/*
 * Agrupa ruas e bairros escritos de jeitos diferentes nos
 * endereços importados do sistema antigo ("AV. OSVALDO ARANHA",
 * "OSVALDO ARANHA", ". OSVALDO ARANHA"; "SÃO PEREGRINO",
 * "SAO PELEGRINO"; "LFREDO CHAVES" = "ALFREDO CHAVES"), para os
 * filtros das assinaturas. Não altera o banco.
 */

import { canonicalCity, NO_CITY, OTHER_CITY } from "./city-name";

const STREET_PREFIXES = new Set(["R", "RUA", "UA", "AV", "AVENIDA", "V", "A"]);

// Títulos que às vezes vêm e às vezes não ("Dr. José Montaury").
const STREET_TITLES = new Set(["DR", "DOUTOR"]);

// Valores do sistema antigo que não são bairro.
const NOT_A_NEIGHBORHOOD = new Set(["ISENTO", "ISETO", "FAIXA", "BAR"]);

// Mantém só as palavras que não vêm de sufixo de vendedor/jornal.
const ROMAN = new Set(["I", "II", "III", "IV", "V"]);

function plain(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

export function streetKey(raw: string | null | undefined) {
  let words = plain(raw ?? "").filter((word) => !/^\d+$/.test(word) || word.length <= 3);

  // Rodovia: "BR 470 KM 175" → "BR 470" (quem mora na estrada).
  const kmIndex = words.indexOf("KM");

  if (kmIndex > 0) {
    words = words.slice(0, kmIndex);
  }

  // "R.", "AV", "RUA"... e restos de "AV" cortado ("V", "A").
  while (words.length > 1 && STREET_PREFIXES.has(words[0])) {
    words.shift();
  }

  words = words.filter((word, index) => index === words.length - 1 || !STREET_TITLES.has(word));

  const key = words.join(" ");

  return key.replace(/\s/g, "").length >= 3 ? key : "";
}

export function neighborhoodKey(raw: string | null | undefined) {
  const words = plain(raw ?? "")
    .filter((word) => !/\d/.test(word))
    .filter((word, index) => index === 0 || !ROMAN.has(word));

  // "LOT. VALVERDE" / "LOTEAMENTO CHIARADIA" = o bairro em si.
  if (
    words.length > 1 &&
    (words[0] === "LOT" || words[0] === "LOTEAMENTO" || words[0] === "LINHA")
  ) {
    words.shift();
  }

  const key = words.join(" ");

  if (key.replace(/\s/g, "").length < 3 || NOT_A_NEIGHBORHOOD.has(key)) {
    return "";
  }

  // Quando o sistema antigo pôs a cidade no campo bairro.
  const asCity = canonicalCity(raw);

  if (asCity !== NO_CITY && asCity !== OTHER_CITY && key.length > 3) {
    const cityKey = plain(asCity).join(" ");

    if (cityKey.startsWith(key) || key.startsWith(cityKey)) {
      return "";
    }
  }

  return key;
}

function editDistance(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) {
    return 3;
  }

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);

  for (let i = 1; i <= a.length; i++) {
    const current = [i];

    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }

    previous = current;
  }

  return previous[b.length];
}

const SMALL_WORDS = new Set(["de", "da", "do", "das", "dos", "e"]);

function titleCase(value: string) {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("pt-BR")
    .split(" ")
    .map((word, index) =>
      index > 0 && SMALL_WORDS.has(word)
        ? word
        : word.charAt(0).toLocaleUpperCase("pt-BR") + word.slice(1)
    )
    .join(" ");
}

function groupLabel(raw: string) {
  const cleaned = raw
    .replace(/^[.\-\s]+/, "")
    // "A ADRIANO FARINA" / "V JULIO..." (resto de "AV" cortado)
    .replace(/^(A|V|UA)\s+/i, "");

  return titleCase(cleaned)
    .split(" ")
    .map((word) =>
      /^(br|rsc|rs|ers)$/i.test(word) ? word.toUpperCase() : word
    )
    .join(" ");
}

export type AddressGroup = {
  key: string;
  label: string;
  count: number;
};

/*
 * Junta as chaves parecidas (erro de digitação de 1–2 letras,
 * começo cortado) na chave mais usada. Devolve:
 *  - groupOf: chave crua → chave do grupo
 *  - groups: grupos com o nome mais usado e a quantidade
 */
export function groupValues(
  values: { key: string; raw: string }[]
) {
  const byKey = new Map<string, { count: number; raws: Map<string, number> }>();

  for (const { key, raw } of values) {
    if (!key) continue;

    const entry = byKey.get(key) ?? { count: 0, raws: new Map() };
    const cleanRaw = raw.trim().replace(/\s+/g, " ");

    entry.count += 1;
    entry.raws.set(cleanRaw, (entry.raws.get(cleanRaw) ?? 0) + 1);
    byKey.set(key, entry);
  }

  const ordered = [...byKey.entries()].sort(
    (a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0])
  );

  const groupOf = new Map<string, string>();
  const heads: string[] = [];

  for (const [key] of ordered) {
    const compact = key.replace(/\s/g, "");

    const head = heads.find((candidate) => {
      const candidateCompact = candidate.replace(/\s/g, "");

      if (compact.length >= 6 && candidateCompact.endsWith(compact)) {
        return true; // começo cortado: "LFREDO CHAVES"
      }

      if (
        key.includes(" ") &&
        compact.length >= 10 &&
        candidate.startsWith(`${key} `)
      ) {
        return true; // nome curto: "MARECHAL DEODORO"
      }

      const allowed = compact.length >= 10 ? 2 : compact.length >= 5 ? 1 : 0;

      return allowed > 0 && editDistance(compact, candidateCompact) <= allowed;
    });

    if (head) {
      groupOf.set(key, head);
    } else {
      heads.push(key);
      groupOf.set(key, key);
    }
  }

  const list: AddressGroup[] = heads.map((head) => {
    let count = 0;

    for (const [key, entry] of byKey) {
      if (groupOf.get(key) === head) {
        count += entry.count;
      }
    }

    // Nome: a forma mais usada da grafia "completa" do grupo.
    const best = [...byKey.get(head)!.raws.entries()].sort(
      (a, b) => b[1] - a[1]
    )[0][0];

    return { key: head, label: groupLabel(best), count };
  });

  list.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "pt-BR"));

  return { groupOf, groups: list };
}
