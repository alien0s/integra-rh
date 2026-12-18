import { useCallback, useState } from 'react'

/**
 * Preferências locais do usuário (persistidas no localStorage).
 * Simples por enquanto — se um dia virarem preferências de conta, migram p/ API.
 */

const FERIAS_30_KEY = 'pref_ferias_30_dias'

/** Lê se o preenchimento automático de 30 dias de férias está ligado. */
export function getFerias30Dias(): boolean {
  return localStorage.getItem(FERIAS_30_KEY) === 'true'
}

/** Salva a preferência de 30 dias automáticos de férias. */
export function setFerias30Dias(ativo: boolean): void {
  localStorage.setItem(FERIAS_30_KEY, String(ativo))
}

/**
 * Hook para a preferência "30 dias automáticos de férias".
 * Retorna o valor atual e uma função para alterá-lo (persistindo).
 */
export function usePreferenciaFerias30(): [boolean, (ativo: boolean) => void] {
  const [ativo, setAtivo] = useState(getFerias30Dias)

  const alterar = useCallback((valor: boolean) => {
    setFerias30Dias(valor)
    setAtivo(valor)
  }, [])

  return [ativo, alterar]
}

/* ── Modo de visualização da Visão geral de Férias ─────────────────────────── */

const FERIAS_VISAO_KEY = 'pref_ferias_visao'

/** Modos de exibição das requisições: cards ou linha do tempo (calendário). */
export type ModoVisaoFerias = 'cards' | 'timeline'

/** Lê o modo salvo (default 'cards'). Tolerante a localStorage indisponível. */
export function getModoVisaoFerias(): ModoVisaoFerias {
  try {
    return localStorage.getItem(FERIAS_VISAO_KEY) === 'timeline'
      ? 'timeline'
      : 'cards'
  } catch {
    return 'cards'
  }
}

/** Salva o modo de visualização. */
export function setModoVisaoFerias(modo: ModoVisaoFerias): void {
  try {
    localStorage.setItem(FERIAS_VISAO_KEY, modo)
  } catch {
    /* localStorage indisponível: ignora (mantém só em memória) */
  }
}

/** Hook do modo de visualização (persistido no localStorage). */
export function usePreferenciaVisaoFerias(): [
  ModoVisaoFerias,
  (modo: ModoVisaoFerias) => void,
] {
  const [modo, setModoState] = useState(getModoVisaoFerias)

  const alterar = useCallback((novo: ModoVisaoFerias) => {
    setModoVisaoFerias(novo)
    setModoState(novo)
  }, [])

  return [modo, alterar]
}

/* ── Filtros da tabela de Usuários (Setor/Função) ──────────────────────────── */

const USUARIOS_FILTRO_SETORES_KEY = 'pref_usuarios_filtro_setores'
const USUARIOS_FILTRO_FUNCOES_KEY = 'pref_usuarios_filtro_funcoes'

/** Lê uma lista de strings persistida. Tolerante a localStorage indisponível/corrompido. */
function getListaPersistida(key: string): string[] {
  try {
    const bruto = localStorage.getItem(key)
    if (!bruto) return []
    const valores = JSON.parse(bruto)
    return Array.isArray(valores) ? valores.filter((v) => typeof v === 'string') : []
  } catch {
    return []
  }
}

/** Salva uma lista de strings. */
function setListaPersistida(key: string, valores: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(valores))
  } catch {
    /* localStorage indisponível: ignora (mantém só em memória) */
  }
}

/**
 * Hook genérico p/ uma lista de strings persistida — usado pelos filtros
 * multi-seleção (checkbox) da tabela. Mantém a seleção ao sair e voltar pra
 * tela (ex.: abrir o perfil de alguém e clicar em "voltar").
 */
function useListaPersistida(key: string): [string[], (valores: string[]) => void] {
  const [valores, setValoresState] = useState<string[]>(() => getListaPersistida(key))

  const alterar = useCallback(
    (novos: string[]) => {
      setListaPersistida(key, novos)
      setValoresState(novos)
    },
    [key],
  )

  return [valores, alterar]
}

