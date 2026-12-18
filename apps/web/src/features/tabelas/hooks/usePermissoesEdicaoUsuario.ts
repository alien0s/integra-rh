import { useCallback, useEffect, useState } from 'react'

import { tabelasService } from '@/features/tabelas/services'
import type {
  CampoEditavelUsuario,
  PermissaoEdicaoUsuario,
} from '@/features/tabelas/services/tabelasService'

/**
 * Hook da matriz "campo × papel" de permissões de edição do cadastro de
 * usuários (Sistema → Permissões, ADMIN). Sem linha = não pode editar.
 */
export function usePermissoesEdicaoUsuario() {
  const [campos, setCampos] = useState<CampoEditavelUsuario[]>([])
  const [permissoes, setPermissoes] = useState<PermissaoEdicaoUsuario[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const r = await tabelasService.getPermissoesEdicaoUsuario()
      setCampos(r.campos)
      setPermissoes(r.permissoes)
    } catch {
      setError('Não foi possível carregar as permissões de edição.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  function podeEditar(campoCodigo: string, roleId: string): boolean {
    return permissoes.find((p) => p.campoCodigo === campoCodigo && p.roleId === roleId)?.podeEditar ?? false
  }

  async function alternar(campoCodigo: string, roleId: string, valor: boolean) {
    function definir(podeEditarCampo: boolean) {
      setPermissoes((lista) => [
        ...lista.filter((p) => !(p.campoCodigo === campoCodigo && p.roleId === roleId)),
        { campoCodigo, roleId, roleCodigo: '', roleNome: '', podeEditar: podeEditarCampo },
      ])
    }

    // Muda na hora; se a API recusar, volta atrás (quem chama mostra o aviso).
    definir(valor)
    try {
      await tabelasService.definirPermissaoEdicaoUsuario(campoCodigo, roleId, valor)
    } catch (erro) {
      definir(!valor)
      throw erro
    }
  }

  return { campos, isLoading, error, podeEditar, alternar }
}
