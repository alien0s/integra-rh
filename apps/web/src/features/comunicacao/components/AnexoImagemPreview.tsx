import { X } from 'lucide-react'

import { AnelProgresso } from '@/components/anel-progresso'

interface AnexoImagemPreviewProps {
  /** Object URL da imagem escolhida. */
  url: string
  nome: string
  /** Linha de detalhe quando parado (ex.: "4,2 MB → 310 KB"). */
  detalhe: string
  /** Etapa em andamento, ou null quando não há nada rodando. */
  etapa: { rotulo: string; progresso: number } | null
  /** Ausente durante o envio: aí não dá mais pra desistir do anexo. */
  onRemover?: () => void
}

/** Miniatura do anexo com a rosquinha por cima enquanto converte ou envia. */
export function AnexoImagemPreview({
  url,
  nome,
  detalhe,
  etapa,
  onRemover,
}: AnexoImagemPreviewProps) {
  return (
    <div className="flex items-center gap-3 rounded-lg border p-2">
      <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-md bg-muted">
        <img src={url} alt="" className="h-full w-full object-cover" />
        {etapa && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-white">
            <AnelProgresso progresso={etapa.progresso} rotulo={etapa.rotulo} />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{nome}</p>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {etapa ? etapa.rotulo : detalhe}
        </p>
      </div>
      {onRemover && (
        <button
          type="button"
          onClick={onRemover}
          aria-label="Remover anexo"
          className="shrink-0 cursor-pointer rounded-md p-1 text-muted-foreground hover:bg-muted"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}
