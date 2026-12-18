import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { addDays, format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { CalendarClock, Palmtree, PlaneTakeoff } from 'lucide-react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { feriasService, peekGeral } from '@/features/ferias/services'
import type {
  ColaboradorPendenteFerias,
  SolicitacaoFerias,
  VisaoGeralFerias,
} from '@/features/ferias/types'
import { VisaoGeralCicloSkeleton } from './VisaoGeralCicloSkeleton'

/** Um grupo de itens do mesmo mês, pra virar uma aba. */
interface GrupoMes<T> {
  /** Chave "YYYY-MM" — usada como `value` da aba e pra ordenar cronologicamente. */
  chave: string
  /** Rótulo curto da aba, ex.: "Nov/26". */
  rotulo: string
  itens: T[]
}

/**
 * Rótulo curto de mês pra aba — só mostra o ano quando NÃO é o ano atual
 * (ex.: hoje em 2026, "Dez/26" mas só "Jan" pro ano que vem) — com várias
 * abas (a maioria do ano seguinte, perto da virada do ano) o "/27" repetido
 * em cada uma deixava as abas mais largas que precisava, espremendo tudo.
 */
function rotuloMes(data: Date): string {
  const ehAnoAtual = data.getFullYear() === new Date().getFullYear()
  const rotulo = format(data, ehAnoAtual ? 'MMM/yy' : 'MMM', { locale: ptBR })
  return rotulo.charAt(0).toUpperCase() + rotulo.slice(1)
}

/**
 * Agrupa itens por mês (a partir de `dataDe`), só com os meses que
 * realmente têm gente — nada de mês vazio aparecendo à toa. Ordenado do
 * mês mais próximo pro mais distante.
 */
function agruparPorMes<T>(itens: T[], dataDe: (item: T) => Date): GrupoMes<T>[] {
  const mapa = new Map<string, GrupoMes<T>>()
  for (const item of itens) {
    const data = dataDe(item)
    const chave = format(data, 'yyyy-MM')
    const grupo = mapa.get(chave) ?? { chave, rotulo: rotuloMes(data), itens: [] }
    grupo.itens.push(item)
    mapa.set(chave, grupo)
  }
  return [...mapa.values()].sort((a, b) => a.chave.localeCompare(b.chave))
}

/**
 * Abas de mês: cada uma ocupa fração igual da largura do card
 * (`TabsList w-full` + `TabsTrigger flex-1`), esticando até o final —
 * sem carrossel, sem scroll. Pensado pra caber confortavelmente uns 6
 * meses por vez (o normal nos dados reais); com bem mais que isso as abas
 * só ficam mais estreitas, nunca cortam nem precisam de scroll.
 */
function AbasMeses<T>({
  grupos,
  valor,
  onValueChange,
}: {
  grupos: GrupoMes<T>[]
  valor: string
  onValueChange: (chave: string) => void
}) {
  if (grupos.length <= 1) return null

  return (
    <Tabs value={valor} onValueChange={onValueChange}>
      <TabsList className="h-8 w-full">
        {grupos.map((g) => (
          <TabsTrigger key={g.chave} value={g.chave} className="min-w-0 flex-1 truncate px-1 text-[11px]">
            {g.rotulo}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )
}

/** Quantos itens aparecem antes de precisar rolar / ter o link "Ver todos". */
const MAX_ITENS_VISIVEIS = 3

/**
 * Um card da visão geral (título + contagem + abas de mês + lista, com
 * link "Ver todos" quando o mês selecionado tiver mais gente do que cabe
 * sem rolar). O `<Dialog>` envolve o card INTEIRO (card + conteúdo do
 * diálogo como irmãos) e fica sempre montado — só o gatilho "Ver todos"
 * aparece/some conforme `itens.length`. Isso importa porque trocar de mês
 * DENTRO do diálogo aberto muda `itens` (mesmo estado do card por trás) e,
 * se o novo mês tiver poucas pessoas, só o gatilho deve sumir — o diálogo
 * em si (e o `open`) não pode depender disso, senão fecharia sozinho ao
 * cair num mês com pouca gente. A altura do diálogo é FIXA (`h-[80vh]`, não
 * `max-h`) pelo mesmo motivo: não pular de tamanho ao trocar de mês.
 */
function CardFerias<T>({
  icone,
  titulo,
  grupos,
  valor,
  onValueChange,
  itens,
  vazioTexto,
  getKey,
  renderItem,
}: {
  icone: ReactNode
  titulo: string
  grupos: GrupoMes<T>[]
  valor: string
  onValueChange: (chave: string) => void
  itens: T[]
  vazioTexto: string
  getKey: (item: T) => string
  renderItem: (item: T) => ReactNode
}) {
  const [dialogAberto, setDialogAberto] = useState(false)
  const precisaVerTudo = itens.length > MAX_ITENS_VISIVEIS

  return (
    <Dialog open={dialogAberto} onOpenChange={setDialogAberto}>
      <Card className="min-w-0 overflow-hidden shadow-none">
        <CardHeader className="flex flex-col gap-2 pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {icone}
              <CardTitle className="text-base">
                {titulo}{' '}
                <span className="text-sm font-normal text-muted-foreground">({itens.length})</span>
              </CardTitle>
            </div>
            {precisaVerTudo && (
              <DialogTrigger asChild>
                <Button variant="link" size="sm" className="h-auto shrink-0 p-0 text-xs">
                  Ver todos
                </Button>
              </DialogTrigger>
            )}
          </div>
          <AbasMeses grupos={grupos} valor={valor} onValueChange={onValueChange} />
        </CardHeader>
        <CardContent className="p-0">
          {itens.length === 0 ? (
            <p className="px-6 py-8 text-center text-sm text-muted-foreground">{vazioTexto}</p>
          ) : (
            // Só limita altura (e rola) quando de fato passa do que cabe sem
            // rolar (mesmo critério de "Ver todos" — precisaVerTudo). Com 3
            // itens ou menos, nunca precisa de scrollbar: um max-h fixo bate
            // bem perto da altura de 3 linhas e, dependendo da altura real de
            // cada linha, podia sobrar 1-2px e disparar uma barra de scroll à
            // toa (foi o que aconteceu no card "Precisam tirar férias").
            <ul
              className={cn(
                'divide-y',
                precisaVerTudo && 'scrollbar-thin max-h-[185px] overflow-y-auto',
              )}
            >
              {itens.map((item) => (
                <li key={getKey(item)} className="flex items-center justify-between gap-3 px-6 py-3">
                  {renderItem(item)}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <DialogContent className="flex h-[80vh] w-[calc(100%-2rem)] flex-col overflow-hidden sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            {icone}
            {titulo}
          </DialogTitle>
        </DialogHeader>
        <AbasMeses grupos={grupos} valor={valor} onValueChange={onValueChange} />
        {itens.length === 0 ? (
          <p className="flex flex-1 items-center justify-center text-center text-sm text-muted-foreground">
            {vazioTexto}
          </p>
        ) : (
          <ul className="scrollbar-thin -mx-6 min-h-0 flex-1 divide-y overflow-y-auto px-6">
            {itens.map((item) => (
              <li key={getKey(item)} className="flex items-center justify-between gap-3 py-3">
                {renderItem(item)}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}

/**
 * Visão geral do ciclo (DP/RH): quem vai entrar de férias e quem precisa
 * tirar (ciclo aquisitivo perto de fechar sem pedido). Sempre visível no
 * topo da aba "Visão geral" — antes vivia atrás de um botão/diálogo (ver
 * histórico de VisaoGeralDpRhDialog.tsx, removido), promovido pra cá pra
 * não exigir um clique extra pra ver essa informação.
 *
 * Busca tudo de uma vez (sem filtro de mês na API — o backend já devolve
 * todo mundo com data_inicio >= hoje) e agrupa por mês NO FRONT, em cada
 * card, com abas de clique direto (sem escolher data) — só aparecem os
 * meses que realmente têm gente (`agruparPorMes`).
 */
export function VisaoGeralCiclo() {
  // Já em cache (ver cache-leitura.ts)? Começa com o dado na mão — sem isso,
  // toda entrada na aba piscava o skeleton por uma fração de segundo mesmo
  // quando a resposta vinha da memória, na hora, sem bater no backend.
  const emCache = peekGeral()
  const [dados, setDados] = useState<VisaoGeralFerias | null>(emCache ?? null)
  const [carregando, setCarregando] = useState(!emCache)
  const [erro, setErro] = useState<string | null>(null)
  // Mês escolhido em cada card (null = ainda não escolheu, cai no mais próximo).
  const [mesEntrar, setMesEntrar] = useState<string | null>(null)
  const [mesTirar, setMesTirar] = useState<string | null>(null)

  useEffect(() => {
    let ativo = true
    feriasService
      .getGeral()
      .then((d) => ativo && setDados(d))
      .catch((e) => ativo && setErro(e instanceof Error ? e.message : 'Falha ao carregar.'))
      .finally(() => ativo && setCarregando(false))
    return () => {
      ativo = false
    }
  }, [])

  const hoje = useMemo(() => new Date(), [])

  const gruposEntrar = useMemo(
    () => agruparPorMes<SolicitacaoFerias>(dados?.vaoEntrar ?? [], (s) => parseISO(s.inicio)),
    [dados],
  )
  // "Precisam tirar" não tem uma data explícita — deriva o mês a partir de
  // diasParaFimDoCiclo (hoje + N dias ≈ quando o ciclo fecha).
  const gruposTirar = useMemo(
    () =>
      agruparPorMes<ColaboradorPendenteFerias>(dados?.precisamTirar ?? [], (c) =>
        addDays(hoje, c.diasParaFimDoCiclo),
      ),
    [dados, hoje],
  )

  const chaveEntrar = mesEntrar ?? gruposEntrar[0]?.chave ?? ''
  const chaveTirar = mesTirar ?? gruposTirar[0]?.chave ?? ''
  const itensEntrar = gruposEntrar.find((g) => g.chave === chaveEntrar)?.itens ?? []
  const itensTirar = gruposTirar.find((g) => g.chave === chaveTirar)?.itens ?? []
  // "Em férias" não agrupa por mês — já está em andamento, e são poucos.
  // Vem do backend ordenado por quem volta primeiro (data_fim ASC).
  const itensEmFerias = dados?.emFerias ?? []

  return (
    <div className="flex flex-col gap-3">

      {carregando ? (
        <VisaoGeralCicloSkeleton />
      ) : erro ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-destructive">
          {erro}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Em férias agora */}
          <Card className="min-w-0 shadow-none">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
              <div className="flex items-center gap-2">
                <Palmtree className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <CardTitle className="text-base">
                  Em férias{' '}
                  <span className="text-sm font-normal text-muted-foreground">
                    ({itensEmFerias.length})
                  </span>
                </CardTitle>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {itensEmFerias.length === 0 ? (
                <p className="px-6 py-8 text-center text-sm text-muted-foreground">
                  Ninguém de férias agora.
                </p>
              ) : (
                <ul className="divide-y">
                  {itensEmFerias.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-3 px-6 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar className="h-9 w-9 rounded-md">
                          <AvatarImage src={s.avatarUrl} alt={s.funcionarioNome} className="rounded-md object-cover" />
                          <AvatarFallback className="rounded-md bg-muted text-xs font-semibold">
                            {s.iniciais}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{s.funcionarioNome}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            volta dia {s.volta}
                          </p>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Vão entrar de férias */}
          <CardFerias
            icone={<PlaneTakeoff className="h-4 w-4 text-blue-600 dark:text-blue-400" />}
            titulo="Vão entrar de férias"
            grupos={gruposEntrar}
            valor={chaveEntrar}
            onValueChange={setMesEntrar}
            itens={itensEntrar}
            vazioTexto="Ninguém agendado."
            getKey={(s) => s.id}
            renderItem={(s) => (
              <div className="flex min-w-0 items-center gap-3">
                <Avatar className="h-9 w-9 rounded-md">
                  <AvatarImage src={s.avatarUrl} alt={s.funcionarioNome} className="rounded-md object-cover" />
                  <AvatarFallback className="rounded-md bg-muted text-xs font-semibold">
                    {s.iniciais}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{s.funcionarioNome}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {s.dias} dias • {s.periodo}
                  </p>
                </div>
              </div>
            )}
          />

          {/* Precisam tirar férias */}
          <CardFerias
            icone={<CalendarClock className="h-4 w-4 text-amber-600 dark:text-amber-400" />}
            titulo="Precisam tirar férias"
            grupos={gruposTirar}
            valor={chaveTirar}
            onValueChange={setMesTirar}
            itens={itensTirar}
            vazioTexto="Ninguém com ciclo perto de fechar."
            getKey={(c) => c.userId}
            renderItem={(c) => (
              <>
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar className="h-9 w-9 rounded-md">
                    <AvatarImage src={c.avatarUrl} alt={c.nome} className="rounded-md object-cover" />
                    <AvatarFallback className="rounded-md bg-muted text-xs font-semibold">
                      {c.iniciais}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{c.nome}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {c.setor ?? 'Sem setor'} • ciclo fecha {c.cicloFim}
                    </p>
                  </div>
                </div>
                <Badge
                  variant="secondary"
                  className="bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                >
                  {c.diasParaFimDoCiclo} dia(s)
                </Badge>
              </>
            )}
          />
        </div>
      )}
    </div>
  )
}
