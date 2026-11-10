-- 040_users_multiplos_setores.sql
-- FASE 1 de uma mudança maior no modelo: hoje cada usuário pertence a
-- exatamente UM setor (users.setor_id, FK simples). Isso não cobre pessoas
-- que respondem por mais de um setor (ex.: secretárias que atendem 2-3
-- setores diferentes) — elas precisam estar vinculadas a vários.
--
-- Esta migration é SÓ ADITIVA: cria a tabela de vínculo N:N (user_setor) e
-- migra pra ela o que já existe em users.setor_id, SEM remover a coluna
-- nem mudar nenhuma lógica que ainda lê users.setor_id como setor único
-- (feriasFluxo.ts, RLS de ferias_solicitacoes/users, fluxo_aprovadores,
-- chefia por setor em 014/035). Tudo isso continua funcionando exatamente
-- como hoje, lendo o setor "principal" pela FK de sempre.
--
-- NÃO EXECUTAR sem revisar com o time: tem gente usando o site agora. A
-- migration em si é não-destrutiva (CREATE TABLE + INSERT, não toca em
-- users.setor_id nem em nenhuma outra tabela), mas a trava é de processo —
-- rodar fora de uma janela combinada é desnecessário e evitável.
--
-- PRÓXIMOS PASSOS (fora do escopo deste arquivo, feitos à parte depois):
--   1. API passa a escrever em user_setor (criação/edição de usuário) além
--      de (ou no lugar de) users.setor_id.
--   2. Lógica de aprovação/chefia é adaptada pra ler user_setor em vez da
--      FK única (isso também é quando a ideia de "exceção" em
--      fluxo_aprovadores por setor deixa de ser necessária — com
--      multi-setor nativo, o fluxo real volta a ser só etapas+papéis
--      configuráveis, sem precisar de exceção por grupo/usuário).
--   3. Só então remover users.setor_id (FK) e o índice idx_users_setor_id —
--      depois de nada mais depender da coluna.
--
-- Regra de produto: por padrão TODO usuário deve ter pelo menos um setor.
-- Hoje (04/11/2026) isso já vale pros 151 usuários existentes (nenhum com
-- setor_id NULL), por isso o backfill abaixo cobre 100% da base sem deixar
-- ninguém "sem setor". Não há, ainda, um gatilho no banco que *force* essa
-- regra pra linhas novas — a API ainda cria usuário sem saber de
-- user_setor (passo 1 acima), então um trigger de verdade aqui quebraria
-- todo INSERT/UPDATE em users até a API ser adaptada. Enforcement de
-- verdade entra junto do passo 1, na API (e, se fizer sentido depois, como
-- constraint trigger DEFERRABLE em user_setor).

BEGIN;

CREATE TABLE IF NOT EXISTS user_setor (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  setor_id UUID NOT NULL REFERENCES setor(id) ON DELETE RESTRICT,
  -- Setor "principal" do usuário (no máx. 1 por usuário) — equivalente ao
  -- users.setor_id de hoje, usado durante a transição em qualquer lugar que
  -- ainda só saiba lidar com um setor por pessoa.
  principal BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_setor_user_setor ON user_setor(user_id, setor_id);
CREATE INDEX IF NOT EXISTS idx_user_setor_user_id ON user_setor(user_id);
CREATE INDEX IF NOT EXISTS idx_user_setor_setor_id ON user_setor(setor_id);
-- No máximo um setor marcado como principal por usuário.
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_setor_principal_unico ON user_setor(user_id) WHERE principal;

COMMENT ON TABLE user_setor IS 'Vínculo N:N usuário↔setor (fase 1 da remoção de users.setor_id — ver comentário no topo da migration 040).';
COMMENT ON COLUMN user_setor.principal IS 'Setor principal do usuário (no máx. 1 por usuário, via índice único parcial). Equivalente ao users.setor_id durante a transição.';

-- Backfill: todo usuário que já tem users.setor_id ganha o vínculo
-- correspondente, marcado como principal — ninguém fica "sem setor" com
-- esta migration, e nada muda pra quem só tinha um setor mesmo.
INSERT INTO user_setor (user_id, setor_id, principal)
SELECT id, setor_id, TRUE
FROM users
WHERE setor_id IS NOT NULL
ON CONFLICT (user_id, setor_id) DO NOTHING;

COMMIT;
