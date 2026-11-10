BEGIN;

-- A 1ª etapa (PENDENTE) também passa a ser configurável por grupo de
-- entidade: quais papéis (Gerente e/ou Coordenador) entram na exigência de
-- aprovação por setor vinculado ao colaborador. Continua sendo "1 aprovação
-- por setor vinculado pra cada papel exigido" (feriasFluxo.ts) — só a LISTA
-- de papéis vira editável; sem override pro grupo, o padrão continua sendo
-- os dois (GESTOR e COORDENADOR), igual hoje.
--
-- Pra isso, uma linha (grupo, 'PENDENTE') deixa de significar "o papel que
-- decide" (como em APROVADO_GESTOR/APROVADO_RH) e passa a significar "mais
-- um papel que entra na exigência" — por isso a tabela agora aceita
-- MÚLTIPLAS linhas por (grupo, 'PENDENTE'), uma por papel exigido, mas
-- continua só 1 linha por (grupo, etapa) pras etapas de decisor único.

ALTER TABLE fluxo_papel_por_etapa DROP CONSTRAINT fluxo_papel_por_etapa_etapa_valida;
ALTER TABLE fluxo_papel_por_etapa ADD CONSTRAINT fluxo_papel_por_etapa_etapa_valida
  CHECK (etapa IN ('PENDENTE', 'APROVADO_GESTOR', 'APROVADO_RH'));

DROP INDEX IF EXISTS idx_fluxo_papel_por_etapa_grupo_etapa;

-- Etapas de decisor único (RH/Assistente): no máx. 1 linha por (grupo, etapa).
CREATE UNIQUE INDEX idx_fluxo_papel_por_etapa_decisor_unico
  ON fluxo_papel_por_etapa(grupo, etapa)
  WHERE etapa <> 'PENDENTE';

-- 1ª etapa: várias linhas por grupo (uma por papel exigido), sem repetir papel.
CREATE UNIQUE INDEX idx_fluxo_papel_por_etapa_etapa1_papel
  ON fluxo_papel_por_etapa(grupo, etapa, papel_id)
  WHERE etapa = 'PENDENTE';

COMMIT;
