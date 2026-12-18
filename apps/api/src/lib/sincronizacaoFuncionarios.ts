import { getDatabase, rodaComoUsuario } from "./database.js";
import { sincronizarFeriasAgendadaLegado } from "./ferias.js";
import {
  buscarFuncionarioLegadoPorPessoa,
  listarFuncionariosApsPorEmail,
  type SituacaoFuncionarioAps,
  type VinculoAps,
} from "./mssql.js";
import { inserirUsuarioComLegado } from "./usuarios.js";

/**
 * Sincronização de funcionários ERP ⇄ APS, em DUAS etapas e SEM rodar
 * sozinha — o APS tem muitos vínculos confusos (transferências, matrículas
 * antigas), então nada é aplicado sem revisão:
 *
 * 1. gerarPreviewSincronizacao(): só leitura. Lista
 *    - ENTRAR: vínculo ATIVO no escopo e ninguém correspondente no ERP;
 *    - SAIR: usuário ATIVO no ERP sem vínculo ativo no escopo (provável
 *      demissão, ou transferência pra escola/fora da ACEAM);
 *    - REATIVAR: usuário INATIVO no ERP com vínculo ativo no escopo;
 *    - DESCARTADOS (só informativo): ativos no APS que só têm vínculo de
 *      escola (164122 fora dos deptos 101/102) ou fora da ACEAM.
 * 2. aplicarSincronizacao(): aplica SÓ o que o admin marcou, revalidando no
 *    APS. Nunca exclui ninguém — "sair" = is_active FALSE + data_demissao.
 *
 * Escopo: entidades ACEAM; na Educação (164122) só os deptos 101 e 102 (escritório/obreiros).
 * Identificação ERP ⇄ APS: 1º pelo Código APS + Entidade
 * (users.codigo_aps_entidade — único; o código APS sozinho se repete), 2º
 * pelo e-mail. CPF NÃO identifica (pode estar errado no cadastro).
 * Funcionários sem e-mail @adventistas.org no APS ficam de fora.
 */

const USUARIO_SISTEMA = { id: "sistema:sync-aps", papelCodigo: "ADMIN" };

export interface ItemPreviewEntrar {
  email: string;
  nome: string;
  cpf: string | null;
  /** Código APS + Entidade do vínculo ativo usado no cadastro. */
  chave: string | null;
  vinculos: VinculoAps[];
}

export interface ItemPreviewUsuario {
  userId: string;
  email: string;
  nome: string;
  nomeAps: string;
  cpfErp: string | null;
  chaveErp: string | null;
  /** Como o usuário do ERP foi ligado à pessoa do APS. */
  casouPor: "CODIGO_APS_ENTIDADE" | "EMAIL";
  ultimoLogin: string | null;
  /** SAIR: maior data de demissão dos vínculos no escopo. */
  dataDemissao: string | null;
  vinculos: VinculoAps[];
}

export interface PreviewSincronizacao {
  geradoEm: string;
  emailsAps: number;
  usuariosErp: number;
  entrar: ItemPreviewEntrar[];
  sair: ItemPreviewUsuario[];
  reativar: ItemPreviewUsuario[];
}

export interface SelecaoSincronizacao {
  entrar: string[]; // e-mails
  sair: string[]; // userIds
  reativar: string[]; // userIds
}

export interface ResultadoAplicacao {
  criados: { email: string; nome: string }[];
  inativados: { email: string; nome: string; dataDemissao: string | null }[];
  reativados: { email: string; nome: string }[];
  ignorados: { email: string; motivo: string }[];
  erros: { email: string; mensagem: string }[];
}

type UsuarioErp = {
  id: string;
  email: string;
  nome: string;
  cpf: string | null;
  codigo_aps_entidade: string | null;
  is_active: boolean;
  last_login_at: Date | null;
};

interface IndiceErp {
  porId: Map<string, UsuarioErp>;
  porEmail: Map<string, UsuarioErp>;
  porChave: Map<string, UsuarioErp>;
  total: number;
}

