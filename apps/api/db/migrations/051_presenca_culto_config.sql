-- =============================================================================
-- 051_presenca_culto_config.sql
-- Configuração do módulo Presença no Culto (uma linha só).
--
-- Antes o aprovador final era achado pelo PAPEL ("RH + gestor do próprio
-- setor") e quebrava sempre que alguém mexia nos papéis. Agora:
--   setor_rh_id         → o setor de RH. A chefia dele (gestor_id e manager_id
--                          no cadastro de setores) gerencia o módulo.
--   aprovador_final_id  → quem dá o veredito final. Vazio = o gestor_id do
--                          setor de RH (hoje a Norma).
--   tesoureiro_id       → quem aprova quando quem faltou é o aprovador final.
--                          Vazio = o primeiro usuário ativo com papel TESOUREIRO.
-- A regra antiga por papel continua só como último recurso, sem configuração.
-- =============================================================================

BEGIN;

CREATE TABLE presenca_culto_config (
  id                 BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id), -- garante uma linha só
  setor_rh_id        UUID REFERENCES setor(id) ON DELETE SET NULL,
  aprovador_final_id UUID REFERENCES users(id) ON DELETE SET NULL,
  tesoureiro_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  atualizado_por     UUID REFERENCES users(id),
  atualizado_em      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Setor de RH pelo nome; aprovador final fica vazio (segue o gestor do setor);
-- Tesoureiro fixado em quem tem o papel hoje.
INSERT INTO presenca_culto_config (setor_rh_id, tesoureiro_id)
SELECT
  (SELECT id FROM setor WHERE nome ILIKE 'Recursos Humanos' LIMIT 1),
  (SELECT u.id
     FROM users u
     JOIN roles r ON r.id = u.role_id
    WHERE r.codigo = 'TESOUREIRO' AND u.is_active
    ORDER BY u.id
    LIMIT 1);

COMMIT;

-- Conferência: setor RH, a chefia dele e o Tesoureiro
SELECT s.nome  AS setor_rh,
       g.nome  AS gerente_aprovador_final,
       m.nome  AS coordenadora,
       t.nome  AS tesoureiro
  FROM presenca_culto_config c
  LEFT JOIN setor s ON s.id = c.setor_rh_id
  LEFT JOIN users g ON g.id = COALESCE(c.aprovador_final_id, s.gestor_id)
  LEFT JOIN users m ON m.id = s.manager_id
  LEFT JOIN users t ON t.id = c.tesoureiro_id;