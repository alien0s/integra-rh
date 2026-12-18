import { useEffect, useMemo, useState } from 'react'

import { ChevronDown, ChevronLeft, ChevronRight, Ellipsis, Pencil, Trash2, X } from 'lucide-react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useAuthUser } from '@/features/auth/hooks'
import { podeEditarUsuario, podeExcluirUsuario } from '@/features/usuarios/lib/permissoes'
import { useUsuariosPaginado } from '@/features/usuarios/hooks'
import {
  usePreferenciaFiltroFuncoesUsuarios,
  usePreferenciaFiltroSetoresUsuarios,
  usePreferenciaTamanhoPaginaUsuarios,
} from '@/lib/preferencias'
import type { OpcaoSelecao, Usuario, UsuarioTableColumn } from '@/features/usuarios/types'
import { UsuariosTableSkeleton } from './UsuariosTableSkeleton'

interface UsuariosTableProps {
  visibleColumns: UsuarioTableColumn[]
  /** Busca (já com debounce — ver UsuariosList.tsx) — dispara no servidor, não filtra em memória. */
  busca: string
  /** Catálogo completo (não só quem está na página carregada) — pros dropdowns Setor/Função. */
  setores: OpcaoSelecao[]
  funcoes: OpcaoSelecao[]
  /** Incrementa pra forçar recarregar a página atual (ex.: depois de editar/importar/atribuir gerente). */
  refreshToken: number
  onSelectUsuario?: (usuarioId: string) => void
  onEditarUsuario?: (usuario: Usuario) => void
  onExcluirUsuario?: (usuarioId: string) => Promise<unknown> | void
}

const statusClassName = {
  Ativo:
    'border-transparent bg-emerald-100 text-emerald-600 hover:bg-emerald-100',
  Inativo:
    'border-transparent bg-red-50 text-red-500 hover:bg-red-50',
}

const TAMANHOS_PAGINA = [10, 25, 50] as const

/**
 * Tabela de usuários com colunas controladas pelo menu de ocultar.
 *
 * Pagina DE VERDADE no banco (useUsuariosPaginado → GET /usuarios com
 * page/pageSize/busca/setorIds/funcaoIds — ver listUsuarios,
 * apps/api/src/lib/usuarios.ts) em vez de carregar todo mundo e cortar em
 * memória: com poucas dezenas de usuários isso não fazia diferença, mas não
 * escala — cada página carrega só o que vai mostrar. Por isso este
 * componente busca seus próprios dados (não recebe mais `data` como prop)
 * e os filtros de Setor/Função mudam a BUSCA no servidor, não um
 * `.filter()` local.
 */
