import type { FastifyInstance } from "fastify";

import {
  aceitarAjusteSolicitacao,
  aprovarEtapa1,
  aprovarRhSolicitacao,
  atualizarExcecaoFerias,
  buscarGestorECoordenadorRh,
  cancelarSolicitacao,
  confirmarSolicitacao,
  corrigirDatasAprovada,
  criarSolicitacao,
  excluirSolicitacao,
  getResumoFerias,
  getSolicitacaoParaNotificar,
  listExcecoesFerias,
  listMinhasSolicitacoes,
  listSolicitacoes,
  listSolicitacoesEquipe,
  listVisaoGeral,
  recusarSolicitacao,
  registrarFeriasManual,
  sugerirAjusteSolicitacao,
  SolicitacaoFeriasInvalidaError,
  SolicitacaoFeriasJaAprovadaError,
  SolicitacaoFeriasPendenteError,
  type AtualizarExcecaoFeriasInput,
  type CriarSolicitacaoInput,
  type ExcecaoFeriasDTO,
  type FeriasResumoDTO,
  type MinhaSolicitacaoDTO,
  type RegistrarFeriasManualInput,
  type SolicitacaoFeriasDTO,
  type VisaoGeralFeriasDTO,
} from "../lib/ferias.js";
import { ehEtapaDecisao, podeDecidirEtapa, PAPEIS_APROVAM_QUALQUER_ETAPA } from "../lib/feriasFluxo.js";
import {
  adicionarPapelEtapa1,
  definirPapelEtapa,
  listFluxoPapelPorEtapa,
  removerPapelDaEtapa,
  removerPapelEtapa,
  PapelForaDoEscopoEtapa1Error,
  type EtapaDecisorUnico,
  type EtapaFluxo,
  type FluxoPapelPorEtapa,
} from "../lib/fluxoFeriasConfig.js";
import { aposCommit, rodaComoUsuario } from "../lib/database.js";
import { enviarEmail } from "../lib/email.js";
import { emitirParaPapeis, emitirParaUsuario, emitirParaUsuarios } from "../lib/notificacoes.js";
import { pertenceAoSetorRh } from "../lib/usuarioSetores.js";
import {
  bloquearColaborador,
  exigirAcessoBeta,
  exigirPapeis,
} from "../plugins/auth.js";
import { getApiConfig } from "../plugins/env.js";
import type { ApiListResponse, ApiResponse } from "../types/api.js";
import type { AuthUser } from "../types/auth.js";
import type { FastifyReply, FastifyRequest } from "fastify";

/**
 * Todo handler deste arquivo que toca `ferias_solicitacoes` roda dentro de
 * `rodaComoUsuario` — abre uma transação com a identidade do usuário
 * (`app.user_id`/`app.papel`) pras policies de RLS lerem (ver migration
 * 025_rls_ferias_solicitacoes.sql). As duas rotas de "Exceções"
 * (GET/PATCH /ferias/excecoes...) tocam só `users` — RLS ainda não ligado
 * lá — então ficam de fora, sem essa transação.
 */

/**
 * Selo de destaque do e-mail de confirmação de férias: ícone (mesmo path do
 * "Palmtree" do lucide-react usado na sidebar/cards de férias) + título, em
 * verde — ver `destaqueHtml` em `enviarEmail` (lib/email.ts), que já cuida do
 * cabeçalho padrão por cima disso.
 */
const SVG_COQUEIRO = `<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg"><path d="M13 8c0-2.76-2.46-5-5.5-5S2 5.24 2 8h2l1-1 1 1h4"/><path d="M13 7.14A5.82 5.82 0 0 1 16.5 6c3.04 0 5.5 2.24 5.5 5h-3l-1-1-1 1h-3"/><path d="M5.89 9.71c-2.15 2.15-2.3 5.47-.35 7.43l4.24-4.25.7-.7.71-.71 2.12-2.12c-1.95-1.96-5.27-1.8-7.42.35"/><path d="M11 15.5c.5 2.5-.17 4.5-1 6.5h4c2-5.5-.5-12-1-14"/></svg>`;
const DESTAQUE_FERIAS_CONFIRMADAS_HTML = `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:20px;">
  <tr><td align="center" style="padding-bottom:10px;">${SVG_COQUEIRO}</td></tr>
  <tr><td align="center" style="font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;color:#16a34a;">Férias confirmadas</td></tr>
</table>`;

/** Papéis que podem registrar férias/folga manualmente (histórico/retroativo). */
const PAPEIS_QUE_PODEM_REGISTRAR_FERIAS_MANUAL = new Set([
  "ADMIN",
  "RH",
  "COORDENADOR DP",
]);

/** Papéis que já enxergam a Visão geral (DP/RH) independente do setor da pessoa. */
const PAPEIS_VISAO_GERAL_FERIAS = new Set(["DP", "COORDENADOR DP", "RH", "ASSISTENTE"]);
/** Setor Recursos Humanos — quem for desse setor vê a Visão geral, seja qual for o papel. */
const SETOR_RECURSOS_HUMANOS = "Recursos Humanos";
/** Setor Departamento Pessoal — colaborador (papel base) desse setor também só visualiza. */
const SETOR_DEPARTAMENTO_PESSOAL = "Departamento Pessoal";

/**
 * Libera GET /ferias/geral pra quem já tinha acesso por papel (DP/Coord.
 * DP/RH/Assistente/ADMIN), mais quem for do setor Recursos Humanos
 * (qualquer papel) e o colaborador comum lotado no setor Departamento
 * Pessoal — só leitura: não dá nenhum papel novo de aprovação, só enxerga
 * este painel (ver espelho no front, PAPEIS_DP_RH em FeriasOverview.tsx).
 */
