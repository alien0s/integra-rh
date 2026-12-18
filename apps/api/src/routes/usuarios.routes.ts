import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { getDatabase, rodaComoUsuario } from "../lib/database.js";
import {
  camposAlteradosNoPatch,
  camposEditaveisPorPapel,
  nomeDoCampo,
} from "../lib/permissoesEdicaoUsuario.js";
import { bloquearColaborador, exigirPapeis } from "../plugins/auth.js";
import {
  atribuirGerente,
  atualizarUsuario,
  criarUsuario,
  excluirUsuario,
  getUsuarioAvatarKey,
  getUsuarioPorId,
  getPresencaResumo,
  listAniversariantesDoMes,
  listFuncoes,
  listSetores,
  listUsuarios,
  mascararCamposSensiveis,
  registrarPresenca,
  UsuarioJaExisteError,
  type AniversarianteDTO,
  type AtualizarUsuarioInput,
  type CriarUsuarioInput,
  type OpcaoSelecao,
  type PresencaResumoDTO,
  type UsuarioDetalhado,
} from "../lib/usuarios.js";
import {
  adicionarUsuarioSetor,
  atualizarUsuarioSetor,
  listUsuarioSetores,
  removerUsuarioSetor,
  UsuarioSetorInvalidoError,
  type UsuarioSetor,
  type UsuarioSetorInput,
} from "../lib/usuarioSetores.js";
import { getObjectStream } from "../lib/storage.js";
import { listAtividadesUsuario, type AtividadeUsuarioDTO } from "../lib/notificacoes.js";
import {
  importarUsuarios,
  parsePlanilhaUsuarios,
  type ResultadoImportacao,
} from "../lib/importUsuarios.js";
import type { ApiListResponse, ApiResponse } from "../types/api.js";

/**
 * Rotas de usuários — leem da tabela `users` com os JOINs de
 * setor, função e gestor. Protegidas por JWT (em dev, o
 * decorator `authenticate` libera quando AUTH_ENABLED=false).
 *
 * COLABORADOR só vê os próprios dados — todo o CRUD de usuários (listar,
 * ver perfil de outro, editar, excluir, importar planilha, atribuir gerente)
 * é bloqueado pra esse papel via `bloquearColaborador` (403). Isso espelha o
 * bloqueio no front (sidebar não mostra "Usuários" + guarda de rota em
 * /usuarios), mas o de verdade é este aqui — o front é só UX.
 */
/**
 * Bloqueia COLABORADOR de ver o perfil de QUALQUER OUTRA pessoa — mas libera
 * o próprio (usuarioId === request.user.id). Necessário porque o próprio
 * "Meu perfil" (NavUser) e o hook do usuário logado (avatar/nome na sidebar)
 * usam esta mesma rota — um bloqueio geral quebraria isso pra todo mundo.
 */
async function bloquearColaboradorForaDoProprioPerfil(
  request: FastifyRequest<{ Params: { usuarioId: string } }>,
  reply: FastifyReply,
) {
  if (
    request.user.papelCodigo === "COLABORADOR" &&
    request.params.usuarioId !== request.user.id
  ) {
    await reply
      .code(403)
      .send({ message: "Sem permissão para acessar este recurso." });
  }
}


/**
 * Guarda das rotas /usuarios/:usuarioId/setores: o papel precisa ter a
 * permissão de edição do campo "setores" (Sistema → Permissões; ADMIN sempre
 * pode), nunca sobre o próprio cadastro, e o vínculo (:id) tem que ser
 * mesmo daquele usuário.
 */
async function exigirPermissaoSetores(
  request: FastifyRequest<{ Params: { usuarioId: string; id?: string } }>,
  reply: FastifyReply,
) {
  const papel = request.user.papelCodigo;
  if (papel === undefined || papel === "ADMIN") return;
  if (request.params.usuarioId === request.user.id) {
    return reply.code(403).send({ message: "Você não pode editar o próprio cadastro por aqui." });
  }
  const permitidos = await camposEditaveisPorPapel(papel);
  if (!permitidos.includes("setores")) {
    return reply.code(403).send({ message: "Sem permissão para editar: Setores." });
  }
  if (request.params.id) {
    const [v] = await getDatabase()<{ user_id: string }[]>`
      SELECT user_id FROM user_setor WHERE id = ${request.params.id}
    `;
    if (!v || v.user_id !== request.params.usuarioId) {
      return reply.code(404).send({ message: "Vínculo não encontrado." });
    }
  }
}

