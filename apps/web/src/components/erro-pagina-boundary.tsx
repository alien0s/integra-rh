import { Component, type ErrorInfo, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'

/**
 * Evita a tela em branco quando uma página não carrega (ex.: queda de rede no
 * meio da navegação — ver lib/lazy-rota.ts) ou quebra ao renderizar.
 */
export class ErroPaginaBoundary extends Component<
  { children: ReactNode },
  { comErro: boolean }
> {
  state = { comErro: false }

  static getDerivedStateFromError() {
    return { comErro: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Erro ao exibir a página', error, info.componentStack)
  }

  render() {
    if (!this.state.comErro) return this.props.children

    return (
      <div
        role="alert"
        className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center"
      >
        <p className="text-sm text-muted-foreground">
          Não foi possível carregar esta página. Verifique sua conexão e tente de novo.
        </p>
        <Button onClick={() => window.location.reload()}>Recarregar</Button>
      </div>
    )
  }
}