async function exigirVisaoGeralFerias(request: FastifyRequest, reply: FastifyReply) {
  const user = request.user as AuthUser;
  if (user.papelCodigo === undefined) return; // modo dev / auth desativada
  if (user.papelCodigo === "ADMIN") return;
  if (PAPEIS_VISAO_GERAL_FERIAS.has(user.papelCodigo)) return;
  if (user.setor === SETOR_RECURSOS_HUMANOS) return;
  if (user.papelCodigo === "COLABORADOR" && user.setor === SETOR_DEPARTAMENTO_PESSOAL) return;
  await reply.code(403).send({ message: "Sem permissão para esta ação." });
}

/**
 * Mesma regra de `bloquearColaborador`, exceto pro colaborador comum lotado
 * no setor Recursos Humanos ou Departamento Pessoal — esses enxergam
 * GET /ferias (só leitura; aprovar/recusar continua exigindo papel elevado
 * em cada rota de decisão, inalteradas aqui). Quem já tem papel elevado
 * (GESTOR/COORDENADOR/DP/RH/etc.) nem passa por aqui — não é COLABORADOR.
 */
async function bloquearColaboradorForaDaVisaoGeral(request: FastifyRequest, reply: FastifyReply) {
  const user = request.user as AuthUser;
  if (user.papelCodigo !== "COLABORADOR") return;
  if (user.setor === SETOR_RECURSOS_HUMANOS || user.setor === SETOR_DEPARTAMENTO_PESSOAL) return;
  await reply
    .code(403)
    .send({ message: "Sem permissão para acessar este recurso." });
}

/**
 * Libera as rotas de "Exceções" (fracionar/vender férias) pra quem já tinha
 * acesso por papel (DP/Coord. DP/ADMIN), mais quem for do setor Recursos
 * Humanos (qualquer papel) — mesma regra de `exigirVisaoGeralFerias`, já que
 * RH também decide fracionamento/venda (ver espelho no front,
 * PAPEIS_EXCECOES/ehSetorRh em FeriasOverview.tsx).
 */
async function exigirGerirExcecoesFerias(request: FastifyRequest, reply: FastifyReply) {
  const user = request.user as AuthUser;
  if (user.papelCodigo === undefined) return; // modo dev / auth desativada
  if (user.papelCodigo === "ADMIN" || user.papelCodigo === "DP" || user.papelCodigo === "COORDENADOR DP") return;
  if (user.setor === SETOR_RECURSOS_HUMANOS) return;
  await reply.code(403).send({ message: "Sem permissão para esta ação." });
}

/**
 * Libera PATCH /ferias/:id/corrigir-datas (corrigir a data de uma férias já
 * APROVADA, quando diverge do APS) pra quem já decide férias (DP/Coord.
 * DP/RH/Assistente/ADMIN), mais quem for LITERALMENTE o gestor ou coordenador
 * do setor Recursos Humanos (ver buscarGestorECoordenadorRh) — mesmos dois
 * que recebem o aviso de divergência (reconciliarNotificacoesDivergenciaAps
 * em lib/ferias.ts), mesmo que o papel deles seja só GESTOR/COORDENADOR
 * "comum" (não um dos papéis administrativos acima).
 */
async function exigirCorrigirDatasFerias(request: FastifyRequest, reply: FastifyReply) {
  const user = request.user as AuthUser;
  if (user.papelCodigo === undefined) return; // modo dev / auth desativada
  if (user.papelCodigo === "ADMIN") return;
  if (PAPEIS_VISAO_GERAL_FERIAS.has(user.papelCodigo)) return;
  const { gestorId, coordenadorId } = await buscarGestorECoordenadorRh();
  if (user.id === gestorId || user.id === coordenadorId) return;
  await reply.code(403).send({ message: "Sem permissão para esta ação." });
}


/** "Primeiro Último" a partir do nome completo (ex.: "Enos Cardoso de Franca" -> "Enos Franca"). */
function primeiroEUltimoNome(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length <= 1) return nome.trim();
  return `${partes[0]} ${partes[partes.length - 1]}`;
}

/**
 * Fluxo geral: chefia → RH → Assistente; solicitante RH: chefia → Assistente.
 * Coord. DP acompanha tudo e decide a 1ª etapa somente de suas subordinadas DP.
 * Sem gestor, ou sendo o próprio solicitante, o pedido começa na fila do RH.
 */
