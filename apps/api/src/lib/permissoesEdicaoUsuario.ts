import { getDatabase } from "./database.js";

/* ──────────────────────────────────────────────────────────────────────────
 * Permissão de EDIÇÃO do cadastro de outros usuários, por papel e campo a
 * campo — tela Sistema → Permissões (ADMIN). Tabela esparsa
 * `permissoes_edicao_usuario` (052): sem linha = não pode. ADMIN sempre pode
 * tudo e ignora a tabela.
 *
 * Aplicada em PATCH /usuarios/:usuarioId (cada campo que MUDA precisa estar
 * liberado) e nas rotas /usuarios/:usuarioId/setores (campo "setores"). O
 * RLS de users (policy users_atualizar) só libera a linha; o campo é aqui.
 * ────────────────────────────────────────────────────────────────────────── */

/** Catálogo fixo dos campos controlados (a ordem é a da tela). */
export const CAMPOS_EDITAVEIS_USUARIO = [
  { codigo: "entidade", nome: "Entidade" },
  { codigo: "setores", nome: "Setores" },
  { codigo: "funcao", nome: "Função" },
  { codigo: "papel", nome: "Papel (perfil de acesso)" },
  { codigo: "telefone", nome: "Telefone" },
  { codigo: "tipo_funcionario", nome: "Tipo de funcionário" },
] as const;

export type CampoEditavelUsuario = (typeof CAMPOS_EDITAVEIS_USUARIO)[number]["codigo"];

const CODIGOS = new Set<string>(CAMPOS_EDITAVEIS_USUARIO.map((c) => c.codigo));

export function campoEditavelValido(codigo: string): codigo is CampoEditavelUsuario {
  return CODIGOS.has(codigo);
}

export function nomeDoCampo(codigo: string): string {
  return CAMPOS_EDITAVEIS_USUARIO.find((c) => c.codigo === codigo)?.nome ?? codigo;
}

export interface PermissaoEdicaoUsuario {
  campoCodigo: string;
  roleId: string;
  roleCodigo: string;
  roleNome: string;
  podeEditar: boolean;
}

/** Todas as permissões marcadas (matriz da tela admin). */
export async function listPermissoesEdicao(): Promise<PermissaoEdicaoUsuario[]> {
  const sql = getDatabase();
  return sql<PermissaoEdicaoUsuario[]>`
    SELECT p.campo_codigo AS "campoCodigo", p.role_id AS "roleId",
           r.codigo AS "roleCodigo", r.nome AS "roleNome", p.pode_editar AS "podeEditar"
    FROM permissoes_edicao_usuario p
    JOIN roles r ON r.id = p.role_id
    ORDER BY p.campo_codigo, r.nivel DESC
  `;
}

/**
 * Liga/desliga a edição de um campo para um papel (upsert). Retorna null se
 * `roleId` não existir (a rota responde 404).
 */
export async function definirPermissaoEdicao(
  campoCodigo: CampoEditavelUsuario,
  roleId: string,
  podeEditar: boolean,
): Promise<PermissaoEdicaoUsuario | null> {
  const sql = getDatabase();
  const [papel] = await sql<{ codigo: string; nome: string }[]>`
    SELECT codigo, nome FROM roles WHERE id = ${roleId} LIMIT 1
  `;
  if (!papel) return null;
  await sql`
    INSERT INTO permissoes_edicao_usuario (campo_codigo, role_id, pode_editar)
    VALUES (${campoCodigo}, ${roleId}, ${podeEditar})
    ON CONFLICT (campo_codigo, role_id) DO UPDATE SET pode_editar = EXCLUDED.pode_editar
  `;
  return { campoCodigo, roleId, roleCodigo: papel.codigo, roleNome: papel.nome, podeEditar };
}

/**
 * Campos que um papel pode editar no cadastro de OUTROS usuários. ADMIN e
 * modo dev (`papelCodigo` undefined, auth desligada) → todos.
 */
export async function camposEditaveisPorPapel(
  papelCodigo: string | undefined,
): Promise<CampoEditavelUsuario[]> {
  if (papelCodigo === undefined || papelCodigo === "ADMIN") {
    return CAMPOS_EDITAVEIS_USUARIO.map((c) => c.codigo);
  }
  const sql = getDatabase();
  const linhas = await sql<{ campo_codigo: string }[]>`
    SELECT p.campo_codigo
    FROM permissoes_edicao_usuario p
    JOIN roles r ON r.id = p.role_id
    WHERE r.codigo = ${papelCodigo} AND p.pode_editar
  `;
  return linhas.map((l) => l.campo_codigo).filter(campoEditavelValido);
}

/**
 * Quais campos controlados o body do PATCH /usuarios/:id realmente MUDA em
 * relação ao cadastro atual (o front manda o formulário inteiro, então só o
 * que mudou precisa de permissão). null se o usuário não existir.
 */
export async function camposAlteradosNoPatch(
  usuarioId: string,
  input: {
    telefone?: string | null;
    setorId?: string | null;
    entidadeId?: string | null;
    funcaoId?: string | null;
    roleCodigo?: string | null;
    tipoFuncionario?: string;
  },
): Promise<CampoEditavelUsuario[] | null> {
  const sql = getDatabase();
  const [u] = await sql<
    {
      telefone: string | null;
      setor_id: string | null;
      entity_id: string | null;
      function_id: string | null;
      role_codigo: string | null;
      tipo_funcionario: string | null;
    }[]
  >`
    SELECT u.telefone, u.setor_id, u.entity_id, u.function_id, r.codigo AS role_codigo, u.tipo_funcionario
    FROM users u LEFT JOIN roles r ON r.id = u.role_id
    WHERE u.id = ${usuarioId} LIMIT 1
  `;
  if (!u) return null;
  const mudou = (novo: string | null | undefined, atual: string | null) =>
    novo !== undefined && (novo || null) !== (atual || null);
  const alterados: CampoEditavelUsuario[] = [];
  if (mudou(input.entidadeId, u.entity_id)) alterados.push("entidade");
  if (mudou(input.setorId, u.setor_id)) alterados.push("setores");
  if (mudou(input.funcaoId, u.function_id)) alterados.push("funcao");
  if (mudou(input.roleCodigo, u.role_codigo)) alterados.push("papel");
  if (mudou(input.telefone, u.telefone)) alterados.push("telefone");
  if (input.tipoFuncionario !== undefined && input.tipoFuncionario !== (u.tipo_funcionario ?? "COLABORADOR")) {
    alterados.push("tipo_funcionario");
  }
  return alterados;
}
