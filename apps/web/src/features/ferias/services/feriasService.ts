import { getToken } from '@/lib/auth'
import { cacheDeLeitura, invalidarCache, obterCache } from '@/lib/cache-leitura'
import type {
  ExcecaoFeriasUsuario,
  FeriasResumo,
  MinhaSolicitacao,
  SolicitacaoFerias,
  VisaoGeralFerias,
} from '../types'

/**
 * Service de Férias — chamadas HTTP à API (via proxy /api). Sem estado/UI.
 */

const API_URL = '/api'

/** Header Authorization quando há token salvo. */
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

/** Lê {message} do corpo em erro e lança. */
async function lancarErro(response: Response, fallback: string): Promise<never> {
  const corpo = (await response.json().catch(() => null)) as {
    message?: string
  } | null
  throw new Error(corpo?.message ?? fallback)
}

/**
 * A API devolve o avatar como caminho relativo ("/usuarios/:id/avatar"); aqui
 * prefixamos com "/api" (proxy). URLs http/data ficam como estão.
 */
function resolverAvatar(url: string): string {
  if (!url) return ''
  if (url.startsWith('http') || url.startsWith('data:')) return url
  return `${API_URL}${url}`
}

/** Entrada para criar uma solicitação. */
export interface CriarSolicitacaoInput {
  tipo: 'FERIAS' | 'FOLGA'
  dataInicio: string // YYYY-MM-DD
  dataFim: string
  observacoes: string | null
  /** Dias vendidos (abono), 0-10 — exige a exceção pode_vender_ferias. */
  diasVendidos?: number
}

/** Entrada para atualizar as exceções de um colaborador (aba "Exceções"). */
export interface AtualizarExcecaoFeriasInput {
  podeFracionarFerias: boolean
  podeVenderFerias: boolean
}

/** Entrada para o RH/Admin registrar manualmente férias/folga já ocorridas. */
export interface RegistrarFeriasManualInput {
  usuarioId: string
  tipo: 'FERIAS' | 'FOLGA'
  dataInicio: string // YYYY-MM-DD
  dataFim: string
  observacoes: string | null
}

/** Depois de gravar: descarta Férias e a Home, cujo card mostra o status das férias. */
function invalidarAposGravarFerias(): void {
  invalidarCache('ferias:')
  invalidarCache('home:')
}

/** Espia (sem buscar) o cache de `getSolicitacoes` — ver cache-leitura.ts. */
export function peekSolicitacoes(): SolicitacaoFerias[] | undefined {
  return obterCache('ferias:solicitacoes')
}

/** Espia (sem buscar) o cache de `getMinhas` — ver cache-leitura.ts. */
export function peekMinhas(): MinhaSolicitacao[] | undefined {
  return obterCache('ferias:minhas')
}

/** Espia (sem buscar) o cache de `getResumo` — ver cache-leitura.ts. */
export function peekResumo(): FeriasResumo | undefined {
  return obterCache('ferias:resumo')
}

/** Espia (sem buscar) o cache de `getGeral` — ver cache-leitura.ts. */
export function peekGeral(mes?: string): VisaoGeralFerias | undefined {
  return obterCache(`ferias:geral:${mes ?? ''}`)
}