/** Filtro de Setor da tabela de Usuários (persistido no localStorage). */
export function usePreferenciaFiltroSetoresUsuarios(): [string[], (valores: string[]) => void] {
  return useListaPersistida(USUARIOS_FILTRO_SETORES_KEY)
}

/** Filtro de Função da tabela de Usuários (persistido no localStorage). */
export function usePreferenciaFiltroFuncoesUsuarios(): [string[], (valores: string[]) => void] {
  return useListaPersistida(USUARIOS_FILTRO_FUNCOES_KEY)
}

const USUARIOS_TAMANHO_PAGINA_KEY = 'pref_usuarios_tamanho_pagina'
const TAMANHOS_PAGINA_USUARIOS_VALIDOS = [10, 25, 50] as const
const TAMANHO_PAGINA_USUARIOS_PADRAO = 10

/** Lê o tamanho de página salvo (default 10). Tolerante a valor ausente/corrompido. */
function getTamanhoPaginaUsuarios(): number {
  try {
    const bruto = Number(localStorage.getItem(USUARIOS_TAMANHO_PAGINA_KEY))
    return (TAMANHOS_PAGINA_USUARIOS_VALIDOS as readonly number[]).includes(bruto)
      ? bruto
      : TAMANHO_PAGINA_USUARIOS_PADRAO
  } catch {
    return TAMANHO_PAGINA_USUARIOS_PADRAO
  }
}

/** Salva o tamanho de página da tabela de Usuários. */
function setTamanhoPaginaUsuarios(valor: number): void {
  try {
    localStorage.setItem(USUARIOS_TAMANHO_PAGINA_KEY, String(valor))
  } catch {
    /* localStorage indisponível: ignora (mantém só em memória) */
  }
}

/** Itens por página da tabela de Usuários (persistido no localStorage). */
export function usePreferenciaTamanhoPaginaUsuarios(): [number, (valor: number) => void] {
  const [tamanho, setTamanhoState] = useState(getTamanhoPaginaUsuarios)

  const alterar = useCallback((novo: number) => {
    setTamanhoPaginaUsuarios(novo)
    setTamanhoState(novo)
  }, [])

  return [tamanho, alterar]
}

/* ── Filtro Férias/Folga da Visão geral de Férias ──────────────────────────── */

const FERIAS_FILTRO_TIPO_KEY = 'pref_ferias_filtro_tipo'

/** Tipos exibidos na Visão geral: por padrão só "férias" fica marcado. */
export type TipoFiltroFerias = 'FERIAS' | 'FOLGA'

const TIPOS_FILTRO_FERIAS_PADRAO: TipoFiltroFerias[] = ['FERIAS']

/** Lê os tipos marcados (default: só FERIAS). Tolerante a localStorage indisponível/corrompido. */
export function getFiltroTipoFerias(): TipoFiltroFerias[] {
  try {
    const bruto = localStorage.getItem(FERIAS_FILTRO_TIPO_KEY)
    if (!bruto) return TIPOS_FILTRO_FERIAS_PADRAO
    const valores = JSON.parse(bruto)
    const validos = Array.isArray(valores)
      ? valores.filter((v): v is TipoFiltroFerias => v === 'FERIAS' || v === 'FOLGA')
      : []
    return validos.length > 0 ? validos : TIPOS_FILTRO_FERIAS_PADRAO
  } catch {
    return TIPOS_FILTRO_FERIAS_PADRAO
  }
}

/** Salva os tipos marcados. */
export function setFiltroTipoFerias(tipos: TipoFiltroFerias[]): void {
  try {
    localStorage.setItem(FERIAS_FILTRO_TIPO_KEY, JSON.stringify(tipos))
  } catch {
    /* localStorage indisponível: ignora (mantém só em memória) */
  }
}

/** Hook do filtro Férias/Folga da Visão geral (persistido no localStorage). */
export function usePreferenciaFiltroTipoFerias(): [
  TipoFiltroFerias[],
  (tipos: TipoFiltroFerias[]) => void,
] {
  const [tipos, setTiposState] = useState<TipoFiltroFerias[]>(getFiltroTipoFerias)

  const alterar = useCallback((novos: TipoFiltroFerias[]) => {
    setFiltroTipoFerias(novos)
    setTiposState(novos)
  }, [])

  return [tipos, alterar]
}
