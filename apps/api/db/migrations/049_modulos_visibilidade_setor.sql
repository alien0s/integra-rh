-- 049_modulos_visibilidade_setor.sql
-- Visibilidade de módulos (sidebar + acesso à rota) por SETOR, em cima da já
-- existente por papel (030_modulos_visibilidade.sql). Mesma semântica
-- esparsa: ausência de linha para um (módulo, setor) = visível (default).
--
-- Combinação com a visibilidade por papel: E lógico — um módulo só aparece
-- pra um usuário se o papel permitir E (nenhum dos setores dele negar). Ver
-- calcularModulosRestritos() em auth.routes.ts, que faz a união dos dois
-- conjuntos de restrição antes de gravar no token.
--
-- Sem RLS/updated_at, mesma convenção de modulos_visibilidade.

CREATE TABLE IF NOT EXISTS modulos_visibilidade_setor (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  modulo_codigo VARCHAR(50) NOT NULL,
  setor_id UUID NOT NULL REFERENCES setor(id) ON DELETE CASCADE,
  visivel BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_modulos_visibilidade_setor_modulo_setor
  ON modulos_visibilidade_setor(modulo_codigo, setor_id);

COMMENT ON TABLE modulos_visibilidade_setor IS
  'Exceções de visibilidade/acesso por setor, por módulo (sidebar + rota). Ausência de linha = visível (default). Combinada com modulos_visibilidade (por papel) via E lógico.';
COMMENT ON COLUMN modulos_visibilidade_setor.modulo_codigo IS
  'Código estável do módulo (slug da URL sem a barra) — mesmo catálogo de modulos_visibilidade.modulo_codigo, definido no front (AppSidebar.tsx).';
COMMENT ON COLUMN modulos_visibilidade_setor.visivel IS
  'Só guarda exceções: FALSE nega explicitamente pra quem está nesse setor; TRUE reverte uma negação anterior sem apagar a linha.';
