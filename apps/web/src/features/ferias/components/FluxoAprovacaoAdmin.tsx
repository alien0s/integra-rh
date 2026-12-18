import { Fragment, useEffect, useState } from 'react'
import { BlocosSkeleton } from '@/components/lista-skeleton'
import { AlertCircle, ArrowRight, Check, Info, Pencil, Trash2, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

import { useUsuarioLogado } from '@/features/auth/hooks'
import { GRUPOS_ENTIDADE } from '@/features/tabelas/types'
import { usePapeis } from '@/features/tabelas/hooks'
import { useFluxoFeriasConfig } from '../hooks'
import type { EtapaDecisorUnico, EtapaFluxo } from '../types'

/**
 * Etapa de decisor único configurável por grupo de entidade — só a de RH.
 * A de Tesoureiro Assistente (APROVADO_RH) saiu daqui: esse papel aprova
 * QUALQUER etapa, de qualquer solicitação, independente de configuração
 * (PAPEIS_APROVAM_QUALQUER_ETAPA, lib/feriasFluxo.ts — hoje hardcoded nesse
 * const, ver o aviso abaixo do fluxo). `padrao` é o papel usado quando não
 * há exceção cadastrada pra esse grupo (ver SELECT_SOLICITACAO em lib/ferias.ts).
 */
const ETAPAS_DECISOR_UNICO: { codigo: EtapaDecisorUnico; titulo: string; padrao: string }[] = [
  { codigo: 'APROVADO_GESTOR', titulo: 'Aprovação RH', padrao: 'Recursos Humanos' },
]

/** Os dois únicos papéis vinculados à liderança de um setor — a 1ª etapa só aceita esses. */
const PAPEIS_ETAPA1 = [
  { codigo: 'GESTOR', titulo: 'Gerente' },
  { codigo: 'COORDENADOR', titulo: 'Coordenador' },
] as const

/**
 * Tela "Fluxo de aprovação" (ADMIN, módulo Férias) — todas as etapas são
 * configuráveis DE VERDADE, por grupo de entidade (tabela
 * fluxo_papel_por_etapa): a 1ª etapa (gerente e/ou coordenador de cada setor
 * vinculado) tem os papéis exigidos editáveis; as etapas de RH e Tesoureiro
 * Assistente têm o decisor único editável. Mudar aqui muda quem decide de
 * verdade a aprovação, pra essa entidade.
 */
export function FluxoAprovacaoAdmin() {
  const { usuario: usuarioLogado } = useUsuarioLogado()
  const { papeis, isLoading: carregandoPapeis, error: erroPapeis } = usePapeis()
  const {
    config,
    isLoading: carregandoConfig,
    error: erroConfig,
    definir,
    removerPapel,
    remover,
  } = useFluxoFeriasConfig()

  const [grupoSelecionado, setGrupoSelecionado] = useState<string>('')
  const [etapaEditando, setEtapaEditando] = useState<EtapaFluxo | null>(null)
  const [papelTemp, setPapelTemp] = useState('')
  const [salvando, setSalvando] = useState<string | null>(null)
  const [erroSalvar, setErroSalvar] = useState<string | null>(null)

  // Pré-seleciona a entidade do usuário logado assim que o perfil carrega,
  // mas só uma vez — depois disso o filtro fica livre pra ele trocar.
  useEffect(() => {
    if (grupoSelecionado) return
    setGrupoSelecionado(usuarioLogado?.entidadeGrupo ?? GRUPOS_ENTIDADE[0])
  }, [usuarioLogado, grupoSelecionado])

  if (erroPapeis || erroConfig) {
    return <p className="py-6 text-center text-sm text-destructive">{erroPapeis ?? erroConfig}</p>
  }
  if (carregandoPapeis || carregandoConfig || !grupoSelecionado) {
    return <BlocosSkeleton quantidade={4} className="gap-3" blocoClassName="h-20 rounded-lg" />
  }

  const overridesEtapa1 = config.filter((c) => c.grupo === grupoSelecionado && c.etapa === 'PENDENTE')
  const temOverrideEtapa1 = overridesEtapa1.length > 0

  function papelExigidoEtapa1(papelCodigo: string): boolean {
    return temOverrideEtapa1 ? overridesEtapa1.some((o) => o.papelCodigo === papelCodigo) : true
  }

  function overridePara(etapa: EtapaDecisorUnico) {
    return config.find((c) => c.grupo === grupoSelecionado && c.etapa === etapa)
  }

  async function handleSalvar(etapa: EtapaDecisorUnico) {
    if (!papelTemp) return
    setSalvando(etapa)
    setErroSalvar(null)
    try {
      await definir(grupoSelecionado, etapa, papelTemp)
      setEtapaEditando(null)
    } catch (erro) {
      setErroSalvar(erro instanceof Error ? erro.message : 'Falha ao salvar.')
    } finally {
      setSalvando(null)
    }
  }

  async function handleUsarPadrao(etapa: EtapaFluxo) {
    setSalvando(etapa)
    setErroSalvar(null)
    try {
      await remover(grupoSelecionado, etapa)
    } catch (erro) {
      setErroSalvar(erro instanceof Error ? erro.message : 'Falha ao voltar ao padrão.')
    } finally {
      setSalvando(null)
    }
  }

  async function handleToggleEtapa1(papelCodigo: 'GESTOR' | 'COORDENADOR') {
    const papel = papeis.find((p) => p.codigo === papelCodigo)
    if (!papel) return
    const outroCodigo = papelCodigo === 'GESTOR' ? 'COORDENADOR' : 'GESTOR'
    const outroPapel = papeis.find((p) => p.codigo === outroCodigo)
    const exigidoAgora = papelExigidoEtapa1(papelCodigo)

    setSalvando(`PENDENTE:${papelCodigo}`)
    setErroSalvar(null)
    try {
      if (exigidoAgora) {
        if (!temOverrideEtapa1) {
          // Estava no padrão (os dois implícitos) — pra tirar este, precisa
          // criar a exceção explícita só com o outro papel.
          if (outroPapel) await definir(grupoSelecionado, 'PENDENTE', outroPapel.id)
        } else {
          const linha = overridesEtapa1.find((o) => o.papelCodigo === papelCodigo)
          if (linha) await removerPapel(grupoSelecionado, 'PENDENTE', linha.papelId)
        }
      } else {
        await definir(grupoSelecionado, 'PENDENTE', papel.id)
      }
    } catch (erro) {
      setErroSalvar(erro instanceof Error ? erro.message : 'Falha ao atualizar a 1ª etapa.')
    } finally {
      setSalvando(null)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          Todas as etapas abaixo já são reais — mudar o papel de uma delas muda quem decide de
          verdade a aprovação, pra essa entidade.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Label className="text-xs text-muted-foreground">Entidade</Label>
        <Select value={grupoSelecionado} onValueChange={setGrupoSelecionado}>
          <SelectTrigger className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {GRUPOS_ENTIDADE.map((grupo) => (
              <SelectItem key={grupo} value={grupo}>
                {grupo}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-[11px] text-muted-foreground">
          Define pra qual grupo as etapas abaixo valem.
        </p>
      </div>

      <div className="flex items-start gap-2 overflow-x-auto pb-1">
        <div className="flex w-[260px] shrink-0 flex-col gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white">
              1
            </div>
            <h4 className="min-w-0 flex-1 truncate text-sm font-semibold">Aprovação gestor</h4>
            {etapaEditando === 'PENDENTE' ? (
              <div className="flex items-center gap-0.5">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0 text-destructive hover:text-destructive disabled:text-muted-foreground disabled:opacity-40"
                  title="Excluir exceção — volta a exigir Gerente e Coordenador"
                  disabled={!temOverrideEtapa1 || salvando !== null}
                  onClick={() => handleUsarPadrao('PENDENTE')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0 text-muted-foreground"
                  title="Fechar edição"
                  onClick={() => {
                    setEtapaEditando(null)
                    setErroSalvar(null)
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 shrink-0 text-muted-foreground"
                title="Editar etapa"
                onClick={() => {
                  setEtapaEditando('PENDENTE')
                  setErroSalvar(null)
                }}
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>

          <div className="flex flex-col gap-2 rounded-lg border bg-card p-2.5">
            {etapaEditando === 'PENDENTE' ? (
              <div className="flex flex-col gap-2">
                <p className="px-0.5 text-[11px] text-muted-foreground">
                  Exige aprovação de cada papel marcado, em todo setor vinculado ao colaborador.
                </p>
                {PAPEIS_ETAPA1.map((papel) => {
                  const exigido = papelExigidoEtapa1(papel.codigo)
                  const apenasEsteExigido =
                    exigido && PAPEIS_ETAPA1.filter((p) => papelExigidoEtapa1(p.codigo)).length === 1
                  return (
                    <label
                      key={papel.codigo}
                      className="flex items-center gap-2 px-0.5 text-xs"
                    >
                      <Checkbox
                        checked={exigido}
                        disabled={apenasEsteExigido || salvando === `PENDENTE:${papel.codigo}`}
                        onCheckedChange={() => handleToggleEtapa1(papel.codigo)}
                      />
                      {papel.titulo}
                    </label>
                  )
                })}
                {erroSalvar && (
                  <p className="flex items-center gap-1 text-[11px] text-destructive">
                    <AlertCircle className="h-3 w-3 shrink-0" />
                    {erroSalvar}
                  </p>
                )}
              </div>
            ) : (
              <p className="px-0.5 text-xs text-muted-foreground">
                {temOverrideEtapa1
                  ? overridesEtapa1.map((o) => o.papelNome).join(' e ')
                  : 'Padrão: Gerente e Coordenador'}{' '}
                de cada setor vinculado.
              </p>
            )}
          </div>
        </div>

        {ETAPAS_DECISOR_UNICO.map((etapa, index) => {
          const override = overridePara(etapa.codigo)
          const editando = etapaEditando === etapa.codigo
          return (
            <Fragment key={etapa.codigo}>
              <ArrowRight className="mt-7 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="flex w-[253px] shrink-0 flex-col gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white">
                    {index + 2}
                  </div>
                  <h4 className="min-w-0 flex-1 truncate text-sm font-semibold">{etapa.titulo}</h4>
                  {editando ? (
                    <div className="flex items-center gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 shrink-0 text-destructive hover:text-destructive disabled:text-muted-foreground disabled:opacity-40"
                        title={`Excluir exceção — volta a usar o padrão (${etapa.padrao})`}
                        disabled={!override || salvando === etapa.codigo}
                        onClick={() => handleUsarPadrao(etapa.codigo)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 shrink-0 text-muted-foreground"
                        title="Cancelar"
                        disabled={salvando === etapa.codigo}
                        onClick={() => {
                          setEtapaEditando(null)
                          setErroSalvar(null)
                        }}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 shrink-0 text-green-600 hover:text-green-700"
                        title="Salvar"
                        disabled={!papelTemp || salvando === etapa.codigo}
                        onClick={() => handleSalvar(etapa.codigo)}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 shrink-0 text-muted-foreground"
                      title="Editar etapa"
                      onClick={() => {
                        setEtapaEditando(etapa.codigo)
                        setPapelTemp(override?.papelId ?? '')
                        setErroSalvar(null)
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>

                <div className="flex flex-col gap-2 rounded-lg border bg-card p-2.5">
                  {editando ? (
                    <div className="flex flex-col gap-1.5">
                      <Label className="text-xs text-muted-foreground">Papel responsável</Label>
                      <Select value={papelTemp} onValueChange={setPapelTemp}>
                        <SelectTrigger>
                          <SelectValue placeholder="Selecione o papel" />
                        </SelectTrigger>
                        <SelectContent>
                          {papeis.map((papel) => (
                            <SelectItem key={papel.id} value={papel.id}>
                              {papel.nome}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {erroSalvar && (
                        <p className="flex items-center gap-1 text-[11px] text-destructive">
                          <AlertCircle className="h-3 w-3 shrink-0" />
                          {erroSalvar}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="px-0.5 text-xs text-muted-foreground">
                      {override ? `Papel: ${override.papelNome}` : `Padrão: ${etapa.padrao}`}
                    </p>
                  )}
                </div>
              </div>
            </Fragment>
          )
        })}
      </div>

      <p className="text-[11px] text-muted-foreground">
        O Tesoureiro Assistente aprova ou recusa qualquer solicitação, em qualquer etapa, mesmo
        sem ser o papel configurado acima — por isso não aparece como uma etapa configurável aqui.
      </p>
    </div>
  )
}
