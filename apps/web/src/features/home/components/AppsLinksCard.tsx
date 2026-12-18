import { useMemo, useState } from 'react'
import { LayoutGrid, Search } from 'lucide-react'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

import { SETORES_CENTRAL, TOTAL_APPS, type AppCentral, type SetorCentral } from './centralAplicativos'

/** Tira acento e deixa minúsculo, pra busca achar "educacao" em "Educação". */
function normalizar(texto: string) {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function AppTile({ app, setor }: { app: AppCentral; setor: SetorCentral }) {
  const [logoQuebrada, setLogoQuebrada] = useState(false)
  const Icon = app.icon
  const usaLogo = !!app.logo && !logoQuebrada

  return (
    <a
      href={app.url}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex flex-col items-center gap-2 rounded-xl border bg-card p-4 text-center transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:bg-muted/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div
        className={cn(
          'flex h-12 w-12 shrink-0 items-center justify-center rounded-xl',
          usaLogo ? 'border bg-white p-1.5' : !app.corMarca && setor.cor,
        )}
        style={!usaLogo && app.corMarca ? { backgroundColor: app.corMarca } : undefined}
      >
        {usaLogo ? (
          <img
            src={app.logo}
            alt=""
            loading="lazy"
            className="h-full w-full object-contain"
            onError={() => setLogoQuebrada(true)}
          />
        ) : (
          <Icon className={cn('h-6 w-6', app.corMarca && 'text-white')} />
        )}
      </div>
      <div className="grid min-w-0 max-w-full gap-0.5">
        <span className="line-clamp-2 text-sm font-semibold leading-tight">{app.nome}</span>
        <span className="line-clamp-2 text-xs leading-snug text-muted-foreground">{app.descricao}</span>
      </div>
    </a>
  )
}

/** Central de Aplicativo / Links: todos os sistemas da Associação, separados por setor. */
export function AppsLinksCard() {
  const [busca, setBusca] = useState('')

  const setoresFiltrados = useMemo(() => {
    const termo = normalizar(busca.trim())
    if (!termo) return SETORES_CENTRAL
    return SETORES_CENTRAL.map((setor) => ({
      ...setor,
      apps: setor.apps.filter((app) =>
        normalizar(`${app.nome} ${app.descricao} ${setor.nome}`).includes(termo),
      ),
    })).filter((s) => s.apps.length > 0)
  }, [busca])

  function irParaSetor(id: string) {
    document.getElementById(`central-setor-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <Card className="shadow-none">
      <CardHeader className="gap-4 pb-2">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <LayoutGrid className="h-5 w-5" />
            </div>
            <div>
              <CardTitle className="text-lg">Central de Aplicativo / Links</CardTitle>
              <p className="text-sm text-muted-foreground">
                {TOTAL_APPS} sistemas da Associação, separados por setor
              </p>
            </div>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar sistema…"
              className="pl-9"
            />
          </div>
        </div>

        {/* Atalhos pros setores (somem durante a busca) */}
        {!busca.trim() && (
          <div className="flex flex-wrap gap-2">
            {SETORES_CENTRAL.map((setor) => {
              const Icon = setor.icon
              return (
                <button
                  key={setor.id}
                  type="button"
                  onClick={() => irParaSetor(setor.id)}
                  className="flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Icon className="h-3.5 w-3.5" />
                  {setor.nome}
                </button>
              )
            })}
          </div>
        )}
      </CardHeader>

      <CardContent className="space-y-8 pt-4">
        {setoresFiltrados.length === 0 ? (
          <div className="py-10 text-center">
            <p className="font-medium">Nenhum sistema encontrado para “{busca}”</p>
            <button
              type="button"
              onClick={() => setBusca('')}
              className="mt-2 text-sm font-medium text-primary hover:underline"
            >
              Limpar busca
            </button>
          </div>
        ) : (
          setoresFiltrados.map((setor) => {
            const SetorIcon = setor.icon
            return (
              <section key={setor.id} id={`central-setor-${setor.id}`} className="scroll-mt-4">
                <div className="mb-3 flex items-center gap-3">
                  <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg', setor.cor)}>
                    <SetorIcon className="h-4 w-4" />
                  </span>
                  <h3 className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
                    {setor.nome}
                  </h3>
                  <div className="h-px flex-1 bg-border" />
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                  {setor.apps.map((app) => (
                    <AppTile key={app.id} app={app} setor={setor} />
                  ))}
                </div>
              </section>
            )
          })
        )}
      </CardContent>
    </Card>
  )
}
