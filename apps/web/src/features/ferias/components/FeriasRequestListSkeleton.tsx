import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

/** Quantos cards fantasma mostrar — perto de uma página real de resultados. */
const CARDS_SKELETON = 6

/** Um card fantasma, na mesma estrutura de um FeriasRequestCard de verdade. */
function FeriasRequestCardSkeleton() {
  return (
    <Card className="shadow-none">
      <CardHeader className="flex flex-row items-start justify-between pb-3">
        <div className="flex flex-col items-start gap-1.5">
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-5 w-28 rounded-full" />
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
          <Skeleton className="h-3.5 w-40" />
        </div>
        <div className="shrink-0 space-y-1 text-right">
          <Skeleton className="ml-auto h-2.5 w-20" />
          <Skeleton className="ml-auto h-3 w-16" />
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <div className="flex min-w-0 items-center gap-3">
            <Skeleton className="h-10 w-10 shrink-0 rounded-md" />
            <div className="space-y-1.5">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
          <div className="shrink-0 space-y-1 text-right">
            <Skeleton className="ml-auto h-3 w-20" />
            <Skeleton className="ml-auto h-4 w-12" />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <Skeleton className="h-3.5 w-48" />
          <Skeleton className="h-3.5 w-40" />
        </div>
      </CardContent>
      <CardFooter className="justify-end gap-2 pt-0">
        <Skeleton className="h-8 w-20 rounded-md" />
        <Skeleton className="h-8 w-20 rounded-md" />
      </CardFooter>
    </Card>
  )
}

/**
 * Skeleton da grade de solicitações (ver FeriasRequestList) — mostrado
 * enquanto `GET /ferias` ainda está carregando. Sem isso, a lista vazia
 * mostrava "Nenhuma solicitação encontrada" também durante o carregamento
 * (sempre tem alguma solicitação de férias — era só o tempo de resposta da
 * API, não uma lista genuinamente vazia).
 */
export function FeriasRequestListSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: CARDS_SKELETON }).map((_, i) => (
        <FeriasRequestCardSkeleton key={i} />
      ))}
    </div>
  )
}
