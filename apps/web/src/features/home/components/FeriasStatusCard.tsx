import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Palmtree } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { FeriasStatus } from '../types'

/**
 * Card de status de férias do colaborador logado. Suporta os dois estados:
 *   - `diasParaFerias` preenchido → já tem férias aprovadas chegando.
 *   - `diasParaFerias` null → ainda não solicitou férias pro ciclo vigente
 *     (null tanto se não há nenhuma aprovada chegando quanto se já existe um
 *     pedido pendente ainda não decidido — ver `proximaAprovada` em
 *     `getResumoFerias`, lib/ferias.ts).
 *   - `emFerias` → está de férias hoje: "Aproveite suas férias!" + quando
 *     volta. O retorno é o 1º dia útil após o fim (calculado no back,
 *     pulando sábado, domingo e feriados cadastrados).
 */
/**
 * Emojis do Microsoft Teams (Emojipedia) que revezam a cada 4s enquanto a
 * pessoa está de férias. Os animados já são APNG; a praia só existe estática
 * no Teams, então balança via CSS (animate-emoji-bounce, igual ao
 * AniversariantesCard).
 */
const EMOJIS_FERIAS = [
  { src: '/emojis/smiling-face-with-sunglasses.png', alt: '😎', animado: true },
  { src: '/emojis/sun-with-face.png', alt: '🌞', animado: true },
  { src: '/emojis/parachute.png', alt: '🪂', animado: true },
  { src: '/emojis/airplane.png', alt: '✈️', animado: true },
  { src: '/emojis/canoe.png', alt: '🛶', animado: true },
  { src: '/emojis/beach-with-umbrella.webp', alt: '🏖️', animado: false },
]
const INTERVALO_EMOJI_MS = 4000

/** Emoji que troca a cada 4s — só montado quando a pessoa está de férias. */
function EmojiFerias() {
  const [indice, setIndice] = useState(0)

  useEffect(() => {
    // Pré-carrega todos pra troca não piscar.
    for (const e of EMOJIS_FERIAS) new Image().src = e.src
    const id = setInterval(() => setIndice((i) => (i + 1) % EMOJIS_FERIAS.length), INTERVALO_EMOJI_MS)
    return () => clearInterval(id)
  }, [])

  const emoji = EMOJIS_FERIAS[indice]
  return (
    <img
      key={emoji.src}
      src={emoji.src}
      alt={emoji.alt}
      className={`inline-block h-9 w-9 shrink-0 animate-in fade-in-0 zoom-in-75 duration-300 ${emoji.animado ? '' : 'animate-emoji-bounce'}`}
    />
  )
}

const DIAS_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado']

/** "YYYY-MM-DD" → Date local (sem deslocar o dia pelo fuso). */
function dataLocal(iso: string): Date {
  const [a, m, d] = iso.split('-').map(Number)
  return new Date(a, m - 1, d)
}

/** "segunda-feira, 24/11" */
function diaSemanaEData(iso: string): string {
  const d = dataLocal(iso)
  return `${DIAS_SEMANA[d.getDay()]}, ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function FeriasStatusCard({
  diasParaFerias,
  periodo,
  emFerias,
  dataRetorno,
  diasParaRetorno,
  feriadosAntesDoRetorno = [],
}: FeriasStatus) {
  const navigate = useNavigate()
  const temFeriasAgendada = diasParaFerias !== null
  const estaDeFerias = Boolean(emFerias && dataRetorno)

  return (
    <Card className="md:h-80 shadow-none">
      <CardHeader className="flex flex-row items-center gap-2 pb-2">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600 dark:bg-emerald-900/50 dark:text-emerald-400">
          <Palmtree className="h-5 w-5" />
        </div>
        <CardTitle className="text-lg">Férias</CardTitle>
      </CardHeader>
      <CardContent className="pt-2">
        {estaDeFerias && dataRetorno ? (
          <>
            <p className="flex items-center gap-2 text-2xl font-bold tracking-tight">
              <EmojiFerias />
              Aproveite suas férias!
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              Você volta{' '}
              {diasParaRetorno === 1 ? 'amanhã' : `em ${diasParaRetorno} dias`},{' '}
              {diasParaRetorno === 1 ? '' : 'na '}
              <span className="font-medium text-foreground">{diaSemanaEData(dataRetorno)}</span>.
            </p>
            {feriadosAntesDoRetorno.length > 0 && (
              <p className="mt-1 text-xs text-muted-foreground">
                {feriadosAntesDoRetorno
                  .map((f) => `${diaSemanaEData(f.data).split(', ')[1]} é feriado (${f.nome})`)
                  .join(' · ')}
              </p>
            )}
            {periodo && <p className="mt-1 text-xs text-muted-foreground">Período: {periodo}</p>}
          </>
        ) : temFeriasAgendada ? (
          <>
            <p className="text-2xl font-bold tracking-tight">
              Você sai de férias em {diasParaFerias} {diasParaFerias === 1 ? 'dia' : 'dias'}
            </p>
            {periodo && (
              <p className="mt-1 text-sm text-muted-foreground">Período: {periodo}</p>
            )}
          </>
        ) : (
          <>
            <p className="text-xl font-bold tracking-tight text-amber-600 dark:text-amber-400">
              Você ainda não solicitou férias
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Solicite pra garantir seu período aquisitivo vigente.
            </p>
            <Button size="sm" className="mt-3" onClick={() => navigate('/ferias')}>
              Solicitar férias
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  )
}
