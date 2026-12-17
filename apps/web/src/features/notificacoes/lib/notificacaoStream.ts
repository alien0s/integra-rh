import { getToken } from '@/lib/auth'

import { conectarEventos } from './eventosServidor'

/**
 * Conexão SSE ÚNICA e compartilhada com `GET /notificacoes/stream` — uma por
 * aba, não uma por componente. Vários lugares precisam reagir
 * em tempo real a "algo mudou" (o sino de notificações, o card de férias do
 * dashboard, etc.); todos assinam aqui em vez de abrir a própria conexão.
 *
 * Por quê: o navegador limita conexões HTTP/1.1 simultâneas por domínio
 * (~6), e cada conexão aberta também vira uma entrada a mais no registro em
 * memória do backend (ver `registrarCliente`/`notificarClientes` em
 * notificacoesStream.ts) com seu próprio ping a cada 25s — abrir uma por
 * componente desperdiça as duas pontas à toa. A conexão real só existe
 * enquanto houver pelo menos 1 assinante; fecha sozinha quando o último sai.
 */

type Ouvinte = () => void

/** Fecha a conexão aberta (null = nenhuma). */
let fecharConexao: (() => void) | null = null
const ouvintes = new Set<Ouvinte>()

function garantirConexao(): void {
  if (fecharConexao || !getToken()) return

  fecharConexao = conectarEventos({
    url: '/api/notificacoes/stream',
    obterToken: getToken,
    aoReceber: (evento) => {
      if (evento !== 'notificacao') return
      for (const ouvinte of ouvintes) ouvinte()
    },
    // Libera pra próxima assinatura tentar de novo (ex.: depois de um novo login).
    aoEncerrar: () => {
      fecharConexao = null
    },
  })
}

function fecharSeOcioso(): void {
  if (ouvintes.size === 0 && fecharConexao) {
    fecharConexao()
    fecharConexao = null
  }
}

/**
 * Assina o evento "há novidade" em tempo real (SSE). Retorna uma função para
 * cancelar a assinatura (chamar no cleanup do `useEffect`).
 */
export function assinarNotificacoes(ouvinte: Ouvinte): () => void {
  garantirConexao()
  ouvintes.add(ouvinte)
  return () => {
    ouvintes.delete(ouvinte)
    fecharSeOcioso()
  }
}
