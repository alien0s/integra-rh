import { useState } from 'react'

import { Card, CardContent } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { LinhasSkeleton } from '@/components/lista-skeleton'
import { Skeleton } from '@/components/ui/skeleton'
import { AppLayout } from '@/features/app/components/AppLayout'
import type { AppHeaderBreadcrumbItem } from '@/features/app/components/AppHeader'
import { authService } from '@/features/auth/services'
import {
  AtividadesRecentesCard,
  EditarUsuarioModal,
  UsuarioPerfilHeader,
  UsuarioPerfilInfo,
  temCampoSensivel,
} from '@/features/usuarios/components'
import {
  useOpcoesUsuario,
  usePersonificar,
  usePodeEditarUsuario,
  useUsuario,
} from '@/features/usuarios/hooks'
import type { AtualizarUsuarioInput } from '@/features/usuarios/types'
import { useEntidades } from '@/features/tabelas/hooks'

interface UsuarioPerfilConteudoProps {
  /** Id do usuário a exibir — o próprio (Meu perfil) ou outro (perfil de alguém). */
  usuarioId: string | undefined
  /** Itens de breadcrumb antes do nome do usuário (sempre o último item). */
  breadcrumbBase: AppHeaderBreadcrumbItem[]
  /**
   * Restringe a edição a CPF/telefone — usado quando um COLABORADOR edita o
   * próprio perfil em "Meu perfil": a API bloqueia PATCH /usuarios/:id pra
   * esse papel (só RH/DP/gestor editam o perfil completo de alguém), então
   * o salvamento usa PATCH /auth/me (que qualquer autenticado pode chamar
   * sobre si mesmo).
   */
  apenasContato?: boolean
}

/** Mesmo desenho do cabeçalho + dados do perfil, enquanto o usuário carrega. */
function PerfilSkeleton() {
  return (
    <>
      <div className="flex items-start gap-4">
        <Skeleton className="h-24 w-24 rounded-xl" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-6 w-56 max-w-full" />
          <Skeleton className="h-4 w-40 max-w-full" />
          <Skeleton className="h-6 w-16 rounded-lg" />
        </div>
      </div>
      <Separator />
      <LinhasSkeleton
        quantidade={14}
        icone="h-9 w-9 rounded-lg"
        className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2"
      />
    </>
  )
}

/**
 * Conteúdo da página de perfil de um usuário: cabeçalho, infos, atividades
 * recentes e o modal de edição. Reusado por /usuarios/:id (perfil de
 * alguém, visto pelo RH/DP/gestor — RequireNaoColaborador) e por
 * /meu-perfil (o próprio usuário logado, incluindo COLABORADOR, que não
 * acessa /usuarios/:id). A única diferença entre as duas páginas é o
 * breadcrumb — ver UsuarioPerfil.tsx e MeuPerfil.tsx.
 */
export function UsuarioPerfilConteudo({
  usuarioId,
  breadcrumbBase,
  apenasContato = false,
}: UsuarioPerfilConteudoProps) {
  const {
    usuario,
    isLoading,
    error,
    atualizarAvatar,
    removerAvatar,
    atualizarUsuario,
    recarregar,
  } = useUsuario(usuarioId)
  // Dropdowns de entidade/setor/função/papel: pulados quando `apenasContato`
  // (colaborador editando o próprio perfil) — nem aparecem no modal, e a API
  // bloquearia papéis/entidades pra esse papel mesmo.
  const { setores, funcoes, papeis } = useOpcoesUsuario(!apenasContato)
  const { entidades } = useEntidades(!apenasContato)
  const { podePersonificar, personificar } = usePersonificar(usuario)
  // `apenasContato` (colaborador editando o próprio perfil) é uma liberação à
  // parte, sempre válida — fora isso, edição completa nunca vale sobre si
  // mesmo (ver podeEditarUsuario).
  const podeEditarCompleto = usePodeEditarUsuario(usuario)
  const podeEditar = apenasContato || podeEditarCompleto
  const [editando, setEditando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  // Editar o próprio contato gera atividade nova: muda a chave pra recarregar o card.
  const [versaoAtividades, setVersaoAtividades] = useState(0)
  // Sempre começa oculto (sem persistência) — é a pessoa quem decide revelar
  // a cada visita ao perfil, nunca uma preferência lembrada. Mora aqui (não
  // em UsuarioPerfilInfo) porque o botão de olho fica no header, ao lado de
  // Atualizar foto/Remover — ver UsuarioPerfilHeader.
  const [mostrarSensivel, setMostrarSensivel] = useState(false)

  async function handleSalvarEdicao(input: AtualizarUsuarioInput) {
    setSalvando(true)
    try {
      if (apenasContato) {
        await authService.updateMeuPerfil({
          telefone: input.telefone,
          estadoCivilCodigo: input.estadoCivilCodigo,
        })
        await recarregar()
        setVersaoAtividades((v) => v + 1)
      } else {
        await atualizarUsuario(input)
      }
      setEditando(false)
    } catch (erro) {
      console.error(erro)
    } finally {
      setSalvando(false)
    }
  }

  const carregando = isLoading && Boolean(usuarioId)

  if (!carregando && !usuario) {
    return (
      <AppLayout title="Usuário" breadcrumbs={[...breadcrumbBase, { label: 'Usuário' }]}>
        <p className="text-sm text-muted-foreground">{error ?? 'Usuário não encontrado.'}</p>
      </AppLayout>
    )
  }

  const usuarioCarregado = carregando ? null : usuario
  const titulo = usuarioCarregado?.nome ?? 'Usuário'

  return (
    <AppLayout title={titulo} breadcrumbs={[...breadcrumbBase, { label: titulo }]}>
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1fr_360px]">
        <Card className="shadow-none">
          <CardContent className="flex flex-col gap-6 p-6">
            {usuarioCarregado ? (
              <>
                <UsuarioPerfilHeader
                  usuario={usuarioCarregado}
                  onUploadAvatar={atualizarAvatar}
                  onRemoverAvatar={removerAvatar}
                  onEditar={() => setEditando(true)}
                  podeEditar={podeEditar}
                  podePersonificar={podePersonificar}
                  onPersonificar={personificar}
                  exibirToggleSensivel={temCampoSensivel(usuarioCarregado)}
                  mostrarSensivel={mostrarSensivel}
                  onToggleMostrarSensivel={() => setMostrarSensivel((v) => !v)}
                />
                <Separator />
                <UsuarioPerfilInfo usuario={usuarioCarregado} mostrarSensivel={mostrarSensivel} />
              </>
            ) : (
              <PerfilSkeleton />
            )}
          </CardContent>
        </Card>

        {/* Fora da espera do usuário: as duas buscas saem juntas. */}
        <AtividadesRecentesCard key={versaoAtividades} usuarioId={usuarioId} />
      </div>

      {usuarioCarregado && (
        <EditarUsuarioModal
          usuario={editando ? usuarioCarregado : null}
          entidades={entidades}
          setores={setores}
          funcoes={funcoes}
          papeis={papeis}
          isSaving={salvando}
          apenasContato={apenasContato}
          onClose={() => setEditando(false)}
          onSalvar={handleSalvarEdicao}
        />
      )}
    </AppLayout>
  )
}
