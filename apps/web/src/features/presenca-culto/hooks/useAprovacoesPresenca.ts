import { useCallback, useEffect, useState } from 'react'

import { peekAprovacoes, peekMinhasAprovacoes, presencaCultoService } from '../services/presencaCultoService'
import type { AcaoFinal, AcaoLider, Etapa, Justificativa, MinhasAprovacoes } from '../types'

export type ModoAnalise = 'lider' | 'final' | 'leitura'

/**
 * Hook da aba "Aprovações": a fila do que espera a minha decisão (como líder
 * e como aprovador final) e, pra RH/Admin/Tesoureiro, a visão geral do mês
 * com filtro por etapa.
 */
export function useAprovacoesPresenca(visaoGeral: boolean) {
  // Já em cache? Começa com o dado na mão — sem isso, toda entrada na aba
  // piscava o skeleton à toa mesmo quando a resposta vinha da memória.
  const filaEmCache = peekMinhasAprovacoes()
  const [fila, setFila] = useState<MinhasAprovacoes>(filaEmCache ?? { lider: [], final: [] })
  const [carregandoFila, setCarregandoFila] = useState(!filaEmCache)
  const [erroFila, setErroFila] = useState<string | null>(null)

  const agora = new Date()
  const [ano, setAno] = useState(agora.getFullYear())
  const [mes, setMes] = useState(agora.getMonth() + 1)
  const [etapa, setEtapa] = useState<Etapa | ''>('')
  const geralEmCache = peekAprovacoes(ano, mes, etapa || undefined)
  const [geral, setGeral] = useState<Justificativa[]>(geralEmCache ?? [])
  const [carregandoGeral, setCarregandoGeral] = useState(visaoGeral && !geralEmCache)

  const carregarFila = useCallback(async () => {
    const cacheAtual = peekMinhasAprovacoes()
    if (cacheAtual) {
      setFila(cacheAtual)
      setCarregandoFila(false)
    } else {
      setCarregandoFila(true)
    }
    setErroFila(null)
    try {
      setFila(await presencaCultoService.minhasAprovacoes())
    } catch (e) {
      console.error('Erro ao carregar as aprovações (presença no culto)', e)
      setErroFila((e as Error).message)
    } finally {
      setCarregandoFila(false)
    }
  }, [])

  const carregarGeral = useCallback(async () => {
    if (!visaoGeral) return
    const cacheAtual = peekAprovacoes(ano, mes, etapa || undefined)
    if (cacheAtual) {
      setGeral(cacheAtual)
      setCarregandoGeral(false)
    } else {
      setCarregandoGeral(true)
    }
    try {
      setGeral(await presencaCultoService.aprovacoes(ano, mes, etapa || undefined))
    } catch (e) {
      console.error('Erro ao carregar a visão geral (presença no culto)', e)
      setGeral([])
    } finally {
      setCarregandoGeral(false)
    }
  }, [visaoGeral, ano, mes, etapa])

  useEffect(() => {
    carregarFila()
  }, [carregarFila])

  useEffect(() => {
    carregarGeral()
  }, [carregarGeral])

  function irParaMes(delta: number) {
    const d = new Date(ano, mes - 1 + delta, 1)
    setAno(d.getFullYear())
    setMes(d.getMonth() + 1)
  }

  /** Registra a decisão e recarrega a fila e a visão geral. */
  async function decidir(
    registroId: string,
    modo: Exclude<ModoAnalise, 'leitura'>,
    acao: AcaoLider | AcaoFinal,
    comentario?: string,
  ) {
    if (modo === 'lider') {
      await presencaCultoService.decisaoLider(registroId, acao as AcaoLider, comentario)
    } else {
      await presencaCultoService.decisaoFinal(registroId, acao as AcaoFinal, comentario)
    }
    await Promise.all([carregarFila(), carregarGeral()])
  }

  return {
    fila,
    totalPendentes: fila.lider.length + fila.final.length,
    carregandoFila,
    erroFila,
    ano,
    mes,
    etapa,
    setEtapa,
    irParaMes,
    geral,
    carregandoGeral,
    decidir,
  }
}
