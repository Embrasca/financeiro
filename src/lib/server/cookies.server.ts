/** Cookies __Host-: sempre Secure, Path=/, sem Domain, HttpOnly e SameSite=Lax. */
export function cookieHost(nome: `__Host-${string}`, valor: string, maxAge: number): string {
  if (!/^[A-Za-z0-9._-]*$/.test(valor)) throw new Error("Valor de cookie inválido.");
  return `${nome}=${valor}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function apagarCookie(nome: `__Host-${string}`): string {
  return `${nome}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function lerCookie(request: Request, nome: string): string | undefined {
  const bruto = request.headers.get("cookie") ?? "";
  for (const parte of bruto.split(/;\s*/)) {
    const i = parte.indexOf("=");
    if (i > 0 && parte.slice(0, i) === nome) return parte.slice(i + 1);
  }
  return undefined;
}

export function redirecionar(destino: string, cookies: string[] = []): Response {
  const h = new Headers({ location: destino, "cache-control": "no-store" });
  for (const c of cookies) h.append("set-cookie", c);
  return new Response(null, { status: 302, headers: h });
}
