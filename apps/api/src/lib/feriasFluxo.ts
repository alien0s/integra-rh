import type postgres from 'postgres';

const ETAPAS_DECISAO = ['PENDENTE', 'APROVADO_GESTOR', 'APROVADO_RH'] as const;

export type StatusEtapaFerias = (typeof ETAPAS_DECISAO)[number];

export function ehEtapaDecisao(status: string): status is StatusEtapaFerias {
  return (ETAPAS_DECISAO as readonly string[]).includes(status);
}

/**
 * Papéis que decidem QUALQUER etapa da solicitação, EXCETO a do RH
 * (`APROVADO_GESTOR`) — mesmo sem ser responsável/papel-da-etapa-atual
 * daquele pedido específico. Hoje hardcoded aqui (pedido explícito: "deixa
 * no const" até existir tela pra configurar isso); o Tesoureiro Assistente
 * entrou porque ele também pode ter setor vinculado (gestor/coordenador de
 * alguém) — sem este bypass, só via a 1ª etapa (PENDENTE) quando o pedido já
 * tivesse percorrido todo o fluxo normal até chegar nele na 3ª etapa, em vez
 * de poder agir desde já, igual um ADMIN agiria. A etapa do RH fica de FORA
 * de propósito: se ele aprovar a 1ª etapa, o pedido ainda precisa passar
 * pelo RH de verdade depois — não pula essa etapa.
 */
export const PAPEIS_APROVAM_QUALQUER_ETAPA = new Set(['ASSISTENTE']);

/**
 * ADMIN/dev podem operar a etapa atual direto; quem está em
 * PAPEIS_APROVAM_QUALQUER_ETAPA também, EXCETO na etapa do RH
 * (`APROVADO_GESTOR` — ver o comentário da constante); ninguém mais pula
 * etapa. PENDENTE (1ª etapa) é multiaprovação: GESTOR/COORDENADOR só
 * decidem se estiverem no conjunto de responsáveis da solicitação
 * (`ehResponsavelPrimeiraEtapa`, calculado por `responsaveisPrimeiraEtapaSql`)
 * — não é mais "um papel só". As demais etapas (RH/Assistente) têm o papel
 * decisor resolvido por grupo de entidade (ver `papelEtapaAtual` em
 * SELECT_SOLICITACAO, lib/ferias.ts — configurável pelo ADMIN na tela
 * "Fluxo de aprovação", tabela fluxo_papel_por_etapa) — por isso é um
 * parâmetro, não um mapa fixo aqui.
 */
export function podeDecidirEtapa(
  papel: string | undefined,
  status: StatusEtapaFerias,
  ehResponsavelPrimeiraEtapa: boolean,
  papelEtapaAtual: string | null,
): boolean {
  if (papel === undefined || papel === 'ADMIN') return true;
  if (papel !== undefined && PAPEIS_APROVAM_QUALQUER_ETAPA.has(papel) && status !== 'APROVADO_GESTOR') {
    return true;
  }
  if (status === 'PENDENTE') {
    return (papel === 'GESTOR' || papel === 'COORDENADOR') && ehResponsavelPrimeiraEtapa;
  }
  return papel === papelEtapaAtual;
}

/**
 * Um papel (GESTOR ou COORDENADOR) entra na exigência da 1ª etapa, pro grupo
 * de entidade `e.grupo`, se: (a) há uma exceção cadastrada pra esse grupo
 * nomeando esse papel (`fluxo_papel_por_etapa`, etapa 'PENDENTE' — ver
 * migration 045), ou (b) não há NENHUMA exceção cadastrada pra esse grupo
 * (cai no padrão: os dois papéis exigidos). Precisa que a query que chama
 * isto já tenha `JOIN entities e ON e.id = u.entity_id` (LEFT JOIN serve).
 */
function papelExigidoEtapa1Sql(sql: ReturnType<typeof postgres>, papelCodigo: "GESTOR" | "COORDENADOR") {
  return sql`(
    EXISTS (
      SELECT 1 FROM fluxo_papel_por_etapa fpx JOIN roles rpx ON rpx.id = fpx.papel_id
      WHERE fpx.grupo = e.grupo AND fpx.etapa = 'PENDENTE' AND rpx.codigo = ${papelCodigo}
    )
    OR NOT EXISTS (
      SELECT 1 FROM fluxo_papel_por_etapa fpx WHERE fpx.grupo = e.grupo AND fpx.etapa = 'PENDENTE'
    )
  )`;
}

/**
 * Responsáveis pela 1ª etapa: o GESTOR e/ou o COORDENADOR (conforme
 * configurado por grupo de entidade — ver papelExigidoEtapa1Sql; sem
 * configuração, os dois) de CADA setor vinculado ao colaborador (tabela
 * user_setor, migration 040) — não mais só o setor único (users.setor_id).
 * Vale pra todo mundo, sem exceção por papel do solicitante (a antiga
 * prioridade "Coord. DP decide no lugar do gestor pra quem é DP" foi
 * substituída por esta regra universal — ver migration 043). Deduplicado
 * por pessoa: quem é gestor/coordenador de mais de um setor do colaborador
 * só precisa aprovar uma vez. Nunca inclui o próprio colaborador. Precisa
 * que a query que chama isto já tenha `JOIN entities e ON e.id = u.entity_id`.
 */
export function responsaveisPrimeiraEtapaSql(sql: ReturnType<typeof postgres>) {
  return sql`(
    SELECT COALESCE(array_agg(DISTINCT aprovador_id), ARRAY[]::uuid[])
    FROM (
      SELECT g.id AS aprovador_id
      FROM user_setor us
      JOIN setor s ON s.id = us.setor_id
      JOIN users g ON g.id = s.gestor_id
      JOIN roles rg ON rg.id = g.role_id AND rg.codigo = 'GESTOR'
      WHERE us.user_id = u.id AND g.is_active = TRUE AND g.id <> u.id
        AND ${papelExigidoEtapa1Sql(sql, "GESTOR")}
      UNION
      SELECT c.id AS aprovador_id
      FROM user_setor us
      JOIN setor s ON s.id = us.setor_id
      JOIN users c ON c.id = s.manager_id
      JOIN roles rc ON rc.id = c.role_id AND rc.codigo = 'COORDENADOR'
      WHERE us.user_id = u.id AND c.is_active = TRUE AND c.id <> u.id
        AND ${papelExigidoEtapa1Sql(sql, "COORDENADOR")}
    ) aprovadores
  )`;
}

/** RH solicitante não revisa o próprio pedido; após a chefia, segue ao Assistente. */
export function statusAposChefiaSql(sql: ReturnType<typeof postgres>) {
  return sql`CASE WHEN u.role_id = (SELECT id FROM roles WHERE codigo = 'RH')
    THEN 'APROVADO_RH' ELSE 'APROVADO_GESTOR' END`;
}
