/**
 * Types locais do módulo de Férias.
 */

/**
 * Situação de uma solicitação de férias (fluxo de 3 etapas):
 *   PENDENTE         → aguardando o gestor do setor.
 *   AGUARDANDO_RH    → aguardando análise do RH (demais solicitantes).
 *   AGUARDANDO_ASSISTENTE → RH aprovou; aguarda confirmação final.
 *   AJUSTE_SUGERIDO  → RH devolveu uma sugestão de nova data; aguardando o
 *                      colaborador aceitar.
 *   APROVADA         → Tesoureiro Assistente confirmou (final).
 *   REJEITADA        → recusada pelo gestor, RH ou Tesoureiro Assistente.
 *   CANCELADA        → cancelada (colaborador antes de confirmar, ou RH/Assistente depois).
 */
export type StatusSolicitacaoFerias =
  | 'PENDENTE'
  | 'AGUARDANDO_RH'
  | 'AGUARDANDO_ASSISTENTE'
  | 'AJUSTE_SUGERIDO'
  | 'APROVADA'
  | 'REJEITADA'
  | 'CANCELADA'

/**
 * Origem de uma solicitação: SOLICITACAO = pedido normal do colaborador
 * (passa pelo fluxo de aprovação); REGISTRO_MANUAL = lançado pelo RH/Admin
 * (férias/folga que já aconteceram fora do sistema — histórico/retroativo),
 * já nasce aprovado.
 */
export type OrigemFerias = 'SOLICITACAO' | 'REGISTRO_MANUAL'

/** Solicitação de férias de um colaborador. */
export interface SolicitacaoFerias {
  id: string
  /** FERIAS ou FOLGA — a Visão geral mistura os dois tipos na mesma lista. */
  tipo: 'FERIAS' | 'FOLGA'
  /** ID do colaborador solicitante (para saber se é do próprio usuário logado). */
  userId: string
  /** Papel do solicitante (RH segue da chefia ao Assistente). */
  solicitantePapel?: string
  /** Responsáveis pela 1ª etapa (gestor+coordenador de cada setor vinculado), calculados pela API. */
  responsaveisPrimeiraEtapaIds: string[]
  /** Nomes de quem já aprovou a 1ª etapa — pode ser parcial, enquanto PENDENTE. */
  aprovadoresEtapa1Nomes: string[]
  /** IDs de quem já aprovou a 1ª etapa — pra sumir os botões de quem já aprovou, mesmo com outros ainda pendentes. */
  aprovadoresEtapa1Ids: string[]
  /** Papel que decide a etapa atual (RH/Assistente), configurável por grupo de entidade — null nas demais etapas. */
  papelEtapaAtual: string | null
  /** Solicitante RH: a etapa de revisão do RH é dispensada. */
  etapaRhDispensada?: boolean
  /** Nome do colaborador solicitante. */
  funcionarioNome: string
  /** Matrícula/ID do colaborador. */
  matricula: string
  /** Data-aniversário do ciclo de férias / período aquisitivo (ex.: "7 de julho"). */
  cicloFerias: string
  /** Foto do colaborador (exibida em formato quadrado). */
  avatarUrl: string
  /** Iniciais usadas como fallback do avatar. */
  iniciais: string
  /** Quantidade de dias solicitados. */
  dias: number
  /** Dias vendidos (abono) nesse pedido, 0-10 — exige a exceção liberada pelo DP. */
  diasVendidos: number
  /** Data de início das férias em ISO (ex.: "2026-11-21"). */
  inicio: string
  /** Período legível (ex.: "21 – 28 de nov, 2026"). */
  periodo: string
  /** Data em que a solicitação foi feita (ex.: "10/06/2026"). */
  dataSolicitacao: string
  /** Saldo de dias restantes. */
  diasRestantes: number
  /** Saldo total de dias no período aquisitivo. */
  diasTotais: number
  status: StatusSolicitacaoFerias
  /** Observação informada pelo colaborador ao solicitar. */
  observacoes?: string
  /** Justificativa informada ao rejeitar a solicitação. */
  motivoRejeicao?: string
  origem: OrigemFerias
  /** Progresso da aprovação — quem aprovou/confirmou/cancelou e quando. */
  aprovadoGestorNome?: string
  aprovadoGestorEm?: string
  aprovadoRhNome?: string
  aprovadoRhEm?: string
  /** Autor da decisão final (nome legado do contrato). */
  aprovadoDpNome?: string
  decididoEm?: string
  canceladoNome?: string
  canceladoEm?: string
  motivoCancelamento?: string
  /** Ajuste sugerido pelo RH (status AJUSTE_SUGERIDO) — período proposto + motivo. */
  periodoSugerido?: string
  ajusteSugeridoPorNome?: string
  ajusteSugeridoEm?: string
  motivoAjuste?: string
}

