import { getRequest } from "@tanstack/react-start/server";

export function ipDe(req: Request): string | null {
  return req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip") ?? null;
}

export function userAgentDe(req: Request): string | null {
  return req.headers.get("user-agent")?.slice(0, 400) ?? null;
}

export function dadosDaRequisicao(req: Request = getRequest()) {
  return { ip: ipDe(req), userAgent: userAgentDe(req) };
}
