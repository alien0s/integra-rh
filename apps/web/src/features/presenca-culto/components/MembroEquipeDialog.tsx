import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'

import { formatarData, iniciais, podeJustificar } from '../lib/formatacao'
import type { DetalheMembro, RegistroPresenca, TipoJustificativa } from '../types'
import { CalendarioPresenca } from './CalendarioPresenca'
import { DetalheRegistroDialog } from './DetalheRegistroDialog'
import { JustificarFaltaDialog } from './JustificarFaltaDialog'
import { ResumoPresenca } from './ResumoPresenca'

interface MembroEquipeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  detalhe: DetalheMembro | null
  carregando: boolean
  ano: number
  mes: number
  diasDeCulto: string[]
  onMudarMes: (delta: number) => void
  onJustificar: (
    presencaIds: string[],
    tipo: TipoJustificativa,
    texto: string,
    arquivo: File | null,
  ) => Promise<void>
}

/**
 * Resumo de um membro da equipe: calendário e aproveitamento do mês, e as
 * faltas que o líder pode justificar por ele — uma ou várias de uma vez
 * (férias, afastamento). Justificativa do líder já nasce aprovada por ele.
 */
export function MembroEquipeDialog({
  open,
  onOpenChange,
  detalhe,
  carregando,
  ano,
  mes,
  diasDeCulto,
  onMudarMes,
  onJustificar,
}: MembroEquipeDialogProps) {
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set())
  const [registroAberto, setRegistroAberto] = useState<RegistroPresenca | null>(null)
  const [paraJustificar, setParaJustificar] = useState<RegistroPresenca[]>([])

  // Seleção zera ao trocar de pessoa ou de mês
  useEffect(() => {
    setSelecionadas(new Set())
  }, [detalhe?.usuario.id, ano, mes])

  const faltas = detalhe ? detalhe.registros.filter(podeJustificar) : []

  function alternar(id: string, marcado: boolean) {
    setSelecionadas((atual) => {
      const nova = new Set(atual)
      if (marcado) nova.add(id)
      else nova.delete(id)
      return nova
    })
  }

  function justificarSelecionadas() {
    setParaJustificar(faltas.filter((f) => selecionadas.has(f.id)))
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader>
            {detalhe ? (
              <div className="flex items-center gap-3">
                <Avatar className="h-10 w-10">
                  <AvatarImage src={detalhe.usuario.foto_url} alt={detalhe.usuario.nome} />
                  <AvatarFallback>{iniciais(detalhe.usuario.nome)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 text-left">
                  <DialogTitle className="truncate">{detalhe.usuario.nome}</DialogTitle>
                  <DialogDescription className="truncate">
                    {detalhe.usuario.setor_nome ?? detalhe.usuario.email}
                  </DialogDescription>
                </div>
              </div>
            ) : (
              <>
                <DialogTitle>Resumo do colaborador</DialogTitle>
                <DialogDescription>Carregando…</DialogDescription>
              </>
            )}
          </DialogHeader>

          {carregando && !detalhe ? (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
              <Skeleton className="h-[420px] w-full rounded-xl" />
              <Skeleton className="h-[420px] w-full rounded-xl" />
            </div>
          ) : (
            detalhe && (
              <div className="flex flex-col gap-6">
                {faltas.length > 0 && (
                  <div className="flex flex-col gap-3 rounded-xl border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold">Faltas que você pode justificar</p>
                      <Button size="sm" disabled={selecionadas.size === 0} onClick={justificarSelecionadas}>
                        Justificar {selecionadas.size > 0 ? `(${selecionadas.size})` : ''}
                      </Button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {faltas.map((f) => (
                        <label
                          key={f.id}
                          className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm hover:bg-muted/50"
                        >
                          <Checkbox
                            checked={selecionadas.has(f.id)}
                            onCheckedChange={(v: boolean | 'indeterminate') => alternar(f.id, v === true)}
                          />
                          {formatarData(f.data)}
                          {f.segunda_chance && (
                            <span className="text-xs text-muted-foreground">· devolvida</span>
                          )}
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
                  <CalendarioPresenca
                    ano={ano}
                    mes={mes}
                    registros={detalhe.registros}
                    diasDeCulto={diasDeCulto}
                    onMudarMes={onMudarMes}
                    onSelecionar={setRegistroAberto}
                  />
                  <ResumoPresenca resumo={detalhe.resumo} ranking={null} />
                </div>
              </div>
            )
          )}
        </DialogContent>
      </Dialog>

      <DetalheRegistroDialog
        registro={registroAberto}
        onOpenChange={(v) => !v && setRegistroAberto(null)}
        onJustificar={(r) => {
          setRegistroAberto(null)
          setParaJustificar([r])
        }}
      />

      <JustificarFaltaDialog
        open={paraJustificar.length > 0}
        onOpenChange={(v) => !v && setParaJustificar([])}
        datas={paraJustificar.map((r) => r.data)}
        nomeColaborador={detalhe?.usuario.nome}
        aviso="Justificativa feita pelo líder: já vai aprovada por você e segue direto para a aprovação final."
        onConfirmar={async (tipo, texto, arquivo) => {
          await onJustificar(
            paraJustificar.map((r) => r.id),
            tipo,
            texto,
            arquivo,
          )
          setSelecionadas(new Set())
          toast.success(
            paraJustificar.length > 1
              ? `${paraJustificar.length} faltas justificadas e enviadas para aprovação final.`
              : 'Falta justificada e enviada para aprovação final.',
          )
        }}
      />
    </>
  )
}
