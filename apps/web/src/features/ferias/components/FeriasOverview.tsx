import { useEffect, useMemo, useRef, useState } from 'react'
import { isAfter, parseISO, startOfDay } from 'date-fns'
import { CalendarRange, LayoutGrid } from 'lucide-react'

import { Button } from '@/components/ui/button'

import { cn } from '@/lib/utils'
import {
  usePreferenciaFiltroTipoFerias,
  usePreferenciaVisaoFerias,
  type TipoFiltroFerias,
} from '@/lib/preferencias'
import { useAuthUser } from '@/features/auth/hooks'
import { useUsuarios } from '@/features/usuarios/hooks'
import type { RegistrarFeriasManualInput } from '@/features/ferias/services'
import type { SolicitacaoFerias, StatusSolicitacaoFerias } from '@/features/ferias/types'
import { EquipeCalendarDialog } from './EquipeCalendarDialog'
import { ExcecoesFeriasDialog } from './ExcecoesFeriasDialog'
import { FluxoAprovacaoDialog } from './FluxoAprovacaoDialog'
import { SITUACAO_APS_CONFIG, STATUS_CONFIG } from './FeriasRequestCard'
import { FeriasRequestList } from './FeriasRequestList'
import { FeriasRequestListSkeleton } from './FeriasRequestListSkeleton'
import { FeriasTimeline } from './FeriasTimeline'
import { ImprimirMapaFeriasButton } from './ImprimirMapaFeriasButton'
import { RegistrarFeriasManualDialog } from './RegistrarFeriasManualDialog'
import { VisaoGeralCiclo } from './VisaoGeralCiclo'

type SituacaoAps = NonNullable<SolicitacaoFerias['situacaoAps']>
type FiltroStatus = 'TODOS' | StatusSolicitacaoFerias | SituacaoAps

/** Uma pílula de filtro: cor/rótulo + quem conta como "dessa pílula". */
interface DefinicaoFiltro {
  valor: StatusSolicitacaoFerias | SituacaoAps
  label: string
  className: string
  match: (s: SolicitacaoFerias) => boolean
}

const SUB_ESTADOS_APS: SituacaoAps[] = ['AGENDADO', 'DIVERGENTE', 'AGUARDANDO_LANCAMENTO']

/**
 * Pílulas de filtro, na ordem do fluxo de aprovação — mesmas cores dos
 * Badges dos cards (STATUS_CONFIG/SITUACAO_APS_CONFIG), pra reconhecer de
 * cara. "Agendado"/"Divergência com o APS"/"Aguardando lançamento no APS"
 * entram logo depois de "Aprovado": são sub-estados dele (ver situacaoAps),
 * não status de verdade — por isso aqui exigem status === 'APROVADA' além do
 * match de situacaoAps. Só aparece a pílula que tiver pelo menos 1 item (ver
 * uso em `pilulasVisiveis`) — nada de filtro que sempre dá lista vazia.
 */
function definicaoPorStatus(status: StatusSolicitacaoFerias): DefinicaoFiltro {
  return {
    valor: status,
    label: STATUS_CONFIG[status].label,
    className: STATUS_CONFIG[status].className,
    match: (s) => s.status === status,
  }
}

function definicaoPorSituacaoAps(situacao: SituacaoAps): DefinicaoFiltro {
  return {
    valor: situacao,
    label: SITUACAO_APS_CONFIG[situacao].label,
    className: SITUACAO_APS_CONFIG[situacao].className,
    match: (s) => s.status === 'APROVADA' && s.situacaoAps === situacao,
  }
}

const DEFINICOES_FILTRO: DefinicaoFiltro[] = [
  definicaoPorStatus('PENDENTE'),
  definicaoPorStatus('AGUARDANDO_RH'),
  definicaoPorStatus('AGUARDANDO_ASSISTENTE'),
  definicaoPorStatus('AJUSTE_SUGERIDO'),
  definicaoPorStatus('APROVADA'),
  ...SUB_ESTADOS_APS.map(definicaoPorSituacaoAps),
  definicaoPorStatus('REJEITADA'),
  definicaoPorStatus('CANCELADA'),
]

/** Pílula neutra do "Todos" — distinta das cores de STATUS_CONFIG. */
const FILTRO_TODOS_CLASSNAME =
  'bg-slate-200 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'

