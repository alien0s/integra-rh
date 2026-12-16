import { useCallback, useEffect, useRef, useState } from 'react'

import { converterParaWebp } from '@/lib/image'

/** Tempo da rosquinha completar a volta antes de sumir (transição do anel). */
const FECHAMENTO_ANEL_MS = 350

function formatarTamanho(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`
}

/**
 * Anexo do "Novo comunicado": imagem é convertida pra WebP assim que é
 * escolhida (`conversao` = andamento de 0 a 1, null quando parado); PDF passa
 * direto. `arquivo` é o que deve ser enviado.
 */
export function useAnexoComunicado() {
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [detalhe, setDetalhe] = useState('')
  const [conversao, setConversao] = useState<number | null>(null)
  // Cada escolha tem um número: se a pessoa trocar ou remover o arquivo no
  // meio da conversão, o resultado da anterior é descartado.
  const escolhaAtual = useRef(0)

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  const escolher = useCallback(async (novo: File | null) => {
    const escolha = ++escolhaAtual.current
    const ehImagem = novo?.type.startsWith('image/') ?? false
    setArquivo(novo)
    setPreviewUrl(novo && ehImagem ? URL.createObjectURL(novo) : null)
    setConversao(ehImagem ? 0 : null)
    if (!novo || !ehImagem) return

    let final = novo
    try {
      final = await converterParaWebp(novo, (fracao) => {
        if (escolha === escolhaAtual.current) setConversao(fracao)
      })
      await new Promise((resolve) => setTimeout(resolve, FECHAMENTO_ANEL_MS))
    } catch (error) {
      // Não deu pra converter: segue com o original, que a API também aceita.
      console.error('Falha ao converter a imagem do comunicado', error)
    }
    if (escolha !== escolhaAtual.current) return
    setArquivo(final)
    setDetalhe(
      final === novo
        ? formatarTamanho(novo.size)
        : `${formatarTamanho(novo.size)} → ${formatarTamanho(final.size)}`,
    )
    setConversao(null)
  }, [])

  return { arquivo, previewUrl, detalhe, conversao, escolher }
}