export async function feriasRoutes(app: FastifyInstance) {
  // Lançamento beta (ver exigirAcessoBeta): ADMIN e quem foi liberado
  // antecipadamente pro módulo "ferias" (configurável na tela Tabelas),
  // espelhando o bloqueio de navegação do front. Roda em TODAS as rotas
  // deste arquivo (hook de plugin, depois de app.authenticate).
  app.addHook("preHandler", exigirAcessoBeta("ferias"));

  /* ── Leitura ─────────────────────────────────────────────────────────── */

  // Visão geral (gestor/DP/RH): todas as solicitações. COLABORADOR usa
  // /ferias/minhas — bloqueado aqui pra não contornar batendo na API direto.
  app.get<{ Reply: ApiListResponse<SolicitacaoFeriasDTO> }>(
    "/ferias",
    {
      onRequest: [app.authenticate, bloquearColaboradorForaDaVisaoGeral],
      schema: { tags: ["Férias"], summary: "Lista todas as solicitações" },
    },
    async (request) => {
      return rodaComoUsuario(request.user, async () => {
        // GESTOR/COORDENADOR só veem a própria equipe — EXCETO quem também é
        // do setor de RH (padrão único — ver pertenceAoSetorRh,
        // lib/usuarioSetores.ts: quem é do setor de RH precisa ver/mexer em
        // tudo, mesmo sem papel RH/DP/ADMIN). DP/RH/ADMIN sempre veem todas.
        const ehDoSetorRh = await pertenceAoSetorRh(request.user.id);
        const aprovadorId =
          (request.user.papelCodigo === "GESTOR" || request.user.papelCodigo === "COORDENADOR") &&
          !ehDoSetorRh
            ? request.user.id
            : undefined;
        // Histórico completo (sem cortar resolvidas antigas): Coord. DP, + o
        // Tesoureiro Assistente, que aprova/recusa QUALQUER etapa (ver
        // PAPEIS_APROVAM_QUALQUER_ETAPA, lib/feriasFluxo.ts) e por isso
        // precisa enxergar tudo, não só o que já chegou na 3ª etapa, + quem
        // é do setor de RH (mesmo motivo do aprovadorId acima).
        const incluirHistoricoCompleto =
          request.user.papelCodigo === "COORDENADOR DP" ||
          request.user.papelCodigo === "ASSISTENTE" ||
          ehDoSetorRh;
        const solicitacoes = await listSolicitacoes(aprovadorId, incluirHistoricoCompleto);
        return { data: solicitacoes, total: solicitacoes.length };
      });
    },
  );

  // Aba Pessoal: histórico do próprio colaborador.
  app.get<{ Reply: ApiListResponse<MinhaSolicitacaoDTO> }>(
    "/ferias/minhas",
    {
      onRequest: [app.authenticate],
      schema: { tags: ["Férias"], summary: "Histórico do próprio colaborador" },
    },
    async (request) => {
      return rodaComoUsuario(request.user, async () => {
        const minhas = await listMinhasSolicitacoes(request.user.id);
        return { data: minhas, total: minhas.length };
      });
    },
  );

  // Aba Pessoal: resumo do saldo (cards do topo).
  app.get<{ Reply: ApiResponse<FeriasResumoDTO> }>(
    "/ferias/resumo",
    {
      onRequest: [app.authenticate],
      schema: { tags: ["Férias"], summary: "Resumo do saldo do colaborador" },
    },
    async (request) => {
      return rodaComoUsuario(request.user, async () => {
        return { data: await getResumoFerias(request.user.id) };
      });
    },
  );

  // Calendário da equipe (GESTOR): férias em andamento/aprovadas do seu setor.
  app.get<{ Reply: ApiListResponse<SolicitacaoFeriasDTO> }>(
    "/ferias/equipe",
    {
      onRequest: [app.authenticate, exigirPapeis("GESTOR", "COORDENADOR")],
      schema: { tags: ["Férias"], summary: "Férias da equipe do gestor/coordenador" },
    },
    async (request) => {
      return rodaComoUsuario(request.user, async () => {
        const equipe = await listSolicitacoesEquipe(request.user.id);
        return { data: equipe, total: equipe.length };
      });
    },
  );

  // Visão geral do DP/RH: quem vai entrar de férias e quem precisa tirar.
  app.get<{
    Querystring: { mes?: string };
    Reply: ApiResponse<VisaoGeralFeriasDTO> | { message: string };
  }>(
    "/ferias/geral",
    {
      onRequest: [app.authenticate, exigirVisaoGeralFerias],
      schema: {
        tags: ["Férias"],
        summary: "Visão geral (DP/RH): quem entra e quem precisa tirar férias",
        querystring: {
          type: "object",
          properties: { mes: { type: "string" } }, // YYYY-MM
          additionalProperties: false,
        },
      },
    },
    async (request) => {
      return rodaComoUsuario(request.user, async () => {
        return { data: await listVisaoGeral(request.query.mes) };
      });
    },
  );

  // Aba "Exceções" (DP/COORDENADOR DP/ADMIN): quem pode fracionar/vender.
  app.get<{ Reply: ApiListResponse<ExcecaoFeriasDTO> }>(
    "/ferias/excecoes",
    {
      onRequest: [app.authenticate, exigirGerirExcecoesFerias],
      schema: {
        tags: ["Férias"],
        summary: "Lista os colaboradores e suas exceções de fracionamento/venda",
      },
    },
    async (request) => {
      // 'users' também tem RLS agora (ver 006_users.sql) — precisa do
      // mesmo wrapper, mesmo não tocando ferias_solicitacoes.
      return rodaComoUsuario(request.user, async () => {
        const excecoes = await listExcecoesFerias();
        return { data: excecoes, total: excecoes.length };
      });
    },
  );

  // Liga/desliga as exceções de um colaborador (DP/COORDENADOR DP/ADMIN).
  app.patch<{
    Params: { usuarioId: string };
    Body: AtualizarExcecaoFeriasInput;
    Reply: ApiResponse<ExcecaoFeriasDTO> | { message: string };
  }>(
    "/ferias/excecoes/:usuarioId",
    {
      onRequest: [app.authenticate, exigirGerirExcecoesFerias],
      schema: {
        tags: ["Férias"],
        summary: "Atualiza as exceções de fracionamento/venda de um colaborador",
        body: {
          type: "object",
          required: ["podeFracionarFerias", "podeVenderFerias"],
          properties: {
            podeFracionarFerias: { type: "boolean" },
            podeVenderFerias: { type: "boolean" },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      return rodaComoUsuario(request.user, async () => {
        const atualizado = await atualizarExcecaoFerias(request.params.usuarioId, request.body);
        if (!atualizado) {
          return reply.code(404).send({ message: "Usuário não encontrado." });
        }
        return { data: atualizado };
      });
    },
  );

  /* ── Escrita ─────────────────────────────────────────────────────────── */

  // Nova solicitação (o colaborador logado).
  app.post<{
    Body: CriarSolicitacaoInput;
    Reply: ApiResponse<SolicitacaoFeriasDTO> | { message: string };
  }>(
    "/ferias",
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ["Férias"],
        summary: "Cria uma solicitação de férias/folga",
        body: {
          type: "object",
          required: ["tipo", "dataInicio", "dataFim"],
          properties: {
            tipo: { type: "string", enum: ["FERIAS", "FOLGA"] },
            dataInicio: { type: "string" }, // YYYY-MM-DD
            dataFim: { type: "string" },
            observacoes: { type: ["string", "null"] },
            // Dias vendidos (abono) — só aceito se o colaborador tiver a
            // exceção pode_vender_ferias (checado de novo em criarSolicitacao).
            diasVendidos: { type: "integer", minimum: 0, maximum: 10 },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      return rodaComoUsuario(request.user, async () => {
        let resultado;
        try {
          resultado = await criarSolicitacao(request.user.id, request.body);
        } catch (error) {
          if (
            error instanceof SolicitacaoFeriasPendenteError ||
            error instanceof SolicitacaoFeriasJaAprovadaError
          ) {
            return reply.code(409).send({ message: error.message });
          }
          if (error instanceof SolicitacaoFeriasInvalidaError) {
            return reply.code(400).send({ message: error.message });
          }
          throw error;
        }

        const { solicitacao, statusInicial, responsaveisIds } = resultado;
        const verbo =
          request.body.tipo === "FOLGA" ? "solicitou folga" : "solicitou férias";

        if (statusInicial === "PENDENTE" && responsaveisIds.length > 0) {
          // 1ª etapa: notifica todo gestor/coordenador responsável (acionável).
          await emitirParaUsuarios(responsaveisIds, {
            atorId: request.user.id,
            tipo: `${request.body.tipo}_SOLICITADA`,
            acao: verbo,
            detalhe: solicitacao.periodo,
            referenciaTabela: "ferias_solicitacoes",
            referenciaId: solicitacao.id,
            requerAcao: true,
          });
        } else {
          // Sem chefia: RH solicitante segue direto ao Assistente, demais ao RH.
          const aguardaAssistente = statusInicial === "APROVADO_RH";
          await emitirParaPapeis(aguardaAssistente ? ["ASSISTENTE"] : ["RH"], {
            atorId: request.user.id,
            tipo: `${request.body.tipo}_${aguardaAssistente ? "AGUARDA_ASSISTENTE" : "AGUARDA_RH"}`,
            acao: verbo,
            detalhe: solicitacao.periodo,
            referenciaTabela: "ferias_solicitacoes",
            referenciaId: solicitacao.id,
            requerAcao: true,
          });
        }

        return { data: solicitacao };
      });
    },
  );

  // Registro manual (DP/RH/Admin): férias/folga que já aconteceram fora do
  // sistema. Não emite notificação nem passa por aprovação.
  app.post<{
    Body: RegistrarFeriasManualInput;
    Reply: ApiResponse<SolicitacaoFeriasDTO> | { message: string };
  }>(
    "/ferias/registrar-manual",
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ["Férias"],
        summary: "DP/RH/Admin registra manualmente férias/folga já ocorridas",
        body: {
          type: "object",
          required: ["usuarioId", "tipo", "dataInicio", "dataFim"],
          properties: {
            usuarioId: { type: "string", minLength: 1 },
            tipo: { type: "string", enum: ["FERIAS", "FOLGA"] },
            dataInicio: { type: "string" }, // YYYY-MM-DD
            dataFim: { type: "string" },
            observacoes: { type: ["string", "null"] },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      return rodaComoUsuario(request.user, async () => {
        const papel = request.user.papelCodigo;
        // papel undefined = modo dev (auth desativada) — libera.
        if (papel !== undefined && !PAPEIS_QUE_PODEM_REGISTRAR_FERIAS_MANUAL.has(papel)) {
          return reply
            .code(403)
            .send({ message: "Sem permissão para registrar férias manualmente." });
        }

        const { dataInicio, dataFim } = request.body;
        if (new Date(dataFim) < new Date(dataInicio)) {
          return reply
            .code(400)
            .send({ message: "A data final não pode ser antes da data inicial." });
        }

        const registrada = await registrarFeriasManual(
          { ...request.body, observacoes: request.body.observacoes ?? null },
          request.user.id,
        );

        return reply.code(201).send({ data: registrada });
      });
    },
  );

  // Aprovação do gestor (1ª) ou do RH (2ª), conforme o estado atual.
  app.patch<{
    Params: { id: string };
    Reply: ApiResponse<SolicitacaoFeriasDTO> | { message: string };
  }>(
    "/ferias/:id/aprovar",
    {
      // O papel que decide RH/Assistente é configurável por grupo de entidade
      // (fluxo_papel_por_etapa) — não dá mais pra travar numa lista fixa de
      // papéis aqui. Só bloqueia COLABORADOR; a trava fina de verdade é
      // podeDecidirEtapa() dentro do handler, com o papel já resolvido pro
      // grupo da solicitação (info.papelEtapaAtual).
      onRequest: [app.authenticate, bloquearColaborador],
      schema: { tags: ["Férias"], summary: "Gestor, Coordenador ou o papel configurado aprova sua etapa atual" },
    },
    async (request, reply) => {
      return rodaComoUsuario(request.user, async () => {
        const info = await getSolicitacaoParaNotificar(request.params.id);
        if (!info) {
          return reply.code(404).send({ message: "Solicitação não encontrada." });
        }
        // Ninguém decide sobre a própria solicitação.
        if (info.userId === request.user.id) {
          return reply
            .code(403)
            .send({ message: "Você não pode aprovar a sua própria solicitação." });
        }
        const ehResponsavelLocal = info.responsaveisPrimeiraEtapaIds.includes(request.user.id);
        if (
          (info.status !== "PENDENTE" && info.status !== "APROVADO_GESTOR") ||
          !podeDecidirEtapa(request.user.papelCodigo, info.status, ehResponsavelLocal, info.papelEtapaAtual)
        ) {
          return reply.code(403).send({ message: "Você não pode aprovar esta etapa da solicitação." });
        }
        // Gestor/coordenador só decidem os pedidos sob sua responsabilidade; ADMIN passa.
        if (
          (request.user.papelCodigo === "GESTOR" || request.user.papelCodigo === "COORDENADOR") &&
          !ehResponsavelLocal
        ) {
          return reply
            .code(403)
            .send({ message: "Você não é responsável pela primeira etapa desta solicitação." });
        }

        const aprovacaoRh = info.status === "APROVADO_GESTOR";
        const bypassTudo = PAPEIS_APROVAM_QUALQUER_ETAPA.has(request.user.papelCodigo ?? "");
        const dto = aprovacaoRh
          ? await aprovarRhSolicitacao(request.params.id, request.user.id)
          : await aprovarEtapa1(request.params.id, request.user.id, bypassTudo);
        if (!dto) {
          return reply
            .code(404)
            .send({ message: "Solicitação não encontrada ou já decidida." });
        }

        const substantivo = info.tipo === "FOLGA" ? "folga" : "férias";

        // 1ª etapa é multiaprovação: enquanto faltar outro gestor/coordenador
        // aprovar, só avisa o colaborador do progresso — RH nem fica sabendo
        // ainda (a etapa não terminou).
        if (!aprovacaoRh && dto.status === "PENDENTE") {
          await emitirParaUsuario(info.userId, {
            atorId: request.user.id,
            tipo: `${info.tipo}_APROVADA_PARCIAL`,
            acao: `aprovou sua solicitação de ${substantivo} — aguardando mais aprovação`,
            detalhe: info.periodo,
            referenciaTabela: "ferias_solicitacoes",
            referenciaId: request.params.id,
          });
          return { data: dto };
        }

        // RH aprovou e a solicitação já ficou FINAL (fluxo normal agora — a
        // 3ª etapa do Tesoureiro Assistente deixou de ser padrão, ver
        // aprovarRhSolicitacao). Mesma notificação/e-mail que o Tesoureiro
        // Assistente mandava nessa mesma situação, só que agora é o RH quem
        // decide — ninguém mais precisa agir depois disso.
        if (aprovacaoRh && dto.status === "APROVADA") {
          await emitirParaUsuario(info.userId, {
            atorId: request.user.id,
            tipo: `${info.tipo}_CONFIRMADA`,
            acao: `aprovou sua solicitação de ${substantivo}`,
            detalhe: info.periodo,
            referenciaTabela: "ferias_solicitacoes",
            referenciaId: request.params.id,
          });
          // Depois do commit e sem esperar: o SMTP não segura a resposta nem os
          // locks da transação, e só sai e-mail do que foi mesmo gravado.
          aposCommit(() => {
            void enviarEmail({
              para: info.funcionarioEmail,
              assunto: "Suas férias foram confirmadas",
              texto: `Olá ${info.funcionarioNome},\n\nSuas férias foram confirmadas pelo RH para o período ${info.periodo} (${info.dias} dia(s)).\n\nVeja os detalhes em ${getApiConfig().appUrl}/ferias.`,
              destaqueHtml: DESTAQUE_FERIAS_CONFIRMADAS_HTML,
            });
          });
          return { data: dto };
        }

        {
          const aguardaAssistente = dto.status === "AGUARDANDO_ASSISTENTE";
          // Encaminha ao confirmador correto (acionável) e avisa o colaborador.
          // Usa info.tipo (FERIAS ou FOLGA) — sem isso os dois textos ficam
          // sempre "férias" mesmo quando a solicitação original era folga, e o
          // card de "Atividades recentes" não dá pra saber do que se trata.
          await emitirParaPapeis(aguardaAssistente ? ["ASSISTENTE"] : ["RH"], {
            atorId: request.user.id,
            tipo: `${info.tipo}_${aguardaAssistente ? "AGUARDA_ASSISTENTE" : "AGUARDA_RH"}`,
            acao: `aprovou ${substantivo} de ${primeiroEUltimoNome(info.funcionarioNome)}`,
            detalhe: info.periodo,
            referenciaTabela: "ferias_solicitacoes",
            referenciaId: request.params.id,
            requerAcao: true,
          });
          await emitirParaUsuario(info.userId, {
            atorId: request.user.id,
            tipo: `${info.tipo}_${aprovacaoRh ? "APROVADA_RH" : "APROVADA_GESTOR"}`,
            acao: `aprovou sua solicitação de ${substantivo} (aguardando ${aguardaAssistente ? "Tesoureiro Assistente" : "Recursos Humanos"})`,
            detalhe: info.periodo,
            referenciaTabela: "ferias_solicitacoes",
            referenciaId: request.params.id,
          });
        }

        return { data: dto };
      });
    },
  );

  // 3ª etapa — Tesoureiro Assistente confirma (APROVADO_RH → APROVADO).
  app.patch<{
    Params: { id: string };
    Reply: ApiResponse<SolicitacaoFeriasDTO> | { message: string };
  }>(
    "/ferias/:id/confirmar",
    {
      onRequest: [app.authenticate, exigirPapeis("ASSISTENTE")],
      schema: { tags: ["Férias"], summary: "Tesoureiro Assistente confirma a solicitação (3ª etapa)" },
    },
    async (request, reply) => {
      return rodaComoUsuario(request.user, async () => {
        const info = await getSolicitacaoParaNotificar(request.params.id);
        if (!info) {
          return reply.code(404).send({ message: "Solicitação não encontrada." });
        }
        if (info.userId === request.user.id) {
          return reply
            .code(403)
            .send({ message: "Você não pode confirmar a sua própria solicitação." });
        }
        const dto = await confirmarSolicitacao(request.params.id, request.user.id);
        if (!dto) {
          return reply
            .code(404)
            .send({ message: "Solicitação não encontrada ou não está aguardando o Tesoureiro Assistente." });
        }

        {
          await emitirParaUsuario(info.userId, {
            atorId: request.user.id,
            tipo: "FERIAS_CONFIRMADA",
            acao: "confirmou suas férias",
            detalhe: info.periodo,
            referenciaTabela: "ferias_solicitacoes",
            referenciaId: request.params.id,
          });
          // Depois do commit e sem esperar: o SMTP não segura a resposta nem os
          // locks da transação, e só sai e-mail do que foi mesmo gravado.
          aposCommit(() => {
            void enviarEmail({
              para: info.funcionarioEmail,
              assunto: "Suas férias foram confirmadas",
              texto: `Olá ${info.funcionarioNome},\n\nSuas férias foram confirmadas pelo Tesoureiro Assistente para o período ${info.periodo} (${info.dias} dia(s)).\n\nVeja os detalhes em ${getApiConfig().appUrl}/ferias.`,
              destaqueHtml: DESTAQUE_FERIAS_CONFIRMADAS_HTML,
            });
          });
        }

        return { data: dto };
      });
    },
  );

  // 2ª etapa (alternativa à confirmação) — RH devolve uma sugestão de nova
  // data (APROVADO_GESTOR → AJUSTE_SUGERIDO). Notificação só informativa: o
  // colaborador aceita direto na tela de Férias (aba Pessoal), não pelo
  // cartão de notificação (que só sabe agir em Aprovar/Recusar de férias).
  app.patch<{
    Params: { id: string };
    Body: { dataInicioSugerida: string; motivo: string };
    Reply: ApiResponse<SolicitacaoFeriasDTO> | { message: string };
  }>(
    "/ferias/:id/sugerir-ajuste",
    {
      onRequest: [app.authenticate, exigirPapeis("RH")],
      schema: {
        tags: ["Férias"],
        summary: "RH sugere um novo início pro período, em vez de aprovar (2ª etapa)",
        body: {
          type: "object",
          required: ["dataInicioSugerida", "motivo"],
          properties: {
            dataInicioSugerida: { type: "string" }, // YYYY-MM-DD
            motivo: { type: "string", minLength: 1 },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      return rodaComoUsuario(request.user, async () => {
        const info = await getSolicitacaoParaNotificar(request.params.id);
        if (!info) {
          return reply.code(404).send({ message: "Solicitação não encontrada." });
        }
        if (info.userId === request.user.id) {
          return reply
            .code(403)
            .send({ message: "Você não pode sugerir um ajuste na sua própria solicitação." });
        }
        let dto;
        try {
          dto = await sugerirAjusteSolicitacao(
            request.params.id,
            request.user.id,
            request.body.dataInicioSugerida,
            request.body.motivo,
          );
        } catch (error) {
          if (error instanceof SolicitacaoFeriasInvalidaError) {
            return reply.code(400).send({ message: error.message });
          }
          throw error;
        }
        if (!dto) {
          return reply
            .code(404)
            .send({ message: "Solicitação não encontrada ou não está aguardando o RH." });
        }

        await emitirParaUsuario(info.userId, {
          atorId: request.user.id,
          tipo: "FERIAS_AJUSTE_SUGERIDO",
          acao: "sugeriu um ajuste na data das suas férias",
          detalhe: dto.periodoSugerido ?? info.periodo,
          referenciaTabela: "ferias_solicitacoes",
          referenciaId: request.params.id,
        });

        return { data: dto };
      });
    },
  );

  // O colaborador aceita o ajuste sugerido pelo RH: aplica a nova data e
  // reinicia o fluxo (gestor aprova de novo, RH confirma de novo). Não há
  // "recusar o ajuste" — pra isso, cancela a solicitação inteira.
  app.patch<{
    Params: { id: string };
    Reply: ApiResponse<SolicitacaoFeriasDTO> | { message: string };
  }>(
    "/ferias/:id/aceitar-ajuste",
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ["Férias"],
        summary: "Colaborador aceita o ajuste de data sugerido pelo RH",
      },
    },
    async (request, reply) => {
      return rodaComoUsuario(request.user, async () => {
        const resultado = await aceitarAjusteSolicitacao(request.params.id, request.user.id);
        if (!resultado) {
          return reply.code(404).send({
            message: "Solicitação não encontrada ou não está aguardando sua confirmação.",
          });
        }

        const { solicitacao, statusInicial, responsaveisIds } = resultado;
        if (statusInicial === "PENDENTE" && responsaveisIds.length > 0) {
          await emitirParaUsuarios(responsaveisIds, {
            atorId: request.user.id,
            tipo: `${solicitacao.tipo}_SOLICITADA`,
            acao: "aceitou o ajuste de data e aguarda aprovação",
            detalhe: solicitacao.periodo,
            referenciaTabela: "ferias_solicitacoes",
            referenciaId: solicitacao.id,
            requerAcao: true,
          });
        } else {
          const aguardaAssistente = statusInicial === "APROVADO_RH";
          await emitirParaPapeis(aguardaAssistente ? ["ASSISTENTE"] : ["RH"], {
            atorId: request.user.id,
            tipo: `${solicitacao.tipo}_${aguardaAssistente ? "AGUARDA_ASSISTENTE" : "AGUARDA_RH"}`,
            acao: "aceitou o ajuste de data e aguarda confirmação",
            detalhe: solicitacao.periodo,
            referenciaTabela: "ferias_solicitacoes",
            referenciaId: solicitacao.id,
            requerAcao: true,
          });
        }

        return { data: solicitacao };
      });
    },
  );

  // Recusar na etapa atual: gestor, RH ou Tesoureiro Assistente, com justificativa.
  app.patch<{
    Params: { id: string };
    Body: { motivo: string };
    Reply: ApiResponse<SolicitacaoFeriasDTO> | { message: string };
  }>(
    "/ferias/:id/recusar",
    {
      // Mesmo motivo do /aprovar: o papel de RH/Assistente é configurável
      // por grupo — só bloqueia COLABORADOR aqui, a trava fina é
      // podeDecidirEtapa() com o papel já resolvido (info.papelEtapaAtual).
      onRequest: [app.authenticate, bloquearColaborador],
      schema: {
        tags: ["Férias"],
        summary: "Recusa uma solicitação (com justificativa)",
        body: {
          type: "object",
          required: ["motivo"],
          properties: { motivo: { type: "string", minLength: 1 } },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      return rodaComoUsuario(request.user, async () => {
        const info = await getSolicitacaoParaNotificar(request.params.id);
        if (!info) {
          return reply.code(404).send({ message: "Solicitação não encontrada." });
        }
        if (info.userId === request.user.id) {
          return reply
            .code(403)
            .send({ message: "Você não pode recusar a sua própria solicitação." });
        }
        const papel = request.user.papelCodigo;
        const ehResponsavelLocal = info.responsaveisPrimeiraEtapaIds.includes(request.user.id);
        if (
          !ehEtapaDecisao(info.status) ||
          !podeDecidirEtapa(papel, info.status, ehResponsavelLocal, info.papelEtapaAtual)
        ) {
          return reply.code(403).send({ message: "Você não pode recusar esta etapa da solicitação." });
        }
        if (
          (papel === "GESTOR" || papel === "COORDENADOR") &&
          !ehResponsavelLocal
        ) {
          return reply.code(403).send({ message: "Você não é responsável pela primeira etapa desta solicitação." });
        }
        const motivo = request.body.motivo.trim();
        if (!motivo) {
          return reply.code(400).send({ message: "Informe o motivo da recusa." });
        }

        const dto = await recusarSolicitacao(
          request.params.id,
          request.user.id,
          motivo,
          info.status,
        );
        if (!dto) {
          return reply
            .code(404)
            .send({ message: "Solicitação não encontrada ou já decidida." });
        }

        {
          await emitirParaUsuario(info.userId, {
            atorId: request.user.id,
            tipo: "FERIAS_RECUSADA",
            acao: "recusou sua solicitação de férias",
            detalhe: request.body.motivo,
            referenciaTabela: "ferias_solicitacoes",
            referenciaId: request.params.id,
          });
        }

        return { data: dto };
      });
    },
  );

  // Cancelar: colaborador dono (antes de confirmar) ou DP/ADMIN (após confirmar).
  app.patch<{
    Params: { id: string };
    Body: { motivo?: string | null };
    Reply: ApiResponse<SolicitacaoFeriasDTO> | { message: string };
  }>(
    "/ferias/:id/cancelar",
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ["Férias"],
        summary: "Cancela uma solicitação",
        body: {
          type: "object",
          properties: { motivo: { type: ["string", "null"] } },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      return rodaComoUsuario(request.user, async () => {
        const papel = request.user.papelCodigo;
        // RH/Tesoureiro Assistente/ADMIN podem cancelar após a confirmação.
        const ehConfirmador =
          papel === "ASSISTENTE" ||
          papel === "RH" ||
          papel === "ADMIN" ||
          papel === undefined;

        const resultado = await cancelarSolicitacao(
          request.params.id,
          request.user.id,
          ehConfirmador,
          request.body?.motivo ?? null,
        );

        if (!resultado.ok) {
          if (resultado.motivo === "NAO_ENCONTRADA") {
            return reply.code(404).send({ message: "Solicitação não encontrada." });
          }
          return reply
            .code(403)
            .send({ message: "Você não pode cancelar esta solicitação." });
        }

        // Avisa a contraparte: DP cancelou → avisa o dono; dono cancelou → avisa o DP.
        const info = await getSolicitacaoParaNotificar(request.params.id);
        if (info) {
          const donoCancelou = info.userId === request.user.id;
          if (donoCancelou) {
            await emitirParaPapeis(["RH", "ASSISTENTE"], {
              atorId: request.user.id,
              tipo: "FERIAS_CANCELADA",
              acao: "cancelou a solicitação de férias",
              detalhe: info.periodo,
              referenciaTabela: "ferias_solicitacoes",
              referenciaId: request.params.id,
            });
          } else {
            await emitirParaUsuario(info.userId, {
              atorId: request.user.id,
              tipo: "FERIAS_CANCELADA",
              acao: "cancelou suas férias",
              detalhe: info.periodo,
              referenciaTabela: "ferias_solicitacoes",
              referenciaId: request.params.id,
            });
          }
        }

        return { data: resultado.solicitacao };
      });
    },
  );

  // Corrige a data de uma férias já APROVADA — usado quando a Visão Geral
  // aponta divergência com o APS e o gestor/coordenador do RH decide
  // corrigir aqui em vez de lá (ver corrigirDatasAprovada em lib/ferias.ts).
  app.patch<{
    Params: { id: string };
    Body: { dataInicio: string; dataFim: string };
    Reply: ApiResponse<SolicitacaoFeriasDTO> | { message: string };
  }>(
    "/ferias/:id/corrigir-datas",
    {
      onRequest: [app.authenticate, exigirCorrigirDatasFerias],
      schema: {
        tags: ["Férias"],
        summary: "Corrige a data de uma férias já aprovada (ex.: divergência com o APS)",
        body: {
          type: "object",
          required: ["dataInicio", "dataFim"],
          properties: {
            dataInicio: { type: "string" }, // YYYY-MM-DD
            dataFim: { type: "string" }, // YYYY-MM-DD
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      return rodaComoUsuario(request.user, async () => {
        const info = await getSolicitacaoParaNotificar(request.params.id);

        let dto: SolicitacaoFeriasDTO | null;
        try {
          dto = await corrigirDatasAprovada(
            request.params.id,
            request.body.dataInicio,
            request.body.dataFim,
          );
        } catch (error) {
          if (error instanceof SolicitacaoFeriasInvalidaError) {
            return reply.code(400).send({ message: error.message });
          }
          throw error;
        }
        if (!dto) {
          return reply
            .code(404)
            .send({ message: "Solicitação não encontrada ou não está aprovada." });
        }

        if (info) {
          await emitirParaUsuario(info.userId, {
            atorId: request.user.id,
            tipo: "FERIAS_DATA_CORRIGIDA",
            acao: "corrigiu a data das suas férias já aprovadas",
            detalhe: dto.periodo,
            referenciaTabela: "ferias_solicitacoes",
            referenciaId: request.params.id,
          });
        }

        return { data: dto };
      });
    },
  );

  // Excluir: só o próprio dono, e só depois de CANCELADA (aba Pessoal —
  // limpar o histórico de algo que já foi cancelado). ADMIN pula as duas
  // travas — ver excluirSolicitacao em lib/ferias.ts.
  app.delete<{ Params: { id: string }; Reply: { message: string } | undefined }>(
    "/ferias/:id",
    {
      onRequest: [app.authenticate],
      schema: { tags: ["Férias"], summary: "Exclui uma solicitação já cancelada" },
    },
    async (request, reply) => {
      return rodaComoUsuario(request.user, async () => {
        const resultado = await excluirSolicitacao(
          request.params.id,
          request.user.id,
          request.user.papelCodigo === "ADMIN",
        );

        if (!resultado.ok) {
          if (resultado.motivo === "NAO_ENCONTRADA") {
            return reply.code(404).send({ message: "Solicitação não encontrada." });
          }
          if (resultado.motivo === "NAO_CANCELADA") {
            return reply
              .code(409)
              .send({ message: "Só é possível excluir uma solicitação já cancelada." });
          }
          return reply
            .code(403)
            .send({ message: "Você não pode excluir esta solicitação." });
        }

        return reply.code(204).send(undefined);
      });
    },
  );

  /* ── Configuração do fluxo (ADMIN) — quais papéis decidem cada etapa,
   * por grupo de entidade. Tela "Fluxo de aprovação" (FluxoAprovacaoAdmin.tsx).
   * PENDENTE (1ª etapa) é multiaprovação: PATCH soma um papel à exigência
   * (idempotente), e a remoção de UM papel usa a rota com :papelId; nas
   * demais (RH/Assistente, decisor único) PATCH substitui a exceção
   * inteira. Em ambos os casos, DELETE sem :papelId reseta a etapa inteira
   * pro padrão daquele grupo. Mesma convenção de /tabelas/modulos-visibilidade:
   * exigirPapeis() sem argumentos = só ADMIN. */

  const GRUPOS_ENTIDADE_ENUM = ["UNoB", "ANRA", "ACeAm", "Asur", "AAmaR", "MLa"];
  const ETAPAS_FLUXO_ENUM = ["PENDENTE", "APROVADO_GESTOR", "APROVADO_RH"];

  app.get<{ Reply: ApiListResponse<FluxoPapelPorEtapa> }>(
    "/ferias/fluxo-config",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Férias — Fluxo de aprovação"],
        summary: "Lista as exceções de papel decisor por grupo de entidade",
      },
    },
    async () => {
      const config = await listFluxoPapelPorEtapa();
      return { data: config, total: config.length };
    },
  );

  app.patch<{
    Params: { grupo: string; etapa: string };
    Body: { papelId: string };
    Reply: ApiResponse<FluxoPapelPorEtapa> | { message: string };
  }>(
    "/ferias/fluxo-config/:grupo/:etapa",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Férias — Fluxo de aprovação"],
        summary: "Soma um papel à 1ª etapa, ou define o decisor único de RH/Assistente, para um grupo de entidade",
        params: {
          type: "object",
          required: ["grupo", "etapa"],
          properties: {
            grupo: { type: "string", enum: GRUPOS_ENTIDADE_ENUM },
            etapa: { type: "string", enum: ETAPAS_FLUXO_ENUM },
          },
        },
        body: {
          type: "object",
          required: ["papelId"],
          properties: { papelId: { type: "string", minLength: 1 } },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const { grupo, etapa } = request.params;
      try {
        const atualizado =
          etapa === "PENDENTE"
            ? await adicionarPapelEtapa1(grupo, request.body.papelId)
            : await definirPapelEtapa(grupo, etapa as EtapaDecisorUnico, request.body.papelId);
        if (!atualizado) {
          return reply.code(404).send({ message: "Papel não encontrado." });
        }
        return { data: atualizado };
      } catch (erro) {
        if (erro instanceof PapelForaDoEscopoEtapa1Error) {
          return reply.code(400).send({ message: erro.message });
        }
        throw erro;
      }
    },
  );

  app.delete<{
    Params: { grupo: string; etapa: string };
    Reply: { message: string } | undefined;
  }>(
    "/ferias/fluxo-config/:grupo/:etapa",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Férias — Fluxo de aprovação"],
        summary: "Reseta a etapa inteira pro padrão daquele grupo (remove toda exceção cadastrada nela)",
        params: {
          type: "object",
          required: ["grupo", "etapa"],
          properties: {
            grupo: { type: "string", enum: GRUPOS_ENTIDADE_ENUM },
            etapa: { type: "string", enum: ETAPAS_FLUXO_ENUM },
          },
        },
      },
    },
    async (request, reply) => {
      const removido = await removerPapelEtapa(
        request.params.grupo,
        request.params.etapa as EtapaFluxo,
      );
      if (!removido) {
        return reply.code(404).send({ message: "Exceção não encontrada." });
      }
      return reply.code(204).send(undefined);
    },
  );

  app.delete<{
    Params: { grupo: string; etapa: string; papelId: string };
    Reply: { message: string } | undefined;
  }>(
    "/ferias/fluxo-config/:grupo/:etapa/:papelId",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Férias — Fluxo de aprovação"],
        summary: "Remove um papel específico da exigência da 1ª etapa, para um grupo de entidade",
        params: {
          type: "object",
          required: ["grupo", "etapa", "papelId"],
          properties: {
            grupo: { type: "string", enum: GRUPOS_ENTIDADE_ENUM },
            etapa: { type: "string", enum: ["PENDENTE"] },
            papelId: { type: "string", minLength: 1 },
          },
        },
      },
    },
    async (request, reply) => {
      const { grupo, etapa, papelId } = request.params;
      const removido = await removerPapelDaEtapa(grupo, etapa as EtapaFluxo, papelId);
      if (!removido) {
        return reply.code(404).send({ message: "Exceção não encontrada." });
      }
      return reply.code(204).send(undefined);
    },
  );
}
