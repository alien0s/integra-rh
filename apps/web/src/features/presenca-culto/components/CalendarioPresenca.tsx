import { ChevronLeft, ChevronRight } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import {
  DIAS_SEMANA,
  ESTILOS_STATUS,
  MESES,
  ORDEM_LEGENDA,
  estiloDoRegistro,
  hojeISO,
} from '../lib/formatacao'
import type { RegistroPresenca } from '../types'

interface CalendarioPresencaProps {
  ano: number
  mes: number
  registros: RegistroPresenca[]
  /** Dias de culto do mês ('YYYY-MM-DD'). */
  diasDeCulto: string[]
  onMudarMes: (delta: number) => void
  onSelecionar: (registro: RegistroPresenca) => void
}

/**
 * Calendário do mês: dia com registro fica colorido pelo status (clicável);
 * dia de culto ainda sem registro fica com borda tracejada; os demais ficam
 * apagados. Hoje ganha um anel.
 */
export function CalendarioPresenca({
  ano,
  mes,
  registros,
  diasDeCulto,
  onMudarMes,
  onSelecionar,
}: CalendarioPresencaProps) {
  const primeiroDiaSemana = new Date(ano, mes - 1, 1).getDay()
  const totalDias = new Date(ano, mes, 0).getDate()
  const hoje = hojeISO()

  const porData = new Map(registros.map((r) => [r.data, r]))
  const cultos = new Set(diasDeCulto)

  const celulas: (string | null)[] = [
    ...Array.from({ length: primeiroDiaSemana }, () => null),
    ...Array.from({ length: totalDias }, (_, i) => {
      const dia = String(i + 1).padStart(2, '0')
      return `${ano}-${String(mes).padStart(2, '0')}-${dia}`
    }),
  ]

  return (
    <div className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-6">
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="icon" onClick={() => onMudarMes(-1)} aria-label="Mês anterior">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <div className="text-center">
          <p className="text-base font-semibold">{MESES[mes - 1]}</p>
          <p className="text-xs text-muted-foreground">{ano}</p>
        </div>
        <Button variant="ghost" size="icon" onClick={() => onMudarMes(1)} aria-label="Próximo mês">
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      <div className="grid grid-cols-7 gap-1.5">
        {DIAS_SEMANA.map((d) => (
          <div key={d} className="pb-1 text-center text-xs font-medium text-muted-foreground">
            {d}
          </div>
        ))}

        {celulas.map((data, i) => {
          if (!data) return <div key={`vazio-${i}`} />

          const dia = Number(data.slice(8, 10))
          const registro = porData.get(data)
          const ehCulto = cultos.has(data)
          const ehHoje = data === hoje

          if (registro) {
            const estilo = ESTILOS_STATUS[estiloDoRegistro(registro)]
            return (
              <button
                key={data}
                type="button"
                onClick={() => onSelecionar(registro)}
                title={estilo.rotulo}
                className={cn(
                  'flex aspect-square items-center justify-center rounded-lg text-sm font-semibold transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  estilo.celula,
                  ehHoje && 'ring-2 ring-primary ring-offset-2 ring-offset-card',
                )}
              >
                {dia}
              </button>
            )
          }

          return (
            <div
              key={data}
              className={cn(
                'flex aspect-square items-center justify-center rounded-lg text-sm',
                ehCulto
                  ? 'border border-dashed border-muted-foreground/40 font-medium text-foreground'
                  : 'text-muted-foreground/50',
                ehHoje && 'ring-2 ring-primary ring-offset-2 ring-offset-card',
              )}
              title={ehCulto ? 'Dia de culto' : undefined}
            >
              {dia}
            </div>
          )
        })}
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-2 border-t pt-3">
        {ORDEM_LEGENDA.map((chave) => (
          <span key={chave} className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className={cn('h-2.5 w-2.5 rounded-full', ESTILOS_STATUS[chave].ponto)} />
            {ESTILOS_STATUS[chave].rotulo}
          </span>
        ))}
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="h-2.5 w-2.5 rounded-full border border-dashed border-muted-foreground/60" />
          Dia de culto
        </span>
      </div>
    </div>
  )
}
