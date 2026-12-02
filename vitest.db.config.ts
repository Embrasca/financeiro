import { defineConfig } from "vitest/config";
import tsConfigPaths from "vite-tsconfig-paths";

// Testes de banco: precisam de TEST_PG_ADMIN_URL (superusuário de um Postgres descartável).
export default defineConfig({
  plugins: [tsConfigPaths()],
  test: {
    include: ["db/testes/**/*.test.ts"],
    globalSetup: ["db/testes/preparar.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
