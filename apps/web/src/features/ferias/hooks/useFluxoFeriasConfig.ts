import { useCallback, useEffect, useState } from 'react'

import type { EtapaFluxo, FluxoPapelPorEtapa } from '../types'
import { fluxoFeriasConfigService } from '../services'

/**
 * Hook da tela "Fluxo de aprovação" (ADMIN, módulo Férias): carrega as
 * exceções de papel por grupo de entidade, de todas as etapas (tabela
 * esparsa — ausência de linha = comportamento padrão), e expõe
 * `definir`/`removerPapel`/`remover`, atualizando o estado local com a
 * resposta da API.
 */
export function useFluxoFeriasConfig() {
  const [config, setConfig] = useState<FluxoPapelPorEtapa[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      setConfig(await fluxoFeriasConfigService.listar())
    } catch {
      setError('Não foi possível carregar a configuração do fluxo.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  /** PENDENTE: soma um papel à exigência (nunca substitui outro já somado). Demais: substitui o decisor único. */
  async function definir(grupo: string, etapa: EtapaFluxo, papelId: string) {
    const atualizado = await fluxoFeriasConfigService.definir(grupo, etapa, papelId)
    setConfig((lista) => {
      if (etapa === 'PENDENTE') {
        const existe = lista.some((o) => o.id === atualizado.id)
        return existe ? lista.map((o) => (o.id === atualizado.id ? atualizado : o)) : [...lista, atualizado]
      }
      const existe = lista.some((o) => o.grupo === grupo && o.etapa === etapa)
      return existe
        ? lista.map((o) => (o.grupo === grupo && o.etapa === etapa ? atualizado : o))
        : [...lista, atualizado]
    })
  }

  /** Remove UM papel específico (ex.: desmarcar Coordenador da 1ª etapa). */
  async function removerPapel(grupo: string, etapa: EtapaFluxo, papelId: string) {
    await fluxoFeriasConfigService.removerPapel(grupo, etapa, papelId)
    setConfig((lista) => lista.filter((o) => !(o.grupo === grupo && o.etapa === etapa && o.papelId === papelId)))
  }

  /** Reseta a etapa inteira pro padrão daquele grupo. */
  async function remover(grupo: string, etapa: EtapaFluxo) {
    await fluxoFeriasConfigService.remover(grupo, etapa)
    setConfig((lista) => lista.filter((o) => !(o.grupo === grupo && o.etapa === etapa)))
  }

  return { config, isLoading, error, definir, removerPapel, remover }
}
