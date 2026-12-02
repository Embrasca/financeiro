/** Página de erro com a marca, sem scripts inline (compatível com a CSP). */
export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <title>Embrasca Financeiro — página indisponível</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <style>
      body { font: 15px/1.5 Manrope, system-ui, -apple-system, sans-serif; background: #f6faf7; color: #1d2b22; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 1.5rem; }
      .card { max-width: 28rem; width: 100%; text-align: center; padding: 2rem; background: #fff; border: 1px solid #dfe9e2; border-radius: 1rem; box-shadow: 0 8px 24px rgba(20,50,30,.06); }
      .marca { display: inline-flex; align-items: center; gap: .5rem; font-weight: 600; color: #1f4a32; margin-bottom: 1rem; }
      .ponto { width: .6rem; height: .6rem; border-radius: 999px; background: #3fae6a; }
      h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
      p { color: #4b5d52; margin: 0 0 1.5rem; }
      a { display: inline-block; padding: 0.5rem 1rem; border-radius: 0.5rem; text-decoration: none; background: #1f4a32; color: #fff; }
    </style>
  </head>
  <body>
    <div class="card">
      <div class="marca"><span class="ponto"></span> Embrasca Financeiro</div>
      <h1>Esta página não carregou</h1>
      <p>Algo deu errado do nosso lado. Tente recarregar ou volte ao início. Se persistir, avise a TI.</p>
      <a href="/">Voltar ao início</a>
    </div>
  </body>
</html>`;
}
