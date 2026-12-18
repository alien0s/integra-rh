-- 052_permissoes_edicao_usuario.sql
-- Permissão de EDIÇÃO do cadastro de outros usuários, por papel e campo a
-- campo — configurada pelo ADMIN em Sistema → Permissões (ver
-- lib/permissoesEdicaoUsuario.ts). Mesmo padrão esparso de
-- modulos_visibilidade (030): só guarda o que o ADMIN marcou; sem linha =
-- NÃO pode editar. ADMIN ignora a tabela (sempre pode tudo).
--
-- `campo_codigo` não tem FK: o catálogo de campos é fixo no código da API
-- (CAMPOS_EDITAVEIS_USUARIO) — entidade, setores, funcao, papel, telefone,
-- tipo_funcionario.
--
-- A checagem por CAMPO é feita na API (PATCH /usuarios/:id e rotas de
-- setores). O RLS de users (006_users.sql, policy users_atualizar) só
-- enxerga a linha: libera o UPDATE para papéis com alguma permissão aqui.
CREATE TABLE IF NOT EXISTS permissoes_edicao_usuario (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campo_codigo VARCHAR(50) NOT NULL,
  role_id      UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  pode_editar  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_permissoes_edicao_usuario_campo_role
  ON permissoes_edicao_usuario (campo_codigo, role_id);

COMMENT ON TABLE permissoes_edicao_usuario IS
  'Quais papéis podem editar quais campos do cadastro de OUTROS usuários (sem linha = não pode; ADMIN sempre pode). Ver lib/permissoesEdicaoUsuario.ts.';

-- RLS de users: reaplica users_atualizar (definida em 006_users.sql, que é
-- a fonte da verdade) incluindo papéis com alguma permissão de edição.
DROP POLICY IF EXISTS users_atualizar ON users;
CREATE POLICY users_atualizar ON users
  FOR UPDATE
  USING (
    id::text = current_setting('app.user_id', true)
    OR current_setting('app.papel', true) = ANY (ARRAY['ADMIN', 'DP', 'COORDENADOR DP'])
    OR EXISTS (
      SELECT 1 FROM permissoes_edicao_usuario p
      JOIN roles r ON r.id = p.role_id
      WHERE r.codigo = current_setting('app.papel', true) AND p.pode_editar
    )
  )
  WITH CHECK (
    id::text = current_setting('app.user_id', true)
    OR current_setting('app.papel', true) = ANY (ARRAY['ADMIN', 'DP', 'COORDENADOR DP'])
    OR EXISTS (
      SELECT 1 FROM permissoes_edicao_usuario p
      JOIN roles r ON r.id = p.role_id
      WHERE r.codigo = current_setting('app.papel', true) AND p.pode_editar
    )
  );
