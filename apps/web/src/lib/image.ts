/**
 * Utilitários de imagem para recorte (crop) e redução de tamanho no browser,
 * usados pelo modal de troca de foto de perfil.
 */

/** Área de recorte em pixels (formato do react-easy-crop). */
export interface CropArea {
  x: number
  y: number
  width: number
  height: number
}

interface CropOptions {
  /** Lado máximo (px) da imagem final — avatar quadrado. Padrão 512. */
  maxSize?: number
  /** Tamanho máximo do arquivo em bytes. Padrão 3 MB. */
  maxBytes?: number
}

/** Carrega uma imagem a partir de uma URL/dataURL. */
function carregarImagem(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.addEventListener('load', () => resolve(img))
    img.addEventListener('error', reject)
    img.src = src
  })
}

/** Converte um canvas em Blob (JPEG por padrão) na qualidade informada. */
function canvasParaBlob(
  canvas: HTMLCanvasElement,
  quality: number,
  tipo = 'image/jpeg',
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Falha ao gerar a imagem'))),
      tipo,
      quality,
    )
  })
}

/**
 * Recorta a área selecionada, redimensiona para no máximo `maxSize`px e
 * comprime para um JPEG que caiba em `maxBytes` (reduz a qualidade em passos
 * até atingir o limite). Retorna o Blob pronto para upload.
 */
export async function getCroppedBlob(
  imageSrc: string,
  area: CropArea,
  { maxSize = 512, maxBytes = 3 * 1024 * 1024 }: CropOptions = {},
): Promise<Blob> {
  const image = await carregarImagem(imageSrc)

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Canvas não suportado neste navegador')
  }

  // Saída quadrada, limitada a maxSize (não amplia além do recorte original).
  const lado = Math.min(maxSize, Math.round(area.width))
  canvas.width = lado
  canvas.height = lado

  ctx.drawImage(
    image,
    area.x,
    area.y,
    area.width,
    area.height,
    0,
    0,
    lado,
    lado,
  )

  // Comprime reduzindo a qualidade até caber no limite de bytes.
  let quality = 0.92
  let blob = await canvasParaBlob(canvas, quality)
  while (blob.size > maxBytes && quality > 0.4) {
    quality -= 0.1
    blob = await canvasParaBlob(canvas, quality)
  }

  return blob
}

/** Lê um File como dataURL (base64), usado para alimentar o cropper. */
export function lerArquivoComoDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => resolve(reader.result as string))
    reader.addEventListener('error', reject)
    reader.readAsDataURL(file)
  })
}

/** WebP animado ou APNG: o canvas só guardaria o primeiro quadro. */
async function ehAnimada(file: File): Promise<boolean> {
  if (file.type !== 'image/webp' && file.type !== 'image/png') return false
  // As duas marcas ficam no começo do arquivo, antes dos dados da imagem.
  const bytes = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer())
  const texto = new TextDecoder('latin1').decode(bytes)
  if (file.type === 'image/webp') {
    return texto.slice(12, 16) === 'VP8X' && ((bytes[20] ?? 0) & 0x02) !== 0
  }
  const inicioDados = texto.indexOf('IDAT')
  return texto.slice(0, inicioDados === -1 ? undefined : inicioDados).includes('acTL')
}

/** Maior lado da imagem convertida — folga pra telas de alta densidade. */
const LADO_MAXIMO_WEBP = 1920
const QUALIDADE_WEBP = 0.85

/**
 * Converte uma imagem para WebP no navegador, limitando o maior lado a
 * 1920 px. `onProgresso` recebe de 0 a 1 a cada etapa concluída (abrir,
 * redimensionar, converter) — o navegador não informa o andamento dentro de
 * cada uma.
 *
 * Devolve o arquivo original quando converter não ajuda: imagem animada,
 * resultado maior que o original ou navegador que não gera WebP (Safari).
 */
export async function converterParaWebp(
  file: File,
  onProgresso?: (fracao: number) => void,
): Promise<File> {
  if (await ehAnimada(file)) return file
  onProgresso?.(0.1)

  const url = URL.createObjectURL(file)
  try {
    const imagem = await carregarImagem(url)
    await imagem.decode()
    onProgresso?.(0.45)

    const escala = Math.min(
      1,
      LADO_MAXIMO_WEBP / Math.max(imagem.naturalWidth, imagem.naturalHeight),
    )
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(imagem.naturalWidth * escala))
    canvas.height = Math.max(1, Math.round(imagem.naturalHeight * escala))
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(imagem, 0, 0, canvas.width, canvas.height)
    onProgresso?.(0.65)

    const blob = await canvasParaBlob(canvas, QUALIDADE_WEBP, 'image/webp')
    onProgresso?.(1)
    if (blob.type !== 'image/webp' || blob.size >= file.size) return file

    const nome = file.name.replace(/\.[^.]*$/, '') || 'imagem'
    return new File([blob], `${nome}.webp`, { type: 'image/webp' })
  } finally {
    URL.revokeObjectURL(url)
  }
}
