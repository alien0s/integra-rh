import { getToken } from '@/lib/auth'
import { cacheDeLeitura, invalidarCache, obterCache } from '@/lib/cache-leitura'
import type {
  Entidade,
  EntidadeInput,
  Funcao,
  FuncaoInput,
  ModuloVisibilidade,
  ModuloVisibilidadeSetor,
  Papel,
  PapelInput,
  Setor,
  SetorInput,
} from '@/features/tabelas/types'

/**
 * Service de Tabelas — chamadas HTTP puras à API para o CRUD das tabelas de
 * apoio (entidades, setores, funções, papéis) usadas pela tela
 * administrativa /tabelas.
 */

// Base relativa que passa pelo proxy do Vite (/api → API).
const API_URL = '/api'

/** Monta o header Authorization quando há token salvo (no-op em modo dev). */
function authHeaders(): HeadersInit {
  const token = getToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

function jsonHeaders(): HeadersInit {
  return { 'Content-Type': 'application/json', ...authHeaders() }
}

interface ApiResponse<T> {
  data: T
}

interface ApiListResponse<T> {
  data: T[]
  total: number
}

/** Lê a mensagem de erro do corpo da resposta (quando houver) e lança. */
async function lancarErro(response: Response, fallback: string): Promise<never> {
  const erro = (await response.json().catch(() => null)) as { message?: string } | null
  throw new Error(erro?.message ?? fallback)
}

/**
 * Depois de gravar um cadastro de apoio: descarta as cópias dos cadastros e
 * das listas de usuários, que mostram o nome do setor, da função etc.
 */
function invalidarCadastros(): void {
  invalidarCache('tabelas:')
  invalidarCache('usuarios:')
}

/**
 * Fábrica de um cliente CRUD genérico para um recurso em `/tabelas/<recurso>`.
 * As quatro tabelas de apoio seguem o mesmo contrato REST, então evitamos
 * repetir os mesmos quatro métodos (listar/criar/atualizar/excluir) quatro
 * vezes.
 */
function criarClienteCrud<T, TInput>(recurso: string) {
  const base = `${API_URL}/tabelas/${recurso}`
  const chaveCache = `tabelas:${recurso}`

  return {
    /** Lista com cache (ver cache-leitura.ts): reabrir a tela não espera a API. */
    listar(): Promise<T[]> {
      return cacheDeLeitura(chaveCache, async () => {
        const response = await fetch(base, { headers: authHeaders() })
        if (!response.ok) return lancarErro(response, `Falha ao buscar ${recurso}`)
        const json = (await response.json()) as ApiListResponse<T>
        return json.data
      })
    },

    /** Espia (sem buscar) o cache de `listar`. */
    emCache(): T[] | undefined {
      return obterCache<T[]>(chaveCache)
    },

    async criar(input: TInput): Promise<T> {
      const response = await fetch(base, {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify(input),
      })
      if (!response.ok) return lancarErro(response, `Falha ao criar registro em ${recurso}`)
      invalidarCadastros()
      const json = (await response.json()) as ApiResponse<T>
      return json.data
    },

    async atualizar(id: string, input: TInput): Promise<T> {
      const response = await fetch(`${base}/${id}`, {
        method: 'PATCH',
        headers: jsonHeaders(),
        body: JSON.stringify(input),
      })
      if (!response.ok) return lancarErro(response, `Falha ao atualizar registro em ${recurso}`)
      invalidarCadastros()
      const json = (await response.json()) as ApiResponse<T>
      return json.data
    },

    async excluir(id: string): Promise<void> {
      const response = await fetch(`${base}/${id}`, {
        method: 'DELETE',
        headers: authHeaders(),
      })
      if (!response.ok) return lancarErro(response, `Falha ao excluir registro em ${recurso}`)
      invalidarCadastros()
    },
  }
}

const entidadesCrud = criarClienteCrud<Entidade, EntidadeInput>('entidades')
const setoresCrud = criarClienteCrud<Setor, SetorInput>('setores')
const funcoesCrud = criarClienteCrud<Funcao, FuncaoInput>('funcoes')
const papeisCrud = criarClienteCrud<Papel, PapelInput>('papeis')

/**
 * Visibilidade de módulos (sidebar + rota) por papel — não é um CRUD simples
 * (recurso identificado por dois ids, não um só), por isso não usa
 * `criarClienteCrud`.
 */
async function getModulosVisibilidade(): Promise<ModuloVisibilidade[]> {
  const response = await fetch(`${API_URL}/tabelas/modulos-visibilidade`, {
    headers: authHeaders(),
  })
  if (!response.ok) return lancarErro(response, 'Falha ao buscar a visibilidade dos módulos')
  const json = (await response.json()) as ApiListResponse<ModuloVisibilidade>
  return json.data
}

async function definirVisibilidadeModulo(
  moduloCodigo: string,
  roleId: string,
  visivel: boolean,
): Promise<ModuloVisibilidade> {
  const response = await fetch(
    `${API_URL}/tabelas/modulos-visibilidade/${moduloCodigo}/${roleId}`,
    {
      method: 'PATCH',
      headers: jsonHeaders(),
      body: JSON.stringify({ visivel }),
    },
  )
  if (!response.ok) return lancarErro(response, 'Falha ao atualizar a visibilidade do módulo')
  const json = (await response.json()) as ApiResponse<ModuloVisibilidade>
  return json.data
}

/** Libera (ou não) um módulo antecipadamente pra um papel, durante o lançamento beta. */
async function definirLiberadoAntecipadoModulo(
  moduloCodigo: string,
  roleId: string,
  liberadoAntecipado: boolean,
): Promise<ModuloVisibilidade> {
  const response = await fetch(
    `${API_URL}/tabelas/modulos-visibilidade/${moduloCodigo}/${roleId}/liberado-antecipado`,
    {
      method: 'PATCH',
      headers: jsonHeaders(),
      body: JSON.stringify({ liberadoAntecipado }),
    },
  )
  if (!response.ok) return lancarErro(response, 'Falha ao atualizar a liberação antecipada do módulo')
  const json = (await response.json()) as ApiResponse<ModuloVisibilidade>
  return json.data
}

/**
 * Visibilidade de módulos (sidebar + rota) por setor — mesmo formato da
 * visibilidade por papel acima, mas sem liberação antecipada (beta): essa
 * dimensão só existe hoje por papel.
 */
async function getModulosVisibilidadeSetor(): Promise<ModuloVisibilidadeSetor[]> {
  const response = await fetch(`${API_URL}/tabelas/modulos-visibilidade-setor`, {
    headers: authHeaders(),
  })
  if (!response.ok)
    return lancarErro(response, 'Falha ao buscar a visibilidade dos módulos por setor')
  const json = (await response.json()) as ApiListResponse<ModuloVisibilidadeSetor>
  return json.data
}

async function definirVisibilidadeModuloSetor(
  moduloCodigo: string,
  setorId: string,
  visivel: boolean,
): Promise<ModuloVisibilidadeSetor> {
  const response = await fetch(
    `${API_URL}/tabelas/modulos-visibilidade-setor/${moduloCodigo}/${setorId}`,
    {
      method: 'PATCH',
      headers: jsonHeaders(),
      body: JSON.stringify({ visivel }),
    },
  )
  if (!response.ok)
    return lancarErro(response, 'Falha ao atualizar a visibilidade do módulo por setor')
  const json = (await response.json()) as ApiResponse<ModuloVisibilidadeSetor>
  return json.data
}

/** Um vínculo (matrícula) da pessoa no APS, como vem no preview. */
export interface VinculoAps {
  idEnrollment: number
  matricula: string | null
  entidadeCodigo: string | null
  entidadeNome: string | null
  /** Código APS + Entidade — identificador único do vínculo. */
  chave: string | null
  /** No escopo do RH: entidade ACEAM e, na 164122, só os deptos 101/102. */
  noEscopo: boolean
  motivoForaEscopo: 'FORA_ACEAM' | 'ESCOLA' | null
  status: string | null
  dataAdmissao: string | null
  dataDemissao: string | null
  departamentoCodigo: string | null
  departamento: string | null
  funcao: string | null
  cpf: string | null
}

export interface ItemPreviewEntrar {
  email: string
  nome: string
  cpf: string | null
  chave: string | null
  vinculos: VinculoAps[]
}

export interface ItemPreviewUsuario {
  userId: string
  email: string
  nome: string
  nomeAps: string
  cpfErp: string | null
  chaveErp: string | null
  casouPor: 'CODIGO_APS_ENTIDADE' | 'EMAIL'
  ultimoLogin: string | null
  dataDemissao: string | null
  vinculos: VinculoAps[]
}

export interface PreviewSincronizacao {
  geradoEm: string
  emailsAps: number
  usuariosErp: number
  entrar: ItemPreviewEntrar[]
  sair: ItemPreviewUsuario[]
  reativar: ItemPreviewUsuario[]
}

export interface SelecaoSincronizacao {
  entrar: string[]
  sair: string[]
  reativar: string[]
}

export interface ResultadoAplicacao {
  criados: { email: string; nome: string }[]
  inativados: { email: string; nome: string; dataDemissao: string | null }[]
  reativados: { email: string; nome: string }[]
  ignorados: { email: string; motivo: string }[]
  erros: { email: string; mensagem: string }[]
}

/** Preview (só leitura) da sincronização de funcionários ERP ⇄ APS. */
async function getPreviewSincronizacao(): Promise<PreviewSincronizacao> {
  const response = await fetch(`${API_URL}/tabelas/sincronizar-funcionarios/preview`, {
    headers: authHeaders(),
  })
  if (!response.ok) await lancarErro(response, 'Falha ao gerar o preview da sincronização.')
  return ((await response.json()) as ApiResponse<PreviewSincronizacao>).data
}

/** Aplica no ERP só o que foi marcado no preview (só ADMIN). */
async function aplicarSincronizacao(selecao: SelecaoSincronizacao): Promise<ResultadoAplicacao> {
  const response = await fetch(`${API_URL}/tabelas/sincronizar-funcionarios/aplicar`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify(selecao),
  })
  if (!response.ok) await lancarErro(response, 'Falha ao salvar a sincronização no ERP.')
  // Criou, inativou ou reativou pessoas: as listas em cache ficaram velhas.
  invalidarCache('')
  return ((await response.json()) as ApiResponse<ResultadoAplicacao>).data
}

