import { useCallback, useEffect, useState } from 'react'

import type { Usuario } from '@/features/usuarios/types'
import { peekUsuarios, usuariosService } from '@/features/usuarios/services'

export interface UsuariosPaginadoParams {
  page: number
  pageSize: number
  busca?: string
  setorIds?: string[]
  funcaoIds?: string[]
}

/**
 * Busca usuários paginados DE VERDADE no banco (`LIMIT`/`OFFSET` — ver
 * listUsuarios, apps/api/src/lib/usuarios.ts), pra visão em tabela de
 * Usuários não precisar carregar todo mundo só pra mostrar 10/25/50 por
 * vez. Refaz a busca sempre que página, tamanho de página, busca ou
 * filtros mudam — e também quando `refreshToken` muda (força recarregar a
 * MESMA página, ex.: depois de editar/excluir/importar um usuário).
 *
 * `setorIds`/`funcaoIds` viram uma chave (string) pro dependency array do
 * `useCallback` — arrays são uma referência nova a cada render do
 * componente que chama este hook, então depender deles diretamente
 * recarregaria a cada render, mesmo com o mesmo conteúdo.
 */
export function useUsuariosPaginado(
  { page, pageSize, busca, setorIds, funcaoIds }: UsuariosPaginadoParams,
  refreshToken: number,
) {
  // Já em cache pra essa página/filtro? Começa com o dado na mão — sem
  // isso, toda entrada na tabela piscava o skeleton à toa.
  const emCache = peekUsuarios({ page, pageSize, busca, setorIds, funcaoIds })
  const [usuarios, setUsuarios] = useState<Usuario[]>(emCache?.usuarios ?? [])
  const [total, setTotal] = useState(emCache?.total ?? 0)
  const [isLoading, setIsLoading] = useState(!emCache)
  const [error, setError] = useState<string | null>(null)

  const setorIdsChave = setorIds?.join(',') ?? ''
  const funcaoIdsChave = funcaoIds?.join(',') ?? ''

  const carregar = useCallback(async (signal?: AbortSignal) => {
    const cacheAtual = peekUsuarios({ page, pageSize, busca, setorIds, funcaoIds })
    if (cacheAtual) {
      setUsuarios(cacheAtual.usuarios)
      setTotal(cacheAtual.total)
      setIsLoading(false)
    } else {
      setIsLoading(true)
    }
    setError(null)
    try {
      const resultado = await usuariosService.getUsuarios({ page, pageSize, busca, setorIds, funcaoIds }, signal)
      if (signal?.aborted) return
      setUsuarios(resultado.usuarios)
      setTotal(resultado.total)
    } catch {
      // Cancelada por uma busca mais nova: não é erro, e quem responde é a nova.
      if (signal?.aborted) return
      setError('Não foi possível carregar os usuários.')
    } finally {
      if (!signal?.aborted) setIsLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pageSize, busca, setorIdsChave, funcaoIdsChave, refreshToken])

  // Digitou de novo ou trocou de página: cancela o pedido anterior, pra uma
  // resposta atrasada nunca sobrescrever a mais nova.
  useEffect(() => {
    const controle = new AbortController()
    carregar(controle.signal)
    return () => controle.abort()
  }, [carregar])

  return { usuarios, total, isLoading, error, recarregar: () => carregar() }
}