/** Papéis com permissão para registrar férias/folga manualmente (espelha a API). */
const PAPEIS_QUE_PODEM_REGISTRAR_MANUAL = new Set(['ADMIN', 'RH', 'COORDENADOR DP'])
/** Papéis que veem o painel de visão geral (DP só visualiza; COORD. DP e RH agem). */
const PAPEIS_DP_RH = new Set(['ADMIN', 'RH', 'DP', 'COORDENADOR DP', 'ASSISTENTE'])
/** Papéis que podem gerir as exceções de férias (fracionar/vender) — espelha a API. */
const PAPEIS_EXCECOES = new Set(['ADMIN', 'DP', 'COORDENADOR DP'])
/**
 * Setor Recursos Humanos — quem for desse setor vê o painel de visão geral e
 * todas as solicitações (inclusive canceladas), seja qual for o papel.
 * Espelha `exigirVisaoGeralFerias` em apps/api/src/routes/ferias.routes.ts.
 */
const SETOR_RECURSOS_HUMANOS = 'Recursos Humanos'
/**
 * Setor Departamento Pessoal — colaborador (papel base) desse setor também
 * vê tudo, só leitura (nunca aprova/recusa — ver podeAprovarGestor/
 * podeAprovarRh/etc. em FeriasRequestCard.tsx, que exigem papel elevado).
 */
const SETOR_DEPARTAMENTO_PESSOAL = 'Departamento Pessoal'
/**
 * Status "resolvidos" — nada mais pendente de ação. Uma vez que o período já
 * começou (ou já terminou), o card só ocupa espaço na Visão geral; some daqui
 * pra frente. Status em fluxo (pendente, aguardando RH/Assistente, ajuste
 * sugerido) ficam visíveis mesmo com a data passada — ainda precisam de uma
 * decisão.
 */
const STATUS_RESOLVIDOS = new Set<StatusSolicitacaoFerias>([
  'APROVADA',
  'REJEITADA',
  'CANCELADA',
])

// Estilo dos botões de modo de visualização (mesma referência da tela de Usuários).
const viewButtonClassName =
  'text-muted-foreground hover:bg-muted hover:text-foreground'
const activeViewButtonClassName = 'bg-muted text-foreground hover:bg-muted'

interface FeriasOverviewProps {
  solicitacoes: SolicitacaoFerias[]
  /** Sempre há alguma solicitação de férias — durante o carregamento mostra
   * skeleton, nunca "Nenhuma solicitação encontrada" (ver FeriasRequestListSkeleton). */
  isLoading?: boolean
  onAprovar?: (id: string) => void
  onConfirmar?: (id: string) => void
  onSugerirAjuste?: (id: string, dataInicioSugerida: string, motivo: string) => void
  onAceitarAjuste?: (id: string) => Promise<unknown> | void
  onRejeitar?: (id: string, motivo: string) => void
  onCancelar?: (id: string, motivo?: string | null) => void
  /** Exclusão definitiva — só exposta pro ADMIN (ver FeriasRequestCard.tsx). */
  onExcluir?: (id: string) => Promise<unknown> | void
  /** Corrige a data de uma já APROVADA (ex.: divergência com o APS). */
  onCorrigirDatas?: (id: string, dataInicio: string, dataFim: string) => Promise<unknown> | void
  onRegistrarManual?: (input: RegistrarFeriasManualInput) => Promise<void>
}

/**
 * Seção "Requisições" da Visão geral de Férias: título, filtro por status,
 * ações por papel (gestor aprova; DP confirma/cancela), registro manual,
 * calendário da equipe (gestor) e a visão geral DP/RH (quem entra / precisa tirar).
 */
