import { describe, expect, it } from "vitest";
import { comSessao, criarSessao, falhaCom } from "./ajuda";

const VIOLA_CHECK = "23514";
const SEM_PERMISSAO = "42501";

describe("meu perfil (0012)", () => {
  it("a pessoa grava e lê o próprio perfil", async () => {
    const eu = await criarSessao(["financeiro"], "perfil-a");
    await comSessao(eu.hash, (c) =>
      c.query(
        `INSERT INTO perfis_usuario (usuario_id, funcao, telefone, avatar_cor)
         VALUES ($1, 'Analista', '(62) 99999-0000', 'verde')`,
        [eu.usuarioId],
      ),
    );
    const { rows } = await comSessao(eu.hash, (c) =>
      c.query("SELECT funcao, avatar_cor FROM perfis_usuario WHERE usuario_id = $1", [
        eu.usuarioId,
      ]),
    );
    expect(rows[0]).toEqual({ funcao: "Analista", avatar_cor: "verde" });
  });

  it("não grava o perfil de outra pessoa", async () => {
    const a = await criarSessao(["financeiro"], "perfil-b");
    const b = await criarSessao(["aprovador"], "perfil-c");
    await falhaCom(
      comSessao(a.hash, (c) =>
        c.query("INSERT INTO perfis_usuario (usuario_id, funcao) VALUES ($1, 'Intruso')", [
          b.usuarioId,
        ]),
      ),
      SEM_PERMISSAO,
    );
  });

  it("recusa foto que não seja JPEG pequeno e cor fora da paleta", async () => {
    const eu = await criarSessao(["financeiro"], "perfil-d");
    await falhaCom(
      comSessao(eu.hash, (c) =>
        c.query("INSERT INTO perfis_usuario (usuario_id, avatar_foto) VALUES ($1, 'http://x')", [
          eu.usuarioId,
        ]),
      ),
      VIOLA_CHECK,
    );
    await falhaCom(
      comSessao(eu.hash, (c) =>
        c.query("INSERT INTO perfis_usuario (usuario_id, avatar_cor) VALUES ($1, 'neon')", [
          eu.usuarioId,
        ]),
      ),
      VIOLA_CHECK,
    );
  });

  it("não há exclusão", async () => {
    const eu = await criarSessao(["financeiro"], "perfil-e");
    await comSessao(eu.hash, (c) =>
      c.query("INSERT INTO perfis_usuario (usuario_id, funcao) VALUES ($1, 'X1')", [eu.usuarioId]),
    );
    await falhaCom(
      comSessao(eu.hash, (c) =>
        c.query("DELETE FROM perfis_usuario WHERE usuario_id = $1", [eu.usuarioId]),
      ),
      SEM_PERMISSAO,
    );
  });
});