export async function usuariosRoutes(app: FastifyInstance) {
  /**
   * GET /usuarios
   * Lista usuários cadastrados. Campos sensíveis (CPF, salário, conta
   * bancária, PIS, data de nascimento, sexo, estado civil, cidade/UF) só
   * vêm preenchidos pra RH/DP/ADMIN — os demais papéis veem null nesses
   * campos, exceto na própria linha (ver `mascararCamposSensiveis`).
   *
   * Sem `page`/`pageSize`: devolve todo mundo (comportamento de sempre —
   * usado pela visão em quadro e pela busca local da tela). Com
   * `page`/`pageSize`: pagina DE VERDADE no banco (ver listUsuarios,
   * lib/usuarios.ts) — usado pela paginação da visão em tabela, que também
   * pode mandar `busca`/`setorIds`/`funcaoIds` (ids separados por vírgula)
   * pro filtro valer sobre a base inteira, não só a página carregada.
   */
  app.get<{
    Querystring: {
      page?: number;
      pageSize?: number;
      busca?: string;
      setorIds?: string;
      funcaoIds?: string;
    };
    Reply: ApiListResponse<UsuarioDetalhado>;
  }>(
    "/usuarios",
    {
      onRequest: [app.authenticate, bloquearColaborador],
      schema: {
        tags: ["Usuários"],
        summary: "Lista usuários (com paginação opcional)",
        querystring: {
          type: "object",
          properties: {
            page: { type: "integer", minimum: 1 },
            pageSize: { type: "integer", minimum: 1, maximum: 100 },
            busca: { type: "string" },
            // Ids separados por vírgula (ex.: "uuid1,uuid2") — evita depender
            // de como o parser de querystring lida com parâmetro repetido.
            setorIds: { type: "string" },
            funcaoIds: { type: "string" },
          },
          additionalProperties: false,
        },
      },
    },
    async (request) => {
      return rodaComoUsuario(request.user, async () => {
        const { page, pageSize, busca, setorIds, funcaoIds } = request.query;
        const { usuarios, total } = await listUsuarios({
          page,
          pageSize,
          busca,
          setorIds: setorIds ? setorIds.split(",").filter(Boolean) : undefined,
          funcaoIds: funcaoIds ? funcaoIds.split(",").filter(Boolean) : undefined,
        });
        const mascarados = usuarios.map((usuario) =>
          mascararCamposSensiveis(usuario, request.user),
        );
        return { data: mascarados, total };
      });
    },
  );

  /**
   * GET /usuarios/aniversariantes
   * Aniversariantes do mês corrente, pro card do dashboard (/home). Ao
   * contrário de GET /usuarios, NÃO bloqueia COLABORADOR — é informação
   * "mural da empresa" (nome, foto, dia), não dado sensível, e todo mundo vê
   * o próprio dashboard. (Fastify prioriza rota estática sobre `:usuarioId`
   * automaticamente, então a ordem de registro aqui não importa de verdade —
   * mas fica perto do resto das rotas de listagem por organização.)
   */
  app.get<{ Reply: ApiListResponse<AniversarianteDTO> }>(
    "/usuarios/aniversariantes",
    {
      onRequest: [app.authenticate],
      schema: { tags: ["Usuários"], summary: "Aniversariantes do mês" },
    },
    async () => {
      const aniversariantes = await listAniversariantesDoMes();
      return { data: aniversariantes, total: aniversariantes.length };
    },
  );

  /**
   * GET /usuarios/online
   * Resumo de presença: quem está "online" agora (heartbeat via
   * POST /usuarios/presenca nos últimos 5 minutos — ver
   * JANELA_ONLINE_MINUTOS em lib/usuarios.ts), os últimos a sair dessa
   * janela, e quantos ativos entraram hoje. Mesmo gate de GET /usuarios, já
   * que só alimenta o card dessa tela.
   */
  app.get<{ Reply: ApiResponse<PresencaResumoDTO> }>(
    "/usuarios/online",
    {
      onRequest: [app.authenticate, bloquearColaborador],
      schema: { tags: ["Usuários"], summary: "Resumo de presença (online agora, últimos, hoje)" },
    },
    async () => {
      return { data: await getPresencaResumo() };
    },
  );

  /**
   * POST /usuarios/presenca
   * Heartbeat de presença — qualquer usuário autenticado pode chamar (sem
   * `bloquearColaborador`: presença não é um dado sensível de outra pessoa,
   * é a própria atividade de quem chama). O front dispara isso periodicamente
   * enquanto a aba está visível (ver useAuth/AuthContext no front).
   *
   * Durante personificação, `request.user.id` é o ALVO personificado (o
   * token assume a identidade dele) — sem este desvio, cada heartbeat do
   * admin marcaria a pessoa personificada como online, mesmo que ela não
   * esteja logada de verdade. `personificadoPor.id` é o admin de verdade;
   * é a presença DELE que o heartbeat reflete nesse caso.
   */
  app.post<{ Reply: undefined }>(
    "/usuarios/presenca",
    {
      onRequest: [app.authenticate],
      schema: { tags: ["Usuários"], summary: "Registra heartbeat de presença" },
    },
    async (request, reply) => {
      return rodaComoUsuario(request.user, async () => {
        await registrarPresenca(request.user.personificadoPor?.id ?? request.user.id);
        return reply.code(204).send(undefined);
      });
    },
  );

  /**
   * POST /usuarios
   * Cria um usuário com cadastro já completo (nome, e-mail, entidade, setor,
   * papel e tipo de vínculo) — só ADMIN. Ao contrário da importação por
   * planilha ou de "atribuir gerente" (registros mínimos, completados pelo
   * APS no 1º login), aqui o admin já preenche tudo na hora — ver
   * `criarUsuario` em lib/usuarios.ts.
   */
  app.post<{
    Body: CriarUsuarioInput;
    Reply: ApiResponse<UsuarioDetalhado> | { message: string };
  }>(
    "/usuarios",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Usuários"],
        summary: "Cria um usuário com cadastro completo (ADMIN)",
        body: {
          type: "object",
          required: ["nome", "email", "entidadeId", "setorId", "roleCodigo", "tipoFuncionario"],
          properties: {
            nome: { type: "string", minLength: 1 },
            email: { type: "string", format: "email" },
            entidadeId: { type: "string", minLength: 1 },
            setorId: { type: "string", minLength: 1 },
            roleCodigo: { type: "string", minLength: 1 },
            tipoFuncionario: { type: "string", enum: ["COLABORADOR", "APRENDIZ/ESTAGIÁRIO"] },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const email = request.body.email.trim().toLowerCase();
      if (!email.endsWith("@adventistas.org")) {
        return reply
          .code(400)
          .send({ message: "Use um e-mail corporativo (@adventistas.org)." });
      }

      return rodaComoUsuario(request.user, async () => {
        try {
          const usuario = await criarUsuario({ ...request.body, email, nome: request.body.nome.trim() });
          return reply.code(201).send({ data: usuario });
        } catch (error) {
          if (error instanceof UsuarioJaExisteError) {
            return reply.code(409).send({ message: error.message });
          }
          if ((error as { code?: string }).code === "23503") {
            return reply
              .code(400)
              .send({ message: "Entidade, setor ou papel não encontrado." });
          }
          throw error;
        }
      });
    },
  );

  /**
   * GET /usuarios/:usuarioId
   * Retorna um usuário específico; 404 se não existir. Mesma regra de
   * campos sensíveis do GET /usuarios acima.
   */
  app.get<{
    Params: { usuarioId: string };
    Reply: ApiResponse<UsuarioDetalhado> | { message: string };
  }>(
    "/usuarios/:usuarioId",
    {
      onRequest: [app.authenticate, bloquearColaboradorForaDoProprioPerfil],
      schema: { tags: ["Usuários"], summary: "Busca um usuário pelo id" },
    },
    async (request, reply) => {
      return rodaComoUsuario(request.user, async () => {
        const usuario = await getUsuarioPorId(request.params.usuarioId);

        if (!usuario) {
          return reply.code(404).send({ message: "Usuário não encontrado" });
        }

        return { data: mascararCamposSensiveis(usuario, request.user) };
      });
    },
  );

  /**
   * GET /usuarios/:usuarioId/atividades
   * Atividades recentes do usuário: o que ele fez E o que aconteceu pra ele
   * (decisões de outra pessoa, ex.: "RH aprovou seu diploma") — ver
   * `listAtividadesUsuario`. Mesma permissão do perfil: COLABORADOR só vê a
   * própria. Vendo o PRÓPRIO perfil, vê tudo; vendo o de OUTRA pessoa, só as
   * atividades com uma contraparte "importante" (RH/DP/Coord. DP) — ninguém
   * vê o dia a dia alheio, só o que passou pelo RH/DP.
   */
  app.get<{
    Params: { usuarioId: string };
    Reply: ApiListResponse<AtividadeUsuarioDTO>;
  }>(
    "/usuarios/:usuarioId/atividades",
    {
      onRequest: [app.authenticate, bloquearColaboradorForaDoProprioPerfil],
      schema: { tags: ["Usuários"], summary: "Lista as atividades recentes do usuário" },
    },
    async (request) => {
      return rodaComoUsuario(request.user, async () => {
        const apenasImportantes = request.user.id !== request.params.usuarioId;
        const atividades = await listAtividadesUsuario(request.params.usuarioId, {
          apenasImportantes,
        });
        return { data: atividades, total: atividades.length };
      });
    },
  );

  /**
   * GET /usuarios/:usuarioId/avatar
   * Faz stream da foto direto do storage (MinIO), então o navegador nunca
   * acessa o MinIO diretamente. Pública (sem auth) porque a tag <img> não
   * envia o header Authorization.
   */
  app.get<{ Params: { usuarioId: string } }>(
    "/usuarios/:usuarioId/avatar",
    {
      schema: {
        tags: ["Usuários"],
        summary: "Stream da foto do usuário (pública, sem auth)",
        security: [],
      },
    },
    async (request, reply) => {
      // Rota pública (sem auth, ver acima) — não tem request.user pra passar
      // pro rodaComoUsuario. Identidade "de sistema" só pra satisfazer o RLS
      // de `users` (a policy de leitura é permissiva pra qualquer contexto
      // autenticado — ver 006_users.sql); sem ALGUM contexto, FORCE RLS
      // devolveria zero linhas mesmo pra essa consulta pública.
      return rodaComoUsuario({ id: "public:avatar", papelCodigo: "ADMIN" }, async () => {
        const key = await getUsuarioAvatarKey(request.params.usuarioId);

        if (!key) {
          return reply.code(404).send({ message: "Sem avatar" });
        }

        try {
          const { body, contentType } = await getObjectStream(key);
          reply.header("Content-Type", contentType);
          // Cache curto no navegador: evita refetch (e "flash") a cada navegação,
          // já que a sidebar remonta. Após trocar a foto, o front adiciona um
          // ?t=timestamp para furar o cache e exibir a nova na hora.
          reply.header("Cache-Control", "private, max-age=60");
          return reply.send(body);
        } catch {
          return reply.code(404).send({ message: "Avatar indisponível" });
        }
      });
    },
  );

  /**
   * PATCH /usuarios/:usuarioId
   * Atualiza os campos editáveis (telefone, setor, função, papel). CPF não
   * está aqui de propósito — só vem do sistema legado (ver
   * lib/usuarios.ts: inserirUsuarioComLegado/sincronizarDadosLegado).
   * Mudar o telefone aqui notifica DP/COORDENADOR DP pra replicarem a
   * mudança no APS (ver notificarDpParaAtualizarAps) — ele deixa de ser
   * sobrescrito pelo APS no próximo login.
   *
   * Permissão CAMPO A CAMPO por papel (Sistema → Permissões, ver
   * lib/permissoesEdicaoUsuario.ts): cada campo que o body MUDA precisa estar
   * liberado pro papel de quem edita; ADMIN pode tudo. Nunca sobre o próprio
   * usuário logado (auto-promoção) e, pra quem não é ADMIN, nunca dar o papel
   * ADMIN nem mexer num usuário ADMIN. Espelha `podeEditarUsuario`/
   * `camposEditaveisUsuario` no front (features/usuarios/lib/permissoes.ts).
   * Auto-edição de contato (telefone) continua via PATCH /auth/me.
   */
  app.patch<{
    Params: { usuarioId: string };
    Body: AtualizarUsuarioInput;
    Reply: ApiResponse<UsuarioDetalhado> | { message: string };
  }>(
    "/usuarios/:usuarioId",
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ["Usuários"],
        summary: "Atualiza telefone, setor, função, papel ou tipo de vínculo (conforme permissão do papel)",
        body: {
          type: "object",
          properties: {
            telefone: { type: ["string", "null"] },
            setorId: { type: ["string", "null"] },
            entidadeId: { type: ["string", "null"] },
            funcaoId: { type: ["string", "null"] },
            roleCodigo: { type: ["string", "null"] },
            tipoFuncionario: {
              type: "string",
              enum: ["COLABORADOR", "APRENDIZ/ESTAGIÁRIO"],
            },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      if (request.params.usuarioId === request.user.id) {
        return reply
          .code(403)
          .send({ message: "Você não pode editar o próprio cadastro por aqui." });
      }

      return rodaComoUsuario(request.user, async () => {
        const papel = request.user.papelCodigo;
        if (papel !== undefined && papel !== "ADMIN") {
          const alterados = await camposAlteradosNoPatch(request.params.usuarioId, request.body);
          if (!alterados) {
            return reply.code(404).send({ message: "Usuário não encontrado" });
          }
          const permitidos = new Set(await camposEditaveisPorPapel(papel));
          const negados = alterados.filter((c) => !permitidos.has(c));
          if (negados.length > 0) {
            return reply.code(403).send({
              message: `Sem permissão para editar: ${negados.map(nomeDoCampo).join(", ")}.`,
            });
          }
          // Mesmo com permissão no campo "papel", só ADMIN cria/edita ADMIN.
          const [alvo] = await getDatabase()<{ codigo: string | null }[]>`
            SELECT r.codigo FROM users u LEFT JOIN roles r ON r.id = u.role_id
            WHERE u.id = ${request.params.usuarioId}
          `;
          if (alvo?.codigo === "ADMIN" || (alterados.includes("papel") && request.body.roleCodigo === "ADMIN")) {
            return reply.code(403).send({ message: "Só um ADMIN pode conceder ou alterar o papel ADMIN." });
          }
        }

        const usuario = await atualizarUsuario(
          request.params.usuarioId,
          request.body,
          request.user.id,
        );

        if (!usuario) {
          return reply.code(404).send({ message: "Usuário não encontrado" });
        }

        return { data: usuario };
      });
    },
  );

  /**
   * POST /usuarios/importar — importa usuários de uma planilha (CSV/Excel).
   * Aceita multipart com um arquivo (`file`) OU um campo `url` (o servidor
   * baixa a planilha). Lê e-mail, nome e entidade; cria os que ainda não
   * existem e devolve um resumo.
   *
   * Restrita a ADMIN (`exigirPapeis()`) — criação em massa de usuários é
   * operação administrativa, mesmo raciocínio do PATCH acima.
   */
  app.post<{ Reply: ApiResponse<ResultadoImportacao> | { message: string } }>(
    "/usuarios/importar",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Usuários"],
        summary: "Importa usuários de CSV/Excel (arquivo ou URL) (ADMIN)",
        consumes: ["multipart/form-data"],
      },
    },
    async (request, reply) => {
      let buffer: Buffer | null = null;
      let url = "";

      // Lê as partes: arquivo (file) e/ou campo de texto (url).
      for await (const part of request.parts()) {
        if (part.type === "file") {
          buffer = await part.toBuffer();
        } else if (part.fieldname === "url" && typeof part.value === "string") {
          url = part.value.trim();
        }
      }

      // Sem arquivo, mas com URL: o servidor baixa (só http/https — evita SSRF
      // para outros esquemas como file://).
      if (!buffer && url) {
        let protocolo = "";
        try {
          protocolo = new URL(url).protocol;
        } catch {
          return reply.code(400).send({ message: "URL inválida." });
        }
        if (protocolo !== "http:" && protocolo !== "https:") {
          return reply.code(400).send({ message: "A URL deve ser http(s)." });
        }
        try {
          const resposta = await fetch(url, { signal: AbortSignal.timeout(30_000) });
          if (!resposta.ok) {
            return reply.code(400).send({
              message: `Não foi possível baixar a planilha (HTTP ${resposta.status}).`,
            });
          }
          buffer = Buffer.from(await resposta.arrayBuffer());
        } catch {
          return reply
            .code(400)
            .send({ message: "Falha ao baixar a planilha da URL." });
        }
      }

      if (!buffer || buffer.length === 0) {
        return reply
          .code(400)
          .send({ message: "Envie um arquivo (CSV/Excel) ou uma URL." });
      }

      let linhas;
      try {
        linhas = parsePlanilhaUsuarios(buffer);
      } catch {
        return reply.code(400).send({
          message: "Não foi possível ler a planilha. Verifique o formato (CSV/Excel).",
        });
      }

      if (linhas.length === 0) {
        return reply
          .code(400)
          .send({ message: "A planilha está vazia ou sem linhas de dados." });
      }

      return rodaComoUsuario(request.user, async () => {
        const resultado = await importarUsuarios(linhas);
        return { data: resultado };
      });
    },
  );

  /**
   * DELETE /usuarios/:usuarioId — exclui um usuário.
   *
   * Restrita a ADMIN (`exigirPapeis()`) e nunca sobre o próprio usuário
   * logado — exclusão é irreversível, mesmo padrão do PATCH acima.
   */
  app.delete<{
    Params: { usuarioId: string };
    Reply: { message: string };
  }>(
    "/usuarios/:usuarioId",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: { tags: ["Usuários"], summary: "Exclui um usuário (ADMIN)" },
    },
    async (request, reply) => {
      if (request.params.usuarioId === request.user.id) {
        return reply
          .code(403)
          .send({ message: "Você não pode excluir o próprio usuário." });
      }

      return rodaComoUsuario(request.user, async () => {
        const excluido = await excluirUsuario(request.params.usuarioId);
        if (!excluido) {
          return reply.code(404).send({ message: "Usuário não encontrado" });
        }
        return reply.code(200).send({ message: "Usuário excluído" });
      });
    },
  );

  /**
   * POST /usuarios/gerentes — atribui alguém como gerente (papel GESTOR) de
   * um setor pelo e-mail. Cria o usuário (só com email + setor + papel) se
   * ainda não existir; os demais dados vêm do APS no 1º login dessa pessoa.
   * Existe para não depender só da função do legado (nem sempre confiável).
   *
   * Restrita a ADMIN (`exigirPapeis()`) — atribui um papel (GESTOR), mesma
   * classe de operação que o PATCH acima.
   */
  app.post<{
    Body: { email: string; setorId: string };
    Reply: ApiResponse<UsuarioDetalhado> | { message: string };
  }>(
    "/usuarios/gerentes",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Usuários"],
        summary: "Atribui um gerente (papel GESTOR) a um setor (ADMIN)",
        body: {
          type: "object",
          required: ["email", "setorId"],
          properties: {
            email: { type: "string", format: "email" },
            setorId: { type: "string", minLength: 1 },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const email = request.body.email.trim().toLowerCase();
      if (!email.endsWith("@adventistas.org")) {
        return reply
          .code(400)
          .send({ message: "Use um e-mail corporativo (@adventistas.org)." });
      }

      return rodaComoUsuario(request.user, async () => {
        try {
          const usuario = await atribuirGerente({
            email,
            setorId: request.body.setorId,
            criadoPorUserId: request.user.id,
          });
          return { data: usuario };
        } catch (error) {
          if ((error as { code?: string }).code === "23503") {
            return reply.code(404).send({ message: "Setor não encontrado." });
          }
          throw error;
        }
      });
    },
  );

  /* ── Setores do usuário (user_setor, N:N) ───────────────────────────────
   * Fase 1 da remoção de users.setor_id (migration 040) — pessoas que
   * respondem por mais de um setor. users.setor_id continua existindo e
   * sendo o que a aprovação/chefia leem hoje; isto aqui só gerencia os
   * vínculos extras. Exige a permissão do campo "setores" (ADMIN sempre
   * pode) — ver exigirPermissaoSetores. */

  app.get<{
    Params: { usuarioId: string };
    Reply: ApiListResponse<UsuarioSetor>;
  }>(
    "/usuarios/:usuarioId/setores",
    {
      onRequest: [app.authenticate, exigirPermissaoSetores],
      schema: {
        tags: ["Usuários"],
        summary: "Lista os setores vinculados a um usuário",
      },
    },
    async (request) => {
      const setores = await listUsuarioSetores(request.params.usuarioId);
      return { data: setores, total: setores.length };
    },
  );

  app.post<{
    Params: { usuarioId: string };
    Body: UsuarioSetorInput;
    Reply: ApiResponse<UsuarioSetor> | { message: string };
  }>(
    "/usuarios/:usuarioId/setores",
    {
      onRequest: [app.authenticate, exigirPermissaoSetores],
      schema: {
        tags: ["Usuários"],
        summary: "Vincula um setor a mais a um usuário",
        body: {
          type: "object",
          required: ["setorId"],
          properties: {
            setorId: { type: "string", minLength: 1 },
            principal: { type: "boolean" },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      try {
        const vinculo = await adicionarUsuarioSetor(
          request.params.usuarioId,
          request.body,
          request.user,
        );
        return reply.code(201).send({ data: vinculo });
      } catch (error) {
        if ((error as { code?: string }).code === "23503") {
          return reply.code(404).send({ message: "Usuário ou setor não encontrado." });
        }
        if ((error as { code?: string }).code === "23505") {
          return reply.code(409).send({ message: "Usuário já está vinculado a este setor." });
        }
        throw error;
      }
    },
  );

  app.patch<{
    Params: { usuarioId: string; id: string };
    Body: { principal: boolean };
    Reply: ApiResponse<UsuarioSetor> | { message: string };
  }>(
    "/usuarios/:usuarioId/setores/:id",
    {
      onRequest: [app.authenticate, exigirPermissaoSetores],
      schema: {
        tags: ["Usuários"],
        summary: "Troca qual setor é o principal do usuário",
        body: {
          type: "object",
          required: ["principal"],
          properties: { principal: { type: "boolean" } },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      try {
        const vinculo = await atualizarUsuarioSetor(
          request.params.id,
          request.body.principal,
          request.user,
        );
        if (!vinculo) {
          return reply.code(404).send({ message: "Vínculo não encontrado." });
        }
        return { data: vinculo };
      } catch (error) {
        if (error instanceof UsuarioSetorInvalidoError) {
          return reply.code(400).send({ message: error.message });
        }
        throw error;
      }
    },
  );

  app.delete<{
    Params: { usuarioId: string; id: string };
    Reply: { message: string } | undefined;
  }>(
    "/usuarios/:usuarioId/setores/:id",
    {
      onRequest: [app.authenticate, exigirPermissaoSetores],
      schema: {
        tags: ["Usuários"],
        summary: "Remove um vínculo de setor do usuário",
      },
    },
    async (request, reply) => {
      try {
        const removido = await removerUsuarioSetor(request.params.id, request.user);
        if (!removido) {
          return reply.code(404).send({ message: "Vínculo não encontrado." });
        }
        return reply.code(204).send(undefined);
      } catch (error) {
        if (error instanceof UsuarioSetorInvalidoError) {
          return reply.code(400).send({ message: error.message });
        }
        throw error;
      }
    },
  );

  /**
   * GET /setores — opções para o dropdown de edição.
   */
  app.get<{ Reply: ApiListResponse<OpcaoSelecao> }>(
    "/setores",
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ["Usuários"],
        summary: "Opções de setor para o formulário de usuário",
      },
    },
    async () => {
      const setores = await listSetores();
      return { data: setores, total: setores.length };
    },
  );

  /**
   * GET /funcoes — opções para o dropdown de edição.
   */
  app.get<{ Reply: ApiListResponse<OpcaoSelecao> }>(
    "/funcoes",
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ["Usuários"],
        summary: "Opções de função para o formulário de usuário",
      },
    },
    async () => {
      const funcoes = await listFuncoes();
      return { data: funcoes, total: funcoes.length };
    },
  );
}
