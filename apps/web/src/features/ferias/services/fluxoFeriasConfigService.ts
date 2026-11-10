import { getToken } from '@/lib/auth'
import type { EtapaFluxo, FluxoPapelPorEtapa } from '../types'

/**
 * Service da seção "Fluxo de aprovação" (ADMIN, dentro de Férias) — CRUD
 * puro sobre /ferias/fluxo-config. Sem estado/UI (ver useFluxoFeriasConfig).
 */

const API_URL = '/api'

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

async function lancarErro(response: Response, fallback: string): Promise<never> {
  const corpo = (await response.json().catch(() => null)) as { message?: string } | null
  throw new Error(corpo?.message ?? fallback)
}

export const fluxoFeriasConfigService = {
  async listar(): Promise<FluxoPapelPorEtapa[]> {
    const response = await fetch(`${API_URL}/ferias/fluxo-config`, {
      headers: authHeaders(),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao buscar a configuração do fluxo')
    const json = (await response.json()) as ApiListResponse<FluxoPapelPorEtapa>
    return json.data
  },

  /** PENDENTE: soma `papelId` à exigência da 1ª etapa. Demais: substitui o decisor único. */
  async definir(
    grupo: string,
    etapa: EtapaFluxo,
    papelId: string,
  ): Promise<FluxoPapelPorEtapa> {
    const response = await fetch(`${API_URL}/ferias/fluxo-config/${grupo}/${etapa}`, {
      method: 'PATCH',
      headers: jsonHeaders(),
      body: JSON.stringify({ papelId }),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao definir o papel da etapa')
    const json = (await response.json()) as ApiResponse<FluxoPapelPorEtapa>
    return json.data
  },

  /** Remove UM papel específico da 1ª etapa (ex.: desmarcar Coordenador). */
  async removerPapel(grupo: string, etapa: EtapaFluxo, papelId: string): Promise<void> {
    const response = await fetch(`${API_URL}/ferias/fluxo-config/${grupo}/${etapa}/${papelId}`, {
      method: 'DELETE',
      headers: authHeaders(),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao remover o papel da etapa')
  },

  /** Reseta a etapa inteira pro padrão daquele grupo. */
  async remover(grupo: string, etapa: EtapaFluxo): Promise<void> {
    const response = await fetch(`${API_URL}/ferias/fluxo-config/${grupo}/${etapa}`, {
      method: 'DELETE',
      headers: authHeaders(),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao voltar ao padrão')
  },
}
