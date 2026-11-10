import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Inbox, Paperclip } from 'lucide-react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { useAprovacoesPresenca, type ModoAnalise } from '../hooks/useAprovacoesPresenca'
import { MESES, formatarData, iniciais, seloJustificativa } from '../lib/formatacao'
import type { Etapa, Justificativa } from '../types'
import { AnaliseJustificativaDialog } from './AnaliseJustificativaDialog'

interface AprovacoesTabProps {
  /** RH/Admin/Tesoureiro: mostra a visão geral do mês (só leitura). */
  visaoGeral: boolean
  /** Avisa a página quando a fila muda (atualiza o contador da aba). */
  onFilaMudou?: (total: number) => void
}

const FILTROS_ETAPA: { valor: Etapa | ''; rotulo: string }[] = [
  { valor: '', rotulo: 'Todas' },
  { valor: 'AGUARDANDO_LIDER', rotulo: 'Aguardando líder' },
  { valor: 'AGUARDANDO_FINAL', rotulo: 'Aguardando final' },
  { valor: 'CONCLUIDA', rotulo: 'Concluídas' },
]

/**
 * Aba "Aprovações": primeiro o que espera a MINHA decisão (como líder ou
 * aprovador final); abaixo, pra RH/Admin/Tesoureiro, a visão geral do mês
 * com filtro por etapa — só leitura (ninguém decide pela etapa de outro).
 */
export function AprovacoesTab({ visaoGeral, onFilaMudou }: AprovacoesTabProps) {
  const ap = useAprovacoesPresenca(visaoGeral)
  const [aberta, setAberta] = useState<{ j: Justificativa; modo: ModoAnalise } | null>(null)

  // Mantém o contador da aba em dia sempre que a fila recarrega
  useEffect(() => {
    if (!ap.carregandoFila) onFilaMudou?.(ap.totalPendentes)
  }, [ap.carregandoFila, ap.totalPendentes, onFilaMudou])

  const minhas: { j: Justificativa; modo: ModoAnalise }[] = [
    ...ap.fila.lider.map((j) => ({ j, modo: 'lider' as const })),
    ...ap.fila.final.map((j) => ({ j, modo: 'final' as const })),
  ]

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <div>
          <h3 className="text-base font-semibold">Esperando você</h3>
          <p className="text-sm text-muted-foreground">
            Justificativas de falta que dependem da sua decisão.
          </p>
        </div>

        {ap.erroFila ? (
          <p className="py-6 text-center text-sm text-destructive">{ap.erroFila}</p>
        ) : ap.carregandoFila && minhas.length === 0 ? (
          <Skeleton className="h-24 w-full rounded-xl" />
        ) : minhas.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed py-10 text-center text-muted-foreground">
            <Inbox className="h-8 w-8" />
            <p className="text-sm">Nada esperando por você. 🎉</p>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {minhas.map(({ j, modo }) => (
              <CartaoJustificativa
                key={`${modo}-${j.id}`}
                j={j}
                acao="Analisar"
                destaque
                onAbrir={() => setAberta({ j, modo })}
              />
            ))}
          </div>
        )}
      </section>

      {visaoGeral && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h3 className="text-base font-semibold">Visão geral</h3>
              <p className="text-sm text-muted-foreground">
                Todas as justificativas do mês, inclusive as que estão com os líderes.
              </p>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" onClick={() => ap.irParaMes(-1)} aria-label="Mês anterior">
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <p className="min-w-36 text-center text-sm font-semibold">
                {MESES[ap.mes - 1]} · {ap.ano}
              </p>
              <Button variant="ghost" size="icon" onClick={() => ap.irParaMes(1)} aria-label="Próximo mês">
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {FILTROS_ETAPA.map((f) => (
              <Button
                key={f.valor || 'todas'}
                size="sm"
                variant={ap.etapa === f.valor ? 'default' : 'outline'}
                onClick={() => ap.setEtapa(f.valor)}
              >
                {f.rotulo}
              </Button>
            ))}
          </div>

          {ap.carregandoGeral && ap.geral.length === 0 ? (
            <Skeleton className="h-24 w-full rounded-xl" />
          ) : ap.geral.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Nenhuma justificativa neste filtro.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {ap.geral.map((j) => (
                <CartaoJustificativa key={j.id} j={j} acao="Ver" onAbrir={() => setAberta({ j, modo: 'leitura' })} />
              ))}
            </div>
          )}
        </section>
      )}

      <AnaliseJustificativaDialog
        justificativa={aberta?.j ?? null}
        modo={aberta?.modo ?? 'leitura'}
        onOpenChange={(v) => !v && setAberta(null)}
        onDecidir={async (acao, comentario) => {
          if (!aberta || aberta.modo === 'leitura') return
          await ap.decidir(aberta.j.id, aberta.modo, acao, comentario)
        }}
      />
    </div>
  )
}

function CartaoJustificativa({
  j,
  acao,
  destaque,
  onAbrir,
}: {
  j: Justificativa
  acao: string
  destaque?: boolean
  onAbrir: () => void
}) {
  const selo = seloJustificativa(j)

  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-xl border bg-card p-4',
        destaque && 'border-amber-200 dark:border-amber-900',
      )}
    >
      <div className="flex items-start gap-3">
        <Avatar className="h-10 w-10">
          <AvatarImage src={j.usuario_foto} alt={j.usuario_nome ?? ''} />
          <AvatarFallback>{iniciais(j.usuario_nome ?? j.nome)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{j.usuario_nome ?? j.nome}</p>
          <p className="truncate text-xs text-muted-foreground">{j.setor_nome ?? j.usuario_email}</p>
        </div>
        <p className="shrink-0 text-xs font-medium tabular-nums">{formatarData(j.data)}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className={cn('rounded-full border px-2.5 py-0.5 text-xs font-medium', selo.badge)}>
          {selo.rotulo}
        </span>
        <span className="text-xs text-muted-foreground">{j.tipo_justificativa}</span>
        {j.anexo_path && (
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <Paperclip className="h-3 w-3" />
            Anexo
          </span>
        )}
        {j.segunda_chance && <span className="text-xs text-amber-700 dark:text-amber-300">· 2ª tentativa</span>}
      </div>

      {j.justificativa_texto && (
        <p className="line-clamp-2 text-sm text-muted-foreground">{j.justificativa_texto}</p>
      )}

      <Button size="sm" variant={destaque ? 'default' : 'outline'} className="w-fit" onClick={onAbrir}>
        {acao}
      </Button>
    </div>
  )
}
