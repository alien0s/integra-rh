-- 042_remover_fluxo_aprovadores.sql
-- Reverte a 037: a tela "Fluxo de aprovação" (FluxoAprovacaoAdmin.tsx) não
-- vai mais configurar exceções por grupo/usuário nem multiaprovação por
-- setor — isso passou a ser desnecessário com user_setor (migration 040):
-- quem tem mais de um setor já é aprovado por todos eles automaticamente,
-- sem precisar de configuração manual. A tela passa a ser só "etapa + papel
-- responsável" (mockup visual, sem tabela própria). Tabela nunca chegou a
-- ser lida pelo fluxo real de decisão e estava vazia (0 linhas) quando esta
-- migration foi escrita — sem dado de produção a preservar.
DROP TABLE IF EXISTS fluxo_aprovadores;
