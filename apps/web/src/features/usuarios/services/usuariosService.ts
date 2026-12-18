import { getToken } from '@/lib/auth'
import { cacheDeLeitura, invalidarCache, obterCache } from '@/lib/cache-leitura'
import { esquecerRequisicoesEmAndamento, requisicaoUnica } from '@/lib/requisicao-unica'
import type {
  AdicionarUsuarioSetorInput,
  AtividadeUsuario,
  AtualizarUsuarioInput,
  CriarUsuarioInput,
  OpcaoSelecao,
  PresencaResumo,
  Usuario,
  UsuarioSetorVinculo,
} from '@/features/usuarios/types'

/** Resumo devolvido pela importação de usuários (CSV/Excel). */
export interface ResultadoImportacao {
  total: number
  criados: number
  /** Já existiam e tiveram entidade/setor preenchidos. */
  atualizados: number
  /** Já existiam e nada mudou. */
  ignorados: number
  erros: { linha: number; email?: string; motivo: string }[]
}

/**
 * Service de Usuários — chamadas HTTP puras à API (sem estado/UI).
 * A API retorna os campos já no formato do tipo `Usuario`.
 */

// Base relativa que passa pelo proxy do Vite (/api → API). Usar caminho
// relativo evita CORS e funciona tanto via localhost quanto pelo IP da VM,
// pois a requisição sai da mesma origem do front.
const API_URL = '/api'

