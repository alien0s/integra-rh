import {useMemo, useState } from 'react'
import { ExternalLink, LayoutGrid, Search } from 'lucide-react'


import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'


import { SETORES_CENTRAL, TOTAL_APPS, type AppCentral, type SetorCentral } from './centralAplicativos'

interface Props {
    open: boolean
    onOpenChange: (open: boolean) => void
}

function normalizar(texto: string) {
    return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function dominio(url: string) {
    try {
        return new URL(url).hostname.replace(/^www\./, '')
    } catch {
        return url
    }
}

function AppTitle({app, setor}: {app: AppCentral; setor: SetorCentral}) {
    const Icon = app.icon
    return (
    <a
      href={app.url}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex items-start gap-3 rounded-lg border bg-card p-3 transition-colors hover:border-primary/40 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-md', setor.cor)}>
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate font-medium leading-tight">{app.nome}</span>
          <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
        </span>
        <span className="mt-0.5 block text-sm leading-snug text-muted-foreground">{app.descricao}</span>
        <span className="mt-1 block truncate text-xs text-muted-foreground/70">{dominio(app.url)}</span>
      </span>
    </a>
    )
}

export function CentralAplicativosDialog({ open, onOpenChange }: Props) {
  const [busca, setBusca] = useState('')
  const [setorAtivo, setSetorAtivo] = useState<string | null>(null)

  const setoresFiltrados = useMemo(() => {
    const termo = normalizar(busca.trim())
    return SETORES_CENTRAL.filter((s) => !setorAtivo || s.id === setorAtivo)
      .map((setor) => ({
        ...setor,
        apps: termo
          ? setor.apps.filter((app) =>
              normalizar(`${app.nome} ${app.descricao} ${setor.nome}`).includes(termo),
            )
          : setor.apps,
      }))
      .filter((s) => s.apps.length > 0)
  }, [busca, setorAtivo])

  function handleOpenChange(aberto: boolean) {
    if (!aberto) {
      setBusca('')
      setSetorAtivo(null)
    }
    onOpenChange(aberto)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex h-[85vh] max-w-5xl flex-col gap-0 p-0">
        <DialogHeader className="border-b px-6 pb-4 pt-6">
          <DialogTitle className="flex items-center gap-2 text-xl">
            <LayoutGrid className="h-5 w-5 text-primary" />
            Central de Aplicativos
          </DialogTitle>
          <DialogDescription>
            {TOTAL_APPS} sistemas usados na Associação, separados por setor. Os links abrem em uma nova aba.
          </DialogDescription>
          <div className="relative mt-3">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar por nome, função ou setor"
              className="pl-9"
              autoFocus
            />
          </div>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Setores: lista lateral no desktop, faixa rolável no celular */}
          <nav className="flex shrink-0 gap-1 overflow-x-auto border-b p-3 md:w-56 md:flex-col md:overflow-y-auto md:border-b-0 md:border-r">
            <BotaoSetor
              ativo={setorAtivo === null}
              onClick={() => setSetorAtivo(null)}
              nome="Todos"
              total={TOTAL_APPS}
            />
            {SETORES_CENTRAL.map((setor) => (
              <BotaoSetor
                key={setor.id}
                ativo={setorAtivo === setor.id}
                onClick={() => setSetorAtivo(setor.id)}
                nome={setor.nome}
                total={setor.apps.length}
                setor={setor}
              />
            ))}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {setoresFiltrados.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                <p className="font-medium">Nenhum aplicativo encontrado para “{busca}”</p>
                <p className="text-sm text-muted-foreground">Tente outro nome ou veja todos os setores.</p>
                <button
                  type="button"
                  onClick={() => {
                    setBusca('')
                    setSetorAtivo(null)
                  }}
                  className="mt-2 text-sm font-medium text-primary hover:underline"
                >
                  Limpar busca
                </button>
              </div>
            ) : (
              <div className="space-y-8">
                {setoresFiltrados.map((setor) => {
                  const SetorIcon = setor.icon
                  return (
                    <section key={setor.id}>
                      <h3 className="mb-3 flex items-center gap-2 font-semibold">
                        <span className={cn('flex h-7 w-7 items-center justify-center rounded-md', setor.cor)}>
                          <SetorIcon className="h-4 w-4" />
                        </span>
                        {setor.nome}
                        <span className="text-sm font-normal text-muted-foreground">({setor.apps.length})</span>
                      </h3>
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {setor.apps.map((app) => (
                          <AppTitle key={app.id} app={app} setor={setor} />
                        ))}
                      </div>
                    </section>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function BotaoSetor({
  ativo,
  onClick,
  nome,
  total,
  setor,
}: {
  ativo: boolean
  onClick: () => void
  nome: string
  total: number
  setor?: SetorCentral
}) {
  const Icon = setor?.icon ?? LayoutGrid
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        ativo ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
      )}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="flex-1 md:truncate">{nome}</span>
      <span className={cn('text-xs', ativo ? 'text-primary-foreground/80' : 'text-muted-foreground/70')}>{total}</span>
    </button>
  )
}