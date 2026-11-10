import { useState } from 'react'
import { Workflow } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { FluxoAprovacaoAdmin } from './FluxoAprovacaoAdmin'

/**
 * Diálogo ADMIN com a tela do fluxo de aprovação de férias. Todas as etapas
 * são configuráveis DE VERDADE, por grupo de entidade (tabela
 * fluxo_papel_por_etapa): a 1ª etapa (gerente e/ou coordenador de cada setor
 * vinculado) tem os papéis exigidos editáveis; as etapas de RH e Tesoureiro
 * Assistente têm o decisor único editável — ver FluxoAprovacaoAdmin.tsx.
 */
export function FluxoAprovacaoDialog() {
  const [aberto, setAberto] = useState(false)

  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <Workflow className="h-4 w-4" />
          Fluxo de aprovação
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] w-[calc(100%-2rem)] flex-col sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Fluxo de aprovação</DialogTitle>
          <DialogDescription>
            Configure quem decide cada etapa da aprovação de férias.
          </DialogDescription>
        </DialogHeader>

        <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6">
          <FluxoAprovacaoAdmin />
        </div>
      </DialogContent>
    </Dialog>
  )
}
