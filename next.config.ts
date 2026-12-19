import type { NextConfig } from "next";

// Proteções em todas as respostas: nosniff, não ser embutido por outro site e referrer contido.
const protecoes = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: protecoes }];
  },
};

export default nextConfig;
