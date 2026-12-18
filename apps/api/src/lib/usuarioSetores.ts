import postgres from "postgres";

import { getDatabase, setarIdentidadeNaTransacao } from "./database.js";
import type { AuthUser } from "../types/auth.js";

/**
 * Vínculos N:N usuário↔setor (tabela `user_setor`, migration
 * 040_users_multiplos_setores.sql) — fase 1 da remoção de `users.setor_id`.
 * `users.setor_id` continua existindo e sendo lido por toda a lógica atual
 * (feriasFluxo.ts, RLS, chefia por setor); isto aqui só gerencia os vínculos
 * extras. Sem RLS (mesma convenção de `setor`/`fluxo_aprovadores` — controle
 * de acesso só na rota, `exigirPapeis()` ADMIN-only).
 *
 * Invariante de produto — "todo usuário tem pelo menos um setor": garantida
 * aqui, não no banco (ver comentário na migration 040): `removerUsuarioSetor`
 * recusa remover o último vínculo, e sempre há no máximo (e, na prática,
 * exatamente) um `principal` por usuário.
 *
 * SINCRONIA COM users.setor_id: enquanto a FK antiga não é removida (fase 2,
 * futura), ela precisa continuar refletindo o vínculo `principal` — é dela
 * que feriasFluxo.ts, a RLS e a chefia por setor leem o setor "de verdade"
 * de alguém. Por isso toda vez que o principal muda aqui (criar já como
 * principal, trocar o principal, ou remover o principal e promover outro em
 * seu lugar) a função também atualiza `users.setor_id` na mesma transação —
 * sem isso, editar o setor principal pela tela nova não teria efeito
 * nenhum na aprovação real.
 *
 * Por tocar `users` (RLS FORCE ligado — ver 006_users.sql), toda função que
 * pode trocar o principal recebe o `ator` (sempre ADMIN, por vir de rota
 * `exigirPapeis()`) e chama `setarIdentidadeNaTransacao` como 1ª linha do
 * próprio `sql.begin` — mesmo padrão de `criarSetor`/`atualizarSetor`
 * (lib/tabelas.ts). Sem isso, a policy de UPDATE de `users` filtra a linha
 * fora do UPDATE (0 linhas afetadas, sem erro) e o setor_id nunca muda.
 */

export interface UsuarioSetor {
  id: string;
  userId: string;
  setorId: string;
  setorNome: string;
  principal: boolean;
  createdAt: string;
}

export interface UsuarioSetorInput {
  setorId: string;
  /** Omitido/false = vínculo comum; true desmarca o principal anterior do usuário. */
  principal?: boolean;
}

export class UsuarioSetorInvalidoError extends Error {}

const SELECT_USUARIO_SETOR = (sql: ReturnType<typeof postgres>) => sql`
  SELECT us.id, us.user_id AS "userId", us.setor_id AS "setorId", s.nome AS "setorNome",
         us.principal, to_char(us.created_at, 'DD/MM/YYYY HH24:MI') AS "createdAt"
  FROM user_setor us
  JOIN setor s ON s.id = us.setor_id
`;

export async function listUsuarioSetores(userId: string): Promise<UsuarioSetor[]> {
  const sql = getDatabase();
  return sql<UsuarioSetor[]>`
    ${SELECT_USUARIO_SETOR(sql)} WHERE us.user_id = ${userId} ORDER BY us.principal DESC, s.nome
  `;
}

/**
 * Nome do setor de RH — mesmo critério usado hoje em vr.routes.ts/
 * auth.routes.ts (só pra VR), mas aqui vira o padrão único: quem está
 * vinculado a este setor (qualquer vínculo em `user_setor`, não só o
 * principal) enxerga tudo nos módulos que dependem disso (Qualificações,
 * Presença de culto, ...), igual quem tem papel de RH.
 */
export const SETOR_RH_NOME = "Recursos Humanos";

/**
 * Padrão único pra "este usuário pertence ao setor de RH" — checa TODOS os
 * vínculos (`user_setor`), não só o setor principal, porque RH pode ser um
 * setor secundário de alguém. Usado pra liberar visão/ações de RH em módulos
 * que hoje só checam papel (ex.: Qualificações) ou uma lista fixa de IDs
 * (ex.: Presença de culto).
 */
