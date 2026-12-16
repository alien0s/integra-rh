import { useCallback, useEffect, useState } from 'react'

import { toast } from '@/hooks/use-toast'
import type { ModuloVisibilidade } from '@/features/tabelas/types'
import { tabelasService } from '@/features/tabelas/services'

/**
 * Hook da seção "Visibilidade de módulos" (tela Tabelas, ADMIN): carrega as
 * exceções cadastradas (tabela esparsa — ausência de uma combinação módulo+
 * papel = visível e sem cadeado, defaults) e expõe `alternar` para ligar/
 * desligar uma célula da matriz — `visivel` (enxerga o módulo) ou
 * `liberadoAntecipado` (sem cadeado durante o lançamento beta) — mudando na
 * hora e voltando atrás, com aviso, se a API recusar.
 */
export function useModulosVisibilidade() {
  const [overrides, setOverrides] = useState<ModuloVisibilidade[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      setOverrides(await tabelasService.getModulosVisibilidade())
    } catch {
      setError('Não foi possível carregar a visibilidade dos módulos.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  /** Liga/desliga uma das duas exceções (visivel/liberadoAntecipado) de um módulo para um papel. */
  async function alternar(
    moduloCodigo: string,
    roleId: string,
    campo: 'visivel' | 'liberadoAntecipado',
    valor: boolean,
  ) {
    function definir(novoValor: boolean) {
      setOverrides((lista) => {
        const existe = lista.some(
          (o) => o.moduloCodigo === moduloCodigo && o.roleId === roleId,
        )
        return existe
          ? lista.map((o) =>
              o.moduloCodigo === moduloCodigo && o.roleId === roleId
                ? { ...o, [campo]: novoValor }
                : o,
            )
          : [
              ...lista,
              {
                moduloCodigo,
                roleId,
                roleCodigo: '',
                roleNome: '',
                // Padrões de quem não tem exceção cadastrada.
                visivel: true,
                liberadoAntecipado: false,
                [campo]: novoValor,
              },
            ]
      })
    }

    definir(valor)
    try {
      if (campo === 'visivel') {
        await tabelasService.definirVisibilidadeModulo(moduloCodigo, roleId, valor)
      } else {
        await tabelasService.definirLiberadoAntecipadoModulo(moduloCodigo, roleId, valor)
      }
    } catch (erro) {
      definir(!valor)
      toast({
        title: 'Não foi possível salvar a alteração',
        description: erro instanceof Error ? erro.message : 'Tente de novo em instantes.',
        variant: 'destructive',
      })
    }
  }

  return { overrides, isLoading, error, alternar }
}