export const feriasService = {
  /** Todas as solicitações (Visão geral). */
  async getSolicitacoes(): Promise<SolicitacaoFerias[]> {
    return cacheDeLeitura('ferias:solicitacoes', async () => {
      const response = await fetch(`${API_URL}/ferias`, { headers: authHeaders() })
      if (!response.ok) return lancarErro(response, 'Falha ao buscar solicitações')
      const json = (await response.json()) as ApiListResponse<SolicitacaoFerias>
      return json.data.map((s) => ({ ...s, avatarUrl: resolverAvatar(s.avatarUrl) }))
    })
  },

  /** Histórico do próprio colaborador (aba Pessoal). */
  async getMinhas(): Promise<MinhaSolicitacao[]> {
    return cacheDeLeitura('ferias:minhas', async () => {
      const response = await fetch(`${API_URL}/ferias/minhas`, {
        headers: authHeaders(),
      })
      if (!response.ok) return lancarErro(response, 'Falha ao buscar seu histórico')
      const json = (await response.json()) as ApiListResponse<MinhaSolicitacao>
      return json.data
    })
  },

  /** Resumo do saldo (cards do topo). */
  async getResumo(): Promise<FeriasResumo> {
    return cacheDeLeitura('ferias:resumo', async () => {
      const response = await fetch(`${API_URL}/ferias/resumo`, {
        headers: authHeaders(),
      })
      if (!response.ok) return lancarErro(response, 'Falha ao buscar o resumo')
      const json = (await response.json()) as ApiResponse<FeriasResumo>
      return json.data
    })
  },

  /** Cria uma solicitação de férias/folga. */
  async criar(input: CriarSolicitacaoInput): Promise<SolicitacaoFerias> {
    const response = await fetch(`${API_URL}/ferias`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(input),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao criar a solicitação')
    const json = (await response.json()) as ApiResponse<SolicitacaoFerias>
    invalidarAposGravarFerias()
    return { ...json.data, avatarUrl: resolverAvatar(json.data.avatarUrl) }
  },

  /** 1ª etapa — gestor do setor aprova (PENDENTE → AGUARDANDO_RH). */
  async aprovar(id: string): Promise<void> {
    const response = await fetch(`${API_URL}/ferias/${id}/aprovar`, {
      method: 'PATCH',
      headers: authHeaders(),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao aprovar')
    invalidarAposGravarFerias()
  },

  /** 3ª etapa — Tesoureiro Assistente confirma (AGUARDANDO_ASSISTENTE → APROVADA). */
  async confirmar(id: string): Promise<void> {
    const response = await fetch(`${API_URL}/ferias/${id}/confirmar`, {
      method: 'PATCH',
      headers: authHeaders(),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao confirmar')
    invalidarAposGravarFerias()
  },

  /**
   * 2ª etapa (alternativa à aprovação) — RH sugere um novo início pro
   * período (até 5 dias de deslocamento), devolvendo pro colaborador aceitar.
   */
  async sugerirAjuste(
    id: string,
    input: { dataInicioSugerida: string; motivo: string },
  ): Promise<void> {
    const response = await fetch(`${API_URL}/ferias/${id}/sugerir-ajuste`, {
      method: 'PATCH',
      headers: jsonHeaders(),
      body: JSON.stringify(input),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao sugerir o ajuste')
    invalidarAposGravarFerias()
  },

  /** Colaborador aceita o ajuste de data sugerido pelo RH. */
  async aceitarAjuste(id: string): Promise<void> {
    const response = await fetch(`${API_URL}/ferias/${id}/aceitar-ajuste`, {
      method: 'PATCH',
      headers: authHeaders(),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao aceitar o ajuste')
    invalidarAposGravarFerias()
  },

  /** Recusa uma solicitação com justificativa (obrigatória). */
  async recusar(id: string, motivo: string): Promise<void> {
    const response = await fetch(`${API_URL}/ferias/${id}/recusar`, {
      method: 'PATCH',
      headers: jsonHeaders(),
      body: JSON.stringify({ motivo }),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao recusar')
    invalidarAposGravarFerias()
  },

  /** Cancela uma solicitação (colaborador dono, ou RH/Assistente/ADMIN). */
  async cancelar(id: string, motivo?: string | null): Promise<void> {
    const response = await fetch(`${API_URL}/ferias/${id}/cancelar`, {
      method: 'PATCH',
      headers: jsonHeaders(),
      body: JSON.stringify({ motivo: motivo ?? null }),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao cancelar')
    invalidarAposGravarFerias()
  },

  /** Exclui uma solicitação já cancelada (histórico da aba Pessoal). */
  async excluir(id: string): Promise<void> {
    const response = await fetch(`${API_URL}/ferias/${id}`, {
      method: 'DELETE',
      headers: authHeaders(),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao excluir')
    invalidarAposGravarFerias()
  },

  /**
   * Corrige a data de uma férias já aprovada (ex.: divergência com o APS) —
   * gestor/coordenador do RH, ou papéis que já decidem férias.
   */
  async corrigirDatas(id: string, dataInicio: string, dataFim: string): Promise<void> {
    const response = await fetch(`${API_URL}/ferias/${id}/corrigir-datas`, {
      method: 'PATCH',
      headers: jsonHeaders(),
      body: JSON.stringify({ dataInicio, dataFim }),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao corrigir a data')
    invalidarAposGravarFerias()
  },

  /** Férias da equipe do gestor (dialog "Calendário da equipe"). */
  async getEquipe(): Promise<SolicitacaoFerias[]> {
    return cacheDeLeitura('ferias:equipe', async () => {
      const response = await fetch(`${API_URL}/ferias/equipe`, {
        headers: authHeaders(),
      })
      if (!response.ok) return lancarErro(response, 'Falha ao buscar a equipe')
      const json = (await response.json()) as ApiListResponse<SolicitacaoFerias>
      return json.data.map((s) => ({ ...s, avatarUrl: resolverAvatar(s.avatarUrl) }))
    })
  },

  /** Visão geral (DP/RH): quem entra e quem precisa tirar; filtro por mês. */
  async getGeral(mes?: string): Promise<VisaoGeralFerias> {
    return cacheDeLeitura(`ferias:geral:${mes ?? ''}`, async () => {
      const url = mes
        ? `${API_URL}/ferias/geral?mes=${encodeURIComponent(mes)}`
        : `${API_URL}/ferias/geral`
      const response = await fetch(url, { headers: authHeaders() })
      if (!response.ok) return lancarErro(response, 'Falha ao buscar a visão geral')
      const json = (await response.json()) as ApiResponse<VisaoGeralFerias>
      const d = json.data
      return {
        emFerias: d.emFerias.map((s) => ({ ...s, avatarUrl: resolverAvatar(s.avatarUrl) })),
        vaoEntrar: d.vaoEntrar.map((s) => ({ ...s, avatarUrl: resolverAvatar(s.avatarUrl) })),
        precisamTirar: d.precisamTirar.map((c) => ({
          ...c,
          avatarUrl: resolverAvatar(c.avatarUrl),
        })),
      }
    })
  },

  /**
   * RH/Admin registra manualmente férias/folga já ocorridas fora do sistema
   * (histórico/retroativo). Já entra aprovado — não precisa aprovar depois.
   */
  async registrarManual(input: RegistrarFeriasManualInput): Promise<SolicitacaoFerias> {
    const response = await fetch(`${API_URL}/ferias/registrar-manual`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(input),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao registrar manualmente')
    const json = (await response.json()) as ApiResponse<SolicitacaoFerias>
    invalidarAposGravarFerias()
    return { ...json.data, avatarUrl: resolverAvatar(json.data.avatarUrl) }
  },

  /** Aba "Exceções" (DP): lista os colaboradores e o estado das duas exceções. */
  async listarExcecoes(): Promise<ExcecaoFeriasUsuario[]> {
    return cacheDeLeitura(
      'ferias:excecoes',
      async () => {
        const response = await fetch(`${API_URL}/ferias/excecoes`, {
          headers: authHeaders(),
        })
        if (!response.ok) return lancarErro(response, 'Falha ao buscar as exceções')
        const json = (await response.json()) as ApiListResponse<ExcecaoFeriasUsuario>
        return json.data.map((u) => ({ ...u, avatarUrl: resolverAvatar(u.avatarUrl) }))
      },
      60_000,
    )
  },

  /** Liga/desliga as exceções de fracionamento/venda de um colaborador. */
  async atualizarExcecao(
    usuarioId: string,
    input: AtualizarExcecaoFeriasInput,
  ): Promise<ExcecaoFeriasUsuario> {
    const response = await fetch(`${API_URL}/ferias/excecoes/${usuarioId}`, {
      method: 'PATCH',
      headers: jsonHeaders(),
      body: JSON.stringify(input),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao atualizar a exceção')
    const json = (await response.json()) as ApiResponse<ExcecaoFeriasUsuario>
    invalidarAposGravarFerias()
    return { ...json.data, avatarUrl: resolverAvatar(json.data.avatarUrl) }
  },
}
