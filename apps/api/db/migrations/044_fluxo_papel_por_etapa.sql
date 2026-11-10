-- 044_fluxo_papel_por_etapa.sql
-- Configuração real, por entidade (entities.grupo), de qual papel decide as
-- etapas de RH (status APROVADO_GESTOR) e Tesoureiro Assistente (status
-- APROVADO_RH) do fluxo de aprovação de férias — tela "Fluxo de aprovação"
-- (FluxoAprovacaoAdmin.tsx). A 1ª etapa (PENDENTE) não entra aqui: continua
-- automática (gerente+coordenador de cada setor vinculado, ver migration
-- 043 e feriasFluxo.ts).
--
-- Tabela ESPARSA, mesmo padrão de modulos_visibilidade (030/031): ausência
-- de linha para (grupo, etapa) = comportamento padrão hardcoded (RH decide
-- APROVADO_GESTOR, Tesoureiro Assistente decide APROVADO_RH — ver
-- SELECT_SOLICITACAO em lib/ferias.ts). Sem RLS: config pura, sem dono de
-- linha, controle de acesso só na rota (exigirPapeis() ADMIN-only em
-- ferias.routes.ts), mesma convenção de modulos_visibilidade/
-- fluxo_aprovadores/user_setor.
BEGIN;

CREATE TABLE IF NOT EXISTS fluxo_papel_por_etapa (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grupo VARCHAR(10) NOT NULL,
  CONSTRAINT fluxo_papel_por_etapa_grupo_valido
    CHECK (grupo IN ('UNoB', 'ANRA', 'ACeAm', 'Asur', 'AAmaR', 'MLa')),
  etapa VARCHAR(50) NOT NULL,
  CONSTRAINT fluxo_papel_por_etapa_etapa_valida
    CHECK (etapa IN ('APROVADO_GESTOR', 'APROVADO_RH')),
  papel_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_fluxo_papel_por_etapa_grupo_etapa
  ON fluxo_papel_por_etapa(grupo, etapa);

COMMENT ON TABLE fluxo_papel_por_etapa IS
  'Exceção, por grupo de entidade, de qual papel decide a etapa de RH (APROVADO_GESTOR) ou Tesoureiro Assistente (APROVADO_RH) do fluxo de férias. Ausência de linha = padrão hardcoded (RH / Tesoureiro Assistente) — ver SELECT_SOLICITACAO em lib/ferias.ts.';
COMMENT ON COLUMN fluxo_papel_por_etapa.etapa IS
  'Status da solicitação que esta exceção decide (APROVADO_GESTOR = etapa de RH; APROVADO_RH = etapa de Tesoureiro Assistente). A 1ª etapa (PENDENTE) não é configurável aqui — é automática por setor.';
COMMENT ON COLUMN fluxo_papel_por_etapa.papel_id IS
  'Papel que decide esta etapa para este grupo, em vez do padrão hardcoded.';

-- RLS de ferias_solicitacoes deixa de enumerar papéis fixos: com o papel da
-- etapa de RH/Assistente configurável por grupo, uma lista fixa (GESTOR/
-- COORDENADOR/RH/ASSISTENTE/...) bloquearia um papel configurado (ex.: DP)
-- mesmo com a API autorizando. A leitura já era, na prática, "todo mundo
-- que não é colaborador" (lista enumerava quase todos os papéis de
-- equipe) — isso só troca a enumeração por uma regra equivalente e mais
-- simples de manter; a autorização fina de verdade ("é você mesmo quem
-- decide ESSA solicitação") é 100% da API (podeDecidirEtapa, feriasFluxo.ts).
DROP POLICY IF EXISTS ferias_leitura ON ferias_solicitacoes;
CREATE POLICY ferias_leitura ON ferias_solicitacoes FOR SELECT USING (
  user_id::text = current_setting('app.user_id', true)
  OR current_setting('app.papel', true) <> 'COLABORADOR'
);

DROP POLICY IF EXISTS ferias_atualizar ON ferias_solicitacoes;
CREATE POLICY ferias_atualizar ON ferias_solicitacoes FOR UPDATE
USING (
  user_id::text = current_setting('app.user_id', true)
  OR current_setting('app.papel', true) <> 'COLABORADOR'
)
WITH CHECK (
  user_id::text = current_setting('app.user_id', true)
  OR current_setting('app.papel', true) <> 'COLABORADOR'
);

COMMIT;