export async function pertenceAoSetorRh(userId: string): Promise<boolean> {
  const sql = getDatabase();
  const [row] = await sql<{ pertence: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM user_setor us JOIN setor s ON s.id = us.setor_id
      WHERE us.user_id = ${userId} AND s.nome = ${SETOR_RH_NOME}
    ) AS pertence
  `;
  return row?.pertence ?? false;
}

export async function adicionarUsuarioSetor(
  userId: string,
  input: UsuarioSetorInput,
  ator: Pick<AuthUser, "id" | "papelCodigo">,
): Promise<UsuarioSetor> {
  const sql = getDatabase();
  return (await sql.begin(async (tx) => {
    await setarIdentidadeNaTransacao(tx, ator);
    if (input.principal) {
      await tx`UPDATE user_setor SET principal = FALSE WHERE user_id = ${userId}`;
      await tx`UPDATE users SET setor_id = ${input.setorId} WHERE id = ${userId}`;
    }
    const [created] = await tx<{ id: string }[]>`
      INSERT INTO user_setor (user_id, setor_id, principal)
      VALUES (${userId}, ${input.setorId}, ${input.principal ?? false})
      RETURNING id
    `;
    const [vinculo] = await tx<UsuarioSetor[]>`
      ${SELECT_USUARIO_SETOR(sql)} WHERE us.id = ${created.id}
    `;
    return vinculo;
  })) as unknown as UsuarioSetor;
}

/** Troca qual vínculo é o principal do usuário; não cria nem remove vínculo. */
export async function atualizarUsuarioSetor(
  id: string,
  principal: boolean,
  ator: Pick<AuthUser, "id" | "papelCodigo">,
): Promise<UsuarioSetor | null> {
  const sql = getDatabase();
  return (await sql.begin(async (tx) => {
    await setarIdentidadeNaTransacao(tx, ator);
    const [atual] = await tx<{ userId: string; setorId: string }[]>`
      SELECT user_id AS "userId", setor_id AS "setorId" FROM user_setor WHERE id = ${id} FOR UPDATE
    `;
    if (!atual) return null;

    if (principal) {
      await tx`UPDATE user_setor SET principal = FALSE WHERE user_id = ${atual.userId} AND id <> ${id}`;
      await tx`UPDATE users SET setor_id = ${atual.setorId} WHERE id = ${atual.userId}`;
    } else {
      const [{ outros }] = await tx<{ outros: number }[]>`
        SELECT COUNT(*)::int AS outros FROM user_setor WHERE user_id = ${atual.userId} AND id <> ${id}
      `;
      if (outros === 0) {
        throw new UsuarioSetorInvalidoError(
          "O único setor do usuário precisa continuar marcado como principal.",
        );
      }
    }
    await tx`UPDATE user_setor SET principal = ${principal} WHERE id = ${id}`;

    const [vinculo] = await tx<UsuarioSetor[]>`
      ${SELECT_USUARIO_SETOR(sql)} WHERE us.id = ${id}
    `;
    return vinculo;
  })) as unknown as UsuarioSetor | null;
}

/**
 * Remove um vínculo. Recusa remover o último setor do usuário (invariante de
 * produto). Se o vínculo removido era o principal e sobrar algum outro, o
 * mais antigo dos remanescentes vira o novo principal automaticamente.
 */
export async function removerUsuarioSetor(
  id: string,
  ator: Pick<AuthUser, "id" | "papelCodigo">,
): Promise<boolean> {
  const sql = getDatabase();
  return (await sql.begin(async (tx) => {
    await setarIdentidadeNaTransacao(tx, ator);
    const [atual] = await tx<{ userId: string }[]>`
      SELECT user_id AS "userId" FROM user_setor WHERE id = ${id} FOR UPDATE
    `;
    if (!atual) return false;

    const [{ total }] = await tx<{ total: number }[]>`
      SELECT COUNT(*)::int AS total FROM user_setor WHERE user_id = ${atual.userId}
    `;
    if (total <= 1) {
      throw new UsuarioSetorInvalidoError(
        "Não é possível remover o único setor do usuário — todo usuário precisa de pelo menos um.",
      );
    }

    const [removido] = await tx<{ principal: boolean }[]>`
      DELETE FROM user_setor WHERE id = ${id} RETURNING principal
    `;
    if (removido.principal) {
      const [promovido] = await tx<{ setorId: string }[]>`
        UPDATE user_setor SET principal = TRUE
        WHERE id = (
          SELECT id FROM user_setor WHERE user_id = ${atual.userId} ORDER BY created_at LIMIT 1
        )
        RETURNING setor_id AS "setorId"
      `;
      await tx`UPDATE users SET setor_id = ${promovido.setorId} WHERE id = ${atual.userId}`;
    }
    return true;
  })) as unknown as boolean;
}
