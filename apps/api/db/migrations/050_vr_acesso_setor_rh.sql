-- 50. VR: acesso por SETOR "Recursos Humanos" (os papéis DP e COORDENADOR DP foram excluídos)
--
-- O pessoal do DP foi pro setor Recursos Humanos e o papel COORDENADOR DP virou
-- COORDENADOR (papel já existente, usado em vários setores). Como a equipe do RH
-- tem papel COLABORADOR/COORDENADOR/RH — papéis que existem em outros setores —,
-- a regra do VR passa a ser:
--   papel ADMIN, ASSISTENTE ou TESOUREIRO   OU   setor = 'Recursos Humanos'
--
-- Mantém RLS ENABLE + FORCE como estão: só troca a condição das policies
-- (ALTER POLICY). Precisa rodar com o dono das tabelas (erpuser).
-- Mantenha IGUAL a PAPEIS_LIBERADOS_VR / SETOR_RH em routes/vr.routes.ts.
--
-- Depende de `app.setor` estar sendo setado em lib/database.ts (setarIdentidadeNaTransacao)
-- a partir de usuario.setor — a migration 047 já usa. Sem isso, o RH ficaria SEM acesso.

BEGIN;

ALTER POLICY vr_mes_acesso ON vr_mes
  USING (
    current_setting('app.papel', true) = ANY (ARRAY['ADMIN', 'ASSISTENTE', 'TESOUREIRO'])
    OR current_setting('app.setor', true) = 'Recursos Humanos'
  )
  WITH CHECK (
    current_setting('app.papel', true) = ANY (ARRAY['ADMIN', 'ASSISTENTE', 'TESOUREIRO'])
    OR current_setting('app.setor', true) = 'Recursos Humanos'
  );

ALTER POLICY vr_dia_elegivel_acesso ON vr_dia_elegivel
  USING (
    current_setting('app.papel', true) = ANY (ARRAY['ADMIN', 'ASSISTENTE', 'TESOUREIRO'])
    OR current_setting('app.setor', true) = 'Recursos Humanos'
  )
  WITH CHECK (
    current_setting('app.papel', true) = ANY (ARRAY['ADMIN', 'ASSISTENTE', 'TESOUREIRO'])
    OR current_setting('app.setor', true) = 'Recursos Humanos'
  );

ALTER POLICY vr_registro_acesso ON vr_registro
  USING (
    current_setting('app.papel', true) = ANY (ARRAY['ADMIN', 'ASSISTENTE', 'TESOUREIRO'])
    OR current_setting('app.setor', true) = 'Recursos Humanos'
  )
  WITH CHECK (
    current_setting('app.papel', true) = ANY (ARRAY['ADMIN', 'ASSISTENTE', 'TESOUREIRO'])
    OR current_setting('app.setor', true) = 'Recursos Humanos'
  );

ALTER POLICY vr_lancamento_acesso ON vr_lancamento
  USING (
    current_setting('app.papel', true) = ANY (ARRAY['ADMIN', 'ASSISTENTE', 'TESOUREIRO'])
    OR current_setting('app.setor', true) = 'Recursos Humanos'
  )
  WITH CHECK (
    current_setting('app.papel', true) = ANY (ARRAY['ADMIN', 'ASSISTENTE', 'TESOUREIRO'])
    OR current_setting('app.setor', true) = 'Recursos Humanos'
  );

ALTER POLICY vr_fechamento_entidade_acesso ON vr_fechamento_entidade
  USING (
    current_setting('app.papel', true) = ANY (ARRAY['ADMIN', 'ASSISTENTE', 'TESOUREIRO'])
    OR current_setting('app.setor', true) = 'Recursos Humanos'
  )
  WITH CHECK (
    current_setting('app.papel', true) = ANY (ARRAY['ADMIN', 'ASSISTENTE', 'TESOUREIRO'])
    OR current_setting('app.setor', true) = 'Recursos Humanos'
  );

COMMIT;

-- Conferência (deve mostrar a nova condição nas 5 tabelas):
-- SELECT tablename, policyname, qual FROM pg_policies WHERE tablename LIKE 'vr_%' ORDER BY 1;