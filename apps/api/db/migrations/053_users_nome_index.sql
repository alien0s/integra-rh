-- 053_users_nome_index.sql
--
-- GET /usuarios passa a paginar de verdade no banco (LIMIT/OFFSET + busca
-- por nome/e-mail), em vez de trazer a tabela inteira e cortar no front —
-- ver listUsuarios() em lib/usuarios.ts. O único ORDER BY usado ali
-- (`ORDER BY u.nome`) não tinha índice nenhum; sem ele, LIMIT/OFFSET exige
-- ordenar a tabela inteira em memória a cada página. pg_trgm + índice GIN
-- também acelera a busca por nome/e-mail (ILIKE '%termo%', que um índice
-- B-tree comum não ajuda nem no prefixo).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_users_nome ON users(nome);
CREATE INDEX IF NOT EXISTS idx_users_nome_trgm ON users USING gin (nome gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_users_email_trgm ON users USING gin (email gin_trgm_ops);