export function UsuariosTable({
  visibleColumns,
  busca,
  setores,
  funcoes,
  refreshToken,
  onSelectUsuario,
  onEditarUsuario,
  onExcluirUsuario,
}: UsuariosTableProps) {
  const usuarioLogado = useAuthUser()
  // Persistidos (localStorage) — mantêm o filtro/tamanho ao voltar do perfil de alguém.
  const [selectedSetores, setSelectedSetores] = usePreferenciaFiltroSetoresUsuarios()
  const [selectedFuncoes, setSelectedFuncoes] = usePreferenciaFiltroFuncoesUsuarios()
  const [tamanhoPagina, setTamanhoPagina] = usePreferenciaTamanhoPaginaUsuarios()
  const [pagina, setPagina] = useState(1)
  // Usuário aguardando confirmação de exclusão (null = dialog fechado).
  const [usuarioParaExcluir, setUsuarioParaExcluir] = useState<Usuario | null>(
    null
  )
  const [excluindo, setExcluindo] = useState(false)

  const hasActiveFilters =
    selectedSetores.length > 0 || selectedFuncoes.length > 0

  function limparFiltros() {
    setSelectedSetores([])
    setSelectedFuncoes([])
  }

  // O filtro persiste o NOME (compatível com o que já tinha salvo) — resolve
  // pro id real contra o catálogo atual antes de mandar pro servidor (que
  // filtra por id, não por texto — ver idx_users_setor_id/idx_users_function_id).
  const setorIds = useMemo(
    () => setores.filter((s) => selectedSetores.includes(s.nome)).map((s) => s.id),
    [setores, selectedSetores],
  )
  const funcaoIds = useMemo(
    () => funcoes.filter((f) => selectedFuncoes.includes(f.nome)).map((f) => f.id),
    [funcoes, selectedFuncoes],
  )

  // Volta pra página 1 sempre que busca/filtros/tamanho mudam (senão a
  // pessoa pode ficar "presa" numa página que não existe mais depois de
  // filtrar/buscar).
  useEffect(() => {
    setPagina(1)
  }, [busca, selectedSetores, selectedFuncoes, tamanhoPagina])

  const { usuarios, total, isLoading, error, recarregar } = useUsuariosPaginado(
    { page: pagina, pageSize: tamanhoPagina, busca, setorIds, funcaoIds },
    refreshToken,
  )

  const totalPaginas = Math.max(1, Math.ceil(total / tamanhoPagina))
  // Trava dentro do intervalo válido — cobre o caso de excluir o último
  // item de uma página além da 1ª (o total cai, a página guardada deixa de existir).
  useEffect(() => {
    if (pagina > totalPaginas) setPagina(totalPaginas)
  }, [pagina, totalPaginas])

  async function confirmarExclusao() {
    if (!usuarioParaExcluir) return
    setExcluindo(true)
    try {
      await onExcluirUsuario?.(usuarioParaExcluir.id)
      setUsuarioParaExcluir(null)
      await recarregar()
    } catch (erro) {
      console.error(erro)
    } finally {
      setExcluindo(false)
    }
  }

  const allSetores = useMemo(() => [...setores].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')), [setores])
  const allFuncoes = useMemo(() => [...funcoes].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')), [funcoes])

  function handleSetorToggle(setor: string, checked: boolean) {
    setSelectedSetores(
      checked ? [...selectedSetores, setor] : selectedSetores.filter((s) => s !== setor)
    )
  }

  function handleFuncaoToggle(funcao: string, checked: boolean) {
    setSelectedFuncoes(
      checked ? [...selectedFuncoes, funcao] : selectedFuncoes.filter((f) => f !== funcao)
    )
  }

  const isColumnVisible = (column: UsuarioTableColumn) =>
    visibleColumns.includes(column)
  const activeColumnCount = visibleColumns.length
  const hasVisibleColumns = activeColumnCount > 0

  // Só mostra o esqueleto no 1º carregamento (sem nada em tela ainda) —
  // trocar de página/filtro/busca revalida em silêncio, sem apagar a tabela.
  if (isLoading && usuarios.length === 0 && !error) {
    return <UsuariosTableSkeleton visibleColumns={visibleColumns} />
  }

  if (error) {
    return (
      <p className="rounded-lg border border-dashed p-6 text-center text-sm text-destructive">
        {error}
      </p>
    )
  }

  return (
    <>
    <Card className="flex h-full flex-col overflow-hidden shadow-none">
      {/* Fora da área de scroll (shrink-0), igual à paginação — os filtros
          são persistidos (usePreferenciaFiltro*Usuarios), então um filtro
          esquecido de uma visita anterior precisa ficar visível e fácil de
          limpar, não escondido rolando a tabela pra cima. */}
      {hasActiveFilters && (
        <div className="flex shrink-0 items-center gap-2 border-b px-6 py-2 text-sm text-muted-foreground">
          <span>
            {selectedSetores.length + selectedFuncoes.length} filtro(s) ativo(s)
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            onClick={limparFiltros}
          >
            Limpar filtros
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}
      {/* Só esta região rola — cabeçalho (sticky) e paginação (fora daqui,
          no footer abaixo) ficam sempre visíveis. O componente <Table> injeta
          seu próprio div com overflow-auto ao redor da tabela — sem
          neutralizá-lo (via [&>div]), ele vira um 2º contêiner de scroll
          aninhado dentro deste, e o sticky do cabeçalho gruda nele em vez de
          grudar no scroll de verdade (deste CardContent), ficando "solto". */}
      <CardContent className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-0 [&>div]:!overflow-visible">
        <Table>
          <TableHeader className="sticky top-0 z-10 bg-card">
            <TableRow className="hover:bg-transparent">
              {hasVisibleColumns ? (
                <>
                  {isColumnVisible('nome') ? (
                    <TableHead className="h-11 px-6">Nome</TableHead>
                  ) : null}
                  {isColumnVisible('email') ? (
                    <TableHead className="h-11">E-mail</TableHead>
                  ) : null}
                  {isColumnVisible('funcao') ? (
                    <TableHead className="h-11">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-auto gap-1 p-0 font-medium text-foreground hover:bg-transparent focus-visible:ring-0"
                          >
                            Função
                            {selectedFuncoes.length > 0 && (
                              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
                                {selectedFuncoes.length}
                              </span>
                            )}
                            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-48">
                          {allFuncoes.map((funcao) => (
                            <DropdownMenuCheckboxItem
                              key={funcao.id}
                              checked={selectedFuncoes.includes(funcao.nome)}
                              onCheckedChange={(checked) =>
                                handleFuncaoToggle(funcao.nome, checked === true)
                              }
                              onSelect={(e) => e.preventDefault()}
                              className="h-9"
                            >
                              {funcao.nome}
                            </DropdownMenuCheckboxItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableHead>
                  ) : null}
                  {isColumnVisible('setor') ? (
                    <TableHead className="h-11">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-auto gap-1 p-0 font-medium text-foreground hover:bg-transparent focus-visible:ring-0"
                          >
                            Setor
                            {selectedSetores.length > 0 && (
                              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
                                {selectedSetores.length}
                              </span>
                            )}
                            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-48">
                          {allSetores.map((setor) => (
                            <DropdownMenuCheckboxItem
                              key={setor.id}
                              checked={selectedSetores.includes(setor.nome)}
                              onCheckedChange={(checked) =>
                                handleSetorToggle(setor.nome, checked === true)
                              }
                              onSelect={(e) => e.preventDefault()}
                              className="h-9"
                            >
                              {setor.nome}
                            </DropdownMenuCheckboxItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableHead>
                  ) : null}
                  {isColumnVisible('status') ? (
                    <TableHead className="h-11 w-36">Status</TableHead>
                  ) : null}
                  <TableHead className="h-11 w-12 pr-6" />
                </>
              ) : (
                <TableHead className="h-11 px-6">Colunas</TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {!hasVisibleColumns ? (
              <TableRow>
                <TableCell className="h-24 px-6 text-center text-sm text-muted-foreground">
                  Nenhuma coluna selecionada.
                </TableCell>
              </TableRow>
            ) : usuarios.length > 0 ? (
              usuarios.map((usuario) => {
                const podeEditar = podeEditarUsuario(usuarioLogado, usuario)
                const podeExcluir = podeExcluirUsuario(usuarioLogado, usuario)
                const temAcoes = podeEditar || podeExcluir

                return (
                <TableRow
                  key={usuario.id}
                  tabIndex={onSelectUsuario ? 0 : undefined}
                  className="cursor-pointer hover:bg-muted/50"
                  onClick={() => onSelectUsuario?.(usuario.id)}
                  onKeyDown={(event) => {
                    if (!onSelectUsuario) return
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onSelectUsuario(usuario.id)
                    }
                  }}
                >
                  {isColumnVisible('nome') ? (
                    <TableCell className="px-6 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar className="h-9 w-9 rounded-lg">
                          <AvatarImage
                            src={usuario.fotoUrl}
                            alt={usuario.nome}
                            className="rounded-lg"
                          />
                          <AvatarFallback className="rounded-lg bg-primary/10 text-xs font-semibold text-primary">
                            {usuario.iniciais}
                          </AvatarFallback>
                        </Avatar>
                        <span className="font-medium leading-none">
                          {usuario.nome}
                        </span>
                      </div>
                    </TableCell>
                  ) : null}

                  {isColumnVisible('email') ? (
                    <TableCell className="text-sm text-muted-foreground">
                      {usuario.email}
                    </TableCell>
                  ) : null}

                  {isColumnVisible('funcao') ? (
                    <TableCell className="text-sm text-muted-foreground">
                      {usuario.funcao}
                    </TableCell>
                  ) : null}

                  {isColumnVisible('setor') ? (
                    <TableCell className="pr-6 text-sm text-muted-foreground">
                      {usuario.setor}
                    </TableCell>
                  ) : null}

                  {isColumnVisible('status') ? (
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={`min-w-16 justify-center rounded-lg px-2 py-1 text-xs font-medium shadow-none ${statusClassName[usuario.status]}`}
                      >
                        {usuario.status}
                      </Badge>
                    </TableCell>
                  ) : null}

                  <TableCell
                    className="w-12 pr-6 text-right"
                    onClick={(event) => event.stopPropagation()}
                  >
                    {temAcoes ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="text-muted-foreground"
                            aria-label="Ações"
                          >
                            <Ellipsis className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-40">
                          {podeEditar && (
                            <>
                              <DropdownMenuItem
                                onSelect={() => onEditarUsuario?.(usuario)}
                              >
                                <Pencil className="h-4 w-4" />
                                Editar
                              </DropdownMenuItem>
                              {podeExcluir && <DropdownMenuSeparator />}
                            </>
                          )}
                          {podeExcluir && (
                            <DropdownMenuItem
                              className="text-red-600 focus:text-red-600 dark:text-red-400 dark:focus:text-red-400"
                              onSelect={() => setUsuarioParaExcluir(usuario)}
                            >
                              <Trash2 className="h-4 w-4" />
                              Excluir
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </TableCell>
                </TableRow>
                )
              })
            ) : (
              <TableRow>
                <TableCell
                  colSpan={activeColumnCount + 1}
                  className="h-24 text-center text-sm text-muted-foreground"
                >
                  {hasActiveFilters || busca
                    ? 'Nenhum usuário para os filtros selecionados.'
                    : 'Nenhum usuário encontrado.'}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>

      {/* Fora da área de scroll (shrink-0) — fica sempre visível, não rola
          junto com as linhas. */}
      {total > 0 && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm text-muted-foreground">
          <div className="flex items-center gap-2">
            <span>Itens por página</span>
            <Select
              value={String(tamanhoPagina)}
              onValueChange={(valor) => setTamanhoPagina(Number(valor))}
            >
              <SelectTrigger className="h-7 w-[72px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TAMANHOS_PAGINA.map((tamanho) => (
                  <SelectItem key={tamanho} value={String(tamanho)}>
                    {tamanho}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {/* Só o total — o tamanho da página já aparece no dropdown ao
                lado, não precisa repetir o intervalo (ex.: "1–10 de 160"). */}
            <span className="text-xs">
              {total} {total === 1 ? 'usuário' : 'usuários'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1"
              onClick={() => setPagina((p) => Math.max(1, p - 1))}
              disabled={pagina <= 1}
            >
              <ChevronLeft className="h-4 w-4" />
              Anterior
            </Button>
            <span className="px-1 text-xs">
              Página {pagina} de {totalPaginas}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="gap-1"
              onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))}
              disabled={pagina >= totalPaginas}
            >
              Próxima
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </Card>

    <AlertDialog
      open={usuarioParaExcluir !== null}
      onOpenChange={(aberto) => {
        if (!aberto && !excluindo) setUsuarioParaExcluir(null)
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Excluir usuário</AlertDialogTitle>
          <AlertDialogDescription>
            Tem certeza que deseja excluir{' '}
            <span className="font-medium text-foreground">
              {usuarioParaExcluir?.nome}
            </span>
            ? Esta ação não pode ser desfeita.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={excluindo}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            className="bg-red-600 text-white transition-colors hover:bg-red-700 dark:bg-red-600 dark:text-white dark:hover:bg-red-500"
            disabled={excluindo}
            onClick={(event) => {
              event.preventDefault()
              confirmarExclusao()
            }}
          >
            {excluindo ? 'Excluindo…' : 'Excluir'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  )
}
