import { useCallback, useEffect, useState } from 'react'

import { useAuthUser } from '@/features/auth/hooks'
import type { AtualizarUsuarioInput, Usuario } from '@/features/usuarios/types'
import { usuariosService } from '@/features/usuarios/services'

/**
 * Cache em memória (nível de módulo) da lista de usuários.
 *
 * A tela de Usuários remonta toda vez que se sai e volta (ex.: abrir o
 * perfil de alguém e clicar em "voltar") — sem cache, cada volta bateria na
 * API de novo e mostraria o skeleton na hora. Com o cache, o remount já
 * devolve os dados na hora e só revalida em segundo plano (sem "loading").
 *
 * Escopado por `viewerId`: GET /usuarios mascara campos sensíveis conforme o
 * papel de quem pede (ver `mascararCamposSensiveis` na API) — trocar de
 * usuário no mesmo navegador não pode reaproveitar o cache de outra
 * identidade.
 */
let cache: { viewerId: string; usuarios: Usuario[] } | null = null

/** Limpa o cache da lista de usuários (ex.: ao sair). */
export function limparCacheUsuarios() {
  cache = null
}

/**
 * Hook que busca a lista de usuários na API.
 * Retorna os dados, o estado de carregamento e um eventual erro.
 */
export function useUsuarios() {
  const viewerId = useAuthUser()?.id ?? null
  const emCache = cache && cache.viewerId === viewerId ? cache.usuarios : null

  const [usuarios, setUsuarios] = useState<Usuario[]>(emCache ?? [])
  // Só mostra "carregando" no primeiro fetch (sem cache); revalidação é silenciosa.
  const [isLoading, setIsLoading] = useState(!emCache)
  const [error, setError] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    const cacheAtual = cache && cache.viewerId === viewerId ? cache.usuarios : null
    if (cacheAtual) {
      setUsuarios(cacheAtual)
      setIsLoading(false)
    } else {
      setIsLoading(true)
    }
    setError(null)
    try {
      const data = await usuariosService.getUsuarios()
      if (viewerId) cache = { viewerId, usuarios: data }
      setUsuarios(data)
    } catch {
      setError('Não foi possível carregar os usuários.')
    } finally {
      setIsLoading(false)
    }
  }, [viewerId])

  useEffect(() => {
    carregar()
  }, [carregar])

  /**
   * Atualiza um usuário e sincroniza o item correspondente na lista local
   * (e no cache, pra não exibir a versão antiga num remount antes de revalidar).
   */
  async function atualizarUsuario(id: string, input: AtualizarUsuarioInput) {
    const atualizado = await usuariosService.atualizarUsuario(id, input)
    setUsuarios((lista) => {
      const nova = lista.map((u) => (u.id === id ? atualizado : u))
      if (viewerId) cache = { viewerId, usuarios: nova }
      return nova
    })
  }

  /** Exclui um usuário e o remove da lista local (e do cache). */
  async function excluirUsuario(id: string) {
    await usuariosService.excluirUsuario(id)
    setUsuarios((lista) => {
      const nova = lista.filter((u) => u.id !== id)
      if (viewerId) cache = { viewerId, usuarios: nova }
      return nova
    })
  }

  return {
    usuarios,
    isLoading,
    error,
    atualizarUsuario,
    excluirUsuario,
    recarregar: carregar,
  }
}
