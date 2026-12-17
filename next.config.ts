import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  agentRules: false,
  outputFileTracingExcludes: { "/*": ["./scripts/**/*", "./docs/**/*", "./tests/**/*", "./.kuhub-preview/**/*", "./.kuhub-storage/**/*", "./.env*", "./.qa-*", "./test-results/**/*", "./playwright-report/**/*", "./node_modules/@embedded-postgres/**/*"] },
  experimental: { cpus: 1, agentUpgrade: false },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
};

export default config;