/** Campo do cadastro de usuário controlado pelas permissões de edição. */
export interface CampoEditavelUsuario {
  codigo: string
  nome: string
}

/** Permissão marcada (campo × papel) — sem linha = não pode. */
export interface PermissaoEdicaoUsuario {
  campoCodigo: string
  roleId: string
  roleCodigo: string
  roleNome: string
  podeEditar: boolean
}

/** Catálogo de campos + permissões de edição por papel (só ADMIN). */
async function getPermissoesEdicaoUsuario(): Promise<{
  campos: CampoEditavelUsuario[]
  permissoes: PermissaoEdicaoUsuario[]
}> {
  const response = await fetch(`${API_URL}/tabelas/permissoes-edicao-usuario`, { headers: authHeaders() })
  if (!response.ok) await lancarErro(response, 'Falha ao carregar as permissões de edição.')
  return ((await response.json()) as ApiResponse<{ campos: CampoEditavelUsuario[]; permissoes: PermissaoEdicaoUsuario[] }>).data
}

/** Liga/desliga a edição de um campo para um papel. */
async function definirPermissaoEdicaoUsuario(
  campoCodigo: string,
  roleId: string,
  podeEditar: boolean,
): Promise<PermissaoEdicaoUsuario> {
  const response = await fetch(`${API_URL}/tabelas/permissoes-edicao-usuario/${campoCodigo}/${roleId}`, {
    method: 'PATCH',
    headers: jsonHeaders(),
    body: JSON.stringify({ podeEditar }),
  })
  if (!response.ok) await lancarErro(response, 'Falha ao salvar a permissão de edição.')
  return ((await response.json()) as ApiResponse<PermissaoEdicaoUsuario>).data
}

