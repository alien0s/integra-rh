-- 043_ferias_multiaprovacao_setor.sql
-- Fecha o fluxo de aprovação de férias: a 1ª etapa deixa de ser decidida
-- por UMA pessoa (o gestor do setor único do colaborador, via
-- users.setor_id) e passa a exigir aprovação do GESTOR e do COORDENADOR de
-- CADA setor vinculado ao colaborador (tabela user_setor, migration 040) —
-- pra todo mundo, não só pra quem tem papel DP (ver feriasFluxo.ts). Hoje
-- (05/11/2026) a tabela ferias_solicitacoes tem 51 linhas reais, nenhuma em
-- PENDENTE (0 em andamento na 1ª etapa) — migração segura de aplicar.
--
-- "Coordenador do setor" (setor.manager_id) deixa de exigir o papel
-- COORDENADOR DP (um papel amplo, usado em vários outros módulos — VR,
-- qualificações, feriados — que não mexemos aqui) e passa a exigir o papel
-- genérico COORDENADOR, dedicado a essa posição. Hoje 0 setores têm
-- manager_id preenchido — nada a ajustar.
BEGIN;

-- Registro de quem já aprovou a 1ª etapa de uma solicitação — hoje isso são
-- as colunas escalares aprovado_gestor_por/aprovado_gestor_em em
-- ferias_solicitacoes, que só cabem UMA pessoa. Com multiaprovação, uma
-- linha por aprovador. Sem RLS própria — mesma convenção de user_setor/
-- fluxo_aprovadores (controle de acesso na API); só é gravada por
-- aprovarEtapa1 (lib/ferias.ts), sempre dentro de rodaComoUsuario.
-- aprovado_gestor_por/aprovado_gestor_em continuam existindo e passam a
-- registrar só o ÚLTIMO aprovador que completou a etapa (quem "fechou").
CREATE TABLE IF NOT EXISTS ferias_aprovacoes_etapa1 (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  solicitacao_id UUID NOT NULL REFERENCES ferias_solicitacoes(id) ON DELETE CASCADE,
  aprovador_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  aprovado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (solicitacao_id, aprovador_id)
);
CREATE INDEX IF NOT EXISTS idx_ferias_aprovacoes_etapa1_solicitacao
  ON ferias_aprovacoes_etapa1(solicitacao_id);

COMMENT ON TABLE ferias_aprovacoes_etapa1 IS
  'Uma linha por pessoa (gestor/coordenador de algum setor do colaborador) que já aprovou a 1ª etapa de uma solicitação de férias. A etapa só avança (feriasFluxo.ts/lib/ferias.ts: aprovarEtapa1) quando todo responsável calculado por responsaveisPrimeiraEtapaSql tiver uma linha aqui.';

-- Policy de escrita da 1ª etapa: substituída pela regra nova e universal
-- (gestor+coordenador de cada setor, calculada em feriasFluxo.ts) — a
-- checagem fina por responsável específico passa a viver só na API
-- (aprovarEtapa1), não mais replicada em SQL de RLS (evita manter duas
-- cópias da mesma lógica multi-setor em sincronia). A policy geral abaixo
-- cobre a permissão de papel (coarse-grained); a trava fina de "é você
-- mesmo um dos responsáveis desta solicitação" é 100% da aplicação.
DROP POLICY IF EXISTS ferias_atualizar_coord_dp ON ferias_solicitacoes;

-- COORDENADOR também precisa ler a própria linha pra decidir a 1ª etapa
-- (sem isso, a policy de SELECT filtra a solicitação inteira pra esse
-- papel antes mesmo de chegar à checagem fina da API).
DROP POLICY IF EXISTS ferias_leitura ON ferias_solicitacoes;
CREATE POLICY ferias_leitura ON ferias_solicitacoes FOR SELECT USING (
  user_id::text = current_setting('app.user_id', true)
  OR current_setting('app.papel', true) = ANY (ARRAY['ADMIN', 'GESTOR', 'COORDENADOR', 'RH', 'ASSISTENTE', 'DP', 'COORDENADOR DP'])
);

DROP POLICY IF EXISTS ferias_atualizar ON ferias_solicitacoes;
CREATE POLICY ferias_atualizar ON ferias_solicitacoes FOR UPDATE
USING (
  user_id::text = current_setting('app.user_id', true)
  OR current_setting('app.papel', true) = ANY (ARRAY['ADMIN', 'GESTOR', 'COORDENADOR', 'RH', 'ASSISTENTE'])
)
WITH CHECK (
  user_id::text = current_setting('app.user_id', true)
  OR current_setting('app.papel', true) = ANY (ARRAY['ADMIN', 'GESTOR', 'COORDENADOR', 'RH', 'ASSISTENTE'])
);

COMMIT;
