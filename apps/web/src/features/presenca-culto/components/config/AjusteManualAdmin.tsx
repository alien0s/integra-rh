import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react'
import { PencilLine, Search, UserX } from 'lucide-react'
import { toast } from 'sonner'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import {
  ESTILOS_STATUS,
  estiloDoRegistro,
  formatarData,
  formatarHora,
  formatarPontos,
  hojeISO,
  iniciais,
  pontuacaoPorHora,
  statusPorHora,
} from '../../lib/formatacao'
import { presencaCultoService } from '../../services/presencaCultoService'
import type { RegistroDoDia, RegistroPresenca } from '../../types'

type StatusAjuste = 'Presente' | 'Atraso' | 'Falta'

/**
 * Ajuste manual (câmera não pegou, horário errado…): escolhe o dia, vê todo
 * mundo e corrige status/hora/pontos. O motivo é obrigatório e vai pro
 * histórico; o colaborador é notificado. Registro com justificativa em
 * aprovação não pode ser ajustado até alguém decidir.
 */
export function AjusteManualAdmin() {
  const [data, setData] = useState(hojeISO())
  const [registros, setRegistros] = useState<RegistroDoDia[]>([])
  const [semUsuario, setSemUsuario] = useState<RegistroPresenca[]>([])
  const [carregando, setCarregando] = useState(true)
  const [busca, setBusca] = useState('')
  const [editando, setEditando] = useState<RegistroDoDia | null>(null)

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      const [ano, mes] = data.split('-').map(Number)
      const [doDia, orfaos] = await Promise.all([
        presencaCultoService.registrosDoDia(data),
        presencaCultoService.semUsuario(ano, mes),
      ])
      setRegistros(doDia)
      setSemUsuario(orfaos)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setCarregando(false)
    }
  }, [data])

  useEffect(() => {
    carregar()
  }, [carregar])

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    if (!termo) return registros
    return registros.filter((r) =>
      `${r.usuario_nome ?? r.nome ?? ''} ${r.setor_nome ?? ''}`.toLowerCase().includes(termo),
    )
  }, [busca, registros])

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <Label htmlFor="data-ajuste">Dia</Label>
          <Input
            id="data-ajuste"
            type="date"
            value={data}
            onChange={(e: ChangeEvent<HTMLInputElement>) => e.target.value && setData(e.target.value)}
            className="w-48"
          />
        </div>
        <div className="relative sm:w-72">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={busca}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setBusca(e.target.value)}
            placeholder="Buscar pessoa ou setor"
            className="pl-9"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card">
        {carregando ? (
          <div className="flex flex-col gap-2 p-4">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : filtrados.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            {registros.length === 0 ? `Nenhum registro em ${formatarData(data)}.` : 'Ninguém encontrado com essa busca.'}
          </p>
        ) : (
          <ul className="divide-y">
            {filtrados.map((r) => {
              const estilo = ESTILOS_STATUS[estiloDoRegistro(r)]
              const bloqueado = r.status === 'Em Aprovação'
              return (
                <li key={r.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar className="h-9 w-9">
                      <AvatarImage src={r.usuario_foto} alt={r.usuario_nome ?? ''} />
                      <AvatarFallback>{iniciais(r.usuario_nome ?? r.nome)}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{r.usuario_nome ?? r.nome ?? r.codigo_aps_entidade}</p>
                      <p className="truncate text-xs text-muted-foreground">{r.setor_nome ?? '—'}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <span className={cn('rounded-full border px-2.5 py-0.5 text-xs font-medium', estilo.badge)}>
                      {estilo.rotulo}
                    </span>
                    <span className="w-12 tabular-nums">{formatarHora(r.hora)}</span>
                    <span className="w-14 tabular-nums">{formatarPontos(r.pontuacao)} pts</span>
                    {r.ajustado_manualmente && (
                      <PencilLine className="h-4 w-4 text-muted-foreground" aria-label="Ajustado manualmente" />
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={bloqueado}
                      title={bloqueado ? 'Há uma justificativa em aprovação' : undefined}
                      onClick={() => setEditando(r)}
                    >
                      Ajustar
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {semUsuario.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/60">
          <p className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-100">
            <UserX className="h-4 w-4" />
            {semUsuario.length} registro(s) do mês sem colaborador vinculado
          </p>
          <p className="text-xs text-amber-800 dark:text-amber-200">
            O código APS veio da carga mas não bate com ninguém no cadastro. Confira o "Código APS + Entidade" no cadastro do usuário.
          </p>
          <ul className="flex flex-wrap gap-2 text-xs">
            {semUsuario.map((r) => (
              <li key={r.id} className="rounded-md border bg-background px-2 py-1">
                {r.nome ?? 'Sem nome'} · {r.codigo_aps_entidade} · {formatarData(r.data)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <AjusteDialog
        registro={editando}
        onFechar={() => setEditando(null)}
        onSalvo={async () => {
          setEditando(null)
          await carregar()
        }}
      />
    </div>
  )
}

function AjusteDialog({
  registro,
  onFechar,
  onSalvo,
}: {
  registro: RegistroDoDia | null
  onFechar: () => void
  onSalvo: () => Promise<void>
}) {
  const [status, setStatus] = useState<StatusAjuste>('Presente')
  const [hora, setHora] = useState('')
  const [pontosManuais, setPontosManuais] = useState('')
  const [comentario, setComentario] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    if (!registro) return
    const original = (registro.status_original as StatusAjuste) ?? 'Falta'
    setStatus(['Presente', 'Atraso', 'Falta'].includes(original) ? original : 'Falta')
    setHora(registro.hora ? registro.hora.slice(0, 5) : '')
    setPontosManuais('')
    setComentario('')
    setErro(null)
  }, [registro])

  if (!registro) return null

  const pontosCalculados = status === 'Falta' ? -1 : pontuacaoPorHora(hora)
  const pontosFinais = pontosManuais !== '' ? Number(pontosManuais) : pontosCalculados

  function mudarHora(valor: string) {
    setHora(valor)
    if (valor && status !== 'Falta') setStatus(statusPorHora(valor))
  }

  async function salvar() {
    if (!registro) return
    if (status !== 'Falta' && !hora) return setErro('Informe a hora de chegada.')
    if (!comentario.trim()) return setErro('Informe o motivo do ajuste.')
    if (pontosManuais !== '' && !Number.isInteger(Number(pontosManuais))) {
      return setErro('A pontuação deve ser um número inteiro.')
    }
    setErro(null)
    setSalvando(true)
    try {
      await presencaCultoService.ajustar(registro.id, {
        status,
        hora: status === 'Falta' ? null : hora,
        ...(pontosManuais !== '' ? { pontuacao: Number(pontosManuais) } : {}),
        comentario: comentario.trim(),
      })
      toast.success('Registro ajustado. O colaborador foi notificado.')
      await onSalvo()
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open={!!registro} onOpenChange={(v: boolean) => !v && !salvando && onFechar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ajustar registro</DialogTitle>
          <DialogDescription>
            {registro.usuario_nome ?? registro.nome} · {formatarData(registro.data)}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {registro.tipo_justificativa && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
              Este registro tem uma justificativa ({registro.tipo_justificativa}). O ajuste substitui a justificativa:
              o registro passa a valer o que você definir aqui.
            </p>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2">
              <Label>Status</Label>
              <Select value={status} onValueChange={(v: string) => setStatus(v as StatusAjuste)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Presente">Presente</SelectItem>
                  <SelectItem value="Atraso">Atraso</SelectItem>
                  <SelectItem value="Falta">Falta</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="hora-ajuste">Hora de chegada</Label>
              <Input
                id="hora-ajuste"
                type="time"
                value={hora}
                disabled={status === 'Falta'}
                onChange={(e: ChangeEvent<HTMLInputElement>) => mudarHora(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="pontos-ajuste">Pontuação</Label>
            <Input
              id="pontos-ajuste"
              type="number"
              step={1}
              placeholder={`${formatarPontos(pontosCalculados)} (calculada pela hora)`}
              value={pontosManuais}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setPontosManuais(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Deixe vazio pra usar a pontuação das faixas de horário. Vai ficar: <b>{formatarPontos(pontosFinais)} pts</b>
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="motivo-ajuste">Motivo</Label>
            <Textarea
              id="motivo-ajuste"
              rows={3}
              value={comentario}
              placeholder="Ex.: a câmera não reconheceu, conferido com o líder"
              onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setComentario(e.target.value)}
            />
          </div>

          {erro && <p className="text-sm text-destructive">{erro}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={salvando}>
            {salvando ? 'Salvando…' : 'Salvar ajuste'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
