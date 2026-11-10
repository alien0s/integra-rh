-- 047_ferias_visao_geral_por_setor.sql
-- Visão geral de férias liberada também por SETOR (não só por papel):
--   - quem for do setor "Recursos Humanos" vê tudo, seja qual for o papel;
--   - colaborador (papel base) do setor "Departamento Pessoal" também só
--     visualiza (sem aprovar/recusar — isso continua travado por papel nas
--     outras policies/rotas, inalteradas aqui).
-- Precisa de `app.setor` na transação (ver setarIdentidadeNaTransacao em
-- apps/api/src/lib/database.ts) — sem ele, current_setting devolve NULL e
-- as novas condições abaixo nunca combinam (comportamento anterior preservado).
BEGIN;

DROP POLICY IF EXISTS ferias_leitura ON ferias_solicitacoes;
CREATE POLICY ferias_leitura ON ferias_solicitacoes FOR SELECT USING (
  user_id::text = current_setting('app.user_id', true)
  OR current_setting('app.papel', true) = ANY (ARRAY['ADMIN', 'GESTOR', 'RH', 'ASSISTENTE', 'DP', 'COORDENADOR DP'])
  OR current_setting('app.setor', true) = 'Recursos Humanos'
  OR (
    current_setting('app.papel', true) = 'COLABORADOR'
    AND current_setting('app.setor', true) = 'Departamento Pessoal'
  )
);

COMMIT;
