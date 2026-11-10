import { useCallback, useEffect, useState } from 'react'

import { presencaCultoService } from '../services/presencaCultoService'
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

  const [dados, setDados] = useState<MinhaPresenca | null>(null)
  const [ranking, setRanking] = useState<MeuRanking | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    setIsLoading(true)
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
