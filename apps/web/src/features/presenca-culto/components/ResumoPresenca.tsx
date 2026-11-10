import { AlarmClock, CircleCheck, CircleX, Hourglass, ShieldCheck, Trophy } from 'lucide-react'
import type { ComponentType } from 'react'

import { cn } from '@/lib/utils'

import { CATEGORIA_ESTILO, formatarData, formatarPercentual } from '../lib/formatacao'
import type { MeuRanking, ResumoPresenca as Resumo } from '../types'

interface ResumoPresencaProps {
  resumo: Resumo
  ranking: MeuRanking | null
}

/**
 * Lado direito da aba "Minha presença": aproveitamento do mês em destaque,
 * minha posição no período vigente e os contadores por status.
 */
export function ResumoPresenca({ resumo, ranking }: ResumoPresencaProps) {
  const meu = ranking?.meu ?? null

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 rounded-xl bg-primary p-5 text-primary-foreground">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide opacity-80">
              Aproveitamento do mês
            </p>
            <p className="mt-1 text-4xl font-bold tabular-nums">
              {formatarPercentual(resumo.aproveitamento)}
            </p>
          </div>
          <span
            className={cn(
              'rounded-full border px-2.5 py-0.5 text-xs font-medium',
              CATEGORIA_ESTILO[resumo.categoria] ?? CATEGORIA_ESTILO.Participante,
            )}
          >
            {resumo.categoria}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <MiniCard rotulo="Pontos" valor={resumo.pontos} />
          <MiniCard rotulo="Máximo" valor={resumo.maximo} />
          <MiniCard rotulo="Dias desconsiderados" valor={resumo.dias_descontados} />
        </div>
      </div>

      {ranking && (
        <div className="flex items-center gap-3 rounded-xl border bg-card p-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
            <Trophy className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{ranking.periodo.nome}</p>
            <p className="text-xs text-muted-foreground">
              {formatarData(ranking.periodo.data_inicio)} a {formatarData(ranking.periodo.data_fim)}
            </p>
          </div>
          {meu ? (
            <div className="text-right">
              <p className="text-lg font-bold tabular-nums">{meu.posicao}º</p>
              <p className="text-xs text-muted-foreground">
                de {ranking.total_participantes} · {formatarPercentual(meu.aproveitamento)}
              </p>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Sem registros no período</p>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Contador
          rotulo="Pontualmente"
          valor={resumo.pontuais}
          icone={CircleCheck}
          classe="bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
        />
        <Contador
          rotulo="Atrasado"
          valor={resumo.atrasos}
          icone={AlarmClock}
          classe="bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-200"
        />
        <Contador
          rotulo="Faltas"
          valor={resumo.faltas}
          icone={CircleX}
          classe="bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-200"
        />
        <Contador
          rotulo="Em aprovação"
          valor={resumo.em_aprovacao}
          icone={Hourglass}
          classe="bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200"
        />
        <Contador
          rotulo="Justificados"
          valor={resumo.justificados}
          icone={ShieldCheck}
          classe="bg-violet-50 text-violet-800 dark:bg-violet-950 dark:text-violet-200"
        />
        <Contador
          rotulo="Maior sequência"
          valor={resumo.maior_sequencia_pontual}
          icone={Trophy}
          classe="bg-muted text-foreground"
        />
      </div>
    </div>
  )
}

function MiniCard({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <div className="rounded-lg bg-primary-foreground/10 p-2.5">
      <p className="text-[11px] leading-tight opacity-80">{rotulo}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{valor}</p>
    </div>
  )
}

function Contador({
  rotulo,
  valor,
  icone: Icone,
  classe,
}: {
  rotulo: string
  valor: number
  icone: ComponentType<{ className?: string }>
  classe: string
}) {
  return (
    <div className={cn('flex flex-col gap-1 rounded-xl p-3', classe)}>
      <span className="flex items-center gap-1.5 text-xs font-medium">
        <Icone className="h-3.5 w-3.5" />
        {rotulo}
      </span>
      <span className="text-2xl font-bold tabular-nums">{valor}</span>
    </div>
  )
}
