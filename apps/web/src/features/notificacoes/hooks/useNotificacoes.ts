import { useCallback, useEffect, useMemo, useState } from 'react'

import { toast } from '@/hooks/use-toast'
import type { Notificacao } from '@/features/notificacoes/types'
import { notificacoesService } from '@/features/notificacoes/services'
import { assinarNotificacoes } from '@/features/notificacoes/lib/notificacaoStream'
import { feriasService } from '@/features/ferias/services'
import { cursosService } from '@/features/cursos/services'

/**
 * Fallback (SSE é a via principal): polling mais espaçado, só como rede de
 * segurança caso a conexão em tempo real caia/proxy bufferize.
 */
const INTERVALO_POLLING_MS = 60_000

/**
 * Hook das notificações do usuário logado (API): lista, contagem de não-lidas,
 * marcar todas como lidas e responder às acionáveis (Aprovar/Recusar).
 *
 * Tempo real via **SSE** (`GET /notificacoes/stream`): o backend empurra um
 * evento assim que uma notificação é criada (aprovação do gestor, confirmação
 * do Tesoureiro Assistente, recusa, cancelamento…) e aqui refazemos a busca na hora. Um polling
 * silencioso de 60s serve de fallback (pausa com aba oculta, refetch ao focar).
 */
export function useNotificacoes() {
  const [notificacoes, setNotificacoes] = useState<Notificacao[]>([])
  const [isLoading, setIsLoading] = useState(true)

  const carregar = useCallback(async (silencioso = false) => {
    if (!silencioso) setIsLoading(true)
    try {
      setNotificacoes(await notificacoesService.getNotificacoes())
    } catch (error) {
      console.error('Erro ao carregar notificações', error)
    } finally {
      if (!silencioso) setIsLoading(false)
    }
  }, [])

  // Carga inicial (com indicador de loading).
  useEffect(() => {
    carregar()
  }, [carregar])

  // Tempo real via SSE (conexão compartilhada — ver notificacaoStream.ts):
  // ao receber o gatilho, refaz a busca silenciosamente.
  useEffect(() => {
    return assinarNotificacoes(() => carregar(true))
  }, [carregar])

  // Polling silencioso + pausa com aba oculta + refetch ao focar.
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

  const naoLidas = useMemo(
    () => notificacoes.filter((n) => !n.lida).length,
    [notificacoes],
  )

  function definirLidas(ids: Set<string>, lida: boolean) {
    setNotificacoes((anteriores) =>
      anteriores.map((n) => (ids.has(n.id) ? { ...n, lida } : n)),
    )
  }

  /** Marca todas como lidas na hora; se a API falhar, desfaz e avisa. */
  async function marcarTodasComoLidas() {
    const ids = new Set(notificacoes.filter((n) => !n.lida).map((n) => n.id))
    if (ids.size === 0) return
    definirLidas(ids, true)
    try {
      await notificacoesService.marcarTodasLidas()
    } catch {
      definirLidas(ids, false)
      toast({
        title: 'Não foi possível marcar as notificações como lidas',
        description: 'Tente de novo em instantes.',
        variant: 'destructive',
      })
    }
  }

  /** Marca UMA como lida (ao clicar ou agir na notificação). */
  async function marcarComoLida(id: string) {
    if (notificacoes.find((n) => n.id === id)?.lida) return
    const ids = new Set([id])
    definirLidas(ids, true)
    try {
      await notificacoesService.marcarLida(id)
    } catch {
      // Sem aviso: foi efeito de um clique em outra ação. Volta a "não lida".
      definirLidas(ids, false)
    }
  }

  /**
   * Age no recurso de origem da notificação (férias ou Cursos e
   * Qualificações) e recarrega. Em férias, "aprovar" respeita a ETAPA: card
   * do gestor (…_SOLICITADA) aprova a 1ª etapa; RH (…_AGUARDA_RH)
   * aprova a 2ª; Assistente (…_AGUARDA_ASSISTENTE) confirma a 3ª. Em Cursos e Qualificações é uma etapa só (RH). A recusa
   * sempre exige um motivo.
   */
  async function agirNaReferencia(
    id: string,
    decisao: 'aprovar' | 'recusar',
    motivo?: string,
  ) {
    const alvo = notificacoes.find((n) => n.id === id)
    if (!alvo?.referenciaId) return

    const motivoRecusa = motivo?.trim() || 'Recusado'
    if (alvo.referenciaTabela === 'ferias_solicitacoes') {
      if (decisao === 'aprovar') {
        if (alvo.tipo?.endsWith('_AGUARDA_ASSISTENTE')) {
          await feriasService.confirmar(alvo.referenciaId)
        } else {
          await feriasService.aprovar(alvo.referenciaId)
        }
      } else {
        await feriasService.recusar(alvo.referenciaId, motivoRecusa)
      }
    } else if (alvo.referenciaTabela === 'qualificacoes_academicas') {
      if (decisao === 'aprovar') await cursosService.aprovarFormacao(alvo.referenciaId)
      else await cursosService.recusarFormacao(alvo.referenciaId, motivoRecusa)
    } else if (alvo.referenciaTabela === 'qualificacoes_cursos') {
      if (decisao === 'aprovar') await cursosService.aprovarCurso(alvo.referenciaId)
      else await cursosService.recusarCurso(alvo.referenciaId, motivoRecusa)
    } else if (alvo.referenciaTabela === 'qualificacoes_idiomas') {
      if (decisao === 'aprovar') await cursosService.aprovarIdioma(alvo.referenciaId)
      else await cursosService.recusarIdioma(alvo.referenciaId, motivoRecusa)
    }
    await marcarComoLida(id)
    await carregar()
  }

  const aprovar = (id: string) => agirNaReferencia(id, 'aprovar')
  const recusar = (id: string, motivo?: string) =>
    agirNaReferencia(id, 'recusar', motivo)

  return {
    notificacoes,
    isLoading,
    naoLidas,
    marcarTodasComoLidas,
    marcarComoLida,
    aprovar,
    recusar,
  }
}
