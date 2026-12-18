import { lazy, type ComponentType } from 'react'

type CarregarRota = () => Promise<{ default: ComponentType }>

/** Pré-carga de cada página, por caminho (ver `precarregarRota`). */
const precargas = new Map<string, CarregarRota>()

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
export function lazyRota(carregar: CarregarRota, caminho?: string) {
  // Uma busca só por página, compartilhada entre a pré-carga e a rota. Se
  // falhar, a próxima tentativa busca de novo.
  let emAndamento: ReturnType<CarregarRota> | null = null
  const buscar = () =>
    (emAndamento ??= carregar().catch((error: unknown) => {
      emAndamento = null
      throw error
    }))
  if (caminho) precargas.set(caminho, buscar)

  return lazy(async () => {
    try {
      const modulo = await buscar()
      sessionStorage.removeItem(CHAVE_RECARGA)
      return modulo
    } catch (error) {
      if (sessionStorage.getItem(CHAVE_RECARGA)) {
        sessionStorage.removeItem(CHAVE_RECARGA)
        throw error
      }
      sessionStorage.setItem(CHAVE_RECARGA, '1')
      window.location.reload()
      // Nunca resolve nem rejeita: mantém o Suspense pendente até a recarga
      // acontecer de verdade (window.location.reload é assíncrono).
      return new Promise<never>(() => {})
    }
  })
}

/**
 * Baixa o código da página antes do clique (ex.: ao passar o mouse no menu),
 * para a troca de página não esperar o download. Erro aqui é ignorado: a
 * rota tenta de novo quando a pessoa entrar nela.
 */
export function precarregarRota(caminho: string): Promise<void> {
  const buscar = precargas.get(caminho)
  return buscar ? buscar().then(() => undefined, () => undefined) : Promise.resolve()
}

/**
 * Depois que a tela atual terminou de carregar, baixa em segundo plano, uma
 * por vez, as páginas que a pessoa pode abrir pelo menu. Sem isso, a 1ª
 * visita a cada página esperava o download do código dela. Não roda com
 * "economia de dados" ligada nem em rede 2G.
 */
export function precarregarRotasQuandoOcioso(caminhos: string[]): void {
  const conexao = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } })
    .connection
  if (conexao?.saveData || /2g/.test(conexao?.effectiveType ?? '')) return

  const quandoOcioso = (fn: () => void) =>
    'requestIdleCallback' in window
      ? window.requestIdleCallback(fn, { timeout: 4000 })
      : setTimeout(fn, 1500)

  const comecar = () =>
    quandoOcioso(async () => {
      for (const caminho of caminhos) await precarregarRota(caminho)
    })

  if (document.readyState === 'complete') comecar()
  else window.addEventListener('load', comecar, { once: true })
}
