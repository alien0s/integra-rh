import { useState } from 'react'
import { Check, ChevronsUpDown, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

import type { UsuarioOpcao } from '../../types'

interface UsuarioComboboxProps {
  usuarios: UsuarioOpcao[]
  value: string | null
  onChange: (id: string | null) => void
  placeholder?: string
  /** Mostra o "x" pra limpar (volta pro padrão). */
  permitirLimpar?: boolean
  disabled?: boolean
}

/** Seleção de usuário com busca por nome, e-mail ou setor. */
export function UsuarioCombobox({
  usuarios,
  value,
  onChange,
  placeholder = 'Selecione uma pessoa',
  permitirLimpar,
  disabled,
}: UsuarioComboboxProps) {
  const [aberto, setAberto] = useState(false)
  const selecionado = usuarios.find((u) => u.id === value) ?? null

  return (
    <div className="flex items-center gap-1">
      <Popover open={aberto} onOpenChange={setAberto}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            aria-expanded={aberto}
            disabled={disabled}
            className="w-full min-w-0 justify-between font-normal"
          >
            <span className={cn('truncate', !selecionado && 'text-muted-foreground')}>
              {selecionado ? selecionado.nome : placeholder}
            </span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-72 p-0" align="start">
          <Command
            filter={(valor: string, busca: string) =>
              valor.toLowerCase().includes(busca.toLowerCase()) ? 1 : 0
            }
          >
            <CommandInput placeholder="Buscar por nome, e-mail ou setor…" />
            <CommandList>
              <CommandEmpty>Ninguém encontrado.</CommandEmpty>
              <CommandGroup>
                {usuarios.map((u) => (
                  <CommandItem
                    key={u.id}
                    value={`${u.nome} ${u.email} ${u.setor_nome ?? ''}`}
                    onSelect={() => {
                      onChange(u.id)
                      setAberto(false)
                    }}
                  >
                    <Check className={cn('mr-2 h-4 w-4', value === u.id ? 'opacity-100' : 'opacity-0')} />
                    <div className="min-w-0">
                      <p className="truncate text-sm">{u.nome}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {u.setor_nome ?? u.email}
                      </p>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {permitirLimpar && value && !disabled && (
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9 shrink-0"
          onClick={() => onChange(null)}
          aria-label="Limpar"
        >
          <X className="h-4 w-4" />
        </Button>
      )}
    </div>
  )
}
