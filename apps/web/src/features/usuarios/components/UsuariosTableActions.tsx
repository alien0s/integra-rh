import { useState } from 'react'
import {
  Download,
  FileSpreadsheet,
  FileText,
  LayoutGrid,
  MoreHorizontal,
  Search,
  SlidersHorizontal,
  Table2,
  UserCog,
  UserPlus,
  Upload,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { toast } from '@/hooks/use-toast'
import { useAuth } from '@/features/auth/context'
import { AtribuirGerenteDialog } from '@/features/usuarios/components/AtribuirGerenteDialog'
import { CriarUsuarioDialog } from '@/features/usuarios/components/CriarUsuarioDialog'
import { ImportarUsuariosDialog } from '@/features/usuarios/components/ImportarUsuariosDialog'
import {
  exportarUsuariosExcel,
  exportarUsuariosPdf,
} from '@/features/usuarios/services'
import type {
  OpcaoSelecao,
  Usuario,
  UsuarioTableColumn,
  UsuarioView,
} from '@/features/usuarios/types'
import type { Papel } from '@/features/tabelas/types'

interface UsuariosTableActionsProps {
  search: string
  visibleColumns: UsuarioTableColumn[]
  view: UsuarioView
  /** Busca a lista completa, na hora de exportar (Excel/PDF). */
  obterUsuarios: () => Promise<Usuario[]>
  /** Opções do dropdown de setor (dialog de atribuir gerente/criar usuário). */
  setores: OpcaoSelecao[]
  /** Opções do dropdown de entidade (dialog de criar usuário — só ADMIN). */
  entidades: OpcaoSelecao[]
  /** Opções do dropdown de papel (dialog de criar usuário — só ADMIN). */
  papeis: Papel[]
  onSearchChange: (value: string) => void
  onVisibleColumnsChange: (columns: UsuarioTableColumn[]) => void
  onViewChange: (view: UsuarioView) => void
  /** Chamado após uma importação bem-sucedida (para recarregar a lista). */
  onImportComplete?: () => void
  /** Chamado após atribuir um gerente com sucesso (para recarregar a lista). */
  onGerenteAtribuido?: () => void
  /** Chamado após criar um usuário com sucesso (para recarregar a lista). */
  onUsuarioCriado?: () => void
}

const viewButtonClassName =
  'text-muted-foreground hover:bg-muted hover:text-foreground'
const activeViewButtonClassName = 'bg-muted text-foreground hover:bg-muted'
const tableColumns: { id: UsuarioTableColumn; label: string }[] = [
  { id: 'nome', label: 'Nome' },
  { id: 'email', label: 'E-mail' },
  { id: 'funcao', label: 'Função' },
  { id: 'setor', label: 'Setor' },
  { id: 'status', label: 'Status' },
]

/**
 * Ações de visualização e controle da tabela de usuários.
 */
export function UsuariosTableActions({
  search,
  visibleColumns,
  view,
  obterUsuarios,
  setores,
  entidades,
  papeis,
  onSearchChange,
  onVisibleColumnsChange,
  onViewChange,
  onImportComplete,
  onGerenteAtribuido,
  onUsuarioCriado,
}: UsuariosTableActionsProps) {
  const { usuario: usuarioLogado } = useAuth()
  const ehAdmin = usuarioLogado?.papelCodigo === 'ADMIN'
  const [importarAberto, setImportarAberto] = useState(false)
  const [atribuirGerenteAberto, setAtribuirGerenteAberto] = useState(false)
  const [criarUsuarioAberto, setCriarUsuarioAberto] = useState(false)

  async function exportar(gerar: (lista: Usuario[]) => Promise<void>) {
    try {
      await gerar(await obterUsuarios())
    } catch {
      toast({
        title: 'Não foi possível exportar os usuários',
        description: 'Verifique sua conexão e tente de novo.',
        variant: 'destructive',
      })
    }
  }

  function handleColumnVisibilityChange(
    column: UsuarioTableColumn,
    checked: boolean
  ) {
    if (checked) {
      onVisibleColumnsChange(
        visibleColumns.includes(column)
          ? visibleColumns
          : [...visibleColumns, column]
      )
      return
    }

    onVisibleColumnsChange(
      visibleColumns.filter((currentColumn) => currentColumn !== column)
    )
  }

  return (
    <div className="flex min-h-11 flex-col gap-3 bg-background px-1 py-2 xl:flex-row xl:items-center xl:justify-between">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className={view === 'tabela' ? activeViewButtonClassName : viewButtonClassName}
            aria-pressed={view === 'tabela'}
            onClick={() => onViewChange('tabela')}
          >
            <Table2 className="h-4 w-4" />
            Tabela
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className={view === 'quadro' ? activeViewButtonClassName : viewButtonClassName}
            aria-pressed={view === 'quadro'}
            onClick={() => onViewChange('quadro')}
          >
            <LayoutGrid className="h-4 w-4" />
            Quadro
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        <div className="relative w-full sm:w-56">
          <Search className="absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" />
          <Input
            type="search"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Pesquisar"
            className="h-8 bg-background pl-8 shadow-none"
          />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="text-muted-foreground">
              <SlidersHorizontal className="h-4 w-4" />
              Ocultar
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {tableColumns.map((column) => (
              <DropdownMenuCheckboxItem
                key={column.id}
                checked={visibleColumns.includes(column.id)}
                onCheckedChange={(checked) =>
                  handleColumnVisibilityChange(column.id, checked === true)
                }
                onSelect={(event) => event.preventDefault()}
                className="h-9"
              >
                {column.label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        
        {ehAdmin ? (
          <Button
            variant="outline"
            size="sm"
            className="bg-background"
            onClick={() => setCriarUsuarioAberto(true)}
          >
            <UserPlus className="h-4 w-4" />
            Criar usuário
          </Button>
        ) : null}
        {ehAdmin ? (
          <Button
            variant="outline"
            size="sm"
            className="bg-background"
            onClick={() => setAtribuirGerenteAberto(true)}
          >
            <UserCog className="h-4 w-4" />
            Atribuir gerente
          </Button>
        ) : null}
        {ehAdmin ? (
          <Button
            variant="outline"
            size="sm"
            className="bg-background"
            onClick={() => setImportarAberto(true)}
          >
            <Upload className="h-4 w-4" />
            Importar
          </Button>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="bg-background">
              <Download className="h-4 w-4" />
              Exportar
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onSelect={() => exportar(exportarUsuariosExcel)}>
              <FileSpreadsheet className="h-4 w-4" />
              Arquivo Excel
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => exportar(exportarUsuariosPdf)}>
              <FileText className="h-4 w-4" />
              PDF
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {ehAdmin ? (
        <ImportarUsuariosDialog
          open={importarAberto}
          onOpenChange={setImportarAberto}
          onImported={onImportComplete}
        />
      ) : null}

      {ehAdmin ? (
        <AtribuirGerenteDialog
          open={atribuirGerenteAberto}
          onOpenChange={setAtribuirGerenteAberto}
          setores={setores}
          onAtribuido={onGerenteAtribuido}
        />
      ) : null}

      {ehAdmin ? (
        <CriarUsuarioDialog
          open={criarUsuarioAberto}
          onOpenChange={setCriarUsuarioAberto}
          entidades={entidades}
          setores={setores}
          papeis={papeis}
          onCriado={onUsuarioCriado}
        />
      ) : null}
    </div>
  )
}
