import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarCheck, ChevronLeft, ChevronRight, Wand2 } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { DIAS_SEMANA, MESES, dataDoDia } from '../../lib/formatacao'
import { presencaCultoService } from '../../services/presencaCultoService'

/** Dias da semana do padrão: seg, ter, qua e sex (quinta é PG; fim de semana fora). */
const DIAS_PADRAO = new Set([1, 2, 3, 5])

/**
 * Calendário dos dias de culto (o "Def. Dias" do app antigo): clique pra
 * ligar/desligar cada dia; "Salvar" substitui o mês inteiro. Só os dias
 * marcados entram no cálculo do aproveitamento.
 */
export function CalendarioCultoAdmin() {
  const agora = new Date()
  const [ano, setAno] = useState(agora.getFullYear())
  const [mes, setMes] = useState(agora.getMonth() + 1)
  const [salvos, setSalvos] = useState<Set<string>>(new Set())
  const [marcados, setMarcados] = useState<Set<string>>(new Set())
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState(false)

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      const dias = await presencaCultoService.calendario(ano, mes)
      const set = new Set(dias.map((d) => d.data))
      setSalvos(set)
      setMarcados(new Set(set))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setCarregando(false)
    }
  }, [ano, mes])

  useEffect(() => {
    carregar()
  }, [carregar])

  const totalDias = new Date(ano, mes, 0).getDate()
  const primeiroDiaSemana = new Date(ano, mes - 1, 1).getDay()
  const dias = Array.from({ length: totalDias }, (_, i) => dataDoDia(ano, mes, i + 1))
  const diaDaSemana = (data: string) => new Date(ano, mes - 1, Number(data.slice(8, 10))).getDay()

  const uteis = dias.filter((d) => diaDaSemana(d) !== 0 && diaDaSemana(d) !== 6).length
  const alterado = useMemo(
    () => salvos.size !== marcados.size || [...marcados].some((d) => !salvos.has(d)),
    [salvos, marcados],
  )

  function irParaMes(delta: number) {
    if (alterado && !window.confirm('Há alterações não salvas neste mês. Descartar?')) return
    const d = new Date(ano, mes - 1 + delta, 1)
    setAno(d.getFullYear())
    setMes(d.getMonth() + 1)
  }

  function alternar(data: string) {
    setMarcados((atual) => {
      const novo = new Set(atual)
      if (novo.has(data)) novo.delete(data)
      else novo.add(data)
      return novo
    })
  }

  function preencherPadrao() {
    setMarcados(new Set(dias.filter((d) => DIAS_PADRAO.has(diaDaSemana(d)))))
  }

  async function salvar() {
    setSalvando(true)
    try {
      const datas = await presencaCultoService.salvarCalendario(ano, mes, [...marcados])
      const set = new Set(datas)
      setSalvos(set)
      setMarcados(new Set(set))
      toast.success(`Calendário de ${MESES[mes - 1]} salvo: ${datas.length} dias de culto.`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" onClick={() => irParaMes(-1)} aria-label="Mês anterior">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <p className="min-w-36 text-center text-sm font-semibold">
            {MESES[mes - 1]} · {ano}
          </p>
          <Button variant="ghost" size="icon" onClick={() => irParaMes(1)} aria-label="Próximo mês">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <span className="rounded-full border px-2.5 py-1">Dias úteis: <b>{uteis}</b></span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
            Com culto: <b>{marcados.size}</b>
          </span>
          <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200">
            Úteis sem culto: <b>{Math.max(0, uteis - [...marcados].filter((d) => diaDaSemana(d) !== 0 && diaDaSemana(d) !== 6).length)}</b>
          </span>
        </div>
      </div>

      {carregando ? (
        <Skeleton className="h-80 w-full rounded-lg" />
      ) : (
        <div className="grid grid-cols-7 gap-1.5">
          {DIAS_SEMANA.map((d) => (
            <div key={d} className="pb-1 text-center text-xs font-medium text-muted-foreground">
              {d}
            </div>
          ))}
          {Array.from({ length: primeiroDiaSemana }, (_, i) => (
            <div key={`vazio-${i}`} />
          ))}
          {dias.map((data) => {
            const marcado = marcados.has(data)
            const fimDeSemana = [0, 6].includes(diaDaSemana(data))
            return (
              <button
                key={data}
                type="button"
                onClick={() => alternar(data)}
                className={cn(
                  'flex h-14 items-center justify-center rounded-lg border text-sm font-semibold transition-colors',
                  marcado
                    ? 'border-emerald-300 bg-emerald-100 text-emerald-900 hover:bg-emerald-200 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100'
                    : fimDeSemana
                      ? 'border-transparent bg-muted/40 text-muted-foreground hover:bg-muted'
                      : 'border-border bg-card hover:bg-muted/60',
                )}
              >
                {Number(data.slice(8, 10))}
              </button>
            )
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
        <p className="text-xs text-muted-foreground">
          Clique num dia pra marcar ou desmarcar. Só os dias marcados contam no aproveitamento.
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={preencherPadrao} disabled={carregando}>
            <Wand2 className="h-4 w-4" />
            Padrão (seg, ter, qua, sex)
          </Button>
          <Button size="sm" onClick={salvar} disabled={!alterado || salvando}>
            <CalendarCheck className="h-4 w-4" />
            {salvando ? 'Salvando…' : 'Salvar mês'}
          </Button>
        </div>
      </div>
    </div>
  )
}