/** Monta o header Authorization quando há token salvo (no-op em modo dev). */
function authHeaders(): HeadersInit {
  const token = getToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

/**
 * Resolve o fotoUrl vindo da API:
 * - vazio                    → "" (fallback com iniciais)
 * - data URI / http(s)       → usado como está
 * - caminho da API (/usu...) → prefixa com a base "/api" (passa pelo proxy)
 */
function resolverFotoUrl(valor: string): string {
  if (!valor) return ''
  if (valor.startsWith('http') || valor.startsWith('data:')) return valor
  return `${API_URL}${valor}`
}

interface ApiResponse<T> {
  data: T
}

interface ApiListResponse<T> {
  data: T[]
  total: number
}

/** Filtros/paginação de getUsuarios — todos opcionais (espelha ListUsuariosParams da API). */
export interface GetUsuariosParams {
  page?: number
  pageSize?: number
  busca?: string
  setorIds?: string[]
  funcaoIds?: string[]
}

export interface ListaUsuariosResultado {
  usuarios: Usuario[]
  total: number
}

/** Monta a query string de `getUsuarios` a partir dos parâmetros (e a chave de cache, com o prefixo). */
function queryListaUsuarios(params: GetUsuariosParams): string {
  const query = new URLSearchParams()
  if (params.page !== undefined) query.set('page', String(params.page))
  if (params.pageSize !== undefined) query.set('pageSize', String(params.pageSize))
  if (params.busca) query.set('busca', params.busca)
  if (params.setorIds?.length) query.set('setorIds', params.setorIds.join(','))
  if (params.funcaoIds?.length) query.set('funcaoIds', params.funcaoIds.join(','))
  return query.toString()
}

/**
 * Depois de gravar uma pessoa (cadastro, foto, setor...): descarta todo o
 * cache de leitura, não só o de Usuários, porque nome, foto e setor aparecem
 * também em Férias, Cursos, Presença no culto e na Home.
 */
function invalidarAposGravarPessoa(): void {
  invalidarCache('')
}

/** Espia (sem buscar) o cache de `getUsuarios` pros mesmos parâmetros — ver cache-leitura.ts. */
export function peekUsuarios(params: GetUsuariosParams = {}): ListaUsuariosResultado | undefined {
  return obterCache(`usuarios:lista:${queryListaUsuarios(params)}`)
}

export const usuariosService = {
  /**
   * Busca usuários. Sem argumentos, devolve todo mundo (comportamento de
   * sempre — visão em quadro, modal de edição, etc.). Com `page`/`pageSize`,
   * pagina DE VERDADE no banco (ver listUsuarios, apps/api/src/lib/usuarios.ts)
   * — usado pela paginação da visão em tabela.
   */
  async getUsuarios(
    params: GetUsuariosParams = {},
    signal?: AbortSignal,
  ): Promise<ListaUsuariosResultado> {
    const queryString = queryListaUsuarios(params)

    return cacheDeLeitura(`usuarios:lista:${queryString}`, async () => {
      const response = await fetch(`${API_URL}/usuarios${queryString ? `?${queryString}` : ''}`, {
        headers: authHeaders(),
        signal,
      })

      if (!response.ok) {
        throw new Error('Falha ao buscar usuários')
      }

      const json = (await response.json()) as ApiListResponse<Usuario>
      return {
        usuarios: json.data.map((u) => ({ ...u, fotoUrl: resolverFotoUrl(u.fotoUrl) })),
        total: json.total,
      }
    })
  },

  /**
   * Busca um usuário pelo id.
   */
  getUsuario(id: string): Promise<Usuario> {
    // No próprio perfil, o menu lateral e a página pedem a mesma pessoa.
    return requisicaoUnica(`usuario:${id}`, async () => {
      const response = await fetch(`${API_URL}/usuarios/${id}`, {
        headers: authHeaders(),
      })

      if (!response.ok) {
        throw new Error('Falha ao buscar usuário')
      }

      const json = (await response.json()) as ApiResponse<Usuario>
      return { ...json.data, fotoUrl: resolverFotoUrl(json.data.fotoUrl) }
    })
  },

  /** Atividades recentes do usuário (ações que ele realizou no sistema). */
  async getAtividades(id: string): Promise<AtividadeUsuario[]> {
    const response = await fetch(`${API_URL}/usuarios/${id}/atividades`, {
      headers: authHeaders(),
    })

    if (!response.ok) {
      throw new Error('Falha ao buscar atividades do usuário')
    }

    const json = (await response.json()) as ApiListResponse<AtividadeUsuario>
    return json.data
  },

  /**
   * Envia a foto recortada (multipart) e retorna a URL exibível do avatar.
   * Não definimos Content-Type — o browser monta o boundary do multipart.
   */
  async uploadAvatar(id: string, blob: Blob): Promise<{ url: string }> {
    const form = new FormData()
    form.append('file', blob, 'avatar.jpg')

    const response = await fetch(`${API_URL}/usuarios/${id}/avatar`, {
      method: 'POST',
      headers: authHeaders(),
      body: form,
    })

    if (!response.ok) {
      throw new Error('Falha ao enviar a foto')
    }
    esquecerRequisicoesEmAndamento()
    invalidarAposGravarPessoa()

    const json = (await response.json()) as { url: string }
    // ?t=timestamp fura o cache do navegador para exibir a foto nova na hora
    // (a URL do avatar é estável, então sem isso viria a versão em cache).
    const url = resolverFotoUrl(json.url)
    const separador = url.includes('?') ? '&' : '?'
    return { url: `${url}${separador}t=${Date.now()}` }
  },

  /**
   * Importa usuários de uma planilha (CSV/Excel) por arquivo ou URL.
   * Retorna o resumo (criados, ignorados, erros por linha).
   */
  async importarUsuarios(payload: {
    file?: File
    url?: string
  }): Promise<ResultadoImportacao> {
    const form = new FormData()
    if (payload.file) form.append('file', payload.file)
    if (payload.url) form.append('url', payload.url)

    const response = await fetch(`${API_URL}/usuarios/importar`, {
      method: 'POST',
      headers: authHeaders(),
      body: form,
    })

    if (!response.ok) {
      const corpo = (await response.json().catch(() => null)) as
        | { message?: string }
        | null
      throw new Error(corpo?.message ?? 'Falha ao importar a planilha')
    }

    const json = (await response.json()) as { data: ResultadoImportacao }
    invalidarAposGravarPessoa()
    return json.data
  },

  /**
   * Exclui um usuário.
   */
  async excluirUsuario(id: string): Promise<void> {
    const response = await fetch(`${API_URL}/usuarios/${id}`, {
      method: 'DELETE',
      headers: authHeaders(),
    })

    if (!response.ok) {
      const corpo = (await response.json().catch(() => null)) as
        | { message?: string }
        | null
      throw new Error(corpo?.message ?? 'Falha ao excluir o usuário')
    }
    invalidarAposGravarPessoa()
  },

  /**
   * Remove a foto do usuário (storage + avatar_url).
   */
  async removerAvatar(id: string): Promise<void> {
    const response = await fetch(`${API_URL}/usuarios/${id}/avatar`, {
      method: 'DELETE',
      headers: authHeaders(),
    })

    if (!response.ok) {
      throw new Error('Falha ao remover a foto')
    }
    esquecerRequisicoesEmAndamento()
    invalidarAposGravarPessoa()
  },

  /**
   * Lista os setores (opções do dropdown de edição).
   */
  async getSetores(): Promise<OpcaoSelecao[]> {
    const response = await fetch(`${API_URL}/setores`, {
      headers: authHeaders(),
    })

    if (!response.ok) {
      throw new Error('Falha ao buscar setores')
    }

    const json = (await response.json()) as ApiListResponse<OpcaoSelecao>
    return json.data
  },

  /**
   * Lista as funções (opções do dropdown de edição).
   */
  async getFuncoes(): Promise<OpcaoSelecao[]> {
    const response = await fetch(`${API_URL}/funcoes`, {
      headers: authHeaders(),
    })

    if (!response.ok) {
      throw new Error('Falha ao buscar funções')
    }

    const json = (await response.json()) as ApiListResponse<OpcaoSelecao>
    return json.data
  },

  /**
   * Atualiza os campos editáveis do usuário e retorna o registro atualizado.
   */
  async atualizarUsuario(
    id: string,
    input: AtualizarUsuarioInput,
  ): Promise<Usuario> {
    const response = await fetch(`${API_URL}/usuarios/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(input),
    })

    if (!response.ok) {
      const erro = (await response.json().catch(() => null)) as {
        message?: string
      } | null
      throw new Error(erro?.message ?? 'Falha ao atualizar usuário')
    }
    esquecerRequisicoesEmAndamento()
    invalidarAposGravarPessoa()

    const json = (await response.json()) as ApiResponse<Usuario>
    return { ...json.data, fotoUrl: resolverFotoUrl(json.data.fotoUrl) }
  },

  /**
   * Atribui alguém como gerente (papel GESTOR) de um setor pelo e-mail.
   * Cria o usuário (só com email + setor + papel) se ainda não existir.
   */
  async atribuirGerente(input: {
    email: string
    setorId: string
  }): Promise<Usuario> {
    const response = await fetch(`${API_URL}/usuarios/gerentes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(input),
    })

    if (!response.ok) {
      const erro = (await response.json().catch(() => null)) as {
        message?: string
      } | null
      throw new Error(erro?.message ?? 'Falha ao atribuir gerente')
    }

    invalidarAposGravarPessoa()
    const json = (await response.json()) as ApiResponse<Usuario>
    return { ...json.data, fotoUrl: resolverFotoUrl(json.data.fotoUrl) }
  },

  /** Cria um usuário com cadastro já completo (ADMIN) — ver CriarUsuarioDialog.tsx. */
  async criarUsuario(input: CriarUsuarioInput): Promise<Usuario> {
    const response = await fetch(`${API_URL}/usuarios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(input),
    })

    if (!response.ok) {
      const erro = (await response.json().catch(() => null)) as {
        message?: string
      } | null
      throw new Error(erro?.message ?? 'Falha ao criar usuário')
    }

    invalidarAposGravarPessoa()
    const json = (await response.json()) as ApiResponse<Usuario>
    return { ...json.data, fotoUrl: resolverFotoUrl(json.data.fotoUrl) }
  },

  /** Resumo de presença: online agora, últimos a sair e quem entrou hoje. */
  async getPresencaResumo(): Promise<PresencaResumo> {
    const response = await fetch(`${API_URL}/usuarios/online`, {
      headers: authHeaders(),
    })

    if (!response.ok) {
      throw new Error('Falha ao buscar resumo de presença')
    }

    const json = (await response.json()) as ApiResponse<PresencaResumo>
    return {
      ...json.data,
      online: json.data.online.map((u) => ({ ...u, fotoUrl: resolverFotoUrl(u.fotoUrl) })),
      ultimosOnline: json.data.ultimosOnline.map((u) => ({
        ...u,
        fotoUrl: resolverFotoUrl(u.fotoUrl),
      })),
    }
  },

  /** Heartbeat de presença — chamado periodicamente enquanto a sessão está ativa. */
  async registrarPresenca(): Promise<void> {
    await fetch(`${API_URL}/usuarios/presenca`, {
      method: 'POST',
      headers: authHeaders(),
    })
  },

  /** Lista os setores vinculados a um usuário (tabela user_setor). */
  async getSetoresVinculados(usuarioId: string): Promise<UsuarioSetorVinculo[]> {
    const response = await fetch(`${API_URL}/usuarios/${usuarioId}/setores`, {
      headers: authHeaders(),
    })

    if (!response.ok) {
      throw new Error('Falha ao buscar os setores do usuário')
    }

    const json = (await response.json()) as ApiListResponse<UsuarioSetorVinculo>
    return json.data
  },

  /** Vincula um setor a mais a um usuário. */
  async adicionarSetorVinculado(
    usuarioId: string,
    input: AdicionarUsuarioSetorInput,
  ): Promise<UsuarioSetorVinculo> {
    const response = await fetch(`${API_URL}/usuarios/${usuarioId}/setores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(input),
    })

    if (!response.ok) {
      const erro = (await response.json().catch(() => null)) as { message?: string } | null
      throw new Error(erro?.message ?? 'Falha ao vincular o setor')
    }

    invalidarAposGravarPessoa()
    const json = (await response.json()) as ApiResponse<UsuarioSetorVinculo>
    return json.data
  },

  /** Remove um vínculo de setor do usuário (recusado pela API se for o único). */
  async removerSetorVinculado(usuarioId: string, vinculoId: string): Promise<void> {
    const response = await fetch(`${API_URL}/usuarios/${usuarioId}/setores/${vinculoId}`, {
      method: 'DELETE',
      headers: authHeaders(),
    })

    if (!response.ok) {
      const erro = (await response.json().catch(() => null)) as { message?: string } | null
      throw new Error(erro?.message ?? 'Falha ao remover o vínculo de setor')
    }
    invalidarAposGravarPessoa()
  },
}
