import { CalendarClock, Palmtree, PlaneTakeoff } from 'lucide-react'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

/** Quantas linhas fantasma por card — perto do que costuma caber sem rolar. */
const LINHAS_SKELETON = 3

/** Uma linha fantasma (avatar + 2 linhas de texto) — mesma estrutura de um item de verdade. */
function LinhaSkeleton() {
  return (
    <div className="flex items-center gap-3 px-6 py-3">
      <Skeleton className="h-9 w-9 shrink-0 rounded-md" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <Skeleton className="h-3.5 w-32" />
        <Skeleton className="h-3 w-24" />
      </div>
    </div>
  )
}

/**
 * Skeleton dos três cards do ciclo (ver VisaoGeralCiclo) — mantém ícone e
 * título fixos (não vêm do back), shimmer só no que vem de GET /ferias/geral:
 * a contagem, as abas de mês (nos dois cards que têm) e as linhas da lista.
 */
export function VisaoGeralCicloSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      {/* Em férias agora */}
      <Card className="min-w-0 shadow-none">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
          <div className="flex items-center gap-2">
            <Palmtree className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <CardTitle className="text-base">Em férias</CardTitle>
            <Skeleton className="h-4 w-5" />
          </div>
        </CardHeader>
        <CardContent className="divide-y p-0">
          {Array.from({ length: LINHAS_SKELETON }).map((_, i) => (
            <LinhaSkeleton key={i} />
          ))}
        </CardContent>
      </Card>

      {/* Vão entrar de férias */}
      <Card className="min-w-0 shadow-none">
        <CardHeader className="flex flex-col gap-2 pb-3">
          <div className="flex items-center gap-2">
            <PlaneTakeoff className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <CardTitle className="text-base">Vão entrar de férias</CardTitle>
            <Skeleton className="h-4 w-5" />
          </div>
          <Skeleton className="h-8 w-full" />
        </CardHeader>
        <CardContent className="divide-y p-0">
          {Array.from({ length: LINHAS_SKELETON }).map((_, i) => (
            <LinhaSkeleton key={i} />
          ))}
        </CardContent>
      </Card>

      {/* Precisam tirar férias */}
      <Card className="min-w-0 shadow-none">
        <CardHeader className="flex flex-col gap-2 pb-3">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <CardTitle className="text-base">Precisam tirar férias</CardTitle>
            <Skeleton className="h-4 w-5" />
          </div>
          <Skeleton className="h-8 w-full" />
        </CardHeader>
        <CardContent className="divide-y p-0">
          {Array.from({ length: LINHAS_SKELETON }).map((_, i) => (
            <LinhaSkeleton key={i} />
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
