import { useCallback, useEffect, useState, type ChangeEvent } from 'react'
import { Lock, LockOpen, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'

import { formatarData, hojeISO } from '../../lib/formatacao'
import { presencaCultoService } from '../../services/presencaCultoService'
import type { Periodo, PeriodoInput } from '../../types'

/**
 * Períodos de premiação (o "trimestre" do programa não é de calendário).
 * Fechar um período congela o ranking dele.
 */
export function PeriodosAdmin() {
  const [periodos, setPeriodos] = useState<Periodo[]>([])
  const [carregando, setCarregando] = useState(true)
  const [editando, setEditando] = useState<Periodo | 'novo' | null>(null)

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      setPeriodos(await presencaCultoService.periodos())
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  const hoje = hojeISO()

  async function alternarFechado(p: Periodo) {
    try {
      await presencaCultoService.atualizarPeriodo(p.id, { fechado: !p.fechado })
      toast.success(p.fechado ? 'Período reaberto.' : 'Período fechado: o ranking ficou congelado.')
      await carregar()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function excluir(p: Periodo) {
    if (!window.confirm(`Excluir o período "${p.nome}"? Os registros de presença não são apagados.`)) return
    try {
      await presencaCultoService.excluirPeriodo(p.id)
      toast.success('Período excluído.')
      await carregar()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          O ranking de cada período considera só os dias de culto dentro das datas dele.
        </p>
        <Button size="sm" onClick={() => setEditando('novo')}>
          <Plus className="h-4 w-4" />
          Novo período
        </Button>
      </div>

      {carregando ? (
        <Skeleton className="h-32 w-full rounded-xl" />
      ) : periodos.length === 0 ? (
        <p className="rounded-xl border border-dashed py-10 text-center text-sm text-muted-foreground">
          Nenhum período cadastrado.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {periodos.map((p) => {
            const inicio = p.data_inicio.slice(0, 10)
            const fim = p.data_fim.slice(0, 10)
            const vigente = inicio <= hoje && hoje <= fim
            return (
              <div key={p.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold">{p.nome}</p>
                    {vigente && (
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
                        Vigente
                      </span>
                    )}
                    {p.fechado && (
                      <span className="rounded-full border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                        Fechado
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {formatarData(inicio)} a {formatarData(fim)}
                    {p.data_premiacao && ` · premiação ${formatarData(p.data_premiacao)}`}
                    {p.recurso_inicio && p.recurso_fim &&
                      ` · recursos de ${formatarData(p.recurso_inicio)} a ${formatarData(p.recurso_fim)}`}
                  </p>
                </div>
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => alternarFechado(p)}>
                    {p.fechado ? <LockOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                    {p.fechado ? 'Reabrir' : 'Fechar'}
                  </Button>
                  <Button variant="ghost" size="icon" onClick={() => setEditando(p)} aria-label="Editar">
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-destructive hover:text-destructive"
                    onClick={() => excluir(p)}
                    aria-label="Excluir"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <PeriodoDialog
        periodo={editando}
        onFechar={() => setEditando(null)}
        onSalvo={async () => {
          setEditando(null)
          await carregar()
        }}
      />
    </div>
  )
}

const VAZIO = {
  nome: '',
  data_inicio: '',
  data_fim: '',
  data_premiacao: '',
  recurso_inicio: '',
  recurso_fim: '',
}

function PeriodoDialog({
  periodo,
  onFechar,
  onSalvo,
}: {
  periodo: Periodo | 'novo' | null
  onFechar: () => void
  onSalvo: () => Promise<void>
}) {
  const [form, setForm] = useState(VAZIO)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    setErro(null)
    if (!periodo || periodo === 'novo') {
      setForm(VAZIO)
      return
    }
    const d = (v: string | null) => (v ? v.slice(0, 10) : '')
    setForm({
      nome: periodo.nome,
      data_inicio: d(periodo.data_inicio),
      data_fim: d(periodo.data_fim),
      data_premiacao: d(periodo.data_premiacao),
      recurso_inicio: d(periodo.recurso_inicio),
      recurso_fim: d(periodo.recurso_fim),
    })
  }, [periodo])

  if (!periodo) return null

  const campo = (chave: keyof typeof VAZIO) => ({
    value: form[chave],
    onChange: (e: ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [chave]: e.target.value })),
  })

  async function salvar() {
    if (!form.nome.trim() || !form.data_inicio || !form.data_fim) {
      return setErro('Preencha o nome, o início e o fim.')
    }
    if (form.data_fim < form.data_inicio) return setErro('O fim precisa ser depois do início.')
    const input: PeriodoInput = {
      nome: form.nome.trim(),
      data_inicio: form.data_inicio,
      data_fim: form.data_fim,
      data_premiacao: form.data_premiacao || null,
      recurso_inicio: form.recurso_inicio || null,
      recurso_fim: form.recurso_fim || null,
    }
    setErro(null)
    setSalvando(true)
    try {
      if (periodo === 'novo') await presencaCultoService.criarPeriodo(input)
      else if (periodo) await presencaCultoService.atualizarPeriodo(periodo.id, input)
      toast.success('Período salvo.')
      await onSalvo()
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open={!!periodo} onOpenChange={(v: boolean) => !v && !salvando && onFechar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{periodo === 'novo' ? 'Novo período' : 'Editar período'}</DialogTitle>
          <DialogDescription>Ex.: 4º Trimestre 2026, de 01/10 a 08/12, premiação em 11/12.</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="periodo-nome">Nome</Label>
            <Input id="periodo-nome" placeholder="4º Trimestre 2026" {...campo('nome')} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="periodo-inicio">Início</Label>
              <Input id="periodo-inicio" type="date" {...campo('data_inicio')} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="periodo-fim">Fim</Label>
              <Input id="periodo-fim" type="date" {...campo('data_fim')} />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="periodo-premiacao">Premiação (opcional)</Label>
            <Input id="periodo-premiacao" type="date" {...campo('data_premiacao')} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="periodo-recurso-inicio">Recursos de</Label>
              <Input id="periodo-recurso-inicio" type="date" {...campo('recurso_inicio')} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="periodo-recurso-fim">até</Label>
              <Input id="periodo-recurso-fim" type="date" {...campo('recurso_fim')} />
            </div>
          </div>
          {erro && <p className="text-sm text-destructive">{erro}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={salvando}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
