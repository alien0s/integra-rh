/**
 * Tipos da feature Presença no Culto — espelham o que a API devolve
 * (routes/presencaCulto.routes.ts). Campos em snake_case, direto do banco.
 * Datas (`data`) já chegam como 'YYYY-MM-DD'; hora como 'HH:MM:SS' ou null.
 */

export type StatusPresenca = 'Presente' | 'Falta' | 'Atraso' | 'Justificado' | 'Em Aprovação'

export type Decisao = 'Aprovada' | 'Negada'

export type Etapa = 'AGUARDANDO_LIDER' | 'AGUARDANDO_FINAL' | 'CONCLUIDA' | 'SEM_JUSTIFICATIVA'

export const TIPOS_JUSTIFICATIVA = [
  'Folga Autorizada',
  'Atestado',
  'Viagens a Trabalho',
  'Férias',
  'Treinamentos',
  'Atividades Interna/Externa',
  'Outros',
] as const

export type TipoJustificativa = (typeof TIPOS_JUSTIFICATIVA)[number]

/** Atestado e Outros mantêm o dia no cálculo (0 pts); os demais tiram o dia. */
export const TIPOS_QUE_MANTEM_O_DIA: TipoJustificativa[] = ['Atestado', 'Outros']

/** Mesmo limite da API (multipart do app.ts). */
export const ANEXO_TAMANHO_MAXIMO = 5 * 1024 * 1024
export const ANEXO_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,image/heic'

/* ── Registros ─────────────────────────────────────────────────────────── */

export interface RegistroPresenca {
  id: string
  codigo_aps_entidade: string
  user_id: string | null
  nome: string | null
  data: string
  hora: string | null
  status: StatusPresenca
  pontuacao: number
  status_original: StatusPresenca
  pontuacao_original: number
  ajustado_manualmente: boolean

  tipo_justificativa: TipoJustificativa | null
  justificativa_texto: string | null
  justificado_por: string | null
  justificado_em: string | null

  anexo_path: string | null
  anexo_nome: string | null
  anexo_mime: string | null

  lider_id: string | null
  status_lider: Decisao | null
  comentario_lider: string | null
  lider_em: string | null

  final_aprovador_id: string | null
  status_final: Decisao | null
  comentario_final: string | null
  final_em: string | null

  segunda_chance: boolean
  descontar_no_ranking: boolean

  criado_em: string
  atualizado_em: string

  /** Calculada pela API. */
  etapa: Etapa
}

export interface HistoricoPresenca {
  id: string
  presenca_id: string
  acao:
    | 'JUSTIFICOU'
    | 'LIDER_APROVOU'
    | 'LIDER_NEGOU'
    | 'LIDER_DEVOLVEU'
    | 'FINAL_APROVOU'
    | 'FINAL_NEGOU'
    | 'AJUSTE_MANUAL'
  usuario_id: string | null
  usuario_nome: string | null
  comentario: string | null
  dados: any
  criado_em: string
}

export interface RegistroDetalhe extends RegistroPresenca {
  historico: HistoricoPresenca[]
}

/** Registro com os nomes de quem está envolvido (filas de aprovação). */
export interface Justificativa extends RegistroPresenca {
  usuario_nome: string | null
  usuario_email: string | null
  usuario_foto: string
  setor_nome: string | null
  lider_nome: string | null
  final_nome: string | null
  justificado_por_nome: string | null
}

/** Registro de um dia com o colaborador (tela de ajuste do RH). */
export interface RegistroDoDia extends RegistroPresenca {
  usuario_nome: string | null
  usuario_email: string | null
  usuario_foto: string
  setor_nome: string | null
}

/* ── Resumo e ranking ──────────────────────────────────────────────────── */

export interface ResumoPresenca {
  user_id: string
  data_inicio: string
  data_fim: string
  pontos: number
  maximo: number
  dias_calendario: number
  dias_descontados: number
  dias_elegiveis: number
  aproveitamento: number
  pontuais: number
  presentes: number
  atrasos: number
  faltas: number
  em_aprovacao: number
  justificados: number
  maior_sequencia_pontual: number
  categoria: 'Diamante' | 'Ouro' | 'Prata' | 'Participante' | string
}

