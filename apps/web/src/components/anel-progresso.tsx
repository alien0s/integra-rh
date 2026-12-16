import { cn } from '@/lib/utils'

const RAIO = 20
const CIRCUNFERENCIA = 2 * Math.PI * RAIO

interface AnelProgressoProps {
  /** De 0 a 1. */
  progresso: number
  /** O que está acontecendo, para leitores de tela. */
  rotulo: string
  className?: string
}

/**
 * Rosquinha de progresso (estilo envio de foto do WhatsApp): o arco cresce com
 * o progresso e o anel gira o tempo todo, pra nunca parecer travado. Usa a cor
 * do texto em volta.
 */
export function AnelProgresso({ progresso, rotulo, className }: AnelProgressoProps) {
  // Um arquinho já aparece no 0%, senão o giro não seria visto.
  const visivel = Math.max(0.08, Math.min(1, progresso))
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      role="progressbar"
      aria-label={rotulo}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progresso * 100)}
      className={cn('h-12 w-12 animate-spin [animation-duration:1.6s]', className)}
    >
      <circle cx="24" cy="24" r={RAIO} stroke="currentColor" strokeWidth="3.5" opacity="0.3" />
      <circle
        cx="24"
        cy="24"
        r={RAIO}
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray={CIRCUNFERENCIA}
        strokeDashoffset={CIRCUNFERENCIA * (1 - visivel)}
        className="transition-[stroke-dashoffset] duration-300 ease-out"
      />
    </svg>
  )
}
