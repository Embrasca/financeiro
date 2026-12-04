/**
 * Cabeçalhos de segurança (spec §9). Aplicados a todas as respostas do servidor
 * em src/server.ts; arquivos estáticos recebem os seus via routeRules do Nitro (vite.config.ts).
 */
export function politicaCsp(nonce: string, desenvolvimento: boolean): string {
  const script = desenvolvimento ? "'self' 'unsafe-inline'" : `'self' 'nonce-${nonce}'`;
  return [
    "default-src 'self'",
    `script-src ${script}`,
    // Radix/sonner aplicam estilos inline (posicionamento); risco baixo — docs/SEGURANCA.md.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    desenvolvimento ? "connect-src 'self' ws: wss:" : "connect-src 'self'",
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self' https://login.microsoftonline.com",
    "worker-src 'self'",
    "manifest-src 'self'",
    ...(desenvolvimento ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export const CABECALHOS_FIXOS: Record<string, string> = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Permissions-Policy":
    "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=(), interest-cohort=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Robots-Tag": "noindex, nofollow",
};

export function aplicarCabecalhos(
  resposta: Response,
  nonce: string,
  desenvolvimento: boolean,
): Response {
  const r = new Response(resposta.body, resposta);
  for (const [k, v] of Object.entries(CABECALHOS_FIXOS)) {
    if (desenvolvimento && k === "Strict-Transport-Security") continue;
    r.headers.set(k, v);
  }
  r.headers.set("Content-Security-Policy", politicaCsp(nonce, desenvolvimento));
  const tipo = r.headers.get("content-type") ?? "";
  if (tipo.includes("text/html") && !r.headers.has("cache-control")) {
    r.headers.set("Cache-Control", "no-store");
  }
  return r;
}
