import { useCallback, useEffect, useState } from 'react'
import { Save } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'

import { presencaCultoService } from '../../services/presencaCultoService'
import type { ConfigPresenca, EntidadeAssistente, SetorSuperior, UsuarioOpcao } from '../../types'
import { UsuarioCombobox } from './UsuarioCombobox'

/**
 * Quem aprova o quê:
 *   1. Configuração geral: setor de RH (a chefia dele gerencia o módulo),
 *      aprovador final e Tesoureiro (vazio = padrão).
 *   2. Superior do setor: exceção pra quando quem faltou é o gestor e o setor
 *      não tem outra chefia.
 *   3. Tesoureiro Assistente por entidade: último degrau da escada.
 */
export function FluxoAprovacaoAdmin() {
  const [config, setConfig] = useState<ConfigPresenca | null>(null)
  const [setores, setSetores] = useState<SetorSuperior[]>([])
  const [entidades, setEntidades] = useState<EntidadeAssistente[]>([])
  const [usuarios, setUsuarios] = useState<UsuarioOpcao[]>([])
  const [carregando, setCarregando] = useState(true)

  const [setorRh, setSetorRh] = useState<string | null>(null)
  const [aprovadorFinal, setAprovadorFinal] = useState<string | null>(null)
  const [tesoureiro, setTesoureiro] = useState<string | null>(null)
  const [salvandoConfig, setSalvandoConfig] = useState(false)

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      const [c, s, e, u] = await Promise.all([
        presencaCultoService.config(),
        presencaCultoService.setores(),
        presencaCultoService.entidades(),
        presencaCultoService.usuarios(),
      ])
      setConfig(c)
      setSetores(s)
      setEntidades(e)
      setUsuarios(u)
      setSetorRh(c.setor_rh_id)
      setAprovadorFinal(c.aprovador_final_id)
      setTesoureiro(c.tesoureiro_id)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  async function salvarConfig() {
    setSalvandoConfig(true)
    try {
      const nova = await presencaCultoService.atualizarConfig({
        setor_rh_id: setorRh,
        aprovador_final_id: aprovadorFinal,
        tesoureiro_id: tesoureiro,
      })
      setConfig(nova)
      toast.success('Configuração salva. Vale pras próximas justificativas.')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSalvandoConfig(false)
    }
  }

  async function mudarSuperior(setorId: string, superiorId: string | null) {
    try {
      if (superiorId) await presencaCultoService.definirSuperior(setorId, superiorId)
      else await presencaCultoService.removerSuperior(setorId)
      setSetores(await presencaCultoService.setores())
      toast.success('Superior do setor atualizado.')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function mudarAssistente(entityId: string, assistenteId: string | null) {
    try {
      if (assistenteId) await presencaCultoService.definirAssistente(entityId, assistenteId)
      else await presencaCultoService.removerAssistente(entityId)
      setEntidades(await presencaCultoService.entidades())
      toast.success('Tesoureiro Assistente atualizado.')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (carregando || !config) {
    return <Skeleton className="h-96 w-full rounded-xl" />
  }

  const configAlterada =
    setorRh !== config.setor_rh_id ||
    aprovadorFinal !== config.aprovador_final_id ||
    tesoureiro !== config.tesoureiro_id

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-6">
        <div>
          <h3 className="text-base font-semibold">Configuração geral</h3>
          <p className="text-sm text-muted-foreground">
            A chefia do setor de RH (gerente e coordenador no cadastro de setores) gerencia este módulo.
            Mudanças valem pras próximas justificativas; as que já estão em aprovação seguem com quem já estava.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div className="flex flex-col gap-2">
            <Label>Setor de RH</Label>
            <Select value={setorRh ?? ''} onValueChange={(v: string) => setSetorRh(v || null)}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Selecione o setor" />
              </SelectTrigger>
              <SelectContent>
                {setores.map((s) => (
                  <SelectItem key={s.setor_id} value={s.setor_id}>
                    {s.setor_nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Coordenação atual: {config.coordenador_rh_nome ?? '—'}
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <Label>Aprovador final</Label>
            <UsuarioCombobox
              usuarios={usuarios}
              value={aprovadorFinal}
              onChange={setAprovadorFinal}
              placeholder={`Padrão: ${config.aprovador_final_nome ?? 'gerente do setor de RH'}`}
              permitirLimpar
            />
            <p className="text-xs text-muted-foreground">Vazio = gerente do setor de RH.</p>
          </div>

          <div className="flex flex-col gap-2">
            <Label>Tesoureiro</Label>
            <UsuarioCombobox
              usuarios={usuarios}
              value={tesoureiro}
              onChange={setTesoureiro}
              placeholder={`Padrão: ${config.tesoureiro_nome ?? 'papel Tesoureiro'}`}
              permitirLimpar
            />
            <p className="text-xs text-muted-foreground">Aprova as faltas do aprovador final.</p>
          </div>
        </div>

        <div className="flex justify-end">
          <Button size="sm" onClick={salvarConfig} disabled={!configAlterada || salvandoConfig}>
            <Save className="h-4 w-4" />
            {salvandoConfig ? 'Salvando…' : 'Salvar configuração'}
          </Button>
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-6">
        <div>
          <h3 className="text-base font-semibold">Tesoureiro Assistente por entidade</h3>
          <p className="text-sm text-muted-foreground">
            Último degrau da escada: quando o setor da pessoa não tem coordenador nem gerente. Entidade sem
            assistente vai direto pro aprovador final.
          </p>
        </div>
        <ul className="divide-y rounded-lg border">
          {entidades.map((e) => (
            <li key={e.entity_id} className="grid items-center gap-2 px-3 py-2 sm:grid-cols-[1fr_320px]">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{e.entidade_nome}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {e.entidade_grupo ? `Grupo ${e.entidade_grupo}` : 'Sem grupo'}
                </p>
              </div>
              <UsuarioCombobox
                usuarios={usuarios}
                value={e.assistente_id}
                onChange={(id) => mudarAssistente(e.entity_id, id)}
                placeholder="Sem assistente"
                permitirLimpar
              />
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-6">
        <div>
          <h3 className="text-base font-semibold">Superior do setor (exceção)</h3>
          <p className="text-sm text-muted-foreground">
            Só é usado quando quem faltou é a chefia do setor e não há outra chefia acima dele no próprio
            setor. Normalmente fica vazio.
          </p>
        </div>
        <ul className="divide-y rounded-lg border">
          {setores.map((s) => (
            <li key={s.setor_id} className="grid items-center gap-2 px-3 py-2 sm:grid-cols-[1fr_1fr_320px]">
              <span className="text-sm font-medium">{s.setor_nome}</span>
              <span className="truncate text-xs text-muted-foreground">Gerente: {s.gestor_nome ?? '—'}</span>
              <UsuarioCombobox
                usuarios={usuarios}
                value={s.superior_id}
                onChange={(id) => mudarSuperior(s.setor_id, id)}
                placeholder="Sem exceção"
                permitirLimpar
              />
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
