import { useCallback, useEffect, useState } from 'react'

import type { PresencaResumo } from '@/features/usuarios/types'
import { usuariosService } from '@/features/usuarios/services'

/** Atualização do card "online" — não precisa ser tão frequente quanto o heartbeat. */
const INTERVALO_POLLING_MS = 30_000

const VAZIO: PresencaResumo = { online: [], ultimosOnline: [], entraramHoje: 0 }

/**
 * Resumo de presença pro card acima da tabela de Usuários. Busca ao montar +
 * polling silencioso (pausa com aba oculta, refetch ao focar) — mesmo padrão
 * de useNotificacoes.ts.
 */
export function useUsuariosOnline() {
  const [resumo, setResumo] = useState<PresencaResumo>(VAZIO)
  const [isLoading, setIsLoading] = useState(true)

  const carregar = useCallback(async (silencioso = false) => {
    if (!silencioso) setIsLoading(true)
    try {
      setResumo(await usuariosService.getPresencaResumo())
    } catch (error) {
      console.error('Erro ao carregar resumo de presença', error)
    } finally {
      if (!silencioso) setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') carregar(true)
    }, INTERVALO_POLLING_MS)

    function aoFocar() {
      if (document.visibilityState === 'visible') carregar(true)
    }
    document.addEventListener('visibilitychange', aoFocar)

    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', aoFocar)
    }
  }, [carregar])

  return { ...resumo, isLoading }
}
