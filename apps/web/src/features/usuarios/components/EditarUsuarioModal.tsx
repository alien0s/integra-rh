import { useEffect, useMemo, useState } from 'react'
import { BlocosSkeleton } from '@/components/lista-skeleton'
import { AlertCircle, X } from 'lucide-react'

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
import { useAuthUser } from '@/features/auth/hooks'
import { camposEditaveisSobre, type CampoEditavelUsuario } from '@/features/usuarios/lib/permissoes'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

import { usuariosService } from '@/features/usuarios/services'
import type {
  AtualizarUsuarioInput,
  OpcaoSelecao,
  Usuario,
  UsuarioSetorVinculo,
} from '@/features/usuarios/types'
import type { Papel } from '@/features/tabelas/types'
import { mascararTelefone } from '@/lib/masks'

/** Catálogo fixo (5 valores, ver migration 005_estados_civis.sql) — sem rota
 *  GET dedicada, mesmo padrão de enum hardcoded já usado pra tipoFuncionario
 *  (CriarUsuarioDialog.tsx). Valores idênticos a `estados_civis.nome`. */
const ESTADO_CIVIL_LABEL: Record<string, string> = {
  SOLTEIRO: 'Solteiro(a)',
  CASADO: 'Casado(a)',
  SEPARADO: 'Separado(a)',
  DIVORCIADO: 'Divorciado(a)',
  VIUVO: 'Viúvo(a)',
}
const ESTADOS_CIVIS = Object.keys(ESTADO_CIVIL_LABEL)

interface EditarUsuarioModalProps {
  /** Usuário em edição (null quando o modal está fechado). */
  usuario: Usuario | null
  /** Opções dos dropdowns. */
  entidades: OpcaoSelecao[]
  setores: OpcaoSelecao[]
  funcoes: OpcaoSelecao[]
  papeis: Papel[]
  /** Indica que o salvamento está em andamento. */
  isSaving?: boolean
  /**
   * Restringe a edição a telefone e estado civil — usado quando o
   * COLABORADOR edita o próprio perfil (em "Meu perfil"): entidade/setor/
   * função/papel exigem o RH/DP, então nem aparecem aqui (também não seria
   * aceito pela API nesse caso — ver PATCH /usuarios/:id). Telefone/estado
   * civil mudados aqui notificam DP/COORDENADOR DP pra replicar no APS (ver
   * notificarDpParaAtualizarAps no backend).
   */
  apenasContato?: boolean
  onClose: () => void
  onSalvar: (input: AtualizarUsuarioInput) => void
}

/** Estado do formulário de edição. Setores NÃO estão aqui: têm seu próprio
 *  estado local (`setoresSelecionados`) — ver a seção "Setores" abaixo. */
interface FormState {
  entidadeId: string
  telefone: string
  funcaoId: string
  papelCodigo: string
  estadoCivilCodigo: string
}

/** Acha o id de uma opção pelo nome (para pré-selecionar os dropdowns). */
function idPorNome(opcoes: OpcaoSelecao[], nome: string): string {
  return opcoes.find((opcao) => opcao.nome === nome)?.id ?? ''
}

/** Acha o código do estado civil a partir do nome já traduzido vindo da API
 *  (ex.: "Solteiro(a)" → "SOLTEIRO") — não há catálogo id/nome pra isso, só
 *  o label map fixo acima. */
function codigoEstadoCivilPorNome(nome: string | null | undefined): string {
  return Object.entries(ESTADO_CIVIL_LABEL).find(([, label]) => label === nome)?.[0] ?? ''
}

/**
 * Modal de edição das informações do usuário (entidade, telefone, setor e
 * função). O botão Salvar só habilita quando há alteração no formulário.
 *
 * CPF não é editável aqui de propósito: vem só do sistema legado da empresa
 * (buscarFuncionarioLegado, apps/api/src/lib/mssql.ts) — se estiver errado,
 * o conserto é lá, não neste app (ver lib/usuarios.ts:
 * inserirUsuarioComLegado/preencherDadosLegadoSeVazio, os únicos lugares que
 * ainda escrevem cpf).
 *
 * Este componente não decide QUEM pode abri-lo — ele só renderiza quando o
 * pai passa um `usuario` (ver a prop). Quem abre o gatilho ("Editar") é
 * `UsuarioPerfilHeader.tsx`/`UsuarioPerfilConteudo.tsx` (perfil de alguém) e
 * `UsuariosTable.tsx` (lista) — ambos condicionam a exibição do botão a
 * `podeEditarUsuario` (features/usuarios/lib/permissoes.ts): papel com ao
 * menos um campo liberado em Sistema → Permissões (ADMIN tudo), e nunca
 * sobre o próprio usuário logado. Cada campo sem permissão fica travado aqui (exceto o fluxo separado
 * `apenasContato`, que é o COLABORADOR editando o próprio telefone e estado
 * civil em "Meu perfil" — não é afetado por essa regra).
 */
