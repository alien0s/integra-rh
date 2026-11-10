import { useMemo, useState, type ChangeEvent } from 'react'
import { ChevronLeft, ChevronRight, Search, Users } from 'lucide-react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { useEquipePresenca } from '../hooks/useEquipePresenca'
import { MESES, iniciais } from '../lib/formatacao'
import type { MembroEquipe } from '../types'
import { MembroEquipeDialog } from './MembroEquipeDialog'

/**
 * Aba "Equipe" (área do líder): cada membro com a contagem do mês por
 * status; "Ver resumo" abre o calendário dele e permite justificar faltas
 * em nome dele (uma ou várias de uma vez).
 */
export function EquipeTab() {
  const equipe = useEquipePresenca()
  const [busca, setBusca] = useState('')

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    if (!termo) return equipe.membros
    return equipe.membros.filter(
      (m) =>
        m.nome.toLowerCase().includes(termo) ||
        m.email.toLowerCase().includes(termo) ||
        (m.setor_nome ?? '').toLowerCase().includes(termo),
    )
  }, [busca, equipe.membros])

  const pendentes = equipe.membros.reduce((soma, m) => soma + m.contagem.em_aprovacao, 0)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" onClick={() => equipe.irParaMes(-1)} aria-label="Mês anterior">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <p className="min-w-40 text-center text-sm font-semibold">
            {MESES[equipe.mes - 1]} · {equipe.ano}
          </p>
          <Button variant="ghost" size="icon" onClick={() => equipe.irParaMes(1)} aria-label="Próximo mês">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="relative sm:w-72">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={busca}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setBusca(e.target.value)}
            placeholder="Buscar na equipe"
            className="pl-9"
          />
        </div>
      </div>

      {pendentes > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          {pendentes === 1
            ? '1 justificativa da sua equipe está em aprovação neste mês.'
            : `${pendentes} justificativas da sua equipe estão em aprovação neste mês.`}{' '}
          As que dependem de você aparecem na aba Aprovações.
        </p>
      )}

      {equipe.error && !equipe.membros.length ? (
        <p className="py-10 text-center text-sm text-destructive">{equipe.error}</p>
      ) : equipe.isLoading && !equipe.membros.length ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-xl" />
          ))}
        </div>
      ) : filtrados.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-12 text-center text-muted-foreground">
          <Users className="h-8 w-8" />
          <p className="text-sm">
            {busca ? 'Ninguém encontrado com essa busca.' : 'Nenhum colaborador na sua equipe.'}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filtrados.map((m) => (
            <LinhaMembro key={m.id} membro={m} onAbrir={() => equipe.abrirMembro(m.id)} />
          ))}
        </div>
      )}

      <MembroEquipeDialog
        open={!!equipe.membroId}
        onOpenChange={(v) => !v && equipe.fecharMembro()}
        detalhe={equipe.detalhe}
        carregando={equipe.carregandoDetalhe}
        ano={equipe.ano}
        mes={equipe.mes}
        diasDeCulto={equipe.diasDeCulto}
        onMudarMes={equipe.irParaMes}
        onJustificar={equipe.justificar}
      />
    </div>
  )
}

function LinhaMembro({ membro, onAbrir }: { membro: MembroEquipe; onAbrir: () => void }) {
  const c = membro.contagem

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Avatar className="h-11 w-11">
          <AvatarImage src={membro.foto_url} alt={membro.nome} />
          <AvatarFallback>{iniciais(membro.nome)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{membro.nome}</p>
          <p className="truncate text-xs text-muted-foreground">{membro.setor_nome ?? membro.email}</p>
        </div>
      </div>

      <div className="grid grid-cols-5 gap-2 sm:w-[420px]">
        <Contagem rotulo="Presente" valor={c.presentes} classe="bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" />
        <Contagem rotulo="Atraso" valor={c.atrasos} classe="bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-200" />
        <Contagem rotulo="Falta" valor={c.faltas} classe="bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-200" destaque={c.faltas > 0} />
        <Contagem rotulo="Aprovação" valor={c.em_aprovacao} classe="bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200" />
        <Contagem rotulo="Justificado" valor={c.justificados} classe="bg-violet-50 text-violet-800 dark:bg-violet-950 dark:text-violet-200" />
      </div>

      <Button variant="outline" size="sm" onClick={onAbrir} className="sm:w-28">
        Ver resumo
      </Button>
    </div>
  )
}

function Contagem({
  rotulo,
  valor,
  classe,
  destaque,
}: {
  rotulo: string
  valor: number
  classe: string
  destaque?: boolean
}) {
  return (
    <div className={cn('flex flex-col items-center rounded-lg px-1 py-1.5', classe, destaque && 'ring-1 ring-rose-300 dark:ring-rose-800')}>
      <span className="text-base font-bold tabular-nums">{valor}</span>
      <span className="text-[10px] font-medium uppercase tracking-wide">{rotulo}</span>
    </div>
  )
}
