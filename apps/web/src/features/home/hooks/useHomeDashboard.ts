import { useCallback, useEffect, useState } from 'react'

import { assinarNotificacoes } from '@/features/notificacoes/lib/notificacaoStream'
import { definirCache, invalidarCache, obterCache } from '@/lib/cache-leitura'
import { homeService } from '../services'
import type { DashboardData } from '../types'

const CHAVE_CACHE = 'home:dashboard'

/**
 * Hook do dashboard (Home) — busca os dados (comunicados, férias e
 * aniversariantes reais, ver services/homeService.ts). Expõe `recarregar`
 * pra atualizar depois de uma ação (ex.: criar um comunicado).
 *
 * Dentro da janela do cache (ver cache-leitura.ts), reabrir a página não bate
 * na API de novo — por isso `recarregar` (chamado pelas telas de comunicado
 * logo após criar/remover um anúncio) invalida antes de buscar, garantindo
 * que a ação em questão já apareça na hora, e não só depois do cache vencer.
 *
 * O card de férias se atualiza em TEMPO REAL via a mesma conexão SSE do sino
 * de notificações (ver notificacaoStream.ts) — toda aprovação/confirmação/
 * recusa/cancelamento de férias já emite uma notificação pro próprio
 * colaborador (ver ferias.routes.ts), então não precisa de um canal próprio
 * nem de polling: só reage ao mesmo gatilho que já existe. Ao chegar,
 * busca SÓ o status de férias (não o dashboard inteiro) — comunicados e
 * aniversariantes não mudam por causa de uma ação de férias, então refazer
 * as 3 consultas de novo seria bater no banco à toa.
 */
export function useHomeDashboard() {
  // Já em cache? Começa com o dado na mão — sem isso, toda entrada na Home
  // piscava o skeleton por uma fração de segundo mesmo quando a resposta
  // vinha da memória, na hora, sem bater no backend.
  const emCache = obterCache<DashboardData>(CHAVE_CACHE)
  const [data, setData] = useState<DashboardData | null>(emCache ?? null)
  const [isLoading, setIsLoading] = useState(!emCache)

  const carregar = useCallback(async (opcoes?: { forcarRede?: boolean }) => {
    if (opcoes?.forcarRede) invalidarCache(CHAVE_CACHE)
    const cacheAtual = obterCache<DashboardData>(CHAVE_CACHE)
    if (cacheAtual) {
      setData(cacheAtual)
      setIsLoading(false)
    } else {
      setIsLoading(true)
    }
    try {
      setData(await homeService.getDashboardData())
    } catch (error) {
      console.error('Erro ao buscar dados do dashboard', error)
    } finally {
      setIsLoading(false)
    }
  }, [])

  const atualizarFerias = useCallback(async () => {
    try {
      const ferias = await homeService.getFeriasStatus()
      setData((atual) => {
        if (!atual) return atual
        const atualizado = { ...atual, ferias }
        // Mantém o cache do dashboard coerente com o que a tela já mostra —
        // senão um remount dentro da janela do cache voltaria a mostrar o
        // status de férias de antes do SSE.
        definirCache(CHAVE_CACHE, atualizado)
        return atualizado
      })
    } catch (error) {
      console.error('Erro ao atualizar o status de férias', error)
    }
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  useEffect(() => {
    return assinarNotificacoes(() => atualizarFerias())
  }, [atualizarFerias])

  /** Força uma busca de verdade (ignora o cache) — usado após criar/remover um comunicado. */
  const recarregar = useCallback(() => carregar({ forcarRede: true }), [carregar])

  return { data, isLoading, recarregar }
}