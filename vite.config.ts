import { readFileSync, existsSync } from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";

/**
 * Barreira contra o login de teste em produção (docs/DECISOES.md D16):
 * o build falha se DEV_LOGIN existir no ambiente ou em .dev.vars.
 */
function bloquearDevLoginNoBuild() {
  const noAmbiente = process.env.DEV_LOGIN !== undefined && process.env.DEV_LOGIN !== "";
  const noArquivo =
    existsSync(".dev.vars") && /^\s*DEV_LOGIN\s*=\s*\S+/m.test(readFileSync(".dev.vars", "utf8"));
  if (noAmbiente || noArquivo) {
    throw new Error(
      "Build recusado: DEV_LOGIN está definido. O login de teste nunca pode ir para um build publicado.",
    );
  }
}

export default defineConfig(({ command }) => {
  if (command === "build") bloquearDevLoginNoBuild();
  return {
    server: { port: 3000 },
    plugins: [
      cloudflare({ viteEnvironment: { name: "ssr" } }),
      tsConfigPaths(),
      tanstackStart({ server: { entry: "server" } }),
      viteReact(),
      tailwindcss(),
    ],
  };
});
