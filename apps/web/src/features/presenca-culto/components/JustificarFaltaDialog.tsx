import { useEffect, useRef, useState } from 'react'
import type React from 'react'
import { Paperclip, X } from 'lucide-react'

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

import { formatarData } from '../lib/formatacao'
import {
  ANEXO_ACCEPT,
  ANEXO_TAMANHO_MAXIMO,
  TIPOS_JUSTIFICATIVA,
  TIPOS_QUE_MANTEM_O_DIA,
  type TipoJustificativa,
} from '../types'

interface JustificarFaltaDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Datas das faltas sendo justificadas (uma ou várias, no caso do líder). */
  datas: string[]
  /** Nome de quem faltou — só aparece quando o líder justifica por alguém. */
  nomeColaborador?: string
  /** Aviso extra (ex.: "esta é a sua última chance"). */
  aviso?: string | null
  onConfirmar: (tipo: TipoJustificativa, texto: string, arquivo: File | null) => Promise<void>
}

/**
 * Formulário de justificativa: tipo, motivo e anexo opcional (PDF ou foto).
 * Reaproveitado pelo líder ao justificar pela equipe (várias datas).
 */
export function JustificarFaltaDialog({
  open,
  onOpenChange,
  datas,
  nomeColaborador,
  aviso,
  onConfirmar,
}: JustificarFaltaDialogProps) {
  const [tipo, setTipo] = useState<TipoJustificativa | ''>('')
  const [texto, setTexto] = useState('')
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const inputArquivo = useRef<HTMLInputElement>(null)

  // Formulário limpo a cada abertura
  useEffect(() => {
    if (open) {
      setTipo('')
      setTexto('')
      setArquivo(null)
      setErro(null)
    }
  }, [open])

  function escolherArquivo(file: File | undefined) {
    if (!file) return
    if (file.size > ANEXO_TAMANHO_MAXIMO) {
      setErro('O anexo deve ter no máximo 5 MB.')
      return
    }
    setErro(null)
    setArquivo(file)
  }

  async function confirmar() {
    if (!tipo) return setErro('Escolha o tipo da justificativa.')
    if (!texto.trim()) return setErro('Conte o motivo da falta.')
    setErro(null)
    setEnviando(true)
    try {
      await onConfirmar(tipo, texto.trim(), arquivo)
      onOpenChange(false)
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  const mantemDia = tipo ? TIPOS_QUE_MANTEM_O_DIA.includes(tipo) : null
  const titulo = datas.length > 1 ? `Justificar ${datas.length} faltas` : 'Justificar falta'

  return (
    <Dialog open={open} onOpenChange={(v: boolean) => !enviando && onOpenChange(v)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>
            {nomeColaborador ? `${nomeColaborador} · ` : ''}
            {datas.map(formatarData).join(', ')}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {aviso && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
              {aviso}
            </p>
          )}

          <div className="flex flex-col gap-2">
            <Label htmlFor="tipo-justificativa">Tipo</Label>
            <Select value={tipo} onValueChange={(v: string) => setTipo(v as TipoJustificativa)}>
              <SelectTrigger id="tipo-justificativa" className="w-full">
                <SelectValue placeholder="Selecione o tipo da justificativa" />
              </SelectTrigger>
              <SelectContent>
                {TIPOS_JUSTIFICATIVA.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {mantemDia !== null && (
              <p className="text-xs text-muted-foreground">
                {mantemDia
                  ? 'Se aprovada, o dia continua no cálculo com 0 pontos.'
                  : 'Se aprovada, o dia não conta no seu aproveitamento.'}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="motivo-justificativa">Motivo</Label>
            <Textarea
              id="motivo-justificativa"
              value={texto}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setTexto(e.target.value)}
              placeholder="Explique o que aconteceu"
              rows={4}
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label>Anexo (opcional)</Label>
            <input
              ref={inputArquivo}
              type="file"
              accept={ANEXO_ACCEPT}
              className="hidden"
              onChange={(e) => {
                escolherArquivo(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            {arquivo ? (
              <div className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{arquivo.name}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={() => setArquivo(null)}
                  aria-label="Remover anexo"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                className="w-fit"
                onClick={() => inputArquivo.current?.click()}
              >
                <Paperclip className="h-4 w-4" />
                Anexar atestado, foto ou documento
              </Button>
            )}
            <p className="text-xs text-muted-foreground">PDF ou imagem, até 5 MB.</p>
          </div>

          {erro && <p className="text-sm text-destructive">{erro}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={enviando}>
            Cancelar
          </Button>
          <Button onClick={confirmar} disabled={enviando}>
            {enviando ? 'Enviando…' : 'Enviar justificativa'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
