import { getToken } from '@/lib/auth'

/** Buscas em andamento, por chave. */
const emAndamento = new Map<string, Promise<unknown>>()

/**
 * Compartilha uma busca (GET) que já está em andamento: se dois componentes
 * pedem o mesmo dado ao mesmo tempo, só uma requisição sai e os dois recebem
 * a resposta. Não é cache — terminou, a próxima chamada busca de novo.
 *
 * O token entra na chave porque a resposta depende de quem pede (na
 * personificação, a identidade troca sem recarregar a página).
 */
export function requisicaoUnica<T>(chave: string, buscar: () => Promise<T>): Promise<T> {
  const chaveComIdentidade = `${getToken() ?? ''}|${chave}`
  const atual = emAndamento.get(chaveComIdentidade)
  if (atual) return atual as Promise<T>

  const promessa = buscar().finally(() => {
    if (emAndamento.get(chaveComIdentidade) === promessa) {
      emAndamento.delete(chaveComIdentidade)
    }
  })
  emAndamento.set(chaveComIdentidade, promessa)
  return promessa
}

/**
 * Chamar depois de gravar: quem buscar em seguida não pode reaproveitar uma
 * resposta pedida antes da gravação.
 */
export function esquecerRequisicoesEmAndamento(): void {
  emAndamento.clear()
}
