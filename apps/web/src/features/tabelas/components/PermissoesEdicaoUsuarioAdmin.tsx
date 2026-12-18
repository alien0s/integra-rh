import { Switch } from '@/components/ui/switch'
import { BlocosSkeleton } from '@/components/lista-skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { toast } from '@/hooks/use-toast'
import { usePermissoesEdicaoUsuario } from '@/features/tabelas/hooks'
import type { Papel } from '@/features/tabelas/types'

/**
 * Permissão de edição do cadastro de OUTROS usuários, por papel e campo a
 * campo (Sistema → Permissões, ADMIN). Marcado = o papel pode alterar aquele
 * campo na tela de Usuários; a API recusa (403) o que não estiver marcado.
 * ADMIN sempre pode tudo (coluna travada). Ninguém edita o próprio cadastro
 * por aqui, e só ADMIN concede/altera o papel ADMIN.
 */
export function PermissoesEdicaoUsuarioAdmin({ papeis }: { papeis: Papel[] }) {
  const { campos, isLoading, error, podeEditar, alternar } = usePermissoesEdicaoUsuario()

  async function onToggle(campoCodigo: string, roleId: string, valor: boolean) {
    try {
      await alternar(campoCodigo, roleId, valor)
    } catch (e) {
      toast({
        title: 'Falha ao salvar a permissão',
        description: e instanceof Error ? e.message : 'Erro desconhecido.',
        variant: 'destructive',
      })
    }
  }

  if (error) return <p className="py-6 text-center text-sm text-destructive">{error}</p>
  if (isLoading) {
    return (
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-6">
        <BlocosSkeleton quantidade={10} blocoClassName="h-11" />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-6">
      <div>
        <h3 className="text-base font-semibold">Permissão de edição de usuários por papel</h3>
        <p className="text-sm text-muted-foreground">
          Marque quais campos do cadastro de outros usuários cada papel pode alterar na tela de
          Usuários. Desmarcado = não pode. ADMIN sempre pode tudo. Ninguém edita o próprio cadastro
          por aqui, e só um ADMIN concede ou altera o papel ADMIN. A mudança vale na hora para a API e
          aparece na tela da pessoa no próximo login.
        </p>
      </div>
      <div className="scrollbar-thin overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="h-11 px-4">Campo</TableHead>
              {papeis.map((papel) => (
                <TableHead key={papel.id} className="h-11 w-24 text-center">
                  {papel.nome}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {campos.map((campo) => (
              <TableRow key={campo.codigo} className="hover:bg-muted/50">
                <TableCell className="px-4 py-3 font-medium">{campo.nome}</TableCell>
                {papeis.map((papel) => {
                  const admin = papel.codigo === 'ADMIN'
                  return (
                    <TableCell key={papel.id} className="text-center">
                      <Switch
                        checked={admin || podeEditar(campo.codigo, papel.id)}
                        disabled={admin}
                        aria-label={`${papel.nome} pode editar ${campo.nome}`}
                        onCheckedChange={(valor) => onToggle(campo.codigo, papel.id, valor)}
                      />
                    </TableCell>
                  )
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
