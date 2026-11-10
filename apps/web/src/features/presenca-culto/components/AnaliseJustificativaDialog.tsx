import { useEffect, useState, type ChangeEvent } from 'react'
import { Check, CornerUpLeft, X } from 'lucide-react'
import { toast } from 'sonner'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import type { ModoAnalise } from '../hooks/useAprovacoesPresenca'
import { formatarData, formatarDataHora, iniciais, seloJustificativa } from '../lib/formatacao'
import { TIPOS_QUE_MANTEM_O_DIA, type AcaoFinal, type AcaoLider, type Justificativa } from '../types'
import { AnexoPreview } from './AnexoPreview'

interface AnaliseJustificativaDialogProps {
  justificativa: Justificativa | null
  modo: ModoAnalise
  onOpenChange: (open: boolean) => void
  onDecidir: (acao: AcaoLider | AcaoFinal, comentario?: string) => Promise<void>
}

type AcaoComComentario = 'NEGAR' | 'DEVOLVER'

/**
 * Análise de uma justificativa: anexo à esquerda (imagem/PDF, tela cheia),
 * dados e decisão à direita. Os botões dependem de quem está analisando:
 *   líder → Aprovar / Negar / Devolver (devolver só se a 2ª chance não foi usada)
 *   final → Aprovar / Negar
 *   leitura (visão geral) → nenhum
 * Negar e Devolver pedem comentário (vai pro colaborador).
 */
export function AnaliseJustificativaDialog({
  justificativa: j,
  modo,
  onOpenChange,
  onDecidir,
}: AnaliseJustificativaDialogProps) {
  const [acaoComComentario, setAcaoComComentario] = useState<AcaoComComentario | null>(null)
  const [comentario, setComentario] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    setAcaoComComentario(null)
    setComentario('')
    setErro(null)
  }, [j?.id])

  if (!j) return null

  const selo = seloJustificativa(j)
  const mantemDia = j.tipo_justificativa ? TIPOS_QUE_MANTEM_O_DIA.includes(j.tipo_justificativa) : false
  const podeDevolver = modo === 'lider' && !j.segunda_chance
  const justificadoPorOutro = j.justificado_por && j.justificado_por !== j.user_id

  async function executar(acao: AcaoLider | AcaoFinal, texto?: string) {
    setErro(null)
    setEnviando(true)
    try {
      await onDecidir(acao, texto)
      const mensagens: Record<string, string> = {
        APROVAR: modo === 'lider' ? 'Aprovada e enviada para a aprovação final.' : 'Justificativa aprovada.',
        NEGAR: 'Justificativa negada.',
        DEVOLVER: 'Justificativa devolvida ao colaborador.',
      }
      toast.success(mensagens[acao])
      onOpenChange(false)
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  function confirmarComComentario() {
    if (!acaoComComentario) return
    if (!comentario.trim()) {
      setErro('Escreva um comentário para o colaborador.')
      return
    }
    executar(acaoComComentario, comentario.trim())
  }

  return (
    <Dialog open={!!j} onOpenChange={(v: boolean) => !enviando && onOpenChange(v)}>
      <DialogContent className={cn('max-h-[92vh] overflow-y-auto', j.anexo_path ? 'sm:max-w-5xl' : 'sm:max-w-lg')}>
        <DialogHeader>
          <DialogTitle>{modo === 'leitura' ? 'Justificativa' : 'Analisar justificativa'}</DialogTitle>
          <DialogDescription>Falta do dia {formatarData(j.data)}</DialogDescription>
        </DialogHeader>

        <div className={cn('grid gap-6', j.anexo_path && 'md:grid-cols-[minmax(0,1fr)_340px]')}>
          {j.anexo_path && (
            <AnexoPreview registroId={j.id} mime={j.anexo_mime} nome={j.anexo_nome} />
          )}

          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <Avatar className="h-10 w-10">
                <AvatarImage src={j.usuario_foto} alt={j.usuario_nome ?? ''} />
                <AvatarFallback>{iniciais(j.usuario_nome ?? j.nome)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{j.usuario_nome ?? j.nome}</p>
                <p className="truncate text-xs text-muted-foreground">{j.setor_nome ?? j.usuario_email}</p>
              </div>
            </div>

            <span className={cn('w-fit rounded-full border px-2.5 py-0.5 text-xs font-medium', selo.badge)}>
              {selo.rotulo}
            </span>

            <div className="flex flex-col gap-1 rounded-lg border p-3">
              <p className="text-sm font-semibold">{j.tipo_justificativa}</p>
              <p className="whitespace-pre-wrap text-sm text-muted-foreground">{j.justificativa_texto}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {justificadoPorOutro ? `Justificado por ${j.justificado_por_nome} (líder)` : 'Justificado pelo colaborador'}
                {' · '}
                {formatarDataHora(j.justificado_em)}
              </p>
            </div>

            <p className="text-xs text-muted-foreground">
              {mantemDia
                ? 'Se aprovada: a falta vira 0 ponto e o dia continua no cálculo.'
                : 'Se aprovada: a falta vira 0 ponto e o dia sai do cálculo do colaborador.'}
            </p>

            {j.segunda_chance && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                Esta justificativa já foi devolvida uma vez. Não pode ser devolvida de novo.
              </p>
            )}

            <div className="flex flex-col gap-1.5 text-xs text-muted-foreground">
              {j.lider_id && (
                <p>
                  <span className="font-medium text-foreground">Líder:</span> {j.lider_nome ?? '—'}
                  {j.status_lider && ` · ${j.status_lider}`}
                  {j.comentario_lider && ` · “${j.comentario_lider}”`}
                </p>
              )}
              <p>
                <span className="font-medium text-foreground">Aprovação final:</span> {j.final_nome ?? '—'}
                {j.status_final && ` · ${j.status_final}`}
                {j.comentario_final && ` · “${j.comentario_final}”`}
              </p>
            </div>

            {acaoComComentario && (
              <div className="flex flex-col gap-2">
                <Label htmlFor="comentario-decisao">
                  {acaoComComentario === 'NEGAR' ? 'Motivo da negação' : 'O que o colaborador precisa corrigir?'}
                </Label>
                <Textarea
                  id="comentario-decisao"
                  value={comentario}
                  onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setComentario(e.target.value)}
                  rows={3}
                  autoFocus
                />
              </div>
            )}

            {erro && <p className="text-sm text-destructive">{erro}</p>}
          </div>
        </div>

        <DialogFooter className="gap-2">
          {modo === 'leitura' ? (
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Fechar
            </Button>
          ) : acaoComComentario ? (
            <>
              <Button variant="outline" onClick={() => setAcaoComComentario(null)} disabled={enviando}>
                Voltar
              </Button>
              <Button
                variant={acaoComComentario === 'NEGAR' ? 'destructive' : 'default'}
                onClick={confirmarComComentario}
                disabled={enviando}
              >
                {enviando ? 'Enviando…' : acaoComComentario === 'NEGAR' ? 'Confirmar negação' : 'Confirmar devolução'}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="outline"
                className="text-destructive hover:text-destructive"
                onClick={() => setAcaoComComentario('NEGAR')}
                disabled={enviando}
              >
                <X className="h-4 w-4" />
                Negar
              </Button>
              {podeDevolver && (
                <Button variant="outline" onClick={() => setAcaoComComentario('DEVOLVER')} disabled={enviando}>
                  <CornerUpLeft className="h-4 w-4" />
                  Devolver
                </Button>
              )}
              <Button onClick={() => executar('APROVAR')} disabled={enviando}>
                <Check className="h-4 w-4" />
                {enviando ? 'Enviando…' : 'Aprovar'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