/** Visão geral do DP/RH: quem vai entrar de férias e quem precisa tirar. */
export interface VisaoGeralFerias {
  vaoEntrar: SolicitacaoFerias[]
  precisamTirar: ColaboradorPendenteFerias[]
}

/** Colaborador com ciclo aquisitivo perto de fechar e sem pedido. */
export interface ColaboradorPendenteFerias {
  userId: string
  nome: string
  avatarUrl: string
  iniciais: string
  setor: string | null
  cicloFim: string
  diasParaFimDoCiclo: number
}

/* ── Aba "Pessoal" (autosserviço do colaborador) ── */

/** Resumo do saldo de férias do colaborador. */
export interface FeriasResumo {
  diasDisponiveis: number
  diasAgendados: number
  /** Ciclo aquisitivo vigente, só o(s) ano(s) (ex.: "2025/2026"). */
  periodoAquisitivo: string
  /**
   * Fim do período aquisitivo vigente (ISO, "YYYY-MM-DD") — o dia seguinte já
   * é do PRÓXIMO ciclo. `diasAgendados`/`diasDisponiveis` só refletem o ciclo
   * vigente (ancorado em "hoje"); usado em NovaSolicitacaoForm.tsx pra não
   * bloquear um pedido cujo início já cai no próximo ciclo.
   */
  cicloAquisitivoFim: string | null
  /** Exceções liberadas pelo DP pra esse colaborador (aba "Exceções"). */
  podeFracionarFerias: boolean
  podeVenderFerias: boolean
  /**
   * A entidade do colaborador pertence a um grupo que exige o período
   * completo de 30 dias corridos (hoje: ACeAm) — trava a duração no
   * calendário de NovaSolicitacaoForm.tsx. `podeFracionarFerias` continua
   * valendo por cima: quem tem as duas ainda escolhe 10/15 dias.
   */
  exigeTrintaDias: boolean
  /**
   * Próxima (ou em andamento) férias já aprovada — pro card do dashboard
   * (/home). null quando não há nenhuma aprovada com fim ainda não passado.
   */
  proximaAprovada: {
    diasParaInicio: number
    periodo: string
  } | null
}

/** Um colaborador no diálogo "Exceções" (DP) — nome/foto/setor + as duas flags. */
export interface ExcecaoFeriasUsuario {
  id: string
  nome: string
  setor: string
  avatarUrl: string
  iniciais: string
  podeFracionarFerias: boolean
  podeVenderFerias: boolean
}

/** Situação de uma solicitação no histórico do colaborador (status "cru" do banco). */
export type StatusMinhaSolicitacao =
  | 'PENDENTE'
  | 'APROVADO_GESTOR'
  | 'APROVADO_RH'
  | 'AJUSTE_SUGERIDO'
  | 'APROVADO'
  | 'RECUSADO'
  | 'CANCELADO'

/** Item do histórico de solicitações do próprio colaborador. */
export interface MinhaSolicitacao {
  id: string
  /** Período legível (ex.: "15 Dez 2023 - 29 Dez 2023"). */
  periodo: string
  /**
   * Ciclo aquisitivo a que esse pedido pertence, já no ano do início
   * escolhido (não o "ciclo vigente hoje") — ex.: "2025/2026".
   */
  ciclo: string
  /** Detalhe de dias (ex.: "15 dias corridos"). */
  detalhe: string
  /** Tipo (ex.: "Férias", "Folga"). */
  tipo: string
  /** Tipo "cru" (FERIAS/FOLGA), pra checagens sem parsear o rótulo `tipo`. */
  tipoBase: 'FERIAS' | 'FOLGA'
  status: StatusMinhaSolicitacao
  origem: OrigemFerias
  /** Dias vendidos (abono) nesse pedido, 0-10 — exige a exceção liberada pelo DP. */
  diasVendidos: number
  /** Motivo, quando RECUSADO. */
  motivoRejeicao?: string
  /** Ajuste sugerido pelo RH (status AJUSTE_SUGERIDO) — período proposto + motivo. */
  periodoSugerido?: string
  motivoAjuste?: string
}
