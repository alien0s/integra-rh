import postgres from "postgres";

import { getDatabase } from "./database.js";

/* ──────────────────────────────────────────────────────────────────────────
 * Configuração, por grupo de entidade, de todas as etapas do fluxo de
 * aprovação de férias — tela "Fluxo de aprovação" (FluxoAprovacaoAdmin.tsx).
 * Tabela esparsa (`fluxo_papel_por_etapa`, migrations 044/045): ausência de
 * linha para (grupo, etapa) = comportamento padrão, resolvido de verdade na
 * hora de decidir quem pode agir (ver SELECT_SOLICITACAO/responsaveisPrimeiraEtapaSql
 * em lib/ferias.ts e lib/feriasFluxo.ts).
 *
 * Duas formas de configuração, conforme a etapa:
 *   - PENDENTE (1ª etapa, multiaprovação): uma OU DUAS linhas por grupo —
 *     cada uma soma um papel (GESTOR e/ou COORDENADOR) à exigência de
 *     aprovação por setor vinculado. Sem nenhuma linha, os dois são
 *     exigidos (padrão). Funções: adicionarPapelEtapa1/removerPapelDaEtapa.
 *   - APROVADO_GESTOR / APROVADO_RH (RH/Assistente, decisor único): no
 *     máximo 1 linha por grupo — upsert via definirPapelEtapa.
 * Em ambos os casos, removerPapelEtapa (sem papelId) reseta a etapa inteira
 * pro padrão daquele grupo.
 * ────────────────────────────────────────────────────────────────────────── */

export const ETAPAS_DECISOR_UNICO = ["APROVADO_GESTOR", "APROVADO_RH"] as const;
export type EtapaDecisorUnico = (typeof ETAPAS_DECISOR_UNICO)[number];

export const ETAPAS_FLUXO = ["PENDENTE", ...ETAPAS_DECISOR_UNICO] as const;
export type EtapaFluxo = (typeof ETAPAS_FLUXO)[number];

/** Papéis aceitos na exigência da 1ª etapa — os dois únicos vinculados à liderança de um setor. */
const PAPEIS_ETAPA1 = new Set(["GESTOR", "COORDENADOR"]);

export interface FluxoPapelPorEtapa {
  id: string;
  grupo: string;
  etapa: EtapaFluxo;
  papelId: string;
  papelCodigo: string;
  papelNome: string;
}

/** Lançado ao tentar exigir, na 1ª etapa, um papel que não é Gerente nem Coordenador. */
export class PapelForaDoEscopoEtapa1Error extends Error {
  constructor(message = "A 1ª etapa só aceita os papéis Gerente ou Coordenador.") {
    super(message);
    this.name = "PapelForaDoEscopoEtapa1Error";
  }
}

const SELECT_FLUXO_PAPEL = (sql: ReturnType<typeof postgres>) => sql`
  SELECT
    fp.id, fp.grupo, fp.etapa,
    fp.papel_id AS "papelId",
    r.codigo    AS "papelCodigo",
    r.nome      AS "papelNome"
  FROM fluxo_papel_por_etapa fp
  JOIN roles r ON r.id = fp.papel_id
`;

/** Lista todas as exceções cadastradas, de todas as etapas (matriz completa da tela admin). */
export async function listFluxoPapelPorEtapa(): Promise<FluxoPapelPorEtapa[]> {
  const sql = getDatabase();
  return sql<FluxoPapelPorEtapa[]>`
    ${SELECT_FLUXO_PAPEL(sql)} ORDER BY fp.grupo, fp.etapa
  `;
}

/**
 * Define o papel que decide uma etapa de decisor único (RH/Assistente) pra
 * um grupo (upsert — substitui a exceção anterior, se houver). Retorna null
 * se `papelId` não existir (a rota trata como 404).
 */
export async function definirPapelEtapa(
  grupo: string,
  etapa: EtapaDecisorUnico,
  papelId: string,
): Promise<FluxoPapelPorEtapa | null> {
  const sql = getDatabase();

  const [papel] = await sql<{ id: string }[]>`SELECT id FROM roles WHERE id = ${papelId} LIMIT 1`;
  if (!papel) return null;

  await sql`
    INSERT INTO fluxo_papel_por_etapa (grupo, etapa, papel_id)
    VALUES (${grupo}, ${etapa}, ${papelId})
    ON CONFLICT (grupo, etapa) WHERE etapa <> 'PENDENTE' DO UPDATE SET papel_id = EXCLUDED.papel_id
  `;

  const [atualizado] = await sql<FluxoPapelPorEtapa[]>`
    ${SELECT_FLUXO_PAPEL(sql)} WHERE fp.grupo = ${grupo} AND fp.etapa = ${etapa}
  `;
  return atualizado;
}

/**
 * Soma um papel (GESTOR ou COORDENADOR) à exigência da 1ª etapa pra um
 * grupo — idempotente (já cadastrado = no-op). Retorna null se `papelId`
 * não existir; lança PapelForaDoEscopoEtapa1Error se o papel não for
 * Gerente nem Coordenador (os únicos vinculados à liderança de um setor).
 */
export async function adicionarPapelEtapa1(
  grupo: string,
  papelId: string,
): Promise<FluxoPapelPorEtapa | null> {
  const sql = getDatabase();

  const [papel] = await sql<{ id: string; codigo: string }[]>`
    SELECT id, codigo FROM roles WHERE id = ${papelId} LIMIT 1
  `;
  if (!papel) return null;
  if (!PAPEIS_ETAPA1.has(papel.codigo)) {
    throw new PapelForaDoEscopoEtapa1Error();
  }

  await sql`
    INSERT INTO fluxo_papel_por_etapa (grupo, etapa, papel_id)
    VALUES (${grupo}, 'PENDENTE', ${papelId})
    ON CONFLICT (grupo, etapa, papel_id) WHERE etapa = 'PENDENTE' DO NOTHING
  `;

  const [linha] = await sql<FluxoPapelPorEtapa[]>`
    ${SELECT_FLUXO_PAPEL(sql)} WHERE fp.grupo = ${grupo} AND fp.etapa = 'PENDENTE' AND fp.papel_id = ${papelId}
  `;
  return linha;
}

/** Remove UM papel específico de uma etapa pra um grupo (ex.: desmarcar Coordenador da 1ª etapa). */
export async function removerPapelDaEtapa(
  grupo: string,
  etapa: EtapaFluxo,
  papelId: string,
): Promise<boolean> {
  const sql = getDatabase();
  const deleted = await sql`
    DELETE FROM fluxo_papel_por_etapa WHERE grupo = ${grupo} AND etapa = ${etapa} AND papel_id = ${papelId}
  `;
  return deleted.count > 0;
}

/** Reseta a etapa inteira pro padrão daquele grupo (remove toda e qualquer exceção cadastrada nela). */
export async function removerPapelEtapa(grupo: string, etapa: EtapaFluxo): Promise<boolean> {
  const sql = getDatabase();
  const deleted = await sql`
    DELETE FROM fluxo_papel_por_etapa WHERE grupo = ${grupo} AND etapa = ${etapa}
  `;
  return deleted.count > 0;
}
