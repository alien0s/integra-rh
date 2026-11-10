import type { Etapa, RegistroPresenca, StatusPresenca } from '../types'

/**
 * Formatação e estilos da Presença no Culto. Datas chegam da API como
 * 'YYYY-MM-DD' — formatadas por string, sem new Date(), pra não sofrer com
 * fuso (meia-noite UTC vira o dia anterior em Manaus).
 */

export const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
]

export const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

/** '2026-11-03' → '03/11/2026' */
export function formatarData(data: string | null | undefined): string {
  if (!data) return '—'
  const [ano, mes, dia] = data.slice(0, 10).split('-')
  return `${dia}/${mes}/${ano}`
}

/** '07:29:50' → '07:29' */
export function formatarHora(hora: string | null | undefined): string {
  return hora ? hora.slice(0, 5) : '—'
}

/** Timestamp ISO → '03/11/2026 14:20' (horário local) */
export function formatarDataHora(iso: string | null | undefined): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** Hoje em 'YYYY-MM-DD' no horário local do navegador. */
export function hojeISO(): string {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

export function formatarPontos(pontos: number): string {
  return pontos > 0 ? `+${pontos}` : String(pontos)
}

export function formatarPercentual(valor: number): string {
  return `${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
}

/* ── Status ────────────────────────────────────────────────────────────── */

/** Chave visual: separa a falta "comum" da falta que teve justificativa negada. */
export type EstiloStatus = StatusPresenca | 'Falta negada'

export function faltaNegada(r: RegistroPresenca): boolean {
  return r.status === 'Falta' && (r.status_lider === 'Negada' || r.status_final === 'Negada')
}

export function estiloDoRegistro(r: RegistroPresenca): EstiloStatus {
  return faltaNegada(r) ? 'Falta negada' : r.status
}

/** Só falta sem justificativa negada pode ser justificada. */
export function podeJustificar(r: RegistroPresenca): boolean {
  return r.status === 'Falta' && !faltaNegada(r)
}

export const ESTILOS_STATUS: Record<
  EstiloStatus,
  { rotulo: string; celula: string; ponto: string; badge: string }
> = {
  Presente: {
    rotulo: 'Presente',
    celula:
      'bg-emerald-100 text-emerald-900 hover:bg-emerald-200 dark:bg-emerald-950 dark:text-emerald-100 dark:hover:bg-emerald-900',
    ponto: 'bg-emerald-500',
    badge:
      'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  },
  Atraso: {
    rotulo: 'Atrasado',
    celula:
      'bg-sky-100 text-sky-900 hover:bg-sky-200 dark:bg-sky-950 dark:text-sky-100 dark:hover:bg-sky-900',
    ponto: 'bg-sky-500',
    badge:
      'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200',
  },
  Falta: {
    rotulo: 'Falta',
    celula:
      'bg-rose-100 text-rose-900 hover:bg-rose-200 dark:bg-rose-950 dark:text-rose-100 dark:hover:bg-rose-900',
    ponto: 'bg-rose-400',
    badge:
      'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200',
  },
  'Falta negada': {
    rotulo: 'Falta (justificativa negada)',
    celula:
      'bg-red-200 text-red-950 hover:bg-red-300 dark:bg-red-900 dark:text-red-50 dark:hover:bg-red-800',
    ponto: 'bg-red-600',
    badge:
      'border-red-300 bg-red-100 text-red-900 dark:border-red-800 dark:bg-red-900 dark:text-red-100',
  },
  'Em Aprovação': {
    rotulo: 'Em aprovação',
    celula:
      'bg-amber-100 text-amber-900 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-100 dark:hover:bg-amber-900',
    ponto: 'bg-amber-400',
    badge:
      'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200',
  },
  Justificado: {
    rotulo: 'Justificado',
    celula:
      'bg-violet-100 text-violet-900 hover:bg-violet-200 dark:bg-violet-950 dark:text-violet-100 dark:hover:bg-violet-900',
    ponto: 'bg-violet-500',
    badge:
      'border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-900 dark:bg-violet-950 dark:text-violet-200',
  },
}

export const ORDEM_LEGENDA: EstiloStatus[] = [
  'Presente',
  'Atraso',
  'Falta',
  'Falta negada',
  'Em Aprovação',
  'Justificado',
]

export function textoEtapa(etapa: Etapa): string {
  switch (etapa) {
    case 'AGUARDANDO_LIDER':
      return 'Aguardando a aprovação do seu líder.'
    case 'AGUARDANDO_FINAL':
      return 'Aguardando a aprovação final.'
    case 'CONCLUIDA':
      return 'Análise concluída.'
    default:
      return ''
  }
}

/** Frase curta do detalhe do registro. */
export function mensagemDoRegistro(r: RegistroPresenca): { titulo: string; texto: string } {
  if (faltaNegada(r)) {
    return { titulo: 'Justificativa negada', texto: 'Esta falta continua contando no seu aproveitamento.' }
  }
  switch (r.status) {
    case 'Presente':
      return r.pontuacao >= 3
        ? { titulo: 'Você chegou no horário', texto: 'Sua pontualidade faz diferença. Continue assim!' }
        : { titulo: 'Chegou por pouco', texto: 'Alguns minutos depois das 07:30, mas ainda pontuou.' }
    case 'Atraso':
      return { titulo: 'Chegada após as 07:40', texto: 'Presença registrada, mas sem pontuação.' }
    case 'Falta':
      return r.segunda_chance
        ? { titulo: 'Justificativa devolvida', texto: 'Seu líder pediu uma nova justificativa. Esta é a última chance.' }
        : { titulo: 'Falta registrada', texto: 'Se houve um motivo, você pode justificar.' }
    case 'Em Aprovação':
      return { titulo: 'Justificativa em análise', texto: textoEtapa(r.etapa) }
    case 'Justificado':
      return r.descontar_no_ranking
        ? { titulo: 'Falta justificada', texto: 'Este dia não conta no seu aproveitamento.' }
        : { titulo: 'Falta justificada', texto: 'O dia continua no cálculo, com 0 pontos.' }
    default:
      return { titulo: r.status, texto: '' }
  }
}

export const CATEGORIA_ESTILO: Record<string, string> = {
  Diamante:
    'border-cyan-200 bg-cyan-50 text-cyan-800 dark:border-cyan-900 dark:bg-cyan-950 dark:text-cyan-200',
  Ouro:
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200',
  Prata:
    'border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200',
  Participante: 'border-border bg-muted text-muted-foreground',
}

/** Iniciais pro avatar (primeiro + último nome). */
export function iniciais(nome: string | null | undefined): string {
  const partes = (nome ?? '').trim().split(/\s+/).filter(Boolean)
  if (partes.length === 0) return '?'
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase()
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase()
}

/* ── Etapas da justificativa ───────────────────────────────────────────── */

export const ETAPA_INFO: Record<Etapa, { rotulo: string; badge: string }> = {
  AGUARDANDO_LIDER: {
    rotulo: 'Aguardando líder',
    badge:
      'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200',
  },
  AGUARDANDO_FINAL: {
    rotulo: 'Aguardando aprovação final',
    badge:
      'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200',
  },
  CONCLUIDA: {
    rotulo: 'Concluída',
    badge: 'border-border bg-muted text-muted-foreground',
  },
  SEM_JUSTIFICATIVA: {
    rotulo: 'Sem justificativa',
    badge: 'border-border bg-muted text-muted-foreground',
  },
}

/** Selo de uma justificativa: a etapa, ou o resultado quando já concluída. */
export function seloJustificativa(r: RegistroPresenca): { rotulo: string; badge: string } {
  if (r.etapa !== 'CONCLUIDA') return ETAPA_INFO[r.etapa]
  if (r.status === 'Justificado') {
    return { rotulo: 'Aprovada', badge: ESTILOS_STATUS.Justificado.badge }
  }
  return { rotulo: 'Negada', badge: ESTILOS_STATUS['Falta negada'].badge }
}

/* ── Pontuação por horário (mesmas faixas da API) ──────────────────────── */

/** '07:28' → 3 · '07:33' → 2 · '07:38' → 1 · depois das 07:40 → 0 */
export function pontuacaoPorHora(hora: string | null | undefined): number {
  const hhmm = hora?.slice(0, 5)
  if (!hhmm) return 0
  if (hhmm <= '07:30') return 3
  if (hhmm <= '07:35') return 2
  if (hhmm <= '07:40') return 1
  return 0
}

/** Até 07:40 é Presente; depois, Atraso. */
export function statusPorHora(hora: string | null | undefined): 'Presente' | 'Atraso' {
  return pontuacaoPorHora(hora) > 0 ? 'Presente' : 'Atraso'
}

/** 'YYYY-MM-DD' de um dia do mês. */
export function dataDoDia(ano: number, mes: number, dia: number): string {
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
}
