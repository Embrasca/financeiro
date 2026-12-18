-- ============================================================
-- 0021 — Documentos no acesso externo
--
-- * Quem tem a permissão "anexar documentos" envia arquivos para o contrato.
-- * Vê os que ele mesmo enviou. Os documentos do contrato e dos aditivos
--   (PDFs com valores) só aparecem para quem também pode "ver valores".
-- * Para enviar, precisa ler e criar a pasta de contratos no cadastro de pastas.
-- ============================================================

CREATE POLICY "anexos: externo lê documentos do contrato" ON public.anexos
  FOR SELECT TO app_runtime
  USING (
    (SELECT public.e_externo()) AND ativo AND (
      (entidade = 'contrato' AND entidade_id IS NOT NULL
        AND (SELECT public.acesso_externo_flag(entidade_id, 'ver'))
        AND (criado_por = (SELECT public.usuario_atual())
             OR (SELECT public.acesso_externo_flag(entidade_id, 'valores'))))
      OR (entidade = 'aditivo' AND EXISTS (
            SELECT 1 FROM public.contrato_aditivos ad
            WHERE ad.id = anexos.entidade_id
              AND (SELECT public.acesso_externo_flag(ad.contrato_id, 'valores'))))
    )
  );

CREATE POLICY "anexos: externo envia ao contrato" ON public.anexos
  FOR INSERT TO app_runtime
  WITH CHECK (
    (SELECT public.e_externo()) AND entidade = 'contrato' AND entidade_id IS NOT NULL
    AND (SELECT public.acesso_externo_flag(entidade_id, 'documentos'))
  );

CREATE POLICY "pastas: externo lê" ON public.pastas_sharepoint
  FOR SELECT TO app_runtime USING ((SELECT public.e_externo()));
CREATE POLICY "pastas: externo cria a pasta de contratos" ON public.pastas_sharepoint
  FOR INSERT TO app_runtime
  WITH CHECK ((SELECT public.e_externo()) AND tipo = 'contratos');