export function EditarUsuarioModal({
  usuario,
  entidades,
  setores,
  funcoes,
  papeis,
  isSaving = false,
  apenasContato = false,
  onClose,
  onSalvar,
}: EditarUsuarioModalProps) {
  const [form, setForm] = useState<FormState>({
    entidadeId: '',
    telefone: '',
    funcaoId: '',
    papelCodigo: '',
    estadoCivilCodigo: '',
  })

  // Permissão campo a campo (Sistema → Permissões). No modo `apenasContato`
  // (o próprio colaborador em "Meu perfil") vale a regra de autoatendimento.
  const usuarioLogado = useAuthUser()
  const camposLiberados = useMemo(
    () => camposEditaveisSobre(usuarioLogado, usuario),
    [usuarioLogado, usuario],
  )
  const pode = (campo: CampoEditavelUsuario) => apenasContato || camposLiberados.has(campo)
  const podeSetores = !apenasContato && camposLiberados.has('setores')
  // Só ADMIN oferece/edita o papel ADMIN (a API também recusa).
  const editorEhAdmin = !usuarioLogado?.papelCodigo || usuarioLogado.papelCodigo === 'ADMIN'
  const papeisOferecidos = editorEhAdmin ? papeis : papeis.filter((p) => p.codigo !== 'ADMIN')

  // Valores iniciais (para detectar alterações e habilitar o Salvar).
  const initial = useMemo<FormState>(
    () => ({
      entidadeId: usuario ? idPorNome(entidades, usuario.entidade ?? '') : '',
      telefone: usuario?.telefone ?? '',
      funcaoId: usuario ? idPorNome(funcoes, usuario.funcao) : '',
      papelCodigo: usuario?.papelCodigo ?? '',
      estadoCivilCodigo: codigoEstadoCivilPorNome(usuario?.estadoCivil),
    }),
    [usuario, entidades, funcoes],
  )

  // Sincroniza o form quando abre com um novo usuário/opções.
  useEffect(() => {
    setForm(initial)
  }, [initial])

  /* ── Setores vinculados (user_setor, N:N) ───────────────────────────────
   * Diferente dos demais campos, aqui mantemos a lista de vínculos originais
   * (pra saber o id de cada um, necessário pra excluir) separada da lista
   * "selecionada" (o que o form está propondo agora) — adicionar/remover
   * aqui mexe só no estado local; nada é salvo até clicar em Salvar, que
   * calcula a diferença e aplica (ver handleSalvar). Não existe mais a
   * noção de setor "principal" nesta tela — é um detalhe de implementação
   * que o backend resolve sozinho (ver lib/usuarioSetores.ts): adicionar
   * nunca mexe no principal atual, e remover o principal promove outro
   * vínculo existente automaticamente. */
  const usuarioId = usuario?.id
  const [vinculos, setVinculos] = useState<UsuarioSetorVinculo[]>([])
  const [setoresSelecionados, setSetoresSelecionados] = useState<string[]>([])
  const [carregandoSetores, setCarregandoSetores] = useState(false)
  const [salvandoSetores, setSalvandoSetores] = useState(false)
  const [novoSetorId, setNovoSetorId] = useState('')
  const [erroSetor, setErroSetor] = useState<string | null>(null)

  useEffect(() => {
    setVinculos([])
    setSetoresSelecionados([])
    setNovoSetorId('')
    setErroSetor(null)
    if (!usuarioId || apenasContato || !podeSetores) return

    let cancelado = false
    setCarregandoSetores(true)
    usuariosService
      .getSetoresVinculados(usuarioId)
      .then((lista) => {
        if (cancelado) return
        setVinculos(lista)
        setSetoresSelecionados(lista.map((vinculo) => vinculo.setorId))
      })
      .catch(() => {
        if (!cancelado) setErroSetor('Não foi possível carregar os setores do usuário.')
      })
      .finally(() => {
        if (!cancelado) setCarregandoSetores(false)
      })
    return () => {
      cancelado = true
    }
  }, [usuarioId, apenasContato, podeSetores])

  /** Nome de um setor já vinculado (vinculos) ou só disponível (setores). */
  function nomeDoSetor(setorId: string): string {
    return (
      vinculos.find((vinculo) => vinculo.setorId === setorId)?.setorNome ??
      setores.find((setor) => setor.id === setorId)?.nome ??
      '?'
    )
  }

  function adicionarSetorLocal(setorId: string) {
    setSetoresSelecionados((atual) => (atual.includes(setorId) ? atual : [...atual, setorId]))
    setNovoSetorId('')
  }

  function removerSetorLocal(setorId: string) {
    setSetoresSelecionados((atual) => atual.filter((id) => id !== setorId))
  }

  const setoresDisponiveis = setores.filter((setor) => !setoresSelecionados.includes(setor.id))
  const setoresIniciais = vinculos.map((vinculo) => vinculo.setorId)
  const setoresAlterados =
    setoresSelecionados.length !== setoresIniciais.length ||
    !setoresSelecionados.every((id) => setoresIniciais.includes(id))

  async function handleSalvar() {
    if (usuarioId && setoresAlterados) {
      setErroSetor(null)
      setSalvandoSetores(true)
      try {
        // Adiciona antes de remover: evita passar por "zero setores" no meio
        // do caminho (a API recusa remover o último vínculo do usuário).
        const paraAdicionar = setoresSelecionados.filter((id) => !setoresIniciais.includes(id))
        const paraRemover = vinculos.filter((v) => !setoresSelecionados.includes(v.setorId))
        for (const setorId of paraAdicionar) {
          await usuariosService.adicionarSetorVinculado(usuarioId, { setorId })
        }
        for (const vinculo of paraRemover) {
          await usuariosService.removerSetorVinculado(usuarioId, vinculo.id)
        }
      } catch (erro) {
        setErroSetor(erro instanceof Error ? erro.message : 'Falha ao salvar os setores.')
        setSalvandoSetores(false)
        return
      }
      setSalvandoSetores(false)
    }

    // setorId do PATCH principal: o setor "de verdade" (users.setor_id) já
    // foi mantido correto pela API acima (ela sincroniza sozinha qual vínculo
    // é o principal) — aqui só reconsultamos pra não mandar um valor
    // desatualizado quando o principal mudou como efeito da remoção acima.
    let setorNomeAtual = usuario?.setor ?? ''
    if (usuarioId && setoresAlterados) {
      try {
        setorNomeAtual = (await usuariosService.getUsuario(usuarioId)).setor
      } catch {
        // segue com o nome anterior — o vínculo em user_setor já está correto
        // de qualquer forma, só o PATCH abaixo pode ficar com o setor antigo.
      }
    }

    onSalvar({
      entidadeId: form.entidadeId || null,
      telefone: form.telefone.trim() || null,
      setorId: idPorNome(setores, setorNomeAtual) || null,
      funcaoId: form.funcaoId || null,
      roleCodigo: form.papelCodigo || null,
      // Só o autoatendimento manda esse campo — no modo completo do ADMIN a
      // chave nem existe no payload (backend não aceita de qualquer forma).
      ...(apenasContato ? { estadoCivilCodigo: form.estadoCivilCodigo || null } : {}),
    })
  }

  const alterado =
    form.entidadeId !== initial.entidadeId ||
    form.telefone !== initial.telefone ||
    form.funcaoId !== initial.funcaoId ||
    form.papelCodigo !== initial.papelCodigo ||
    form.estadoCivilCodigo !== initial.estadoCivilCodigo ||
    setoresAlterados

  return (
    <Dialog
      open={Boolean(usuario)}
      onOpenChange={(aberto) => !aberto && onClose()}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{apenasContato ? 'Editar meus dados' : 'Editar usuário'}</DialogTitle>
          <DialogDescription>
            {apenasContato
              ? 'Atualize seu telefone e estado civil. Os demais dados dependem do RH/DP.'
              : `Atualize os dados de ${usuario?.nome}.`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {!apenasContato && (
            <div className="flex flex-col gap-2">
              <Label>Entidade</Label>
              <Select
                disabled={!pode('entidade')}
                value={form.entidadeId}
                onValueChange={(value) =>
                  setForm((f) => ({ ...f, entidadeId: value }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione a entidade" />
                </SelectTrigger>
                <SelectContent>
                  {entidades.map((entidade) => (
                    <SelectItem key={entidade.id} value={entidade.id}>
                      {entidade.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <Label htmlFor="telefone">Telefone</Label>
            <Input
              id="telefone"
              disabled={!pode('telefone')}
              value={form.telefone}
              inputMode="tel"
              maxLength={19}
              onChange={(event) =>
                setForm((f) => ({
                  ...f,
                  telefone: mascararTelefone(event.target.value),
                }))
              }
              placeholder="+55 (00) 00000-0000"
            />
          </div>

          {apenasContato && (
            <div className="flex flex-col gap-2">
              <Label>Estado civil</Label>
              <Select
                value={form.estadoCivilCodigo}
                onValueChange={(value) =>
                  setForm((f) => ({ ...f, estadoCivilCodigo: value }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o estado civil" />
                </SelectTrigger>
                <SelectContent>
                  {ESTADOS_CIVIS.map((codigo) => (
                    <SelectItem key={codigo} value={codigo}>
                      {ESTADO_CIVIL_LABEL[codigo]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {!apenasContato && (
            <div className="flex flex-col gap-2">
              <Label>Setores</Label>
              {!podeSetores ? (
                <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                  {usuario?.setor || '—'}
                </div>
              ) : (
              <div className="flex flex-col gap-2 rounded-md border p-3">
                {carregandoSetores ? (
                  <BlocosSkeleton quantidade={1} blocoClassName="h-8 w-44" />
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {setoresSelecionados.map((setorId) => (
                      <div
                        key={setorId}
                        className="flex items-center gap-1 rounded-md border bg-muted/40 py-1 pl-2.5 pr-1 text-sm"
                      >
                        <span>{nomeDoSetor(setorId)}</span>
                        {setoresSelecionados.length > 1 && (
                          <button
                            type="button"
                            title="Remover setor"
                            onClick={() => removerSetorLocal(setorId)}
                            className="rounded p-1 text-muted-foreground hover:text-destructive"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <Select value={novoSetorId} onValueChange={adicionarSetorLocal}>
                  <SelectTrigger className="h-8 text-sm">
                    <SelectValue placeholder="Adicionar setor…" />
                  </SelectTrigger>
                  <SelectContent>
                    {setoresDisponiveis.map((setor) => (
                      <SelectItem key={setor.id} value={setor.id}>
                        {setor.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {erroSetor && (
                  <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    <AlertCircle className="size-4 shrink-0" />
                    <span>{erroSetor}</span>
                  </div>
                )}
              </div>
              )}
            </div>
          )}

          {!apenasContato && (
            <div className="flex flex-col gap-2">
              <Label>Função</Label>
              <Select
                disabled={!pode('funcao')}
                value={form.funcaoId}
                onValueChange={(value) =>
                  setForm((f) => ({ ...f, funcaoId: value }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione a função" />
                </SelectTrigger>
                <SelectContent>
                  {funcoes.map((funcao) => (
                    <SelectItem key={funcao.id} value={funcao.id}>
                      {funcao.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {!apenasContato && (
            <div className="flex flex-col gap-2">
              <Label>Papel</Label>
              <Select
                disabled={!pode('papel') || (!editorEhAdmin && form.papelCodigo === 'ADMIN')}
                value={form.papelCodigo}
                onValueChange={(value) =>
                  setForm((f) => ({ ...f, papelCodigo: value }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o papel" />
                </SelectTrigger>
                <SelectContent>
                  {(form.papelCodigo === 'ADMIN' ? papeis : papeisOferecidos).map((papel) => (
                    <SelectItem key={papel.codigo} value={papel.codigo}>
                      {papel.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={isSaving || salvandoSetores}>
            Cancelar
          </Button>
          <Button
            size="sm"
            onClick={handleSalvar}
            disabled={!alterado || isSaving || salvandoSetores}
          >
            {isSaving || salvandoSetores ? 'Salvando…' : 'Salvar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
