import { getToken } from '@/lib/auth'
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
    return get(`/minha${qsMes(ano, mes)}`, 'Falha ao buscar sua presença')
  },

  /** Minha posição no período vigente (null se não houver período). */
  async meuRanking(): Promise<MeuRanking | null> {
    const dados = await get<MeuRanking | null>('/minha/ranking', 'Falha ao buscar seu ranking')
    if (!dados?.meu) return dados
    return { ...dados, meu: comFoto(dados.meu) }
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
  justificar(registroId: string, input: JustificarInput): Promise<RegistroPresenca> {
    return enviar('POST', `/registros/${registroId}/justificar`, input, 'Falha ao justificar a falta')
  },

  /* ── Líder ───────────────────────────────────────────────────────────── */

  async equipe(ano?: number, mes?: number): Promise<MembroEquipe[]> {
    const lista = await get<MembroEquipe[]>(`/equipe${qsMes(ano, mes)}`, 'Falha ao buscar sua equipe')
    return lista.map(comFoto)
  },

  async membroEquipe(userId: string, ano?: number, mes?: number): Promise<DetalheMembro> {
    const dados = await get<DetalheMembro>(
      `/equipe/${userId}${qsMes(ano, mes)}`,
      'Falha ao buscar o colaborador',
    )
    return { ...dados, usuario: comFoto(dados.usuario) }
  },

  /** Líder justifica uma ou mais faltas pela equipe (tudo ou nada). */
  justificarEquipe(input: JustificarEquipeInput): Promise<RegistroPresenca[]> {
    return enviar('POST', '/equipe/justificar', input, 'Falha ao justificar as faltas')
  },

  /* ── Aprovações ──────────────────────────────────────────────────────── */

  async minhasAprovacoes(): Promise<MinhasAprovacoes> {
    const dados = await get<MinhasAprovacoes>('/aprovacoes/minhas', 'Falha ao buscar suas aprovações')
    return { lider: dados.lider.map(comFotoUsuario), final: dados.final.map(comFotoUsuario) }
  },

  /** Visão geral do mês (RH/Admin/Tesoureiro). */
  async aprovacoes(ano?: number, mes?: number, etapa?: Etapa): Promise<Justificativa[]> {
    const params = new URLSearchParams(qsMes(ano, mes).slice(1))
    if (etapa) params.set('etapa', etapa)
    const s = params.toString()
    const lista = await get<Justificativa[]>(
      `/aprovacoes${s ? `?${s}` : ''}`,
      'Falha ao buscar as justificativas',
    )
    return lista.map(comFotoUsuario)
  },

  decisaoLider(registroId: string, acao: AcaoLider, comentario?: string): Promise<RegistroPresenca> {
    return enviar(
      'POST',
      `/registros/${registroId}/decisao-lider`,
      { acao, ...(comentario ? { comentario } : {}) },
      'Falha ao registrar a decisão',
    )
  },

  decisaoFinal(registroId: string, acao: AcaoFinal, comentario?: string): Promise<RegistroPresenca> {
    return enviar(
      'POST',
      `/registros/${registroId}/decisao-final`,
      { acao, ...(comentario ? { comentario } : {}) },
      'Falha ao registrar a decisão',
    )
  },

  /* ── Calendário ──────────────────────────────────────────────────────── */

  calendario(ano?: number, mes?: number): Promise<DiaCalendario[]> {
    return get(`/calendario${qsMes(ano, mes)}`, 'Falha ao buscar o calendário')
  },

  /** Substitui os dias de culto do mês. Devolve as datas salvas. */
  salvarCalendario(ano: number, mes: number, datas: string[]): Promise<string[]> {
    return enviar('PUT', '/calendario', { ano, mes, datas }, 'Falha ao salvar o calendário')
  },

  /* ── Gestão do RH ────────────────────────────────────────────────────── */

  async registrosDoDia(data: string): Promise<RegistroDoDia[]> {
    const lista = await get<RegistroDoDia[]>(
      `/registros?data=${encodeURIComponent(data)}`,
      'Falha ao buscar os registros do dia',
    )
    return lista.map(comFotoUsuario)
  },

  ajustar(registroId: string, input: AjusteManualInput): Promise<RegistroPresenca> {
    return enviar('PATCH', `/registros/${registroId}/ajuste`, input, 'Falha ao ajustar o registro')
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
