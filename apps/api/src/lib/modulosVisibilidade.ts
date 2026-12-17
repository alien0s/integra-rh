import postgres from "postgres";

import { getDatabase } from "./database.js";

/* ──────────────────────────────────────────────────────────────────────────
 * Visibilidade de módulos (sidebar + acesso à rota) por papel — tela
 * "Tabelas" (ADMIN). Tabela esparsa (`modulos_visibilidade`, ver
 * 030_modulos_visibilidade.sql): só guarda exceções, ausência de linha para
 * um (módulo, papel) = visível. `modulo_codigo` não tem catálogo no banco —
 * o conjunto de módulos vive no front (AppSidebar.tsx, MODULOS_SIDEBAR).
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * Uma exceção de visibilidade/lançamento (módulo × papel), já com o papel
 * resolvido. `visivel`: o papel vê/acessa o módulo. `liberadoAntecipado`:
 * durante o lançamento beta, esse papel já usa o módulo sem cadeado (ver
 * 031_modulos_visibilidade_liberado_antecipado.sql) — só importa pra quem já
 * é `visivel`.
 */
export interface ModuloVisibilidadeOverride {
  moduloCodigo: string;
  roleId: string;
  roleCodigo: string;
  roleNome: string;
  visivel: boolean;
  liberadoAntecipado: boolean;
}

const SELECT_OVERRIDE = (sql: ReturnType<typeof postgres>) => sql`
  SELECT
    mv.modulo_codigo       AS "moduloCodigo",
    mv.role_id             AS "roleId",
    r.codigo               AS "roleCodigo",
    r.nome                 AS "roleNome",
    mv.visivel,
    mv.liberado_antecipado AS "liberadoAntecipado"
  FROM modulos_visibilidade mv
  JOIN roles r ON r.id = mv.role_id
`;

/** Lista todas as exceções cadastradas (matriz completa da tela admin). */
export async function listModulosVisibilidade(): Promise<ModuloVisibilidadeOverride[]> {
  const sql = getDatabase();
  return sql<ModuloVisibilidadeOverride[]>`
    ${SELECT_OVERRIDE(sql)} ORDER BY mv.modulo_codigo, r.nivel DESC
  `;
}

/**
 * Define a visibilidade de um módulo para um papel (upsert — cria a exceção
 * ou corrige a já existente). Retorna null se `roleId` não existir (FK
 * 23503 — a rota trata como 404).
 */
export async function definirVisibilidade(
  moduloCodigo: string,
  roleId: string,
  visivel: boolean,
): Promise<ModuloVisibilidadeOverride | null> {
  const sql = getDatabase();

  const [role] = await sql<{ id: string }[]>`
    SELECT id FROM roles WHERE id = ${roleId} LIMIT 1
  `;
  if (!role) return null;

  await sql`
    INSERT INTO modulos_visibilidade (modulo_codigo, role_id, visivel)
    VALUES (${moduloCodigo}, ${roleId}, ${visivel})
    ON CONFLICT (modulo_codigo, role_id) DO UPDATE SET visivel = EXCLUDED.visivel
  `;

  const [atualizado] = await sql<ModuloVisibilidadeOverride[]>`
    ${SELECT_OVERRIDE(sql)} WHERE mv.modulo_codigo = ${moduloCodigo} AND mv.role_id = ${roleId}
  `;
  return atualizado;
}

/**
 * Códigos de módulo NEGADOS (visivel = FALSE) para um papel — usado no login
 * para gravar `modulosRestritos` no token (ver calcularModulosRestritos em
 * lib/authUser.ts). Quem chama já pula ADMIN/modo dev antes de chegar aqui
 * (mesma convenção de exigirPapeis() — ADMIN sempre livre).
 */
export async function listModulosRestritosPorPapel(papelCodigo: string): Promise<string[]> {
  const sql = getDatabase();
  const linhas = await sql<{ moduloCodigo: string }[]>`
    SELECT mv.modulo_codigo AS "moduloCodigo"
    FROM modulos_visibilidade mv
    JOIN roles r ON r.id = mv.role_id
    WHERE r.codigo = ${papelCodigo} AND mv.visivel = FALSE
  `;
  return linhas.map((l) => l.moduloCodigo);
}

/**
 * Define se um módulo está liberado antecipadamente (sem cadeado) pra um
 * papel durante o lançamento beta (upsert). Retorna null se `roleId` não
 * existir (a rota trata como 404).
 */
export async function definirLiberadoAntecipado(
  moduloCodigo: string,
  roleId: string,
  liberadoAntecipado: boolean,
): Promise<ModuloVisibilidadeOverride | null> {
  const sql = getDatabase();

  const [role] = await sql<{ id: string }[]>`
    SELECT id FROM roles WHERE id = ${roleId} LIMIT 1
  `;
  if (!role) return null;

  await sql`
    INSERT INTO modulos_visibilidade (modulo_codigo, role_id, liberado_antecipado)
    VALUES (${moduloCodigo}, ${roleId}, ${liberadoAntecipado})
    ON CONFLICT (modulo_codigo, role_id) DO UPDATE SET liberado_antecipado = EXCLUDED.liberado_antecipado
  `;

  const [atualizado] = await sql<ModuloVisibilidadeOverride[]>`
    ${SELECT_OVERRIDE(sql)} WHERE mv.modulo_codigo = ${moduloCodigo} AND mv.role_id = ${roleId}
  `;
  return atualizado;
}

