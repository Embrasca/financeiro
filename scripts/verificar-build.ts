// Executado antes de `vite build`: recusa build com DEV_LOGIN definido (docs/DECISOES.md D16).
import { existsSync, readFileSync } from "node:fs";

const noAmbiente = !!process.env.DEV_LOGIN;
const noArquivo =
  existsSync(".env.local") && /^\s*DEV_LOGIN\s*=\s*\S+/m.test(readFileSync(".env.local", "utf8"));

if (noAmbiente || noArquivo) {
  console.error("ERRO: DEV_LOGIN está definido. Remova-o antes de gerar um build.");
  process.exit(1);
}
console.log("verificar-build: ok (DEV_LOGIN ausente)");
