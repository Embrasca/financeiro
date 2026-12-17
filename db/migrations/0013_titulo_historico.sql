-- ============================================================
-- 0013 — Histórico de alterações de uma conta (título)
--
-- A trilha de auditoria só é legível por aprovador, contador e TI. Esta função
-- devolve, só para quem já pode ler os dados financeiros, o histórico de UMA
-- conta (quem mudou o quê e quando), sem abrir o resto da auditoria.
-- ============================================================
CREATE OR REPLACE FUNCTION public.titulo_historico(p_id uuid)
RETURNS TABLE (quando timestamptz, quem text, acao text, antes jsonb, depois jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.pode_ler_financeiro() THEN
    RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT a.criado_em, coalesce(u.nome, 'Sistema'), a.acao,
         a.antes - 'criado_em' - 'criado_por' - 'atualizado_em' - 'atualizado_por',
         a.depois - 'criado_em' - 'criado_por' - 'atualizado_em' - 'atualizado_por'
  FROM public.auditoria a
  LEFT JOIN public.usuarios u ON u.id = a.usuario_id
  WHERE a.entidade = 'titulos' AND a.entidade_id = p_id
  ORDER BY a.criado_em DESC;
END $$;

REVOKE ALL ON FUNCTION public.titulo_historico(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.titulo_historico(uuid) TO app_runtime;
