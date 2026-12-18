/**
 * Campos do cadastro de outro usuário controlados por Sistema → Permissões
 * (mesmo catálogo de CAMPOS_EDITAVEIS_USUARIO na API,
 * apps/api/src/lib/permissoesEdicaoUsuario.ts).
 */
export type CampoEditavelUsuario =
  | 'entidade'
  | 'setores'
  | 'funcao'
  | 'papel'
  | 'telefone'
  | 'tipo_funcionario'

const TODOS_OS_CAMPOS: CampoEditavelUsuario[] = [
  'entidade',
  'setores',
  'funcao',
  'papel',
  'telefone',
  'tipo_funcionario',
]

type UsuarioLogado = { id: string; papelCodigo?: string; camposEditaveisUsuario?: string[] }

/**
 * Campos que `usuarioLogado` pode editar no cadastro de `usuarioAlvo`:
 *   - Nunca sobre si mesmo (auto-edição de contato é "Meu perfil", à parte —
 *     ver `apenasContato` em EditarUsuarioModal.tsx).
 *   - ADMIN e modo dev (papel undefined): todos.
 *   - Demais: os liberados pro papel em Sistema → Permissões, vindos do JWT
 *     (`camposEditaveisUsuario`, calculado no login — muda no próximo login).
 * Isso é só UX: a API (PATCH /usuarios/:id e rotas de setores) aplica a
 * mesma regra relendo do banco.
 */
export function camposEditaveisSobre(
  usuarioLogado: UsuarioLogado | null | undefined,
  usuarioAlvo: { id: string } | null | undefined,
): Set<CampoEditavelUsuario> {
  if (!usuarioLogado || !usuarioAlvo || usuarioLogado.id === usuarioAlvo.id) return new Set()
  if (!usuarioLogado.papelCodigo || usuarioLogado.papelCodigo === 'ADMIN') return new Set(TODOS_OS_CAMPOS)
  const liberados = new Set(usuarioLogado.camposEditaveisUsuario ?? [])
  return new Set(TODOS_OS_CAMPOS.filter((c) => liberados.has(c)))
}

/** Pode abrir o modal de edição de `usuarioAlvo` (tem ao menos 1 campo liberado). */
export function podeEditarUsuario(
  usuarioLogado: UsuarioLogado | null | undefined,
  usuarioAlvo: { id: string } | null | undefined,
): boolean {
  return camposEditaveisSobre(usuarioLogado, usuarioAlvo).size > 0
}

/**
 * Papéis que podem excluir outro usuário — espelha `DELETE /usuarios/:id`
 * (apps/api/src/routes/usuarios.routes.ts), restrito a ADMIN e nunca sobre
 * o próprio usuário logado. Sem essa checagem no front, o botão "Excluir"
 * aparecia pra qualquer papel que acessa /usuarios (ex.: GESTOR, RH — ver
 * RequireNaoColaborador em App.tsx) e falhava com 403 ao clicar.
 */
const PAPEIS_QUE_PODEM_EXCLUIR_USUARIO = new Set(['ADMIN'])

export function podeExcluirUsuario(
  usuarioLogado: { id: string; papelCodigo?: string } | null | undefined,
  usuarioAlvo: { id: string } | null | undefined,
): boolean {
  if (!usuarioLogado || !usuarioAlvo) return false
  if (usuarioLogado.id === usuarioAlvo.id) return false
  return Boolean(
    usuarioLogado.papelCodigo && PAPEIS_QUE_PODEM_EXCLUIR_USUARIO.has(usuarioLogado.papelCodigo),
  )
}
