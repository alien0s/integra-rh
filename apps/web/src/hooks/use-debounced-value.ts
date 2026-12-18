import { useEffect, useState } from 'react'

/**
 * Devolve `valor` com um atraso (default 300ms) — o valor só muda depois
 * que `valor` parar de mudar por `atrasoMs`. Usado pra busca que dispara
 * uma requisição ao servidor (ex.: GET /usuarios paginado): sem isso, cada
 * tecla digitada bateria na API na hora, em vez de só quando a pessoa parar
 * de digitar.
 */
export function useDebouncedValue<T>(valor: T, atrasoMs = 300): T {
  const [valorComAtraso, setValorComAtraso] = useState(valor)

  useEffect(() => {
    const timer = setTimeout(() => setValorComAtraso(valor), atrasoMs)
    return () => clearTimeout(timer)
  }, [valor, atrasoMs])

  return valorComAtraso
}
