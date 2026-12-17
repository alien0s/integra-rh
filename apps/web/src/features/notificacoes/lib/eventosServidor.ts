/**
 * Cliente de SSE (Server-Sent Events) por `fetch`, no lugar do `EventSource` do
 * navegador — que não permite cabeçalhos e obrigava a mandar o token de login
 * na URL, onde ele acabava gravado nos logs da API e do nginx.
 */

const ESPERA_INICIAL_MS = 3_000
const ESPERA_MAXIMA_MS = 60_000

interface OpcoesEventos {
  url: string
  /** Lido a cada conexão, pra uma reconexão já usar o token atual. */
  obterToken: () => string | null
  /** Recebe o nome do evento (`event:`). */
  aoReceber: (evento: string) => void
  /** Encerrou de vez (sem token ou token recusado): não vai reconectar. */
  aoEncerrar: () => void
}

/** Lê o corpo até o fim, avisando a cada evento completo (terminado em linha vazia). */
async function lerEventos(corpo: ReadableStream<Uint8Array>, aoReceber: (evento: string) => void) {
  const leitor = corpo.getReader()
  const decodificador = new TextDecoder()
  let pendente = ''
  for (;;) {
    const { done, value } = await leitor.read()
    if (done) return
    // Um evento pode chegar dividido em vários pedaços: o resto fica guardado.
    pendente += decodificador.decode(value, { stream: true })
    const blocos = pendente.split('\n\n')
    pendente = blocos.pop() ?? ''
    for (const bloco of blocos) {
      const linha = bloco.split('\n').find((l) => l.startsWith('event:'))
      if (linha) aoReceber(linha.slice('event:'.length).trim())
    }
  }
}

/** Abre a conexão e a mantém viva, reconectando se cair. Devolve a função que fecha. */
export function conectarEventos({ url, obterToken, aoReceber, aoEncerrar }: OpcoesEventos) {
  const controle = new AbortController()
  let espera = ESPERA_INICIAL_MS
  let timer: ReturnType<typeof setTimeout> | undefined

  async function conectar() {
    const token = obterToken()
    if (!token) return aoEncerrar()
    try {
      const resposta = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
        cache: 'no-store',
        signal: controle.signal,
      })
      if (resposta.status === 401 || resposta.status === 403) return aoEncerrar()
      if (resposta.ok && resposta.body) {
        espera = ESPERA_INICIAL_MS
        await lerEventos(resposta.body, aoReceber)
      }
    } catch {
      // Queda de rede ou API reiniciando: tenta de novo abaixo.
    }
    if (controle.signal.aborted) return
    timer = setTimeout(() => void conectar(), espera)
    espera = Math.min(espera * 2, ESPERA_MAXIMA_MS)
  }

  void conectar()

  return () => {
    controle.abort()
    clearTimeout(timer)
  }
}
