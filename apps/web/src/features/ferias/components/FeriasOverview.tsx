import { useMemo, useState } from 'react'
import { isAfter, parseISO, startOfDay } from 'date-fns'
import { CalendarRange, LayoutGrid } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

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
import { FeriasRequestList } from './FeriasRequestList'
import { FeriasTimeline } from './FeriasTimeline'
import { ImprimirMapaFeriasButton } from './ImprimirMapaFeriasButton'
import { RegistrarFeriasManualDialog } from './RegistrarFeriasManualDialog'
import { VisaoGeralCiclo } from './VisaoGeralCiclo'

type FiltroStatus = 'TODOS' | 'PENDENTE' | 'AGUARDANDO_RH' | 'AGUARDANDO_ASSISTENTE'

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
  onAprovar?: (id: string) => void
  onConfirmar?: (id: string) => void
  onSugerirAjuste?: (id: string, dataInicioSugerida: string, motivo: string) => void
  onAceitarAjuste?: (id: string) => Promise<unknown> | void
  onRejeitar?: (id: string, motivo: string) => void
  onCancelar?: (id: string, motivo?: string | null) => void
  /** Exclusão definitiva — só exposta pro ADMIN (ver FeriasRequestCard.tsx). */
  onExcluir?: (id: string) => Promise<unknown> | void
  onRegistrarManual?: (input: RegistrarFeriasManualInput) => Promise<void>
}

/**
 * Seção "Requisições" da Visão geral de Férias: título, filtro por status,
 * ações por papel (gestor aprova; DP confirma/cancela), registro manual,
 * calendário da equipe (gestor) e a visão geral DP/RH (quem entra / precisa tirar).
 */
export function FeriasOverview({
  solicitacoes,
  onAprovar,
  onConfirmar,
  onSugerirAjuste,
  onAceitarAjuste,
  onRejeitar,
  onCancelar,
  onExcluir,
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

  const filtradas = useMemo(() => {
    const hoje = startOfDay(new Date())
    // Quem vê tudo (inclusive canceladas): Coord. DP, + setor Recursos
    // Humanos, + colaborador do setor Departamento Pessoal — demais papéis
    // mantêm a visão operacional (sem canceladas).
    const veTudo = papel === 'COORDENADOR DP' || ehSetorRh || ehColaboradorSetorDp
    const visiveis = veTudo
      ? solicitacoes
      : solicitacoes.filter((s) => s.status !== 'CANCELADA')
    // Resolvidas (aprovada/rejeitada/cancelada) com período já iniciado ou
    // encerrado não precisam mais aparecer — só o que ainda está por vir.
    const semResolvidasNoPassado = visiveis.filter(
      (s) => !STATUS_RESOLVIDOS.has(s.status) || isAfter(parseISO(s.inicio), hoje),
    )
    const porTipo = semResolvidasNoPassado.filter((s) => tiposFiltrados.includes(s.tipo))
    return filtro === 'TODOS' ? porTipo : porTipo.filter((s) => s.status === filtro)
  }, [solicitacoes, filtro, papel, ehSetorRh, ehColaboradorSetorDp, tiposFiltrados])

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
            <Tabs value={filtro} onValueChange={(value) => setFiltro(value as FiltroStatus)}>
              <TabsList className="h-auto flex-wrap">
                <TabsTrigger value="TODOS" className="px-4">
                  Todos
                </TabsTrigger>
                <TabsTrigger value="PENDENTE" className="px-4">
                  Aprovação gestor
                </TabsTrigger>
                <TabsTrigger value="AGUARDANDO_RH" className="px-4">
                  Aprovação RH
                </TabsTrigger>
                <TabsTrigger value="AGUARDANDO_ASSISTENTE" className="px-4">
                  Tesoureiro Assistente
                </TabsTrigger>
              </TabsList>
            </Tabs>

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

        {modo === 'timeline' ? (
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
          />
        )}
      </div>
    </div>
  )
}
