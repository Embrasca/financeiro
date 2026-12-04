-- ============================================================
-- 0006 — Limite de tentativas por IP (login e envio de arquivos)
-- Substitui o binding de Rate Limiting do Cloudflare (hospedagem
-- passou para a Vercel — DECISOES D37). Janela fixa; contadores
-- antigos são apagados aos poucos pela própria função.
-- ============================================================

CREATE TABLE public.limites_requisicao (
  chave text NOT NULL,
  janela timestamptz NOT NULL,
  contagem integer NOT NULL DEFAULT 0,
  PRIMARY KEY (chave, janela)
);

ALTER TABLE public.limites_requisicao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.limites_requisicao FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.limites_requisicao FROM PUBLIC;
-- Sem políticas e sem GRANT ao app_runtime: acesso só pela função abaixo.

-- Soma uma tentativa e diz se ainda está dentro do limite.
CREATE OR REPLACE FUNCTION public.limite_consumir(p_chave text, p_maximo integer, p_janela_segundos integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_janela timestamptz;
  v_contagem integer;
BEGIN
  IF p_chave IS NULL OR p_maximo < 1 OR p_janela_segundos NOT BETWEEN 1 AND 3600 THEN
    RAISE EXCEPTION 'Parâmetros de limite inválidos.' USING ERRCODE = '22023';
  END IF;
  v_janela := to_timestamp(floor(extract(epoch FROM now()) / p_janela_segundos) * p_janela_segundos);
  INSERT INTO public.limites_requisicao AS l (chave, janela, contagem)
  VALUES (left(p_chave, 200), v_janela, 1)
  ON CONFLICT (chave, janela) DO UPDATE SET contagem = l.contagem + 1
  RETURNING contagem INTO v_contagem;
  -- Limpeza ocasional (≈1 em 50 chamadas).
  IF random() < 0.02 THEN
    DELETE FROM public.limites_requisicao WHERE janela < now() - interval '1 hour';
  END IF;
  RETURN v_contagem <= p_maximo;
END $$;

REVOKE ALL ON FUNCTION public.limite_consumir(text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.limite_consumir(text, integer, integer) TO app_runtime;