async function carregarUsuariosErp(): Promise<IndiceErp> {
  const usuarios = await rodaComoUsuario(USUARIO_SISTEMA, () =>
    getDatabase()<UsuarioErp[]>`
      SELECT id, lower(trim(email)) AS email, nome, cpf,
             NULLIF(trim(codigo_aps_entidade), '') AS codigo_aps_entidade,
             is_active, last_login_at
      FROM users
    `,
  );
  return {
    porId: new Map(usuarios.map((u) => [u.id, u])),
    porEmail: new Map(usuarios.map((u) => [u.email, u])),
    porChave: new Map(usuarios.filter((u) => u.codigo_aps_entidade).map((u) => [u.codigo_aps_entidade!, u])),
    total: usuarios.length,
  };
}

/** Usuário do ERP da pessoa: 1º por Código APS + Entidade, 2º por e-mail. */
function acharNoErp(
  p: SituacaoFuncionarioAps,
  erp: IndiceErp,
): { usuario: UsuarioErp; casouPor: ItemPreviewUsuario["casouPor"] } | null {
  for (const v of p.vinculos) {
    const u = v.chave ? erp.porChave.get(v.chave) : undefined;
    if (u) return { usuario: u, casouPor: "CODIGO_APS_ENTIDADE" };
  }
  const u = erp.porEmail.get(p.email);
  return u ? { usuario: u, casouPor: "EMAIL" } : null;
}

/** O vínculo ativo no escopo (o mais recente) — base do cadastro. */
function vinculoAtivoNoEscopo(p: SituacaoFuncionarioAps): VinculoAps | undefined {
  return p.vinculos.find((v) => v.noEscopo && v.status === "A");
}

export async function gerarPreviewSincronizacao(): Promise<PreviewSincronizacao> {
  // Lança MssqlIndisponivelError se o APS estiver fora — a rota vira 503.
  const aps = await listarFuncionariosApsPorEmail();
  const erp = await carregarUsuariosErp();

  const preview: PreviewSincronizacao = {
    geradoEm: new Date().toISOString(),
    emailsAps: aps.length,
    usuariosErp: erp.total,
    entrar: [],
    sair: [],
    reativar: [],
  };
  // Um usuário do ERP só aparece uma vez (a mesma pessoa pode ter 2 e-mails).
  const usados = new Set<string>();

  for (const p of aps) {
    const achado = acharNoErp(p, erp);
    // Vínculos de escola não interessam ao RH — fora do que o admin vê.
    const vinculos = p.vinculos.filter((v) => v.motivoForaEscopo !== "ESCOLA");

    // Só escola/fora da ACEAM: não é do RH — descarta sem trazer pro preview.
    if (!p.noEscopo) continue;

    if (!achado) {
      if (p.ativo) {
        const v = vinculoAtivoNoEscopo(p);
        preview.entrar.push({ email: p.email, nome: p.nome, cpf: v?.cpf ?? null, chave: v?.chave ?? null, vinculos });
      }
      continue;
    }

    const { usuario: u, casouPor } = achado;
    if (usados.has(u.id)) continue;
    usados.add(u.id);
    const item: ItemPreviewUsuario = {
      userId: u.id,
      email: u.email,
      nome: u.nome,
      nomeAps: p.nome,
      cpfErp: u.cpf,
      chaveErp: u.codigo_aps_entidade,
      casouPor,
      ultimoLogin: u.last_login_at ? new Date(u.last_login_at).toISOString() : null,
      dataDemissao: p.dataDemissao,
      vinculos,
    };
    if (!p.ativo && u.is_active) preview.sair.push(item);
    else if (p.ativo && !u.is_active) preview.reativar.push(item);
  }

  const porNome = (a: { nome: string }, b: { nome: string }) => a.nome.localeCompare(b.nome, "pt-BR");
  preview.entrar.sort(porNome);
  preview.sair.sort(porNome);
  preview.reativar.sort(porNome);
  return preview;
}

