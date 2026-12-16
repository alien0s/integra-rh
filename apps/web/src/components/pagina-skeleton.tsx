import { Skeleton } from '@/components/ui/skeleton'

/**
 * Placeholder exibido enquanto o JS da primeira página carrega. Imita a
 * moldura do AppLayout (sidebar + cabeçalho + conteúdo) sem montá-lo: o
 * AppLayout de verdade dispararia as buscas de perfil e notificações, que
 * seriam refeitas logo em seguida pela página.
 */
export function PaginaSkeleton() {
  return (
    <div className="flex min-h-svh w-full" role="status" aria-label="Carregando página">
      <div className="hidden w-64 shrink-0 flex-col gap-3 border-r p-4 md:flex">
        <Skeleton className="mb-4 h-9 w-36" />
        {Array.from({ length: 7 }, (_, i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </div>
      <div className="mx-auto flex w-full min-w-0 max-w-[1536px] flex-1 flex-col gap-8 px-6 py-6 sm:px-8 lg:px-10 2xl:px-12">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-64 w-full" />
      </div>
    </div>
  )
}
