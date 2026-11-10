import { useEffect, useState } from 'react'
import { CalendarDays, Clock, FileText, Medal, PencilLine } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import {
  ESTILOS_STATUS,
  estiloDoRegistro,
  formatarData,
  formatarDataHora,
  formatarHora,
  formatarPontos,
  mensagemDoRegistro,
  podeJustificar,
} from '../lib/formatacao'
import { presencaCultoService } from '../services/presencaCultoService'
import type { HistoricoPresenca, RegistroDetalhe, RegistroPresenca } from '../types'

interface DetalheRegistroDialogProps {
  registro: RegistroPresenca | null
  onOpenChange: (open: boolean) => void
  /** Mostra o botão "Justificar" quando o registro permite. */
  onJustificar?: (registro: RegistroPresenca) => void
}

const ROTULO_ACAO: Record<HistoricoPresenca['acao'], string> = {
  JUSTIFICOU: 'Justificou',
  LIDER_APROVOU: 'Líder aprovou',
  LIDER_NEGOU: 'Líder negou',
  LIDER_DEVOLVEU: 'Líder devolveu para correção',
  FINAL_APROVOU: 'Aprovação final',
  FINAL_NEGOU: 'Negada na aprovação final',
  AJUSTE_MANUAL: 'Ajuste manual do RH',
}

/** Abre o anexo numa aba nova (blob autenticado). */
export async function abrirAnexoDoRegistro(registroId: string) {
  try {
    const blob = await presencaCultoService.baixarAnexo(registroId)
    const url = URL.createObjectURL(blob)
    window.open(url, '_blank', 'noopener,noreferrer')
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (e) {
    toast.error((e as Error).message)
  }
}

/**
 * Detalhe de um dia: status, hora, pontos, a justificativa (com anexo) e o
 * histórico de decisões. Abre ao clicar num dia colorido do calendário.
 */
export function DetalheRegistroDialog({ registro, onOpenChange, onJustificar }: DetalheRegistroDialogProps) {
  const [detalhe, setDetalhe] = useState<RegistroDetalhe | null>(null)
  const [carregando, setCarregando] = useState(false)

  useEffect(() => {
    if (!registro) {
      setDetalhe(null)
      return
    }
    let ativo = true
    setCarregando(true)
    presencaCultoService
      .registro(registro.id)
      .then((d) => ativo && setDetalhe(d))
      .catch((e) => toast.error((e as Error).message))
      .finally(() => ativo && setCarregando(false))
    return () => {
      ativo = false
    }
  }, [registro])

  const r = detalhe ?? registro
  const estilo = r ? ESTILOS_STATUS[estiloDoRegistro(r)] : null
  const mensagem = r ? mensagemDoRegistro(r) : null

  return (
    <Dialog open={!!registro} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Detalhe da presença</DialogTitle>
          <DialogDescription>{r ? formatarData(r.data) : ''}</DialogDescription>
        </DialogHeader>

        {r && estilo && mensagem && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <span className={cn('flex items-center justify-center rounded-lg border px-2 py-1.5 text-xs font-medium', estilo.badge)}>
                {estilo.rotulo}
              </span>
              <Info icone={CalendarDays} texto={formatarData(r.data)} />
              <Info icone={Clock} texto={formatarHora(r.hora)} />
              <Info icone={Medal} texto={`${formatarPontos(r.pontuacao)} pts`} />
            </div>

            <div className="rounded-lg border bg-muted/40 p-3">
              <p className="text-sm font-semibold">{mensagem.titulo}</p>
              <p className="text-sm text-muted-foreground">{mensagem.texto}</p>
              {r.ajustado_manualmente && (
                <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <PencilLine className="h-3.5 w-3.5" />
                  Registro ajustado manualmente pelo RH
                </p>
              )}
            </div>

            {r.tipo_justificativa && (
              <div className="flex flex-col gap-2 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{r.tipo_justificativa}</p>
                  {r.anexo_path && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => abrirAnexoDoRegistro(r.id)}
                    >
                      <FileText className="h-4 w-4" />
                      Ver anexo
                    </Button>
                  )}
                </div>
                {r.justificativa_texto && (
                  <p className="whitespace-pre-wrap text-sm text-muted-foreground">{r.justificativa_texto}</p>
                )}
                {r.comentario_lider && (
                  <p className="text-sm">
                    <span className="font-medium">Líder:</span> {r.comentario_lider}
                  </p>
                )}
                {r.comentario_final && (
                  <p className="text-sm">
                    <span className="font-medium">Aprovação final:</span> {r.comentario_final}
                  </p>
                )}
              </div>
            )}

            {carregando && !detalhe ? (
              <Skeleton className="h-16 w-full" />
            ) : (
              detalhe &&
              detalhe.historico.length > 0 && (
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Histórico</p>
                  <ol className="flex flex-col gap-2 border-l pl-4">
                    {detalhe.historico.map((h) => (
                      <li key={h.id} className="relative text-sm">
                        <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-muted-foreground/50" />
                        <p className="font-medium">{ROTULO_ACAO[h.acao] ?? h.acao}</p>
                        <p className="text-xs text-muted-foreground">
                          {h.usuario_nome ?? 'Sistema'} · {formatarDataHora(h.criado_em)}
                        </p>
                        {h.comentario && <p className="text-xs text-muted-foreground">“{h.comentario}”</p>}
                      </li>
                    ))}
                  </ol>
                </div>
              )
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
          {r && onJustificar && podeJustificar(r) && (
            <Button onClick={() => onJustificar(r)}>Justificar falta</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Info({ icone: Icone, texto }: { icone: typeof Clock; texto: string }) {
  return (
    <span className="flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs">
      <Icone className="h-3.5 w-3.5 text-muted-foreground" />
      {texto}
    </span>
  )
}
