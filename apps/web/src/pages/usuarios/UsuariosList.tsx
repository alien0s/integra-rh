import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { AppLayout } from '@/features/app/components/AppLayout'
import {
  EditarUsuarioModal,
  UsuariosGrid,
  UsuariosOnlineCard,
  UsuariosTable,
  UsuariosTableActions,
  UsuariosTableSkeleton,
} from '@/features/usuarios/components'
import { useOpcoesUsuario, useUsuarios } from '@/features/usuarios/hooks'
import { useEntidades } from '@/features/tabelas/hooks'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import type {
  AtualizarUsuarioInput,
  Usuario,
  UsuarioTableColumn,
  UsuarioView,
} from '@/features/usuarios/types'

const defaultVisibleColumns: UsuarioTableColumn[] = [
  'nome',
  'email',
  'funcao',
  'setor',
  'status',
]

function normalizeSearchValue(value: string) {
  return value
    .toLocaleLowerCase('pt-BR')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
}

/**
 * Página de listagem de usuários cadastrados no sistema.
 *
 * As duas visões têm fontes de dados diferentes de propósito: "quadro"
 * continua usando `useUsuarios()` (lista completa) + busca em memória —
 * poucas dezenas de cards, sem pager, não vale a pena paginar no servidor.
 * "tabela" pagina DE VERDADE no banco (`UsuariosTable` busca os próprios
 * dados — ver useUsuariosPaginado) — por isso a busca passada pra ela usa
 * debounce (vira uma requisição por mudança, não por tecla) e `refreshToken`
 * avisa a tabela pra recarregar a própria página depois de uma edição,
 * exclusão, importação ou atribuição de gerente feita por aqui.
 */
export function UsuariosList() {
  const navigate = useNavigate()
  const [view, setView] = useState<UsuarioView>('tabela')
  // Lista completa (API, tabela users com JOINs): só a visão em quadro usa.
  const {
    usuarios,
    isLoading,
    error,
    atualizarUsuario,
    excluirUsuario,
    recarregar,
    obterTodos,
  } = useUsuarios(view === 'quadro')
  // Opções dos dropdowns do modal de edição (e dos filtros Setor/Função da tabela).
  const { setores, funcoes, papeis } = useOpcoesUsuario()
  const { entidades } = useEntidades()
  const [search, setSearch] = useState('')
  const buscaDebounced = useDebouncedValue(search.trim(), 300)
  const [visibleColumns, setVisibleColumns] = useState<UsuarioTableColumn[]>(
    defaultVisibleColumns
  )
  // Usuário em edição (null = modal fechado) e estado de salvamento.
  const [usuarioEmEdicao, setUsuarioEmEdicao] = useState<Usuario | null>(null)
  const [salvando, setSalvando] = useState(false)
  // Força a tabela (visão "tabela") a recarregar a própria página.
  const [refreshToken, setRefreshToken] = useState(0)

  function recarregarTudo() {
    recarregar()
    setRefreshToken((t) => t + 1)
  }

  async function handleSalvarEdicao(input: AtualizarUsuarioInput) {
    if (!usuarioEmEdicao) return
    setSalvando(true)
    try {
      await atualizarUsuario(usuarioEmEdicao.id, input)
      setUsuarioEmEdicao(null)
      setRefreshToken((t) => t + 1)
    } catch (erro) {
      console.error(erro)
      // Em produção: exibir toast com a mensagem de erro.
    } finally {
      setSalvando(false)
    }
  }
  const searchTerm = normalizeSearchValue(search.trim())
  const filteredUsuarios = useMemo(() => {
    if (!searchTerm) {
      return usuarios
    }

    return usuarios.filter((usuario) => {
      const searchableContent = normalizeSearchValue(
        [
          usuario.nome,
          usuario.email,
          usuario.funcao,
          usuario.setor,
          usuario.status,
        ].join(' ')
      )

      return searchableContent.includes(searchTerm)
    })
  }, [searchTerm, usuarios])

  return (
    <AppLayout
      title="Usuários"
      description="Home / Gestão de Pessoas / Usuários"
      breadcrumbs={[{ label: 'Usuários' }]}
      fillHeight
    >
      <div className="flex h-full min-h-0 flex-col gap-4">
        <UsuariosOnlineCard />
        <UsuariosTableActions
          search={search}
          visibleColumns={visibleColumns}
          view={view}
          obterUsuarios={obterTodos}
          setores={setores}
          entidades={entidades}
          papeis={papeis}
          onSearchChange={setSearch}
          onVisibleColumnsChange={setVisibleColumns}
          onViewChange={setView}
          onImportComplete={recarregarTudo}
          onGerenteAtribuido={recarregarTudo}
          onUsuarioCriado={recarregarTudo}
        />
        {/* flex-1 min-h-0: ocupa a altura restante (abaixo da barra de
            busca/filtros) e vira a única região com scroll — sidebar e
            cabeçalho ficam fixos. */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {view === 'quadro' ? (
            error ? (
              <p className="rounded-lg border border-dashed p-6 text-center text-sm text-destructive">
                {error}
              </p>
            ) : isLoading ? (
              <UsuariosTableSkeleton visibleColumns={visibleColumns} />
            ) : (
              <UsuariosGrid
                data={filteredUsuarios}
                onSelectUsuario={(usuarioId) => navigate(`/usuarios/${usuarioId}`)}
              />
            )
          ) : (
            // A tabela busca os próprios dados (paginados no servidor) —
            // não depende de `usuarios`/`isLoading`/`error` acima.
            <UsuariosTable
              visibleColumns={visibleColumns}
              busca={buscaDebounced}
              setores={setores}
              funcoes={funcoes}
              refreshToken={refreshToken}
              onSelectUsuario={(usuarioId) => navigate(`/usuarios/${usuarioId}`)}
              onEditarUsuario={setUsuarioEmEdicao}
              onExcluirUsuario={excluirUsuario}
            />
          )}
        </div>
      </div>

      <EditarUsuarioModal
        usuario={usuarioEmEdicao}
        entidades={entidades}
        setores={setores}
        funcoes={funcoes}
        papeis={papeis}
        isSaving={salvando}
        onClose={() => setUsuarioEmEdicao(null)}
        onSalvar={handleSalvarEdicao}
      />
    </AppLayout>
  )
}
