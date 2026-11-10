-- Presença: timestamp do último "heartbeat" de atividade do usuário no app
-- (ver POST /usuarios/presenca). NULL = nunca teve presença registrada
-- (ex.: usuários criados antes desta feature). Não é o mesmo que
-- last_login_at (só atualiza no login) nem updated_at (trigger genérico de
-- qualquer UPDATE na linha).
ALTER TABLE users ADD COLUMN last_seen_at TIMESTAMPTZ;
