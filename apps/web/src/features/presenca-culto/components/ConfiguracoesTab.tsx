import { useState } from 'react'
import { CalendarDays, PencilLine, Trophy, Workflow } from 'lucide-react'

import { Button } from '@/components/ui/button'

import {
  AjusteManualAdmin,
  CalendarioCultoAdmin,
  FluxoAprovacaoAdmin,
  PeriodosAdmin,
} from './config'

const SECOES = [
  { valor: 'calendario', rotulo: 'Calendário', icone: CalendarDays },
  { valor: 'ajuste', rotulo: 'Ajuste manual', icone: PencilLine },
  { valor: 'periodos', rotulo: 'Períodos', icone: Trophy },
  { valor: 'fluxo', rotulo: 'Fluxo de aprovação', icone: Workflow },
] as const

type Secao = (typeof SECOES)[number]['valor']

/**
 * Aba "Configurações" (gestão do RH: chefia do setor de RH + admins).
 * Cada seção carrega os próprios dados quando aberta.
 */
export function ConfiguracoesTab() {
  const [secao, setSecao] = useState<Secao>('calendario')

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        {SECOES.map(({ valor, rotulo, icone: Icone }) => (
          <Button
            key={valor}
            size="sm"
            variant={secao === valor ? 'default' : 'outline'}
            onClick={() => setSecao(valor)}
          >
            <Icone className="h-4 w-4" />
            {rotulo}
          </Button>
        ))}
      </div>

      {secao === 'calendario' && <CalendarioCultoAdmin />}
      {secao === 'ajuste' && <AjusteManualAdmin />}
      {secao === 'periodos' && <PeriodosAdmin />}
      {secao === 'fluxo' && <FluxoAprovacaoAdmin />}
    </div>
  )
}
