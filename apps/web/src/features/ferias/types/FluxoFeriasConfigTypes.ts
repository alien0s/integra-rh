/** Etapas de decisor único (RH/Assistente) — PATCH substitui a exceção inteira. */
export type EtapaDecisorUnico = 'APROVADO_GESTOR' | 'APROVADO_RH'

/**
 * Todas as etapas configuráveis do fluxo. PENDENTE (1ª etapa) é
 * multiaprovação: cada linha SOMA um papel (GESTOR/COORDENADOR) à exigência
 * por setor vinculado; sem nenhuma linha, os dois são exigidos (padrão).
 */
export type EtapaFluxo = 'PENDENTE' | EtapaDecisorUnico

/**
 * Exceção, por grupo de entidade, de um papel numa etapa — espelha
 * FluxoPapelPorEtapa da API (apps/api/src/lib/fluxoFeriasConfig.ts).
 * Ausência de uma combinação (grupo, etapa) = comportamento padrão.
 */
export interface FluxoPapelPorEtapa {
  id: string
  grupo: string
  etapa: EtapaFluxo
  papelId: string
  papelCodigo: string
  papelNome: string
}
