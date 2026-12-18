import { useCallback, useEffect, useState } from 'react'

import { peekCalendario, peekEquipe, presencaCultoService } from '../services/presencaCultoService'
import type { DetalheMembro, MembroEquipe, TipoJustificativa } from '../types'

/**
 * Hook da aba "Equipe" (líder): membros com a contagem do mês, o detalhe de
 * um membro (calendário + resumo) e a justificativa em lote pela equipe.
 */
export function useEquipePresenca() {
  const agora = new Date()
  const [ano, setAno] = useState(agora.getFullYear())
  const [mes, setMes] = useState(agora.getMonth() + 1)

  // Já em cache? Começa com o dado na mão — sem isso, toda entrada na aba
  // piscava o skeleton à toa mesmo quando a resposta vinha da memória.
  const membrosEmCache = peekEquipe(ano, mes)
  const diasEmCache = peekCalendario(ano, mes)
  const emCache = membrosEmCache !== undefined && diasEmCache !== undefined

  const [membros, setMembros] = useState<MembroEquipe[]>(membrosEmCache ?? [])
  const [diasDeCulto, setDiasDeCulto] = useState<string[]>(
    diasEmCache?.map((d) => d.data) ?? [],
  )
  const [isLoading, setIsLoading] = useState(!emCache)
  const [error, setError] = useState<string | null>(null)

  const [membroId, setMembroId] = useState<string | null>(null)
  const [detalhe, setDetalhe] = useState<DetalheMembro | null>(null)
  const [carregandoDetalhe, setCarregandoDetalhe] = useState(false)

  const carregar = useCallback(async () => {
    const mCache = peekEquipe(ano, mes)
    const dCache = peekCalendario(ano, mes)
    if (mCache !== undefined && dCache !== undefined) {
      setMembros(mCache)
      setDiasDeCulto(dCache.map((d) => d.data))
      setIsLoading(false)
    } else {
      setIsLoading(true)
    }
    setError(null)
    try {
      const [lista, dias] = await Promise.all([
        presencaCultoService.equipe(ano, mes),
        presencaCultoService.calendario(ano, mes),
      ])
      setMembros(lista)
      setDiasDeCulto(dias.map((d) => d.data))
    } catch (e) {
      console.error('Erro ao carregar a equipe (presença no culto)', e)
      setError((e as Error).message)
    } finally {
      setIsLoading(false)
    }
  }, [ano, mes])

  const carregarDetalhe = useCallback(async () => {
    if (!membroId) {
      setDetalhe(null)
      return
    }
    setCarregandoDetalhe(true)
    try {
      setDetalhe(await presencaCultoService.membroEquipe(membroId, ano, mes))
    } catch (e) {
      console.error('Erro ao carregar o membro da equipe', e)
      setDetalhe(null)
    } finally {
      setCarregandoDetalhe(false)
    }
  }, [membroId, ano, mes])

  useEffect(() => {
    carregar()
  }, [carregar])

  useEffect(() => {
    carregarDetalhe()
  }, [carregarDetalhe])

  function irParaMes(delta: number) {
    const d = new Date(ano, mes - 1 + delta, 1)
    setAno(d.getFullYear())
    setMes(d.getMonth() + 1)
  }

  /** Justifica uma ou mais faltas (envia o anexo antes, se houver) e recarrega tudo. */
  async function justificar(
    presencaIds: string[],
    tipo: TipoJustificativa,
    texto: string,
    arquivo?: File | null,
  ) {
    const anexo = arquivo ? await presencaCultoService.enviarAnexo(arquivo) : null
    await presencaCultoService.justificarEquipe({
      presenca_ids: presencaIds,
      tipo_justificativa: tipo,
      justificativa_texto: texto,
      anexo,
    })
    await Promise.all([carregar(), carregarDetalhe()])
  }

  return {
    ano,
    mes,
    membros,
    diasDeCulto,
    isLoading,
    error,
    irParaMes,
    membroId,
    abrirMembro: setMembroId,
    fecharMembro: () => setMembroId(null),
    detalhe,
    carregandoDetalhe,
    justificar,
    recarregar: carregar,
  }
}
