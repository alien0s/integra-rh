import { useEffect, useState } from 'react'
import { Download, FileText, Maximize2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

import { presencaCultoService } from '../services/presencaCultoService'

interface AnexoPreviewProps {
  registroId: string
  mime: string | null
  nome: string | null
}

/**
 * Mostra o anexo da justificativa dentro da análise: imagem ou PDF na
 * própria tela, com botão de tela cheia (abre numa aba nova). O arquivo vem
 * da API como blob autenticado — o navegador nunca acessa o MinIO direto.
 */
export function AnexoPreview({ registroId, mime, nome }: AnexoPreviewProps) {
  const [url, setUrl] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    let ativo = true
    let criada: string | null = null
    setUrl(null)
    setErro(null)

    presencaCultoService
      .baixarAnexo(registroId)
      .then((blob) => {
        if (!ativo) return
        criada = URL.createObjectURL(blob)
        setUrl(criada)
      })
      .catch((e) => ativo && setErro((e as Error).message))

    return () => {
      ativo = false
      if (criada) URL.revokeObjectURL(criada)
    }
  }, [registroId])

  const ehImagem = (mime ?? '').startsWith('image/')
  const ehPdf = mime === 'application/pdf'

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <FileText className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{nome ?? 'Anexo'}</span>
        </p>
        {url && (
          <div className="flex shrink-0 gap-1">
            <Button variant="ghost" size="sm" asChild>
              <a href={url} download={nome ?? 'anexo'}>
                <Download className="h-4 w-4" />
              </a>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}
            >
              <Maximize2 className="h-4 w-4" />
              Tela cheia
            </Button>
          </div>
        )}
      </div>

      <div className="flex min-h-[320px] flex-1 items-center justify-center overflow-hidden rounded-lg border bg-muted/40">
        {erro ? (
          <p className="p-4 text-center text-sm text-destructive">{erro}</p>
        ) : !url ? (
          <Skeleton className="h-full min-h-[320px] w-full" />
        ) : ehImagem ? (
          <img
            src={url}
            alt={nome ?? 'Anexo da justificativa'}
            className="max-h-[60vh] w-full cursor-zoom-in object-contain"
            onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}
          />
        ) : ehPdf ? (
          <iframe src={url} title={nome ?? 'Anexo'} className="h-[60vh] w-full" />
        ) : (
          <p className="p-4 text-center text-sm text-muted-foreground">
            Pré-visualização indisponível para este formato. Use o botão de download.
          </p>
        )}
      </div>
    </div>
  )
}
