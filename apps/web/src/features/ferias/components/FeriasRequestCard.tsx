import { useState } from 'react'
import { addDays, format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { CalendarDays, Check, Clock, Coffee, Minus, Palmtree, TriangleAlert } from 'lucide-react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from '@/components/ui/card'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

import type {
  SolicitacaoFerias,
  StatusSolicitacaoFerias,
} from '@/features/ferias/types'
import { SugerirAjusteDialog } from './sugerirajuste'

interface FeriasRequestCardProps {
  solicitacao: SolicitacaoFerias
  /** Papel do usuário logado — decide quais ações aparecem. */
  papel?: string
  /** ID do usuário logado — ninguém decide sobre a própria solicitação. */
  usuarioLogadoId?: string
  onAprovar?: (id: string) => void
  onConfirmar?: (id: string) => void
  onSugerirAjuste?: (id: string, dataInicioSugerida: string, motivo: string) => void
  onAceitarAjuste?: (id: string) => Promise<unknown> | void
  onRejeitar?: (id: string, motivo: string) => void
  onCancelar?: (id: string, motivo?: string | null) => void
  /** Exclusão definitiva — só exposta pro ADMIN, independente de status (ver excluirSolicitacao na API). */
  onExcluir?: (id: string) => Promise<unknown> | void
  /** Corrige a data de uma já APROVADA (ex.: divergência com o APS). */
  onCorrigirDatas?: (id: string, dataInicio: string, dataFim: string) => Promise<unknown> | void
}

/**
 * Espelha PAPEIS_APROVAM_QUALQUER_ETAPA (apps/api/src/lib/feriasFluxo.ts) —
 * hardcoded aqui também, até existir tela de configuração pra isso. Decide
 * a 1ª etapa (PENDENTE) e a 3ª (Tesoureiro Assistente) de QUALQUER
 * solicitação, mesmo sem ser responsável/dono da etapa — EXCETO a etapa do
 * RH (AGUARDANDO_RH): aprovar a 1ª etapa por aqui só avança o pedido, ainda
 * precisa passar pelo RH de verdade depois.
 */
const PAPEIS_APROVAM_QUALQUER_ETAPA = new Set(['ASSISTENTE'])

/**
 * Rótulo e cores de cada status exibido no topo do card — reaproveitado em
 * FeriasOverview.tsx pro filtro de status em formato de pílula, pra não
 * divergir das cores do próprio card.
 */
export const STATUS_CONFIG: Record<
  StatusSolicitacaoFerias,
  { label: string; className: string }
> = {
  PENDENTE: {
    label: 'Aguardando gestor',
    className:
      'bg-amber-100 text-amber-700 hover:bg-amber-100 dark:bg-amber-900/30 dark:text-amber-400',
  },
  AGUARDANDO_RH: {
    label: 'Aguard. RH',
    className:
      'bg-blue-100 text-blue-700 hover:bg-blue-100 dark:bg-blue-900/30 dark:text-blue-400',
  },
  AGUARDANDO_ASSISTENTE: {
    label: 'Aguardando Tesoureiro Assistente',
    className: 'bg-muted text-muted-foreground',
  },
  AJUSTE_SUGERIDO: {
    label: 'Ajuste sugerido',
    className:
      'bg-orange-100 text-orange-700 hover:bg-orange-100 dark:bg-orange-900/30 dark:text-orange-400',
  },
  APROVADA: {
    label: 'Aprovado',
    className:
      'bg-green-100 text-green-700 hover:bg-green-100 dark:bg-green-900/30 dark:text-green-400',
  },
  REJEITADA: {
    label: 'Rejeitado',
    className:
      'bg-red-100 text-red-700 hover:bg-red-100 dark:bg-red-900/30 dark:text-red-400',
  },
  CANCELADA: {
    label: 'Cancelado',
    className:
      'bg-muted text-muted-foreground hover:bg-muted',
  },
}

/**
 * Situação de uma férias APROVADA frente ao APS (ver SituacaoApsFerias na
 * API) — substitui o rótulo/cor padrão de STATUS_CONFIG.APROVADA quando
 * presente; os demais status (ainda em fluxo, recusado, cancelado) nunca
 * passam por aqui. `aviso`, quando presente, vira um ícone com tooltip ao
 * lado do Badge.
 */
export const SITUACAO_APS_CONFIG: Record<
  NonNullable<SolicitacaoFerias['situacaoAps']>,
  { label: string; className: string; aviso?: string }
> = {
  AGENDADO: {
    label: 'Agendado',
    className:
      'bg-blue-100 text-blue-700 hover:bg-blue-100 dark:bg-blue-900/30 dark:text-blue-400',
  },
  DIVERGENTE: {
    label: 'Divergência com o APS',
    className:
      'bg-amber-100 text-amber-700 hover:bg-amber-100 dark:bg-amber-900/30 dark:text-amber-400',
    aviso:
      'O APS tem uma data de férias diferente para essa pessoa — confira se a data foi digitada errada em algum dos dois lados.',
  },
  AGUARDANDO_LANCAMENTO: {
    label: 'Aguardando lançamento no APS',
    className: 'bg-muted text-muted-foreground',
  },
}

/** Rótulo/cor do Badge de status no topo do card. */
function configExibicao(
  status: StatusSolicitacaoFerias,
  situacaoAps: SolicitacaoFerias['situacaoAps'],
): { label: string; className: string; aviso?: string } {
  if (status === 'APROVADA' && situacaoAps) return SITUACAO_APS_CONFIG[situacaoAps]
  return STATUS_CONFIG[status]
}

/** Só o primeiro nome — o card não tem espaço pra nome completo em cada etapa. */
function primeiroNome(nome?: string): string | undefined {
  return nome?.trim().split(/\s+/)[0]
}

// Cada papel decide sua etapa; Coord. DP só age como chefia de suas subordinadas DP.
// ADMIN mantém intervenção pela API, sem botões de aprovação na interface.
/** Estado de uma etapa de aprovação. */
type EstadoEtapa = 'feito' | 'pendente' | 'dispensado'

/**
 * Uma etapa do progresso de aprovação.
 *   - feito: aprovado por alguém (check verde + nome/data).
 *   - pendente: ainda aguardando (relógio).
 *   - dispensado: etapa pulada (ex.: setor sem gestor → foi direto ao RH).
 */
function EtapaProgresso({
  rotulo,
  nome,
  em,
  estado,
  textoDispensado = 'dispensada',
  textoPendente = 'pendente',
}: {
  rotulo: string
  nome?: string
  em?: string
  estado: EstadoEtapa
  textoDispensado?: string
  textoPendente?: string
}) {
  const feito = estado === 'feito'
  const dispensado = estado === 'dispensado'
  const Icone = feito ? Check : dispensado ? Minus : Clock
  return (
    <div className="flex items-center gap-1.5 text-xs">
      <span
        className={`flex h-4 w-4 items-center justify-center rounded-full ${
          feito
            ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400'
            : 'bg-muted text-muted-foreground'
        }`}
      >
        <Icone className="h-2.5 w-2.5" />
      </span>
      <span className="text-muted-foreground">
        {rotulo}:{' '}
        <span className={feito ? 'font-medium text-foreground' : 'italic'}>
          {feito
            ? `${primeiroNome(nome) ?? '—'}${em ? ` · ${em}` : ''}`
            : dispensado
              ? textoDispensado
              : textoPendente}
        </span>
      </span>
    </div>
  )
}

/**
 * Card de solicitação de férias com progresso de aprovação (gestor → RH → Tesoureiro Assistente) e as
 * ações do usuário logado conforme o papel e o status.
 */
export function FeriasRequestCard({
  solicitacao,
  papel,
  usuarioLogadoId,
  onAprovar,
  onConfirmar,
  onSugerirAjuste,
  onAceitarAjuste,
  onRejeitar,
  onCancelar,
  onExcluir,
  onCorrigirDatas,
}: FeriasRequestCardProps) {
  const {
    id,
    tipo,
    userId,
    funcionarioNome,
    cicloFerias,
    avatarUrl,
    iniciais,
    dias,
    diasVendidos,
    inicio,
    periodo,
    dataSolicitacao,
    diasRestantes,
    diasTotais,
    status,
    aprovadoGestorNome,
    aprovadoGestorEm,
    aprovadoRhNome,
    aprovadoRhEm,
    aprovadoDpNome,
    decididoEm,
    motivoRejeicao,
    canceladoNome,
    motivoCancelamento,
    periodoSugerido,
    motivoAjuste,
    observacoes,
    situacaoAps,
  } = solicitacao

  // Período de férias como range para o calendário (somente visualização).
  const inicioFerias = parseISO(inicio)
  const fimFerias = addDays(inicioFerias, Math.max(dias - 1, 0))
  const fimFeriasISO = format(fimFerias, 'yyyy-MM-dd')

  const [rejeicaoAberta, setRejeicaoAberta] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [cancelamentoAberto, setCancelamentoAberto] = useState(false)
  const [motivoCancel, setMotivoCancel] = useState('')
  const [aceitandoAjuste, setAceitandoAjuste] = useState(false)
  const [exclusaoAberta, setExclusaoAberta] = useState(false)
  const [excluindo, setExcluindo] = useState(false)
  const [correcaoAberta, setCorrecaoAberta] = useState(false)
  const [novoInicio, setNovoInicio] = useState(inicio)
  const [novoFim, setNovoFim] = useState(fimFeriasISO)
  const [corrigindo, setCorrigindo] = useState(false)

  function confirmarRejeicao() {
    onRejeitar?.(id, motivo.trim())
    setMotivo('')
    setRejeicaoAberta(false)
  }
  function confirmarCancelamento() {
    onCancelar?.(id, motivoCancel.trim() || null)
    setMotivoCancel('')
    setCancelamentoAberto(false)
  }
  async function aceitarAjuste() {
    setAceitandoAjuste(true)
    try {
      await onAceitarAjuste?.(id)
    } finally {
      setAceitandoAjuste(false)
    }
  }
  async function confirmarExclusao() {
    setExcluindo(true)
    try {
      await onExcluir?.(id)
      setExclusaoAberta(false)
    } finally {
      setExcluindo(false)
    }
  }
  async function confirmarCorrecao() {
    setCorrigindo(true)
    try {
      await onCorrigirDatas?.(id, novoInicio, novoFim)
      setCorrecaoAberta(false)
    } finally {
      setCorrigindo(false)
    }
  }

  // Ninguém decide sobre a própria solicitação (a de si mesmo é gerida na aba
  // Pessoal — cancelar). Some com as ações no card da Visão geral. Exceção:
  // aceitar o ajuste do RH é sempre uma ação do próprio dono.
  const ehProprio = usuarioLogadoId !== undefined && userId === usuarioLogadoId
  const aprovaQualquerEtapa = papel !== undefined && PAPEIS_APROVAM_QUALQUER_ETAPA.has(papel)

  const podeAprovarGestor =
    !ehProprio && status === 'PENDENTE' &&
    (
      aprovaQualquerEtapa ||
      ((papel === 'GESTOR' || papel === 'COORDENADOR') &&
        usuarioLogadoId !== undefined &&
        solicitacao.responsaveisPrimeiraEtapaIds.includes(usuarioLogadoId) &&
        !solicitacao.aprovadoresEtapa1Ids.includes(usuarioLogadoId))
    )
  const podeAprovarRh =
    !ehProprio && status === 'AGUARDANDO_RH' && papel === 'RH'
  const podeConfirmarAssistente =
    !ehProprio && status === 'AGUARDANDO_ASSISTENTE' && papel === 'ASSISTENTE'
  const podeSugerirAjuste = podeAprovarRh
  const podeAceitarAjuste = ehProprio && status === 'AJUSTE_SUGERIDO'
  const podeCancelarGestao =
    !ehProprio &&
    status === 'APROVADA' &&
    (papel === 'RH' || papel === 'ASSISTENTE')
  // ADMIN pode excluir qualquer solicitação, de qualquer status (inclusive a
  // própria) — espelha o bypass de excluirSolicitacao na API (não exige
  // CANCELADO nem dono). Útil pra limpar um lançamento errado direto da
  // Visão geral, sem precisar cancelar primeiro.
  const podeExcluirAdmin = papel === 'ADMIN'
  // Corrigir aqui a data divergente do APS — mesmos papéis que já decidem
  // férias (o gestor/coordenador específico do setor RH, se não tiver
  // nenhum desses papéis, é autorizado só no backend — ver
  // exigirCorrigirDatasFerias em ferias.routes.ts).
  const podeCorrigirDatas =
    situacaoAps === 'DIVERGENTE' &&
    (papel === 'RH' || papel === 'ASSISTENTE' || papel === 'ADMIN' || papel === 'DP' || papel === 'COORDENADOR DP')
  const temAcao =
    podeAprovarGestor ||
    podeAprovarRh ||
    podeConfirmarAssistente ||
    podeCancelarGestao ||
    podeAceitarAjuste ||
    podeExcluirAdmin ||
    podeCorrigirDatas

  // Aprovado só quando há um gestor que aprovou. Se passou de PENDENTE sem
  // gestor (fallback/setor sem gestor), a etapa foi dispensada — nesse caso a
  // linha do Gestor nem aparece (ver JSX abaixo), em vez de mostrar um
  // placeholder "dispensada".
  const estadoGestor: EstadoEtapa = aprovadoGestorEm
    ? 'feito'
    : status === 'AGUARDANDO_RH' || status === 'AGUARDANDO_ASSISTENTE' || status === 'APROVADA'
      ? 'dispensado'
      : 'pendente'

  const estadoRh: EstadoEtapa = aprovadoRhEm
    ? 'feito'
    : solicitacao.etapaRhDispensada || solicitacao.origem === 'REGISTRO_MANUAL' || status === 'APROVADA'
      ? 'dispensado'
      : 'pendente'
  const decisaoHistorica = solicitacao.origem === 'REGISTRO_MANUAL' ||
    (status === 'APROVADA' && !aprovadoRhEm && !solicitacao.etapaRhDispensada)

  // RH aprova direto pra APROVADO na imensa maioria dos casos (3ª etapa
  // deixou de ser padrão) — só passa de verdade pelo Tesoureiro Assistente
  // no caso raro do solicitante ser o(a) coordenador(a) do setor RH (ver
  // etapaAssistenteDispensada, lib/ferias.ts). Como isso só se sabe depois
  // que o RH decide, a linha NEM APARECE enquanto ainda não chegou lá (senão
  // mostraria "pendente" numa etapa que o pedido nem vai passar) — só quando
  // já está esperando o Assistente de verdade, ou quando ele decidiu mesmo.
  const mostrarEtapaAssistente =
    status === 'AGUARDANDO_ASSISTENTE' ||
    (status === 'APROVADA' && !solicitacao.etapaAssistenteDispensada)

  const statusExibido = configExibicao(status, situacaoAps)

  return (
    <Card className="shadow-none">
      <CardHeader className="flex flex-row items-start justify-between pb-3">
        <div className="flex flex-col items-start gap-1.5">
          <div className="flex items-center gap-1.5">
            <Badge variant="secondary" className={statusExibido.className}>
              {statusExibido.label}
            </Badge>
            {statusExibido.aviso && (
              <Tooltip>
                <TooltipTrigger>
                  <TriangleAlert className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                </TooltipTrigger>
                <TooltipContent className="w-56 whitespace-normal text-center normal-case" side="bottom">
                  {statusExibido.aviso}
                </TooltipContent>
              </Tooltip>
            )}
            <Badge variant="outline" className="gap-1 font-normal text-gray-600 dark:text-gray-400">
              {tipo === 'FOLGA' ? (
                <Coffee className="h-3 w-3" />
              ) : (
                <Palmtree className="h-3 w-3" />
              )}
              {tipo === 'FOLGA' ? 'Folga' : 'Férias'}
            </Badge>
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="group -ml-1 flex items-center gap-1 rounded-md px-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label={`Ver período d${tipo === 'FOLGA' ? 'a folga' : 'as férias'} no calendário`}
              >
                <CalendarDays className="h-3 w-3" />
                <span className="group-hover:underline">
                  {dias} dias • {periodo}
                  {diasVendidos > 0 ? ` • +${diasVendidos} vendidos` : ''}
                </span>
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-auto p-0">
              <Calendar
                mode="range"
                selected={{ from: inicioFerias, to: fimFerias }}
                onSelect={() => {}}
                defaultMonth={inicioFerias}
                locale={ptBR}
                className="rounded-lg [&_[role=gridcell]]:cursor-default"
              />
            </PopoverContent>
          </Popover>
        </div>
        <div className="shrink-0 text-right">
          <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">
            Solicitado em
          </span>
          <span className="text-xs font-medium">{dataSolicitacao}</span>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar className="h-10 w-10 rounded-md">
              <AvatarImage src={avatarUrl} alt={funcionarioNome} className="rounded-md object-cover" />
              <AvatarFallback className="rounded-md bg-muted text-xs font-semibold">
                {iniciais}
              </AvatarFallback>
            </Avatar>
            <div className="grid min-w-0 gap-0.5">
              <span className="truncate text-sm font-medium leading-none">{funcionarioNome}</span>
              <span className="truncate text-xs text-muted-foreground">Ciclo {cicloFerias}</span>
            </div>
          </div>
          <div className="shrink-0 text-right">
            <span className="block text-xs text-muted-foreground">Dias restantes</span>
            <span className="text-sm font-semibold">
              {diasRestantes}/{diasTotais}
            </span>
          </div>
        </div>

        {/* Progresso de aprovação (gestor → RH, já final — Tesoureiro
            Assistente só decide de verdade no caso raro do solicitante ser
            o(a) coordenador(a) do setor RH, ver etapaAssistenteDispensada).
            Sem gestor no setor, a etapa foi dispensada — a linha nem aparece. */}
        {status !== 'CANCELADA' && (
          <div className="flex flex-col gap-1">
            {estadoGestor !== 'dispensado' && (
              <EtapaProgresso
                rotulo="Gestor"
                nome={aprovadoGestorNome}
                em={aprovadoGestorEm}
                estado={estadoGestor}
                textoPendente={
                  solicitacao.aprovadoresEtapa1Nomes.length > 0
                    ? `aguardando mais aprovação (já aprovado por ${solicitacao.aprovadoresEtapa1Nomes.map((n) => primeiroNome(n)).join(', ')})`
                    : 'pendente'
                }
              />
            )}
            <EtapaProgresso
              rotulo="Recursos Humanos"
              nome={aprovadoRhNome}
              em={aprovadoRhEm}
              estado={estadoRh}
              textoDispensado={solicitacao.etapaRhDispensada ? 'solicitante é do RH' : solicitacao.origem === 'REGISTRO_MANUAL' ? 'registro histórico' : 'fluxo anterior'}
            />
            {mostrarEtapaAssistente && (
              <EtapaProgresso
                rotulo={decisaoHistorica ? 'Decisão registrada' : 'Tesoureiro Assistente'}
                nome={aprovadoDpNome}
                em={decididoEm}
                estado={status === 'APROVADA' ? 'feito' : 'pendente'}
              />
            )}
          </div>
        )}

        {observacoes && (
          <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Observação:</span> {observacoes}
          </p>
        )}

        {status === 'AJUSTE_SUGERIDO' && (
          <p className="rounded-lg bg-orange-50 px-3 py-2 text-xs text-orange-700 dark:bg-orange-950/30 dark:text-orange-400">
            <span className="font-medium">Recursos Humanos sugeriu ajuste:</span> de {periodo} para{' '}
            {periodoSugerido}.{motivoAjuste ? ` Motivo: ${motivoAjuste}.` : ''}
          </p>
        )}

        {status === 'REJEITADA' && motivoRejeicao && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-400">
            <span className="font-medium">Motivo da recusa:</span> {motivoRejeicao}
            {aprovadoDpNome ? ` · Recusado por ${aprovadoDpNome}${decididoEm ? ` em ${decididoEm}` : ''}.` : ''}
          </p>
        )}
        {status === 'CANCELADA' && (
          <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
            Cancelado{canceladoNome ? ` por ${canceladoNome}` : ''}
            {motivoCancelamento ? ` — ${motivoCancelamento}` : ''}.
          </p>
        )}
      </CardContent>

      {temAcao && (
        <CardFooter className="justify-end gap-2 pt-0">
          {/* Rejeitar (gestor em PENDENTE, ou RH ou Assistente na sua etapa) */}
          {(podeAprovarGestor || podeAprovarRh || podeConfirmarAssistente) && (
            <Dialog open={rejeicaoAberta} onOpenChange={setRejeicaoAberta}>
              <DialogTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-red-300 text-red-600 transition-colors hover:bg-red-50 hover:text-red-700 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  Rejeitar
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Rejeitar solicitação</DialogTitle>
                  <DialogDescription>
                    Justifique a rejeição das férias de {funcionarioNome}. A justificativa
                    será registrada na solicitação.
                  </DialogDescription>
                </DialogHeader>
                <Textarea
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  placeholder="Descreva o motivo da rejeição…"
                  className="min-h-28"
                  autoFocus
                />
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="ghost" size="sm">
                      Cancelar
                    </Button>
                  </DialogClose>
                  <Button
                    size="sm"
                    onClick={confirmarRejeicao}
                    disabled={motivo.trim().length === 0}
                    className="border border-red-300 bg-red-600 text-white transition-colors hover:bg-red-700 dark:border-red-900/60 dark:bg-red-600 dark:text-white dark:hover:bg-red-500"
                  >
                    Confirmar rejeição
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}

          {(podeAprovarGestor || podeAprovarRh) && (
            <Button
              size="sm"
              onClick={() => onAprovar?.(id)}
              className="bg-green-600 text-white transition-colors hover:bg-green-700 dark:bg-green-600 dark:text-white dark:hover:bg-green-500"
            >
              Aprovar
            </Button>
          )}
          {podeConfirmarAssistente && (
            <Button
              size="sm"
              onClick={() => onConfirmar?.(id)}
              className="bg-blue-600 text-white transition-colors hover:bg-blue-700 dark:bg-blue-600 dark:text-white dark:hover:bg-blue-500"
            >
              Confirmar
            </Button>
          )}

          {/* Sugerir ajuste (alternativa à aprovação — RH devolve uma nova data) */}
          {podeSugerirAjuste && (
            <SugerirAjusteDialog
              id={id}
              funcionarioNome={funcionarioNome}
              periodo={periodo}
              inicioFerias={inicioFerias}
              dias={dias}
              onSugerirAjuste={onSugerirAjuste}
            />
          )}

          {/* Aceitar ajuste (sempre o próprio dono) */}
          {podeAceitarAjuste && (
            <Button
              size="sm"
              disabled={aceitandoAjuste}
              onClick={aceitarAjuste}
              className="bg-orange-600 text-white transition-colors hover:bg-orange-700 dark:bg-orange-600 dark:text-white dark:hover:bg-orange-500"
            >
              {aceitandoAjuste ? 'Aceitando…' : 'OK, aceitar novo período'}
            </Button>
          )}

          {/* Cancelar (RH/Assistente, sobre uma aprovada) */}
          {podeCancelarGestao && (
            <Dialog open={cancelamentoAberto} onOpenChange={setCancelamentoAberto}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  Cancelar férias
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Cancelar férias</DialogTitle>
                  <DialogDescription>
                    Cancelar as férias já aprovadas de {funcionarioNome}. Você pode
                    registrar um motivo (opcional).
                  </DialogDescription>
                </DialogHeader>
                <Textarea
                  value={motivoCancel}
                  onChange={(e) => setMotivoCancel(e.target.value)}
                  placeholder="Motivo do cancelamento (opcional)…"
                  className="min-h-24"
                />
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="ghost" size="sm">
                      Voltar
                    </Button>
                  </DialogClose>
                  <Button size="sm" variant="destructive" onClick={confirmarCancelamento}>
                    Cancelar férias
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}

          {/* Excluir (ADMIN, independente do status) */}
          {podeExcluirAdmin && (
            <Dialog open={exclusaoAberta} onOpenChange={setExclusaoAberta}>
              <DialogTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-red-300 text-red-600 transition-colors hover:bg-red-50 hover:text-red-700 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  Excluir
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Excluir solicitação</DialogTitle>
                  <DialogDescription>
                    Excluir definitivamente a solicitação de {funcionarioNome} ({periodo}).
                    Esta ação não pode ser desfeita.
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="ghost" size="sm" disabled={excluindo}>
                      Cancelar
                    </Button>
                  </DialogClose>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={excluindo}
                    onClick={confirmarExclusao}
                  >
                    {excluindo ? 'Excluindo…' : 'Excluir'}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}

          {/* Corrigir data divergente do APS, direto aqui (alternativa a
              corrigir lá no APS — ver DIVERGENTE em SITUACAO_APS_CONFIG). */}
          {podeCorrigirDatas && (
            <Dialog
              open={correcaoAberta}
              onOpenChange={(aberto) => {
                setCorrecaoAberta(aberto)
                if (aberto) {
                  setNovoInicio(inicio)
                  setNovoFim(fimFeriasISO)
                }
              }}
            >
              <DialogTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-amber-300 text-amber-700 transition-colors hover:bg-amber-50 dark:border-amber-900/60 dark:text-amber-400 dark:hover:bg-amber-950/40"
                >
                  Corrigir data
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Corrigir data das férias</DialogTitle>
                  <DialogDescription>
                    O APS tem uma data diferente para as férias de {funcionarioNome}. Ajuste
                    aqui se o erro foi aqui — se o erro foi no APS, corrija por lá em vez disso.
                  </DialogDescription>
                </DialogHeader>
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`corrigir-inicio-${id}`}>Início</Label>
                    <Input
                      id={`corrigir-inicio-${id}`}
                      type="date"
                      value={novoInicio}
                      onChange={(e) => setNovoInicio(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`corrigir-fim-${id}`}>Término</Label>
                    <Input
                      id={`corrigir-fim-${id}`}
                      type="date"
                      value={novoFim}
                      onChange={(e) => setNovoFim(e.target.value)}
                    />
                  </div>
                </div>
                {novoInicio && novoFim && novoFim < novoInicio && (
                  <p className="text-xs text-destructive">
                    O término não pode ser antes do início.
                  </p>
                )}
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="ghost" size="sm" disabled={corrigindo}>
                      Cancelar
                    </Button>
                  </DialogClose>
                  <Button
                    size="sm"
                    disabled={corrigindo || !novoInicio || !novoFim || novoFim < novoInicio}
                    onClick={confirmarCorrecao}
                  >
                    {corrigindo ? 'Salvando…' : 'Salvar'}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
        </CardFooter>
      )}
    </Card>
  )
}
