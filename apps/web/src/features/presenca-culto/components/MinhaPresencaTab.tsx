import { useState } from 'react'
import { CircleAlert } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

import { useMinhaPresenca } from '../hooks/useMinhaPresenca'
import { formatarData, podeJustificar } from '../lib/formatacao'
import type { RegistroPresenca } from '../types'
import { CalendarioPresenca } from './CalendarioPresenca'
import { DetalheRegistroDialog } from './DetalheRegistroDialog'
import { JustificarFaltaDialog } from './JustificarFaltaDialog'
import { ResumoPresenca } from './ResumoPresenca'

/**
 * Aba "Minha presença": calendário do mês à esquerda, aproveitamento e
 * contadores à direita, e um atalho pras faltas que ainda podem ser
 * justificadas. Clicar num dia abre o detalhe; de lá dá pra justificar.
 */
export function MinhaPresencaTab() {
  const { ano, mes, dados, ranking, isLoading, error, irParaMes, justificar } = useMinhaPresenca()
  const [selecionado, setSelecionado] = useState<RegistroPresenca | null>(null)
  const [justificando, setJustificando] = useState<RegistroPresenca | null>(null)

  if (error && !dados) {
    return <p className="py-10 text-center text-sm text-destructive">{error}</p>
  }

  if (isLoading && !dados) {
    return (
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Skeleton className="h-[460px] w-full rounded-xl" />
        <Skeleton className="h-[460px] w-full rounded-xl" />
      </div>
    )
  }

  if (!dados) return null

  const faltasParaJustificar = dados.registros.filter(podeJustificar)

  function abrirJustificativa(registro: RegistroPresenca) {
    setSelecionado(null)
    setJustificando(registro)
  }

  return (
    <div className="flex flex-col gap-6">
      {faltasParaJustificar.length > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 dark:border-rose-900 dark:bg-rose-950/60">
          <p className="flex items-center gap-2 text-sm font-semibold text-rose-900 dark:text-rose-100">
            <CircleAlert className="h-4 w-4" />
            {faltasParaJustificar.length === 1
              ? 'Você tem 1 falta que pode ser justificada'
              : `Você tem ${faltasParaJustificar.length} faltas que podem ser justificadas`}
          </p>
          <div className="flex flex-wrap gap-2">
            {faltasParaJustificar.map((r) => (
              <Button key={r.id} size="sm" variant="outline" onClick={() => abrirJustificativa(r)}>
                {formatarData(r.data)}
                {r.segunda_chance && ' · devolvida'}
              </Button>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <CalendarioPresenca
          ano={ano}
          mes={mes}
          registros={dados.registros}
          diasDeCulto={dados.calendario}
          onMudarMes={irParaMes}
          onSelecionar={setSelecionado}
        />
        <ResumoPresenca resumo={dados.resumo} ranking={ranking} />
      </div>

      <DetalheRegistroDialog
        registro={selecionado}
        onOpenChange={(open) => !open && setSelecionado(null)}
        onJustificar={abrirJustificativa}
      />

      <JustificarFaltaDialog
        open={!!justificando}
        onOpenChange={(open) => !open && setJustificando(null)}
        datas={justificando ? [justificando.data] : []}
        aviso={
          justificando?.segunda_chance
            ? 'Seu líder devolveu a justificativa anterior. Esta é a última chance de justificar esta falta.'
            : null
        }
        onConfirmar={async (tipo, texto, arquivo) => {
          if (!justificando) return
          await justificar(justificando.id, tipo, texto, arquivo)
          toast.success('Justificativa enviada para aprovação.')
        }}
      />
    </div>
  )
}
