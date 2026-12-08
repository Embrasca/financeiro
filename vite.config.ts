import { existsSync, readFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, loadEnv } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";

/** Arquivo local de segredos (fora do Git). É o mesmo nome que `vercel env pull` usa. */
const ARQUIVO_LOCAL = ".env.local";

/**
 * Barreira contra o login de teste em produção (docs/DECISOES.md D16):
 * o build falha se DEV_LOGIN existir no ambiente ou no arquivo local.
 */
function bloquearDevLoginNoBuild() {
  const noAmbiente = process.env.DEV_LOGIN !== undefined && process.env.DEV_LOGIN !== "";
  const noArquivo =
    existsSync(ARQUIVO_LOCAL) &&
    /^\s*DEV_LOGIN\s*=\s*\S+/m.test(readFileSync(ARQUIVO_LOCAL, "utf8"));
  if (noAmbiente || noArquivo) {
    throw new Error(
      "Build recusado: DEV_LOGIN está definido. O login de teste nunca pode ir para um build publicado.",
    );
  }
}

/** Cabeçalhos dos arquivos estáticos (as páginas recebem os seus em src/server.ts). */
const CABECALHOS_ESTATICOS = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Robots-Tag": "noindex, nofollow",
};
const IMUTAVEL = {
  ...CABECALHOS_ESTATICOS,
  "cache-control": "public, max-age=31536000, immutable",
};

export default defineConfig(({ command, mode }) => {
  if (command === "build") bloquearDevLoginNoBuild();
  if (command === "serve") {
    // Desenvolvimento: segredos do .env.local só no process.env do servidor
    // (nunca como VITE_*, que iria para o navegador).
    const local = loadEnv(mode, process.cwd(), "");
    for (const [k, v] of Object.entries(local)) process.env[k] ??= v;
  }
  return {
    server: { port: 3000 },
    plugins: [
      tsConfigPaths(),
      tanstackStart({ server: { entry: "server" } }),
      // Build para a Vercel (Build Output API). Em `vercel build` o preset é detectado sozinho.
      nitro({
        routeRules: {
          "/assets/**": { headers: IMUTAVEL },
          "/fonts/**": { headers: IMUTAVEL },
          "/favicon.ico": { headers: CABECALHOS_ESTATICOS },
          "/favicon.svg": { headers: CABECALHOS_ESTATICOS },
          "/apple-touch-icon.png": { headers: CABECALHOS_ESTATICOS },
          "/robots.txt": { headers: CABECALHOS_ESTATICOS },
        },
        vercel: {
          functions: { runtime: "nodejs22.x" },
          config: {
            version: 3,
            // Rotinas agendadas (Vercel Cron, horários em UTC). Ver src/routes/api/rotinas.
            // */15 caixa de entrada; */5 alertas; segunda 11:00 UTC = 08:00 em Brasília.
            crons: [
              { path: "/api/rotinas/caixa_entrada", schedule: "*/15 * * * *" },
              { path: "/api/rotinas/alertas", schedule: "*/5 * * * *" },
              { path: "/api/rotinas/resumo_semanal", schedule: "0 11 * * 1" },
            ],
          },
        },
      }),
      viteReact(),
      tailwindcss(),
    ],
  };
});
