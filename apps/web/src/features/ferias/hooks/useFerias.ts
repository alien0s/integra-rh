import { useCallback, useEffect, useState } from 'react'

import type { SolicitacaoFerias } from '@/features/ferias/types'
import {
  feriasService,
  peekSolicitacoes,
  type RegistrarFeriasManualInput,
} from '@/features/ferias/services'

/**
 * Hook da Visão geral: lista as solicitações (API) e aprova/recusa,
 * atualizando o item na lista local após a resposta do backend.
 *
 * `enabled=false` pula a busca — usado pelo COLABORADOR, que nem vê essa
 * aba (o backend também bloqueia GET /ferias pra ele; isso aqui só evita a
 * chamada desnecessária, já sabendo de antemão que vai dar 403).
 */
export function useFerias(enabled = true) {
  // Já em cache? Começa com a lista na mão — sem isso, toda entrada na aba
  // piscava o skeleton à toa mesmo quando a resposta vinha da memória.
  const emCache = peekSolicitacoes()
  const [solicitacoes, setSolicitacoes] = useState<SolicitacaoFerias[]>(emCache ?? [])
  const [isLoading, setIsLoading] = useState(enabled && !emCache)

  const carregar = useCallback(async () => {
    const cacheAtual = peekSolicitacoes()
    if (cacheAtual) {
      setSolicitacoes(cacheAtual)
      setIsLoading(false)
    } else {
      setIsLoading(true)
    }
    try {
      setSolicitacoes(await feriasService.getSolicitacoes())
    } catch (error) {
      console.error('Erro ao buscar solicitações de férias', error)
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (enabled) carregar()
  }, [enabled, carregar])

  /** 1ª etapa (gestor): aprova → AGUARDANDO_RH. Recarrega para refletir o progresso. */
  async function aprovar(id: string) {
    await feriasService.aprovar(id)
    await carregar()
  }

  /** 3ª etapa (Tesoureiro Assistente): confirma → APROVADA. Recarrega para refletir o progresso. */
  async function confirmar(id: string) {
    await feriasService.confirmar(id)
    await carregar()
  }

  /**
   * 2ª etapa (alternativa à aprovação): RH devolve uma sugestão de nova
   * data → AJUSTE_SUGERIDO. Recarrega para refletir o período proposto.
   */
  async function sugerirAjuste(id: string, dataInicioSugerida: string, motivo: string) {
    await feriasService.sugerirAjuste(id, { dataInicioSugerida, motivo })
    await carregar()
  }

  /**
   * O colaborador aceita o ajuste sugerido (caso raro aqui — normalmente
   * feito na aba Pessoal; suportado também na Visão geral pra quando o
   * próprio gestor/DP tem uma solicitação sua na lista).
   */
  async function aceitarAjuste(id: string) {
    await feriasService.aceitarAjuste(id)
    await carregar()
  }

  /** Recusa com justificativa e reflete no item. */
  async function rejeitar(id: string, motivo: string) {
    await feriasService.recusar(id, motivo)
    setSolicitacoes((atual) =>
      atual.map((s) =>
        s.id === id ? { ...s, status: 'REJEITADA', motivoRejeicao: motivo } : s,
      ),
    )
  }

  /** Cancela e reflete no item (RH/Assistente/ADMIN). */
  async function cancelar(id: string, motivo?: string | null) {
    await feriasService.cancelar(id, motivo)
    setSolicitacoes((atual) =>
      atual.map((s) => (s.id === id ? { ...s, status: 'CANCELADA' } : s)),
    )
  }

  /**
   * RH/Admin registra manualmente férias/folga já ocorridas (histórico).
   * Recarrega a lista pra já entrar ordenada e refletir o saldo atualizado.
   */
  async function registrarManual(input: RegistrarFeriasManualInput) {
    await feriasService.registrarManual(input)
    await carregar()
  }

  /**
   * Exclui definitivamente uma solicitação — só ADMIN (o backend libera as
   * duas travas, dono e status CANCELADO, só pra ele; ver excluirSolicitacao
   * em apps/api/src/lib/ferias.ts). Usado na Visão geral pra limpar um
   * lançamento errado sem depender do dono cancelar primeiro.
   */
  async function excluir(id: string) {
    await feriasService.excluir(id)
    setSolicitacoes((atual) => atual.filter((s) => s.id !== id))
  }

  /**
   * Corrige a data de uma férias já aprovada (ex.: divergência com o APS —
   * ver situacaoAps). Recarrega porque situacaoAps é recalculado pelo
   * backend a partir da nova data, não dá pra refletir localmente.
   */
  async function corrigirDatas(id: string, dataInicio: string, dataFim: string) {
    await feriasService.corrigirDatas(id, dataInicio, dataFim)
    await carregar()
  }

  return {
    solicitacoes,
    isLoading,
    aprovar,
    confirmar,
    sugerirAjuste,
    aceitarAjuste,
    rejeitar,
    cancelar,
    registrarManual,
    excluir,
    corrigirDatas,
    recarregar: carregar,
  }
}