export function FeriasOverview({
  solicitacoes,
  isLoading = false,
  onAprovar,
  onConfirmar,
  onSugerirAjuste,
  onAceitarAjuste,
  onRejeitar,
  onCancelar,
  onExcluir,
  onCorrigirDatas,
  onRegistrarManual,
}: FeriasOverviewProps) {
  const [filtro, setFiltro] = useState<FiltroStatus>('TODOS')
  const [modo, setModo] = usePreferenciaVisaoFerias()
  const [tiposFiltrados, setTiposFiltrados] = usePreferenciaFiltroTipoFerias()
  const usuarioLogado = useAuthUser()
  const { usuarios } = useUsuarios()

  const papel = usuarioLogado?.papelCodigo
  const setor = usuarioLogado?.setor
  const ehGestor = papel === 'GESTOR'
  const ehSetorRh = setor === SETOR_RECURSOS_HUMANOS
  const ehColaboradorSetorDp = papel === 'COLABORADOR' && setor === SETOR_DEPARTAMENTO_PESSOAL
  // Vê o painel completo (cards do ciclo + mapa): papéis de gestão de
  // férias, + qualquer um do setor Recursos Humanos, + colaborador comum do
  // setor Departamento Pessoal (só leitura).
  const ehDpRh = Boolean((papel && PAPEIS_DP_RH.has(papel)) || ehSetorRh || ehColaboradorSetorDp)
  const podeRegistrarManual = Boolean(papel && PAPEIS_QUE_PODEM_REGISTRAR_MANUAL.has(papel))
  const podeGerirExcecoes = Boolean((papel && PAPEIS_EXCECOES.has(papel)) || ehSetorRh)
  const ehAdmin = papel === 'ADMIN'

  // Tudo que entra na Visão Geral antes do filtro de status — é essa base
  // que decide quais pílulas de status aparecem (só quem tem ao menos 1 item).
  const porTipo = useMemo(() => {
    const hoje = startOfDay(new Date())
    // Quem vê tudo (inclusive canceladas e resolvidas no passado): Coord. DP,
    // + Tesoureiro Assistente (aprova/recusa QUALQUER etapa — ver
    // PAPEIS_APROVAM_QUALQUER_ETAPA, lib/feriasFluxo.ts — precisa enxergar
    // tudo, não só o que já chegou na 3ª etapa), + setor Recursos Humanos, +
    // colaborador do setor Departamento Pessoal — demais papéis mantêm a
    // visão operacional (sem canceladas/resolvidas antigas).
    const veTudo = papel === 'COORDENADOR DP' || papel === 'ASSISTENTE' || ehSetorRh || ehColaboradorSetorDp
    const visiveis = veTudo
      ? solicitacoes
      : solicitacoes.filter((s) => s.status !== 'CANCELADA')
    // Resolvidas (aprovada/rejeitada/cancelada) com período já iniciado ou
    // encerrado não precisam mais aparecer — só o que ainda está por vir.
    const semResolvidasNoPassado = visiveis.filter(
      (s) => !STATUS_RESOLVIDOS.has(s.status) || isAfter(parseISO(s.inicio), hoje),
    )
    return semResolvidasNoPassado.filter((s) => tiposFiltrados.includes(s.tipo))
  }, [solicitacoes, papel, ehSetorRh, ehColaboradorSetorDp, tiposFiltrados])

  // Só mostra a pílula de um status/situação se tiver pelo menos 1 item —
  // evita filtro que sempre dá lista vazia (ex.: "Agendado" sem nenhuma
  // férias comparada com o APS ainda).
  const pilulasVisiveis = useMemo(
    () => DEFINICOES_FILTRO.filter((def) => porTipo.some(def.match)),
    [porTipo],
  )

  const filtradas = useMemo(() => {
    if (filtro === 'TODOS') return porTipo
    const definicao = DEFINICOES_FILTRO.find((def) => def.valor === filtro)
    return definicao ? porTipo.filter(definicao.match) : porTipo
  }, [porTipo, filtro])

  // Quem é do setor Recursos Humanos já entra com o filtro em "Aprovado" (pra
  // conferir o que já foi lançado no APS) ou, na falta desse, "Aguardando RH"
  // (sua fila de ação) — só quando esse status tiver algum item; senão fica
  // em "Todos". Aplica uma única vez (ref), assim que os dados chegam — não
  // atropela uma escolha manual depois.
  const defaultAplicadoRef = useRef(false)
  useEffect(() => {
    if (defaultAplicadoRef.current || !ehSetorRh || solicitacoes.length === 0) return
    defaultAplicadoRef.current = true
    if (porTipo.some((s) => s.status === 'APROVADA')) setFiltro('APROVADA')
    else if (porTipo.some((s) => s.status === 'AGUARDANDO_RH')) setFiltro('AGUARDANDO_RH')
  }, [ehSetorRh, solicitacoes, porTipo])

  /** Seleção única — marcar um tipo desmarca o outro. */
  function handleTipoToggle(tipo: TipoFiltroFerias) {
    setTiposFiltrados([tipo])
  }

  return (
    <div className="flex flex-col gap-6">
      {ehDpRh && <VisaoGeralCiclo />}

      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold tracking-tight">Solicitações de férias</h2>
            <div className="flex items-center gap-2">
              {ehGestor && <EquipeCalendarDialog />}
              {ehDpRh && <ImprimirMapaFeriasButton />}
              {podeGerirExcecoes && <ExcecoesFeriasDialog />}
              {ehAdmin && <FluxoAprovacaoDialog />}
              {podeRegistrarManual && onRegistrarManual && (
                <RegistrarFeriasManualDialog usuarios={usuarios} onRegistrar={onRegistrarManual} />
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Filtro por status — pílulas com as mesmas cores do Badge de
                status do card (STATUS_CONFIG), pra reconhecer de cara qual
                status cada uma representa. A selecionada fica em opacidade
                total; as demais ficam esmaecidas até passar o mouse/tocar. */}
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filtrar por status">
              <button
                type="button"
                role="tab"
                aria-selected={filtro === 'TODOS'}
                onClick={() => setFiltro('TODOS')}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-semibold transition-opacity',
                  FILTRO_TODOS_CLASSNAME,
                  filtro === 'TODOS' ? 'opacity-100' : 'opacity-55 hover:opacity-100',
                )}
              >
                Todos
              </button>
              {pilulasVisiveis.map((def) => (
                <button
                  key={def.valor}
                  type="button"
                  role="tab"
                  aria-selected={filtro === def.valor}
                  onClick={() => setFiltro(def.valor)}
                  className={cn(
                    'rounded-full px-3 py-1 text-xs font-semibold transition-opacity',
                    def.className,
                    filtro === def.valor ? 'opacity-100' : 'opacity-55 hover:opacity-100',
                  )}
                >
                  {def.label}
                </button>
              ))}
            </div>

            {/* Alternador de modo de visualização (persistido) — mesmo estilo
                da tela de Usuários (ghost com ícone + texto; ativo = bg-muted). */}
            <div className="flex flex-wrap items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                className={
                  tiposFiltrados.includes('FERIAS') ? activeViewButtonClassName : viewButtonClassName
                }
                aria-pressed={tiposFiltrados.includes('FERIAS')}
                onClick={() => handleTipoToggle('FERIAS')}
              >
                Férias
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className={
                  tiposFiltrados.includes('FOLGA') ? activeViewButtonClassName : viewButtonClassName
                }
                aria-pressed={tiposFiltrados.includes('FOLGA')}
                onClick={() => handleTipoToggle('FOLGA')}
              >
                Folga
              </Button>

              <div className="mx-1 h-5 w-px bg-border" />

              <Button
                variant="ghost"
                size="sm"
                className={modo === 'cards' ? activeViewButtonClassName : viewButtonClassName}
                aria-pressed={modo === 'cards'}
                onClick={() => setModo('cards')}
              >
                <LayoutGrid className="h-4 w-4" />
                Cards
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className={modo === 'timeline' ? activeViewButtonClassName : viewButtonClassName}
                aria-pressed={modo === 'timeline'}
                onClick={() => setModo('timeline')}
              >
                <CalendarRange className="h-4 w-4" />
                Linha do tempo
              </Button>
            </div>
          </div>
        </div>

        {isLoading ? (
          <FeriasRequestListSkeleton />
        ) : modo === 'timeline' ? (
          <FeriasTimeline solicitacoes={filtradas} />
        ) : (
          <FeriasRequestList
            solicitacoes={filtradas}
            papel={papel}
            usuarioLogadoId={usuarioLogado?.id}
            onAprovar={onAprovar}
            onConfirmar={onConfirmar}
            onSugerirAjuste={onSugerirAjuste}
            onAceitarAjuste={onAceitarAjuste}
            onRejeitar={onRejeitar}
            onCancelar={onCancelar}
            onExcluir={onExcluir}
            onCorrigirDatas={onCorrigirDatas}
          />
        )}
      </div>
    </div>
  )
}
