import { lazy, type ComponentType } from 'react'

/** Marca (por aba) de que já recarregamos por falha de chunk — evita loop. */
const CHAVE_RECARGA = 'recarga-por-chunk'

/**
 * `React.lazy` para páginas: cada rota vira um arquivo JS próprio, baixado só
 * quando a pessoa entra nela.
 *
 * Depois de um deploy, quem está com a aba aberta pode pedir um arquivo que
 * não existe mais (o hash do nome mudou). Nesse caso recarrega a página UMA
 * vez, pra pegar o index.html novo; se falhar de novo, o erro sobe pro
 * `ErroPaginaBoundary`. Só para rotas: recarregar no meio de um formulário
 * perderia o que foi digitado.
 */
export function lazyRota(carregar: () => Promise<{ default: ComponentType }>) {
  return lazy(async () => {
    try {
      const modulo = await carregar()
      sessionStorage.removeItem(CHAVE_RECARGA)
      return modulo
    } catch (error) {
      if (sessionStorage.getItem(CHAVE_RECARGA)) {
        sessionStorage.removeItem(CHAVE_RECARGA)
        throw error
      }
      sessionStorage.setItem(CHAVE_RECARGA, '1')
      window.location.reload()
      // Mantém o skeleton na tela até a recarga acontecer.
      return new Promise<never>(() => {})
    }
  })
}
