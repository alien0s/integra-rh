import { getToken } from '@/lib/auth'

/**
 * Cache em memória (por aba) das leituras das páginas: home, férias, cursos,
 * usuários, presença no culto e os cadastros da tela Sistema. Segue o padrão
 * "stale-while-revalidate":
 *
 * - **Fresco** (até `ttlMs`, 30 s por padrão): `cacheDeLeitura` devolve a
 *   cópia da memória e nem chama a API.
 * - **Velho** (até `IDADE_MAXIMA_MS`): `obterCache` ainda devolve a cópia, pra
 *   a página abrir na hora com o último dado conhecido, e `cacheDeLeitura`
 *   busca a versão nova, que substitui a antiga assim que chega.
 * - **Vencido** (passou de `IDADE_MAXIMA_MS`): descartado; a página mostra o
 *   skeleton e espera a API, como numa primeira visita.
 *
 * O token entra na chave pelo mesmo motivo de requisicao-unica.ts: a resposta
 * depende de quem pede, e isso muda sem recarregar a página (personificação).
 *
 * Quem grava (aprovar, excluir, editar...) precisa chamar `invalidarCache`
 * com o prefixo da área (ex.: "ferias:") logo após o sucesso. Isso descarta
 * as cópias e também as buscas que já estavam em andamento, para uma
 * resposta pedida antes da gravação não voltar para o cache depois dela.
 */

interface Entrada<T> {
  valor: T
  buscadoEm: number
  frescoAte: number
}

const TTL_PADRAO_MS = 30_000

/** Até quando um dado velho ainda serve pra abrir a página na hora. */
const IDADE_MAXIMA_MS = 10 * 60_000

const cache = new Map<string, Entrada<unknown>>()

/** Buscas em andamento, para duas telas pedindo o mesmo dado não buscarem duas vezes. */
const emAndamento = new Map<string, Promise<unknown>>()

/**
 * Mudam a cada invalidação (da chave ou de tudo, no logout): a resposta de uma
 * busca começada antes não é gravada.
 */
const versoes = new Map<string, number>()
let geracao = 0

function chaveComIdentidade(chave: string): string {
  return `${getToken() ?? ''}|${chave}`
}

function entradaUtil<T>(chaveFinal: string): Entrada<T> | undefined {
  const entrada = cache.get(chaveFinal) as Entrada<T> | undefined
  if (!entrada) return undefined
  if (Date.now() - entrada.buscadoEm > IDADE_MAXIMA_MS) {
    cache.delete(chaveFinal)
    return undefined
  }
  return entrada
}

function gravar<T>(chaveFinal: string, valor: T, ttlMs: number): void {
  const agora = Date.now()
  cache.set(chaveFinal, { valor, buscadoEm: agora, frescoAte: agora + ttlMs })
}

export function cacheDeLeitura<T>(
  chave: string,
  buscar: () => Promise<T>,
  ttlMs = TTL_PADRAO_MS,
): Promise<T> {
  const chaveFinal = chaveComIdentidade(chave)
  const entrada = entradaUtil<T>(chaveFinal)
  if (entrada && Date.now() < entrada.frescoAte) return Promise.resolve(entrada.valor)

  // Junta-se à busca em andamento. Se quem a começou cancelou (AbortSignal),
  // busca de novo com o próprio `buscar` em vez de herdar o cancelamento.
  const atual = emAndamento.get(chaveFinal) as Promise<T> | undefined
  if (atual) {
    return atual.catch((error: unknown) =>
      error instanceof DOMException && error.name === 'AbortError'
        ? cacheDeLeitura(chave, buscar, ttlMs)
        : Promise.reject(error),
    )
  }

  const versao = versoes.get(chaveFinal) ?? 0
  const geracaoDaBusca = geracao
  const promessa = buscar()
    .then((valor) => {
      const valida = geracao === geracaoDaBusca && (versoes.get(chaveFinal) ?? 0) === versao
      if (valida) gravar(chaveFinal, valor, ttlMs)
      return valor
    })
    .finally(() => {
      if (emAndamento.get(chaveFinal) === promessa) emAndamento.delete(chaveFinal)
    })
  emAndamento.set(chaveFinal, promessa)
  return promessa
}

/**
 * Espia o cache sem buscar nada (síncrono), inclusive um dado já velho — usado
 * pra iniciar um hook com o último dado conhecido em vez do skeleton. O hook
 * chama o service logo em seguida, que traz a versão nova se for o caso.
 */
export function obterCache<T>(chave: string): T | undefined {
  return entradaUtil<T>(chaveComIdentidade(chave))?.valor
}

/** Grava um valor já conhecido no cache (ex.: atualização pontual via SSE), sem passar por `buscar`. */
export function definirCache<T>(chave: string, valor: T, ttlMs = TTL_PADRAO_MS): void {
  gravar(chaveComIdentidade(chave), valor, ttlMs)
}

/**
 * Descarta toda entrada cuja chave (sem a identidade) comece com `prefixo`,
 * e as buscas dessa área que ainda estão em andamento. Chamar depois de gravar.
 */
export function invalidarCache(prefixo: string): void {
  const daArea = (chaveFinal: string) =>
    chaveFinal.slice(chaveFinal.indexOf('|') + 1).startsWith(prefixo)

  for (const chaveFinal of [...cache.keys(), ...emAndamento.keys()]) {
    if (!daArea(chaveFinal)) continue
    cache.delete(chaveFinal)
    emAndamento.delete(chaveFinal)
    versoes.set(chaveFinal, (versoes.get(chaveFinal) ?? 0) + 1)
  }
}

/** Limpa tudo (ex.: logout). */
export function limparCacheDeLeitura(): void {
  cache.clear()
  emAndamento.clear()
  versoes.clear()
  geracao += 1
}
