import { describe, expect, it } from "vitest";
import { aplicarCabecalhos, politicaCsp } from "./seguranca.server";

describe("cabeçalhos de segurança", () => {
  it("CSP de produção: só scripts do próprio domínio + nonce, sem unsafe-eval/inline", () => {
    const csp = politicaCsp("abc", false);
    expect(csp).toContain("script-src 'self' 'nonce-abc'");
    expect(csp).not.toMatch(/unsafe-eval/);
    expect(csp.match(/script-src[^;]*/)![0]).not.toContain("unsafe-inline");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });
  it("aplica HSTS, nosniff, referrer, robots e no-store em HTML", () => {
    const r = aplicarCabecalhos(
      new Response("<html>", { headers: { "content-type": "text/html" } }),
      "n",
      false,
    );
    expect(r.headers.get("strict-transport-security")).toMatch(/max-age=\d{8}; includeSubDomains/);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(r.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("permissions-policy")).toContain("camera=()");
  });
});
