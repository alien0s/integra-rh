import { memo } from 'react'

import { MODULOS_SIDEBAR } from '@/features/app/components/AppSidebar'
import { BlocosSkeleton } from '@/components/lista-skeleton'
import { Switch } from '@/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useModulosVisibilidade, useModulosVisibilidadeSetor } from '@/features/tabelas/hooks'
import type { Papel, Setor } from '@/features/tabelas/types'

/**
 * Uma matriz "módulo × coluna" (papel ou setor): um switch por célula.
 * `travada(coluna)`, se informado, marca a célula como sempre ligada e
 * desabilitada (usado pra ADMIN, que sempre vê tudo).
 */
function MatrizModuloColuna<T>({
  colunas,
  colunaId,
  colunaLabel,
  travada,
  valorPara,
  onToggle,
}: {
  colunas: T[]
  colunaId: (coluna: T) => string
  colunaLabel: (coluna: T) => string
  travada?: (coluna: T) => boolean
  valorPara: (moduloCodigo: string, id: string) => boolean
  onToggle: (moduloCodigo: string, id: string, valor: boolean) => void
}) {
  return (
    <div className="scrollbar-thin overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="h-11 px-4">Módulo</TableHead>
            {colunas.map((coluna) => (
              <TableHead key={colunaId(coluna)} className="h-11 w-24 text-center">
                {colunaLabel(coluna)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {MODULOS_SIDEBAR.map((modulo) => (
            <TableRow key={modulo.moduloCodigo} className="hover:bg-muted/50">
              <TableCell className="px-4 py-3 font-medium">{modulo.title}</TableCell>
              {colunas.map((coluna) => {
                const id = colunaId(coluna)
                const ehTravada = travada?.(coluna) ?? false
                return (
                  <TableCell key={id} className="text-center">
                    <Switch
                      checked={ehTravada || valorPara(modulo.moduloCodigo, id)}
                      disabled={ehTravada}
                      onCheckedChange={(valor) => onToggle(modulo.moduloCodigo, id, valor)}
                    />
                  </TableCell>
                )
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

/**
 * Três matrizes "módulo × coluna" (tela Tabelas, ADMIN), cada uma com UM
 * switch por célula:
 *
 * - Visibilidade por papel: decide quem vê cada item do sidebar e acessa a
 *   rota correspondente (ver moduloLiberado em features/auth/lib/modulos.ts).
 *   Célula marcada (sem exceção cadastrada) = visível, é o padrão; desmarcar
 *   grava uma negação explícita (modulos_visibilidade.visivel = FALSE).
 * - Visibilidade por setor: mesma ideia, mas pelo setor do usuário em vez do
 *   papel. As DUAS visibilidades valem ao mesmo tempo (E lógico): um módulo
 *   só aparece pra alguém se o papel dessa pessoa permitir E o setor dela
 *   também permitir. Útil pra, por exemplo, abrir um módulo pro papel
 *   COLABORADOR só no setor que vai usá-lo.
 * - Liberação antecipada: enquanto o lançamento beta estiver ativo, todo
 *   módulo aparece com cadeado ("em desenvolvimento") pra quem não foi
 *   liberado aqui — o cadeado depende diretamente deste switch (ligado = sem
 *   cadeado; desligado, o padrão, = continua com cadeado). Só importa pra
 *   quem já é visível nas duas matrizes de visibilidade acima. Essa, por
 *   enquanto, só existe por papel.
 *
 * ADMIN sempre vê/acessa tudo sem cadeado, independente desta tela — a
 * coluna ADMIN aparece travada marcada nas matrizes por papel pra não
 * sugerir o contrário.
 *
 * `memo`: são ~500 switches, e a tela Tabelas renderiza de novo a cada troca
 * de aba ou letra digitada em qualquer uma das outras abas.
 */
export const ModulosVisibilidadeAdmin = memo(function ModulosVisibilidadeAdmin({
  papeis,
  setores,
}: {
  papeis: Papel[]
  setores: Setor[]
}) {
  const papelState = useModulosVisibilidade()
  const setorState = useModulosVisibilidadeSetor()

  function encontrarPorPapel(moduloCodigo: string, roleId: string) {
    return papelState.overrides.find(
      (o) => o.moduloCodigo === moduloCodigo && o.roleId === roleId,
    )
  }

  function encontrarPorSetor(moduloCodigo: string, setorId: string) {
    return setorState.overrides.find(
      (o) => o.moduloCodigo === moduloCodigo && o.setorId === setorId,
    )
  }

  const error = papelState.error ?? setorState.error
  const isLoading = papelState.isLoading || setorState.isLoading

  if (error) {
    return <p className="py-6 text-center text-sm text-destructive">{error}</p>
  }
  if (isLoading) {
    return (
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-6">
        <BlocosSkeleton quantidade={10} blocoClassName="h-11" />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-6">
        <div>
          <h3 className="text-base font-semibold">Visibilidade de módulos por papel</h3>
          <p className="text-sm text-muted-foreground">
            Decide quais papéis veem cada item do menu e conseguem acessar a página
            correspondente.
          </p>
        </div>
        <MatrizModuloColuna
          colunas={papeis}
          colunaId={(papel) => papel.id}
          colunaLabel={(papel) => papel.nome}
          travada={(papel) => papel.codigo === 'ADMIN'}
          valorPara={(moduloCodigo, roleId) => encontrarPorPapel(moduloCodigo, roleId)?.visivel ?? true}
          onToggle={(moduloCodigo, roleId, valor) =>
            papelState.alternar(moduloCodigo, roleId, 'visivel', valor)
          }
        />
      </div>

      <div className="flex flex-col gap-3 rounded-xl border bg-card p-6">
        <div>
          <h3 className="text-base font-semibold">Visibilidade de módulos por setor</h3>
          <p className="text-sm text-muted-foreground">
            Decide quais setores veem cada item do menu e conseguem acessar a página
            correspondente — vale JUNTO com a matriz por papel acima: o módulo só aparece se as
            duas liberarem. Deixe tudo marcado pra um setor que não precisa de restrição própria.
          </p>
        </div>
        <MatrizModuloColuna
          colunas={setores}
          colunaId={(setor) => setor.id}
          colunaLabel={(setor) => setor.nome}
          valorPara={(moduloCodigo, setorId) => encontrarPorSetor(moduloCodigo, setorId)?.visivel ?? true}
          onToggle={(moduloCodigo, setorId, valor) =>
            setorState.alternar(moduloCodigo, setorId, valor)
          }
        />
      </div>

      <div className="flex flex-col gap-3 rounded-xl border bg-card p-6">
        <div>
          <h3 className="text-base font-semibold">Liberação antecipada (lançamento beta)</h3>
          <p className="text-sm text-muted-foreground">
            Enquanto o lançamento estiver restrito, os módulos aparecem com cadeado — ainda em
            desenvolvimento pra quem não foi liberado aqui. Marque pra liberar o acesso
            antecipadamente a um papel, mesmo com o lançamento geral ainda bloqueado.
          </p>
        </div>
        <MatrizModuloColuna
          colunas={papeis}
          colunaId={(papel) => papel.id}
          colunaLabel={(papel) => papel.nome}
          travada={(papel) => papel.codigo === 'ADMIN'}
          valorPara={(moduloCodigo, roleId) =>
            encontrarPorPapel(moduloCodigo, roleId)?.liberadoAntecipado ?? false
          }
          onToggle={(moduloCodigo, roleId, valor) =>
            papelState.alternar(moduloCodigo, roleId, 'liberadoAntecipado', valor)
          }
        />
      </div>
    </div>
  )
})