/**
 * Códigos de módulo liberados ANTECIPADAMENTE (sem cadeado) para um papel
 * durante o lançamento beta — usado no login para gravar
 * `modulosBetaLiberados` no token (ver calcularModulosBetaLiberados em
 * lib/authUser.ts). Quem chama já pula ADMIN/modo dev (mesma convenção de
 * listModulosRestritosPorPapel acima).
 */
export async function listModulosBetaLiberadosPorPapel(papelCodigo: string): Promise<string[]> {
  const sql = getDatabase();
  const linhas = await sql<{ moduloCodigo: string }[]>`
    SELECT mv.modulo_codigo AS "moduloCodigo"
    FROM modulos_visibilidade mv
    JOIN roles r ON r.id = mv.role_id
    WHERE r.codigo = ${papelCodigo} AND mv.liberado_antecipado = TRUE
  `;
  return linhas.map((l) => l.moduloCodigo);
}

/* ──────────────────────────────────────────────────────────────────────────
 * Visibilidade de módulos por SETOR (modulos_visibilidade_setor, ver
 * 049_modulos_visibilidade_setor.sql) — mesma semântica esparsa da matriz por
 * papel acima, combinada com ela por E lógico (ver calcularModulosRestritos
 * em lib/authUser.ts: um módulo só é visível se o papel permitir E nenhum dos
 * setores do usuário negar).
 * ────────────────────────────────────────────────────────────────────────── */

/** Uma exceção de visibilidade (módulo × setor), já com o setor resolvido. */
export interface ModuloVisibilidadeSetorOverride {
  moduloCodigo: string;
  setorId: string;
  setorNome: string;
  visivel: boolean;
}

const SELECT_OVERRIDE_SETOR = (sql: ReturnType<typeof postgres>) => sql`
  SELECT
    mvs.modulo_codigo AS "moduloCodigo",
    mvs.setor_id      AS "setorId",
    s.nome            AS "setorNome",
    mvs.visivel
  FROM modulos_visibilidade_setor mvs
  JOIN setor s ON s.id = mvs.setor_id
`;

/** Lista todas as exceções por setor cadastradas (matriz completa da tela admin). */
export async function listModulosVisibilidadeSetor(): Promise<ModuloVisibilidadeSetorOverride[]> {
  const sql = getDatabase();
  return sql<ModuloVisibilidadeSetorOverride[]>`
    ${SELECT_OVERRIDE_SETOR(sql)} ORDER BY mvs.modulo_codigo, s.nome
  `;
}

/**
 * Define a visibilidade de um módulo para um setor (upsert). Retorna null se
 * `setorId` não existir (FK 23503 — a rota trata como 404).
 */
export async function definirVisibilidadeSetor(
  moduloCodigo: string,
  setorId: string,
  visivel: boolean,
): Promise<ModuloVisibilidadeSetorOverride | null> {
  const sql = getDatabase();

  const [setor] = await sql<{ id: string }[]>`
    SELECT id FROM setor WHERE id = ${setorId} LIMIT 1
  `;
  if (!setor) return null;

  await sql`
    INSERT INTO modulos_visibilidade_setor (modulo_codigo, setor_id, visivel)
    VALUES (${moduloCodigo}, ${setorId}, ${visivel})
    ON CONFLICT (modulo_codigo, setor_id) DO UPDATE SET visivel = EXCLUDED.visivel
  `;

  const [atualizado] = await sql<ModuloVisibilidadeSetorOverride[]>`
    ${SELECT_OVERRIDE_SETOR(sql)} WHERE mvs.modulo_codigo = ${moduloCodigo} AND mvs.setor_id = ${setorId}
  `;
  return atualizado;
}

/**
 * Códigos de módulo NEGADOS (visivel = FALSE) pra algum dos setores
 * informados — usado no login pra gravar `modulosRestritos` no token (ver
 * calcularModulosRestritos em lib/authUser.ts). Basta UM dos setores do
 * usuário negar pra entrar na lista (E lógico com a visibilidade por papel:
 * qualquer restrição, de papel ou de setor, esconde o módulo).
 */
export async function listModulosRestritosPorSetores(setorIds: string[]): Promise<string[]> {
  if (setorIds.length === 0) return [];
  const sql = getDatabase();
  const linhas = await sql<{ moduloCodigo: string }[]>`
    SELECT DISTINCT mvs.modulo_codigo AS "moduloCodigo"
    FROM modulos_visibilidade_setor mvs
    WHERE mvs.setor_id = ANY(${setorIds}) AND mvs.visivel = FALSE
  `;
  return linhas.map((l) => l.moduloCodigo);
}
