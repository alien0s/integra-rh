import { useEffect, useMemo, useState, type ChangeEvent } from 'react'
import { Download, Medal, Search, Trophy } from 'lucide-react'
import { toast } from 'sonner'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { CATEGORIA_ESTILO, formatarData, formatarPercentual, iniciais } from '../lib/formatacao'
import { presencaCultoService } from '../services/presencaCultoService'
import type { ItemRanking, Periodo, RankingPeriodo } from '../types'

const MEDALHA = ['text-amber-500', 'text-slate-400', 'text-orange-700']

/**
 * Ranking do período: gestão do RH vê todo mundo; líder vê só a equipe
 * (a API decide). Desempate: % → chegadas até 07:30 → maior sequência →
 * menos faltas.
 */
export function RankingTab() {
  const [periodos, setPeriodos] = useState<Periodo[]>([])
  const [periodoId, setPeriodoId] = useState<string>('')
  const [dados, setDados] = useState<RankingPeriodo | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [busca, setBusca] = useState('')

  useEffect(() => {
    presencaCultoService.periodos().then(setPeriodos).catch(() => setPeriodos([]))
  }, [])

  useEffect(() => {
    setCarregando(true)
    presencaCultoService
      .ranking(periodoId || undefined)
      .then((d) => {
        setDados(d)
        if (!periodoId) setPeriodoId(d.periodo.id)
      })
      .catch((e) => {
        setDados(null)
        toast.error((e as Error).message)
      })
      .finally(() => setCarregando(false))
  }, [periodoId])

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    const lista = dados?.ranking ?? []
    if (!termo) return lista
    return lista.filter((i) => `${i.nome} ${i.setor_nome ?? ''}`.toLowerCase().includes(termo))
  }, [busca, dados])

  function exportarCsv() {
    if (!dados) return
    const cabecalho = [
      'Posição', 'Nome', 'E-mail', 'Setor', 'Aproveitamento (%)', 'Pontos', 'Máximo',
      'Dias elegíveis', 'Dias desconsiderados', 'Chegadas até 07:30', 'Maior sequência',
      'Faltas', 'Atrasos', 'Categoria',
    ]
    const linhas = dados.ranking.map((i) => [
      i.posicao, i.nome, i.email, i.setor_nome ?? '', String(i.aproveitamento).replace('.', ','),
      i.pontos, i.maximo, i.dias_elegiveis, i.dias_descontados, i.pontuais,
      i.maior_sequencia_pontual, i.faltas, i.atrasos, i.categoria,
    ])
    const csv = [cabecalho, ...linhas]
      .map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';'))
      .join('\r\n')
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `ranking-${dados.periodo.nome.replace(/\s+/g, '-').toLowerCase()}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
            <Trophy className="h-5 w-5" />
          </div>
          <div>
            <Select value={periodoId} onValueChange={(v: string) => setPeriodoId(v)}>
              <SelectTrigger className="h-8 w-64">
                <SelectValue placeholder="Período" />
              </SelectTrigger>
              <SelectContent>
                {periodos.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.nome}
                    {p.fechado ? ' (fechado)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {dados && (
              <p className="mt-1 text-xs text-muted-foreground">
                {formatarData(dados.periodo.data_inicio)} a {formatarData(dados.periodo.data_fim)} ·{' '}
                {dados.ranking.length} participantes
              </p>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <div className="relative sm:w-60">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={busca}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setBusca(e.target.value)}
              placeholder="Buscar pessoa ou setor"
              className="pl-9"
            />
          </div>
          <Button variant="outline" onClick={exportarCsv} disabled={!dados?.ranking.length}>
            <Download className="h-4 w-4" />
            CSV
          </Button>
        </div>
      </div>

      {carregando && !dados ? (
        <Skeleton className="h-80 w-full rounded-xl" />
      ) : !dados ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Nenhum período de premiação cadastrado.</p>
      ) : filtrados.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Ninguém neste ranking.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">#</th>
                <th className="px-3 py-2 text-left font-medium">Colaborador</th>
                <th className="px-3 py-2 text-right font-medium">Aproveitamento</th>
                <th className="px-3 py-2 text-right font-medium">Pontos</th>
                <th className="px-3 py-2 text-right font-medium">Até 07:30</th>
                <th className="px-3 py-2 text-right font-medium">Sequência</th>
                <th className="px-3 py-2 text-right font-medium">Faltas</th>
                <th className="px-3 py-2 text-left font-medium">Categoria</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtrados.map((i) => (
                <LinhaRanking key={i.user_id} item={i} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function LinhaRanking({ item: i }: { item: ItemRanking }) {
  const podio = i.posicao <= 3

  return (
    <tr className={cn(podio && 'bg-amber-50/50 dark:bg-amber-950/20')}>
      <td className="px-3 py-2 font-semibold tabular-nums">
        <span className="flex items-center gap-1">
          {podio && <Medal className={cn('h-4 w-4', MEDALHA[i.posicao - 1])} />}
          {i.posicao}º
        </span>
      </td>
      <td className="px-3 py-2">
        <div className="flex items-center gap-2">
          <Avatar className="h-8 w-8">
            <AvatarImage src={i.foto_url} alt={i.nome} />
            <AvatarFallback>{iniciais(i.nome)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate font-medium">{i.nome}</p>
            <p className="truncate text-xs text-muted-foreground">{i.setor_nome ?? '—'}</p>
          </div>
        </div>
      </td>
      <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatarPercentual(i.aproveitamento)}</td>
      <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
        {i.pontos}/{i.maximo}
      </td>
      <td className="px-3 py-2 text-right tabular-nums">{i.pontuais}</td>
      <td className="px-3 py-2 text-right tabular-nums">{i.maior_sequencia_pontual}</td>
      <td className="px-3 py-2 text-right tabular-nums">{i.faltas}</td>
      <td className="px-3 py-2">
        <span
          className={cn(
            'rounded-full border px-2 py-0.5 text-xs font-medium',
            CATEGORIA_ESTILO[i.categoria] ?? CATEGORIA_ESTILO.Participante,
          )}
        >
          {i.categoria}
        </span>
      </td>
    </tr>
  )
}
