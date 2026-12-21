"use client";

import { usePathname, useRouter } from "next/navigation";
import { Filter } from "lucide-react";

/*
 * Filtro de vendedor das listas da edição (publicações
 * vinculadas e vendas avulsas). Aplica na hora, via URL
 * (?vendedor=<id>), e mantém a posição da página.
 */
export default function SellerFilter({
  sellers,
  value,
}: {
  sellers: { id: string; name: string }[];
  value: string;
}) {
  const router = useRouter();
  const pathname = usePathname();

  return (
    <label className="inline-flex items-center gap-2 text-sm text-slate-600">
      <Filter className="h-4 w-4 text-slate-400" />
      Vendedor:
      <select
        value={value}
        onChange={(event) => {
          const seller = event.target.value;

          router.replace(
            seller
              ? `${pathname}?vendedor=${encodeURIComponent(seller)}`
              : pathname,
            { scroll: false }
          );
        }}
        className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#15704f]"
      >
        <option value="">Todos</option>

        {sellers.map((seller) => (
          <option key={seller.id} value={seller.id}>
            {seller.name}
          </option>
        ))}
      </select>
    </label>
  );
}