export interface ItemRanking extends ResumoPresenca {
  posicao: number
  nome: string
  email: string
  setor_id: string | null
  setor_nome: string | null
  foto_url: string
}

export interface Periodo {
  id: string
  nome: string
  data_inicio: string
  data_fim: string
  data_premiacao: string | null
  recurso_inicio: string | null
  recurso_fim: string | null
  fechado: boolean
  criado_por: string | null
  criado_em: string
}

export interface MinhaPresenca {
  registros: RegistroPresenca[]
  resumo: ResumoPresenca
  /** Dias de culto do mês ('YYYY-MM-DD'). */
  calendario: string[]
}

export interface MeuRanking {
  periodo: Periodo
  total_participantes: number
  meu: ItemRanking | null
}

export interface RankingPeriodo {
  periodo: Periodo
  ranking: ItemRanking[]
}

/* ── Equipe (líder) ────────────────────────────────────────────────────── */

export interface ContagemStatus {
  presentes: number
  atrasos: number
  faltas: number
  em_aprovacao: number
  justificados: number
}

export interface MembroEquipe {
  id: string
  nome: string
  email: string
  foto_url: string
  setor_nome: string | null
  contagem: ContagemStatus
}

export interface DetalheMembro {
  usuario: {
    id: string
    nome: string
    email: string
    foto_url: string
    setor_nome: string | null
    papel: string
  }
  registros: RegistroPresenca[]
  resumo: ResumoPresenca
}

export interface MinhasAprovacoes {
  lider: Justificativa[]
  final: Justificativa[]
}

/* ── Configuração (RH) ─────────────────────────────────────────────────── */

export interface DiaCalendario {
  id: string
  data: string
  observacao: string | null
  criado_por: string | null
  criado_em: string
}

export interface SetorSuperior {
  setor_id: string
  setor_nome: string
  gestor_id: string | null
  gestor_nome: string | null
  superior_id: string | null
  superior_nome: string | null
  atualizado_em: string | null
}

export interface PermissoesPresenca {
  /** Calendário, ajuste manual, períodos, configurações, ranking geral. */
  gestao: boolean
  /** Todas as justificativas do mês (só leitura). */
  visao_geral: boolean
}

export interface ConfigPresenca {
  setor_rh_id: string | null
  setor_rh_nome: string | null
  aprovador_final_id: string | null
  aprovador_final_efetivo_id: string | null
  aprovador_final_nome: string | null
  coordenador_rh_id: string | null
  coordenador_rh_nome: string | null
  tesoureiro_id: string | null
  tesoureiro_efetivo_id: string | null
  tesoureiro_nome: string | null
  atualizado_em: string | null
}

export interface EntidadeAssistente {
  entity_id: string
  entidade_nome: string
  entidade_grupo: string | null
  assistente_id: string | null
  assistente_nome: string | null
  atualizado_em: string | null
}

export interface UsuarioOpcao {
  id: string
  nome: string
  email: string
  foto_url: string
  setor_id: string | null
  setor_nome: string | null
  papel: string | null
}

/* ── Entradas ──────────────────────────────────────────────────────────── */

/** Devolvido por POST /presenca-culto/anexos; vai junto na justificativa. */
export interface AnexoEnviado {
  path: string
  nome: string
  mime: string
}

export interface JustificarInput {
  tipo_justificativa: TipoJustificativa
  justificativa_texto: string
  anexo?: AnexoEnviado | null
}

export interface JustificarEquipeInput extends JustificarInput {
  presenca_ids: string[]
}

export type AcaoLider = 'APROVAR' | 'NEGAR' | 'DEVOLVER'
export type AcaoFinal = 'APROVAR' | 'NEGAR'

export interface AjusteManualInput {
  status?: 'Presente' | 'Falta' | 'Atraso'
  hora?: string | null
  pontuacao?: number
  comentario: string
}

export interface PeriodoInput {
  nome?: string
  data_inicio?: string
  data_fim?: string
  data_premiacao?: string | null
  recurso_inicio?: string | null
  recurso_fim?: string | null
  fechado?: boolean
}