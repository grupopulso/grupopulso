"use client";

/*
 * Select de cidade que já aplica o filtro ao trocar, para os
 * selects de bairro e rua passarem a mostrar só os da cidade.
 * Limpa bairro/rua escolhidos (podem ser de outra cidade).
 */
export default function CitySelect({
  defaultValue,
  options,
}: {
  defaultValue: string;
  options: [string, number][];
}) {
  return (
    <select
      name="cidade"
      defaultValue={defaultValue}
      aria-label="Cidade"
      onChange={(event) => {
        const form = event.currentTarget.form;

        if (!form) return;

        for (const name of ["bairro", "rua"]) {
          const field = form.elements.namedItem(name);

          if (field instanceof HTMLSelectElement) {
            field.value = "";
          }
        }

        form.requestSubmit();
      }}
      className="h-11 rounded-xl border border-slate-200 px-4 text-sm text-slate-700 outline-none focus:border-[#15704f]"
    >
      <option value="">Todas as cidades</option>

      {options.map(([city, count]) => (
        <option key={city} value={city}>
          {city} ({count})
        </option>
      ))}
    </select>
  );
}
