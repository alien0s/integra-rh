import { getToken } from '@/lib/auth'
import { cacheDeLeitura, invalidarCache, obterCache } from '@/lib/cache-leitura'
import type {
  AcaoFinal,
  AcaoLider,
  AjusteManualInput,
  AnexoEnviado,
  ConfigPresenca,
  DetalheMembro,
  DiaCalendario,
  EntidadeAssistente,
  Etapa,
  Justificativa,
  JustificarEquipeInput,
  JustificarInput,
  MembroEquipe,
  MeuRanking,
  MinhaPresenca,
  MinhasAprovacoes,
  Periodo,
  PeriodoInput,
  PermissoesPresenca,
  RankingPeriodo,
  RegistroDetalhe,
  RegistroDoDia,
  RegistroPresenca,
  SetorSuperior,
  UsuarioOpcao,
} from '../types'

/**
 * Service da Presença no Culto — chamadas HTTP à API (via proxy /api).
 * Sem estado/UI.
 */

const API_URL = '/api'
const BASE = `${API_URL}/presenca-culto`

function authHeaders(): HeadersInit {
  const token = getToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

function jsonHeaders(): HeadersInit {
  return { 'Content-Type': 'application/json', ...authHeaders() }
}

async function lancarErro(response: Response, fallback: string): Promise<never> {
  const corpo = (await response.json().catch(() => null)) as { message?: string } | null
  throw new Error(corpo?.message ?? fallback)
}

/** GET/POST/... que devolve `json.data`. */
async function requisitar<T>(caminho: string, init: RequestInit, fallback: string): Promise<T> {
  const response = await fetch(`${BASE}${caminho}`, init)
  if (!response.ok) return lancarErro(response, fallback)
  const json = (await response.json()) as { data: T }
  return json.data
}

const get = <T>(caminho: string, fallback: string) =>
  requisitar<T>(caminho, { headers: authHeaders() }, fallback)

const enviar = <T>(metodo: string, caminho: string, corpo: unknown, fallback: string) =>
  requisitar<T>(
    caminho,
    { method: metodo, headers: jsonHeaders(), body: JSON.stringify(corpo) },
    fallback,
  )

/** Espia (sem buscar) o cache de `minha` — ver cache-leitura.ts. */
export function peekMinha(ano?: number, mes?: number): MinhaPresenca | undefined {
  return obterCache(`presenca-culto:minha:${ano ?? ''}:${mes ?? ''}`)
}

/** Espia (sem buscar) o cache de `meuRanking` — ver cache-leitura.ts. */
export function peekMeuRanking(): MeuRanking | null | undefined {
  return obterCache('presenca-culto:meu-ranking')
}

/** Espia (sem buscar) o cache de `equipe` — ver cache-leitura.ts. */
export function peekEquipe(ano?: number, mes?: number): MembroEquipe[] | undefined {
  return obterCache(`presenca-culto:equipe:${ano ?? ''}:${mes ?? ''}`)
}

/** Espia (sem buscar) o cache de `calendario` — ver cache-leitura.ts. */
export function peekCalendario(ano?: number, mes?: number): DiaCalendario[] | undefined {
  return obterCache(`presenca-culto:calendario:${ano ?? ''}:${mes ?? ''}`)
}

/** Espia (sem buscar) o cache de `minhasAprovacoes` — ver cache-leitura.ts. */
export function peekMinhasAprovacoes(): MinhasAprovacoes | undefined {
  return obterCache('presenca-culto:minhas-aprovacoes')
}

/** Espia (sem buscar) o cache de `aprovacoes` — ver cache-leitura.ts. */
export function peekAprovacoes(ano?: number, mes?: number, etapa?: Etapa): Justificativa[] | undefined {
  return obterCache(`presenca-culto:aprovacoes:${ano ?? ''}:${mes ?? ''}:${etapa ?? ''}`)
}

const excluir = <T>(caminho: string, fallback: string) =>
  requisitar<T>(caminho, { method: 'DELETE', headers: authHeaders() }, fallback)

/** "/usuarios/:id/avatar" → "/api/usuarios/:id/avatar"; http/data ficam como estão. */
function resolverFoto(url: string | null | undefined): string {
  if (!url) return ''
  if (url.startsWith('http') || url.startsWith('data:') || url.startsWith(API_URL)) return url
  return `${API_URL}${url}`
}

function qsMes(ano?: number, mes?: number) {
  const params = new URLSearchParams()
  if (ano) params.set('ano', String(ano))
  if (mes) params.set('mes', String(mes))
  const s = params.toString()
  return s ? `?${s}` : ''
}

const comFotoUsuario = <T extends { usuario_foto: string }>(r: T): T => ({
  ...r,
  usuario_foto: resolverFoto(r.usuario_foto),
})

const comFoto = <T extends { foto_url: string }>(r: T): T => ({
  ...r,
  foto_url: resolverFoto(r.foto_url),
})

export const presencaCultoService = {
  /* ── Permissões e configuração ───────────────────────────────────────── */

  /** O que o usuário logado pode fazer no módulo (decide as abas). */
  permissoes(): Promise<PermissoesPresenca> {
    return get('/permissoes', 'Falha ao buscar suas permissões')
  },

  config(): Promise<ConfigPresenca> {
    return get('/config', 'Falha ao buscar a configuração')
  },

  /** null num campo = volta pro padrão (gestor do setor de RH / papel Tesoureiro). */
  atualizarConfig(input: {
    setor_rh_id?: string | null
    aprovador_final_id?: string | null
    tesoureiro_id?: string | null
  }): Promise<ConfigPresenca> {
    return enviar('PUT', '/config', input, 'Falha ao salvar a configuração')
  },

  /* ── Colaborador ─────────────────────────────────────────────────────── */

  /** Registros, resumo e dias de culto do mês (tela Minha Presença). */
  minha(ano?: number, mes?: number): Promise<MinhaPresenca> {
    return cacheDeLeitura(`presenca-culto:minha:${ano ?? ''}:${mes ?? ''}`, () =>
      get(`/minha${qsMes(ano, mes)}`, 'Falha ao buscar sua presença'),
    )
  },

  /** Minha posição no período vigente (null se não houver período). */
  async meuRanking(): Promise<MeuRanking | null> {
    return cacheDeLeitura('presenca-culto:meu-ranking', async () => {
      const dados = await get<MeuRanking | null>('/minha/ranking', 'Falha ao buscar seu ranking')
      if (!dados?.meu) return dados
      return { ...dados, meu: comFoto(dados.meu) }
    })
  },

  /** Detalhe de um registro com o histórico. */
  registro(id: string): Promise<RegistroDetalhe> {
    return get(`/registros/${id}`, 'Falha ao buscar o registro')
  },

  /** 1º passo da justificativa: envia o arquivo e recebe { path, nome, mime }. */
  async enviarAnexo(arquivo: File): Promise<AnexoEnviado> {
    const formData = new FormData()
    formData.append('anexo', arquivo)
    return requisitar(
      '/anexos',
      { method: 'POST', headers: authHeaders(), body: formData },
      'Falha ao enviar o anexo',
    )
  },

  /** Baixa o anexo da justificativa (blob autenticado). */
  async baixarAnexo(registroId: string): Promise<Blob> {
    const response = await fetch(`${BASE}/registros/${registroId}/anexo`, {
      headers: authHeaders(),
    })
    if (!response.ok) return lancarErro(response, 'Falha ao baixar o anexo')
    return response.blob()
  },

  /** 2º passo: justifica a própria falta. */
  async justificar(registroId: string, input: JustificarInput): Promise<RegistroPresenca> {
    const resultado = await enviar<RegistroPresenca>(
      'POST',
      `/registros/${registroId}/justificar`,
      input,
      'Falha ao justificar a falta',
    )
    invalidarCache('presenca-culto:')
    return resultado
  },

  /* ── Líder ───────────────────────────────────────────────────────────── */

  async equipe(ano?: number, mes?: number): Promise<MembroEquipe[]> {
    return cacheDeLeitura(`presenca-culto:equipe:${ano ?? ''}:${mes ?? ''}`, async () => {
      const lista = await get<MembroEquipe[]>(`/equipe${qsMes(ano, mes)}`, 'Falha ao buscar sua equipe')
      return lista.map(comFoto)
    })
  },

  async membroEquipe(userId: string, ano?: number, mes?: number): Promise<DetalheMembro> {
    const dados = await get<DetalheMembro>(
      `/equipe/${userId}${qsMes(ano, mes)}`,
      'Falha ao buscar o colaborador',
    )
    return { ...dados, usuario: comFoto(dados.usuario) }
  },

  /** Líder justifica uma ou mais faltas pela equipe (tudo ou nada). */
  async justificarEquipe(input: JustificarEquipeInput): Promise<RegistroPresenca[]> {
    const resultado = await enviar<RegistroPresenca[]>(
      'POST',
      '/equipe/justificar',
      input,
      'Falha ao justificar as faltas',
    )
    invalidarCache('presenca-culto:')
    return resultado
  },

  /* ── Aprovações ──────────────────────────────────────────────────────── */

  async minhasAprovacoes(): Promise<MinhasAprovacoes> {
    return cacheDeLeitura('presenca-culto:minhas-aprovacoes', async () => {
      const dados = await get<MinhasAprovacoes>('/aprovacoes/minhas', 'Falha ao buscar suas aprovações')
      return { lider: dados.lider.map(comFotoUsuario), final: dados.final.map(comFotoUsuario) }
    })
  },

  /** Visão geral do mês (RH/Admin/Tesoureiro). */
  async aprovacoes(ano?: number, mes?: number, etapa?: Etapa): Promise<Justificativa[]> {
    return cacheDeLeitura(`presenca-culto:aprovacoes:${ano ?? ''}:${mes ?? ''}:${etapa ?? ''}`, async () => {
      const params = new URLSearchParams(qsMes(ano, mes).slice(1))
      if (etapa) params.set('etapa', etapa)
      const s = params.toString()
      const lista = await get<Justificativa[]>(
        `/aprovacoes${s ? `?${s}` : ''}`,
        'Falha ao buscar as justificativas',
      )
      return lista.map(comFotoUsuario)
    })
  },

  async decisaoLider(
    registroId: string,
    acao: AcaoLider,
    comentario?: string,
  ): Promise<RegistroPresenca> {
    const resultado = await enviar<RegistroPresenca>(
      'POST',
      `/registros/${registroId}/decisao-lider`,
      { acao, ...(comentario ? { comentario } : {}) },
      'Falha ao registrar a decisão',
    )
    invalidarCache('presenca-culto:')
    return resultado
  },

  async decisaoFinal(
    registroId: string,
    acao: AcaoFinal,
    comentario?: string,
  ): Promise<RegistroPresenca> {
    const resultado = await enviar<RegistroPresenca>(
      'POST',
      `/registros/${registroId}/decisao-final`,
      { acao, ...(comentario ? { comentario } : {}) },
      'Falha ao registrar a decisão',
    )
    invalidarCache('presenca-culto:')
    return resultado
  },

  /* ── Calendário ──────────────────────────────────────────────────────── */

  calendario(ano?: number, mes?: number): Promise<DiaCalendario[]> {
    return cacheDeLeitura(
      `presenca-culto:calendario:${ano ?? ''}:${mes ?? ''}`,
      () => get(`/calendario${qsMes(ano, mes)}`, 'Falha ao buscar o calendário'),
      60_000,
    )
  },

  /** Substitui os dias de culto do mês. Devolve as datas salvas. */
  async salvarCalendario(ano: number, mes: number, datas: string[]): Promise<string[]> {
    const resultado = await enviar<string[]>(
      'PUT',
      '/calendario',
      { ano, mes, datas },
      'Falha ao salvar o calendário',
    )
    invalidarCache('presenca-culto:')
    return resultado
  },

  /* ── Gestão do RH ────────────────────────────────────────────────────── */

  async registrosDoDia(data: string): Promise<RegistroDoDia[]> {
    const lista = await get<RegistroDoDia[]>(
      `/registros?data=${encodeURIComponent(data)}`,
      'Falha ao buscar os registros do dia',
    )
    return lista.map(comFotoUsuario)
  },

  async ajustar(registroId: string, input: AjusteManualInput): Promise<RegistroPresenca> {
    const resultado = await enviar<RegistroPresenca>(
      'PATCH',
      `/registros/${registroId}/ajuste`,
      input,
      'Falha ao ajustar o registro',
    )
    invalidarCache('presenca-culto:')
    return resultado
  },

  semUsuario(ano?: number, mes?: number): Promise<RegistroPresenca[]> {
    return get(`/sem-usuario${qsMes(ano, mes)}`, 'Falha ao buscar registros sem colaborador')
  },

  async usuarios(): Promise<UsuarioOpcao[]> {
    const lista = await get<UsuarioOpcao[]>('/usuarios', 'Falha ao buscar os usuários')
    return lista.map(comFoto)
  },

  /* ── Superior do setor ───────────────────────────────────────────────── */

  setores(): Promise<SetorSuperior[]> {
    return get('/setores', 'Falha ao buscar os setores')
  },

  definirSuperior(setorId: string, superiorId: string) {
    return enviar('PUT', `/setores/${setorId}/superior`, { superior_id: superiorId }, 'Falha ao definir o superior')
  },

  removerSuperior(setorId: string) {
    return excluir(`/setores/${setorId}/superior`, 'Falha ao remover o superior')
  },

  /* ── Tesoureiro Assistente por entidade ──────────────────────────────── */

  entidades(): Promise<EntidadeAssistente[]> {
    return get('/entidades', 'Falha ao buscar as entidades')
  },

  definirAssistente(entityId: string, assistenteId: string) {
    return enviar(
      'PUT',
      `/entidades/${entityId}/assistente`,
      { assistente_id: assistenteId },
      'Falha ao definir o assistente',
    )
  },

  removerAssistente(entityId: string) {
    return excluir(`/entidades/${entityId}/assistente`, 'Falha ao remover o assistente')
  },

  /* ── Períodos ────────────────────────────────────────────────────────── */

  periodos(): Promise<Periodo[]> {
    return get('/periodos', 'Falha ao buscar os períodos')
  },

  criarPeriodo(input: PeriodoInput): Promise<Periodo> {
    return enviar('POST', '/periodos', input, 'Falha ao criar o período')
  },

  atualizarPeriodo(id: string, input: PeriodoInput): Promise<Periodo> {
    return enviar('PATCH', `/periodos/${id}`, input, 'Falha ao atualizar o período')
  },

  excluirPeriodo(id: string) {
    return excluir(`/periodos/${id}`, 'Falha ao excluir o período')
  },

  /* ── Ranking ─────────────────────────────────────────────────────────── */

  /** RH/Admin: todos; líder: só a equipe. Sem periodoId = período vigente. */
  async ranking(periodoId?: string): Promise<RankingPeriodo> {
    const qs = periodoId ? `?periodoId=${encodeURIComponent(periodoId)}` : ''
    const dados = await get<RankingPeriodo>(`/ranking${qs}`, 'Falha ao buscar o ranking')
    return { ...dados, ranking: dados.ranking.map(comFoto) }
  },
}