export async function aplicarSincronizacao(
  selecao: SelecaoSincronizacao,
): Promise<ResultadoAplicacao> {
  const resultado: ResultadoAplicacao = { criados: [], inativados: [], reativados: [], ignorados: [], erros: [] };
  if (!selecao.entrar.length && !selecao.sair.length && !selecao.reativar.length) return resultado;

  // Revalida tudo contra o APS e o ERP de agora (o preview pode estar velho).
  const aps = await listarFuncionariosApsPorEmail();
  const apsPorEmail = new Map(aps.map((p) => [p.email, p]));
  const erp = await carregarUsuariosErp();
  // Pessoa do APS (no escopo) de cada usuário do ERP, pela mesma regra do preview.
  const apsPorUsuario = new Map<string, SituacaoFuncionarioAps>();
  for (const p of aps) {
    if (!p.noEscopo) continue;
    const achado = acharNoErp(p, erp);
    if (achado && !apsPorUsuario.has(achado.usuario.id)) apsPorUsuario.set(achado.usuario.id, p);
  }

  for (const emailBruto of selecao.entrar) {
    const email = emailBruto.trim().toLowerCase();
    try {
      const p = apsPorEmail.get(email);
      if (!p || !p.noEscopo) { resultado.ignorados.push({ email, motivo: "fora do escopo (escola/fora da ACEAM) ou sumiu do APS" }); continue; }
      if (acharNoErp(p, erp)) { resultado.ignorados.push({ email, motivo: "já existe no ERP (código APS + entidade ou e-mail)" }); continue; }
      const v = vinculoAtivoNoEscopo(p);
      if (!v) { resultado.ignorados.push({ email, motivo: "não tem mais vínculo ativo no escopo" }); continue; }
      const nome = await rodaComoUsuario(USUARIO_SISTEMA, async () => {
        const legado = await buscarFuncionarioLegadoPorPessoa(p.idPerson, v.idEnrollment);
        if (!legado) return null;
        const id = await inserirUsuarioComLegado(getDatabase(), {
          email, nome: legado.nome, legado, registrarLogin: false,
        });
        await sincronizarFeriasAgendadaLegado(id);
        return legado.nome;
      });
      if (nome) resultado.criados.push({ email, nome });
      else resultado.ignorados.push({ email, motivo: "dados do funcionário não encontrados no APS" });
    } catch (error) {
      resultado.erros.push({ email, mensagem: error instanceof Error ? error.message : "erro desconhecido" });
    }
  }

  for (const userId of selecao.sair) {
    const u = erp.porId.get(userId);
    const email = u?.email ?? userId;
    try {
      if (!u) { resultado.ignorados.push({ email, motivo: "usuário não encontrado no ERP" }); continue; }
      if (!u.is_active) { resultado.ignorados.push({ email, motivo: "já está inativo" }); continue; }
      const p = apsPorUsuario.get(u.id);
      if (!p || p.ativo) { resultado.ignorados.push({ email, motivo: "tem vínculo ativo no escopo (ou não foi achado no APS)" }); continue; }
      await rodaComoUsuario(USUARIO_SISTEMA, () => getDatabase()`
        UPDATE users SET is_active = FALSE, data_demissao = ${p.dataDemissao}, updated_at = NOW()
        WHERE id = ${u.id}
      `);
      resultado.inativados.push({ email, nome: u.nome, dataDemissao: p.dataDemissao });
    } catch (error) {
      resultado.erros.push({ email, mensagem: error instanceof Error ? error.message : "erro desconhecido" });
    }
  }

  for (const userId of selecao.reativar) {
    const u = erp.porId.get(userId);
    const email = u?.email ?? userId;
    try {
      if (!u) { resultado.ignorados.push({ email, motivo: "usuário não encontrado no ERP" }); continue; }
      if (u.is_active) { resultado.ignorados.push({ email, motivo: "já está ativo" }); continue; }
      if (!apsPorUsuario.get(u.id)?.ativo) { resultado.ignorados.push({ email, motivo: "não está ativo no escopo do APS" }); continue; }
      await rodaComoUsuario(USUARIO_SISTEMA, async () => {
        await getDatabase()`
          UPDATE users SET is_active = TRUE, data_demissao = NULL, updated_at = NOW() WHERE id = ${u.id}
        `;
        await sincronizarFeriasAgendadaLegado(u.id);
      });
      resultado.reativados.push({ email, nome: u.nome });
    } catch (error) {
      resultado.erros.push({ email, mensagem: error instanceof Error ? error.message : "erro desconhecido" });
    }
  }

  console.log(
    `[sync-aps] aplicado: ${resultado.criados.length} criado(s), ${resultado.inativados.length} inativado(s), ` +
      `${resultado.reativados.length} reativado(s), ${resultado.ignorados.length} ignorado(s), ${resultado.erros.length} erro(s)`,
  );
  return resultado;
}
