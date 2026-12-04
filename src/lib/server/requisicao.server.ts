import { getRequest } from "@tanstack/react-start/server";

/**
 * IP do cliente. Na Vercel, `x-real-ip` e `x-forwarded-for` são definidos pela
 * própria plataforma (o valor enviado pelo navegador é substituído).
 */
export function ipDe(req: Request): string | null {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  const encaminhado = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return encaminhado ? encaminhado.slice(0, 64) : null;
}

export function userAgentDe(req: Request): string | null {
  return req.headers.get("user-agent")?.slice(0, 400) ?? null;
}

export function dadosDaRequisicao(req: Request = getRequest()) {
  return { ip: ipDe(req), userAgent: userAgentDe(req) };
}
