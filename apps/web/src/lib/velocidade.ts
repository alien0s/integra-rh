import { onCLS, onINP, onLCP, onTTFB, type MetricType } from 'web-vitals'

/**
 * Velocidade sentida por quem usa o sistema (Web Vitals), enviada à própria
 * API, que só escreve no log — nada vai pro banco nem pra fora. Vai sem token
 * e sem identificar a pessoa: só a página, o tipo de aparelho e os números.
 *
 * Resumo por página: `pnpm --filter @erp/api velocidade`.
 */

interface Medida {
  /** Aleatório, da biblioteca: um valor refeito depois substitui o anterior. */
  id: string
  metrica: MetricType['name']
  valor: number
  pagina: string
}

const ID_NA_URL = /\/[0-9a-f]{8}-[0-9a-f-]{27}(?=\/|$)/gi

/** Só o caminho, sem ids nem query string (/usuarios/:id). */
function paginaDe(url: string | undefined) {
  const caminho = new URL(url ?? location.href, location.origin).pathname
  return caminho.replace(ID_NA_URL, '/:id')
}

const aparelho = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'celular' : 'computador'

const pendentes = new Map<string, Medida>()

function guardar(metrica: MetricType) {
  pendentes.set(metrica.id, {
    id: metrica.id,
    metrica: metrica.name,
    // CLS é uma fração (0,05); os demais são milissegundos.
    valor: metrica.name === 'CLS' ? Number(metrica.value.toFixed(4)) : Math.round(metrica.value),
    pagina: paginaDe(metrica.navigationURL),
  })
}

function enviar() {
  if (pendentes.size === 0) return
  const corpo = JSON.stringify({
    aparelho,
    medidas: [...pendentes.values()].slice(0, 20),
  })
  pendentes.clear()
  // sendBeacon: o navegador entrega mesmo com a aba fechando, sem segurar a saída.
  navigator.sendBeacon('/api/logs/velocidade', new Blob([corpo], { type: 'application/json' }))
}

export function medirVelocidade() {
  // Chrome 151+: mede também as trocas de página dentro do sistema; nos
  // demais navegadores conta a página em que a pessoa entrou.
  const opcoes = { reportSoftNavs: true }
  onLCP(guardar, opcoes)
  onINP(guardar, opcoes)
  onCLS(guardar, opcoes)
  onTTFB(guardar)

  // Depois dos registros acima: ao esconder a aba, a biblioteca fecha os
  // valores primeiro e só então sai o envio.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') enviar()
  })
  window.addEventListener('pagehide', enviar)
}