export const tabelasService = {
  getEntidades: entidadesCrud.listar,
  getEntidadesEmCache: entidadesCrud.emCache,
  criarEntidade: entidadesCrud.criar,
  atualizarEntidade: entidadesCrud.atualizar,
  excluirEntidade: entidadesCrud.excluir,

  getSetores: setoresCrud.listar,
  getSetoresEmCache: setoresCrud.emCache,
  criarSetor: setoresCrud.criar,
  atualizarSetor: setoresCrud.atualizar,
  excluirSetor: setoresCrud.excluir,

  getFuncoes: funcoesCrud.listar,
  getFuncoesEmCache: funcoesCrud.emCache,
  criarFuncao: funcoesCrud.criar,
  atualizarFuncao: funcoesCrud.atualizar,
  excluirFuncao: funcoesCrud.excluir,

  getPapeis: papeisCrud.listar,
  getPapeisEmCache: papeisCrud.emCache,
  criarPapel: papeisCrud.criar,
  atualizarPapel: papeisCrud.atualizar,
  excluirPapel: papeisCrud.excluir,

  getModulosVisibilidade,
  definirVisibilidadeModulo,
  definirLiberadoAntecipadoModulo,

  getModulosVisibilidadeSetor,
  definirVisibilidadeModuloSetor,

  getPreviewSincronizacao,
  aplicarSincronizacao,

  getPermissoesEdicaoUsuario,
  definirPermissaoEdicaoUsuario,
}
