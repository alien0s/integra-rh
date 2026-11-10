import { useCallback, useEffect, useState } from 'react'

import type { ModuloVisibilidadeSetor } from '@/features/tabelas/types'
import { tabelasService } from '@/features/tabelas/services'

/**
 * Hook da seção "Visibilidade de módulos por setor" (tela Tabelas, ADMIN) —
 * mesma lógica de `useModulosVisibilidade`, mas a chave da matriz é
 * (moduloCodigo, setorId) em vez de (moduloCodigo, roleId). Combinada com a
 * visibilidade por papel por E lógico: o módulo só aparece pra quem o papel
 * E o setor liberam.
 */
export function useModulosVisibilidadeSetor() {
  const [overrides, setOverrides] = useState<ModuloVisibilidadeSetor[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      setOverrides(await tabelasService.getModulosVisibilidadeSetor())
    } catch {
      setError('Não foi possível carregar a visibilidade dos módulos por setor.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  /** Liga/desliga a visibilidade de um módulo para um setor. */
  async function alternar(moduloCodigo: string, setorId: string, valor: boolean) {
    const atualizado = await tabelasService.definirVisibilidadeModuloSetor(
      moduloCodigo,
      setorId,
      valor,
    )

    setOverrides((lista) => {
      const existe = lista.some(
        (o) => o.moduloCodigo === moduloCodigo && o.setorId === setorId,
      )
      return existe
        ? lista.map((o) =>
            o.moduloCodigo === moduloCodigo && o.setorId === setorId ? atualizado : o,
          )
        : [...lista, atualizado]
    })
  }

  return { overrides, isLoading, error, alternar }
}
