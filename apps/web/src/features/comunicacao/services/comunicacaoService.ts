import { getToken } from '@/lib/auth'
import type { Comunicado, CriarComunicadoInput } from '../types'

const API_URL = '/api'

/** Folga pra 10 MB numa rede ruim; depois disso libera a tela pra tentar de novo. */
const LIMITE_ENVIO_ANEXO_MS = 3 * 60 * 1000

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

async function lancarErro(response: Response, fallback: string): Promise<never> {
  const corpo = (await response.json().catch(() => null)) as {
    message?: string
  } | null
  throw new Error(corpo?.message ?? fallback)
}

interface ApiListResponse<T> {
  data: T[]
  total: number
}

export const comunicacaoService = {
  async listarAtivos(): Promise<Comunicado[]> {
    const response = await fetch(`${API_URL}/comunicados/ativos`, {
      headers: authHeaders(),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao buscar os comunicados ativos')
    const json = (await response.json()) as ApiListResponse<Comunicado>
    return json.data
  },

  async listarAgendados(): Promise<Comunicado[]> {
    const response = await fetch(`${API_URL}/comunicados/agendados`, {
      headers: authHeaders(),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao buscar os comunicados agendados')
    const json = (await response.json()) as ApiListResponse<Comunicado>
    return json.data
  },


  async remover(comunicadoId: number): Promise<Comunicado> {
    const response = await fetch(`${API_URL}/comunicados/${comunicadoId}/remover`, {
      method: 'PATCH',
      headers: authHeaders(),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao remover o comunicado')
    const json = (await response.json()) as ApiResponse<Comunicado>
    return json.data
  },

  /** Baixa o anexo do comunicado (blob autenticado) — thumb e visualizador completo. */
  async baixarAnexo(comunicadoId: number): Promise<Blob> {
    const response = await fetch(`${API_URL}/comunicados/${comunicadoId}/anexo`, {
      headers: authHeaders(),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao buscar o anexo')
    return response.blob()
  },
  async listarPendentes(): Promise<Comunicado[]> {
    const response = await fetch(`${API_URL}/comunicados/pendentes`, {
      headers: authHeaders(),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao buscar os comunicados pendentes')
    const json = (await response.json()) as ApiListResponse<Comunicado>
    return json.data
  },

  async aprovar(comunicadoId: number): Promise<Comunicado> {
    const response = await fetch(`${API_URL}/comunicados/${comunicadoId}/aprovar`, {
      method: 'PATCH',
      headers: authHeaders(),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao aprovar o comunicado')
    const json = (await response.json()) as ApiResponse<Comunicado>
    return json.data
  },

  async rejeitar(comunicadoId: number, motivoRejeicao: string): Promise<Comunicado> {
    const response = await fetch(`${API_URL}/comunicados/${comunicadoId}/rejeitar`, {
      method: 'PATCH',
      headers: jsonHeaders(),
      body: JSON.stringify({ motivoRejeicao }),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao rejeitar o comunicado')
    const json = (await response.json()) as ApiResponse<Comunicado>
    return json.data
  },
  async criar(input: CriarComunicadoInput): Promise<Comunicado> {
    const response = await fetch(`${API_URL}/comunicados`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(input),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao criar o comunicado')
    const json = (await response.json()) as ApiResponse<Comunicado>
    return json.data
  },

  /**
   * Envia (ou troca) o anexo de um comunicado já criado. XMLHttpRequest em vez
   * de fetch porque só ele informa quanto já subiu (`onProgresso`, de 0 a 1).
   */
  enviarAnexo(
    comunicadoId: number,
    arquivo: File,
    onProgresso?: (fracao: number) => void,
  ): Promise<Comunicado> {
    const formData = new FormData()
    formData.append('anexo', arquivo)
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `${API_URL}/comunicados/${comunicadoId}/anexo`)
      const token = getToken()
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
      xhr.responseType = 'json'
      xhr.upload.addEventListener('progress', (evento) => {
        if (evento.lengthComputable) onProgresso?.(evento.loaded / evento.total)
      })
      xhr.addEventListener('load', () => {
        const corpo = xhr.response as (ApiResponse<Comunicado> & { message?: string }) | null
        if (xhr.status >= 200 && xhr.status < 300 && corpo) resolve(corpo.data)
        else reject(new Error(corpo?.message ?? 'Falha ao enviar o anexo'))
      })
      xhr.addEventListener('error', () => reject(new Error('Falha ao enviar o anexo')))
      xhr.timeout = LIMITE_ENVIO_ANEXO_MS
      xhr.addEventListener('timeout', () => reject(new Error('O envio demorou demais')))
      xhr.send(formData)
    })
  },
}