import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

interface BlocosSkeletonProps {
  quantidade?: number
  /** Layout do conjunto (mesmo gap/grid da lista real). */
  className?: string
  /** Tamanho de cada bloco (mesma altura do item real). */
  blocoClassName?: string
}

/** Blocos lisos empilhados — para linhas de tabela, cards e formulários. */
export function BlocosSkeleton({
  quantidade = 4,
  className,
  blocoClassName = 'h-9',
}: BlocosSkeletonProps) {
  return (
    <div className={cn('flex flex-col gap-2', className)} role="status" aria-label="Carregando">
      {Array.from({ length: quantidade }, (_, i) => (
        <Skeleton key={i} className={blocoClassName} />
      ))}
    </div>
  )
}

interface LinhasSkeletonProps {
  quantidade?: number
  className?: string
  /** Moldura de cada linha (borda, espaçamento) — a mesma do item real. */
  linhaClassName?: string
  /** Formato da foto/ícone à esquerda; null = linha só com texto. */
  icone?: string | null
}

/** Linhas "foto + nome + detalhe", o formato das listas de pessoas e avisos. */
export function LinhasSkeleton({
  quantidade = 4,
  className,
  linhaClassName,
  icone = 'h-9 w-9 rounded-md',
}: LinhasSkeletonProps) {
  return (
    <div className={cn('flex flex-col', className)} role="status" aria-label="Carregando">
      {Array.from({ length: quantidade }, (_, i) => (
        <div key={i} className={cn('flex items-center gap-3', linhaClassName)}>
          {icone && <Skeleton className={cn('shrink-0', icone)} />}
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton className="h-3.5 w-40 max-w-full" />
            <Skeleton className="h-3 w-56 max-w-full" />
          </div>
        </div>
      ))}
    </div>
  )
}
