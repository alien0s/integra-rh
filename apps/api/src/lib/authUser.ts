import { avatarParaToken } from "./avatar.js";
import {
  listModulosBetaLiberadosPorPapel,
  listModulosRestritosPorPapel,
  listModulosRestritosPorSetores,
} from "./modulosVisibilidade.js";
import { camposEditaveisPorPapel } from "./permissoesEdicaoUsuario.js";
import { UsuarioInativoError, type AppUser, type UsuarioDetalhado } from "./usuarios.js";
import { listUsuarioSetores } from "./usuarioSetores.js";
import type { AuthUser } from "../types/auth.js";

/** Setor cuja equipe sempre tem o VR (mesma regra de vr.routes.ts e das policies vr_*_acesso). */
const SETOR_RH_VR = "Recursos Humanos";
const PAPEIS_VR_EM_QUALQUER_SETOR = new Set(["TESOUREIRO"]);

/** O VR é sempre visível: setor Recursos Humanos (qualquer papel) ou papel liberado em qualquer setor. */
function vrSempreVisivel(papelCodigo: string, setor: string | undefined): boolean {
  return setor === SETOR_RH_VR || PAPEIS_VR_EM_QUALQUER_SETOR.has(papelCodigo);
}

/**
 * Módulos (sidebar + rota, ver moduloCodigo em AppSidebar.tsx) que o usuário
 * NÃO pode ver/acessar, calculado a partir de modulos_visibilidade (por
 * papel) e modulos_visibilidade_setor (por setor) — gravado no token em todo
 * login (ver paraAuthUser/paraAuthUserDeDetalhado abaixo). É a UNIÃO das duas
 * listas: visível só quando papel E (todos os) setor(es) permitem (E lógico
 * — ver 049_modulos_visibilidade_setor.sql). ADMIN e modo dev (papelCodigo
 * undefined) sempre liberados: mesma convenção de exigirPapeis() (ADMIN
 * sempre passa), então nem consulta o banco pra esses dois casos.
 *
 * Exceção: o módulo "vr" é sempre visível pra quem é do setor Recursos
 * Humanos (`setor`), qualquer que seja o papel — a visibilidade por papel/setor
 * só consegue tirar módulo, nunca dar, e a equipe do RH tem papel COLABORADOR.
 */
async function calcularModulosRestritos(
  papelCodigo: string | undefined,
  userId: string,
  setor: string | undefined,
): Promise<string[]> {
  if (!papelCodigo || papelCodigo === "ADMIN") return [];

  const vinculos = await listUsuarioSetores(userId);
  const setorIds = vinculos.map((v) => v.setorId);

  const [restritosPorPapel, restritosPorSetor] = await Promise.all([
    listModulosRestritosPorPapel(papelCodigo),
    listModulosRestritosPorSetores(setorIds),
  ]);
  const restritos = new Set([...restritosPorPapel, ...restritosPorSetor]);

  // VR: quem é do setor Recursos Humanos sempre vê, qualquer que seja o papel
  // (a visibilidade por papel/setor só consegue tirar módulo, nunca dar).
  if (vrSempreVisivel(papelCodigo, setor)) restritos.delete("vr");

  return [...restritos];
}

/**
 * Módulos liberados ANTECIPADAMENTE (sem cadeado) pro papel informado,
 * durante o lançamento beta — gravado no token junto com modulosRestritos.
 * ADMIN e modo dev sempre liberados (mesma convenção de
 * calcularModulosRestritos acima).
 */
async function calcularModulosBetaLiberados(
  papelCodigo: string | undefined,
  setor: string | undefined,
): Promise<string[]> {
  if (!papelCodigo || papelCodigo === "ADMIN") return [];
  const liberados = await listModulosBetaLiberadosPorPapel(papelCodigo);

  // VR: a equipe do RH já usa sem cadeado (mesma exceção de calcularModulosRestritos).
  if (vrSempreVisivel(papelCodigo, setor) && !liberados.includes("vr")) liberados.push("vr");

  return liberados;
}

/**
 * Monta o AuthUser do token a partir do usuário do banco. TODO login (AD
 * e Microsoft) passa por aqui — é o que garante as mesmas
 * permissões qualquer que seja a porta de entrada, e que pessoa inativa não
 * entra por nenhuma. O erro também desfaz a transação do login (último
 * acesso) e cancela a sincronização pós-login.
 */
export async function paraAuthUser(user: AppUser): Promise<AuthUser> {
  if (!user.ativo) throw new UsuarioInativoError(user.email);

  const papelCodigo = user.papelCodigo ?? undefined;
  return {
    id: user.id,
    email: user.email,
    nome: user.nome,
    setor: user.setor ?? undefined,
    funcao: user.funcao ?? undefined,
    avatar: avatarParaToken(user.id, user.avatarUrl),
    papelCodigo,
    modulosRestritos: await calcularModulosRestritos(papelCodigo, user.id, user.setor ?? undefined),
    modulosBetaLiberados: await calcularModulosBetaLiberados(papelCodigo, user.setor ?? undefined),
    camposEditaveisUsuario: await camposEditaveisPorPapel(papelCodigo),
  };
}

/** Monta o AuthUser a partir de um UsuarioDetalhado (usado na personificação). */
export async function paraAuthUserDeDetalhado(usuario: UsuarioDetalhado): Promise<AuthUser> {
  const papelCodigo = usuario.papelCodigo ?? undefined;
  return {
    id: usuario.id,
    email: usuario.email,
    nome: usuario.nome,
    setor: usuario.setor || undefined,
    funcao: usuario.funcao || undefined,
    avatar: avatarParaToken(usuario.id, usuario.fotoUrl),
    papelCodigo,
    modulosRestritos: await calcularModulosRestritos(papelCodigo, usuario.id, usuario.setor || undefined),
    modulosBetaLiberados: await calcularModulosBetaLiberados(papelCodigo, usuario.setor || undefined),
    camposEditaveisUsuario: await camposEditaveisPorPapel(papelCodigo),
  };
}
