import { useCallback, useEffect, useState } from 'react'

import { peekMeuRanking, peekMinha, presencaCultoService } from '../services/presencaCultoService'
import type { MeuRanking, MinhaPresenca, TipoJustificativa } from '../types'

/**
 * Hook da aba "Minha presença": registros + resumo + dias de culto do mês
 * escolhido, minha posição no período vigente, e a ação de justificar
 * (envia o anexo, justifica e recarrega).
 */
export function useMinhaPresenca() {
  const agora = new Date()
  const [ano, setAno] = useState(agora.getFullYear())
  const [mes, setMes] = useState(agora.getMonth() + 1)

  // Já em cache? Começa com o dado na mão — sem isso, toda entrada na aba
  // piscava o skeleton à toa mesmo quando a resposta vinha da memória.
  const dadosEmCache = peekMinha(ano, mes)
  const rankingEmCache = peekMeuRanking()
  const emCache = dadosEmCache !== undefined && rankingEmCache !== undefined

  const [dados, setDados] = useState<MinhaPresenca | null>(dadosEmCache ?? null)
  const [ranking, setRanking] = useState<MeuRanking | null>(rankingEmCache ?? null)
  const [isLoading, setIsLoading] = useState(!emCache)
  const [error, setError] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    const dCache = peekMinha(ano, mes)
    const rCache = peekMeuRanking()
    if (dCache !== undefined && rCache !== undefined) {
      setDados(dCache)
      setRanking(rCache)
      setIsLoading(false)
    } else {
      setIsLoading(true)
    }
    setError(null)
    try {
      const [mensal, meuRanking] = await Promise.all([
        presencaCultoService.minha(ano, mes),
        presencaCultoService.meuRanking().catch(() => null),
      ])
      setDados(mensal)
      setRanking(meuRanking)
    } catch (e) {
      console.error('Erro ao carregar a presença no culto', e)
      setError((e as Error).message)
    } finally {
      setIsLoading(false)
    }
  }, [ano, mes])

  useEffect(() => {
    carregar()
  }, [carregar])

  /** Anda pelos meses (-1 anterior, +1 próximo). */
  function irParaMes(delta: number) {
    const d = new Date(ano, mes - 1 + delta, 1)
    setAno(d.getFullYear())
    setMes(d.getMonth() + 1)
  }

  /** Envia o anexo (se houver), justifica a falta e recarrega. */
  async function justificar(
    registroId: string,
    tipo: TipoJustificativa,
    texto: string,
    arquivo?: File | null,
  ) {
    const anexo = arquivo ? await presencaCultoService.enviarAnexo(arquivo) : null
    await presencaCultoService.justificar(registroId, {
      tipo_justificativa: tipo,
      justificativa_texto: texto,
      anexo,
    })
    await carregar()
  }

  return { ano, mes, dados, ranking, isLoading, error, irParaMes, justificar, recarregar: carregar }
}
