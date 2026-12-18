import type { FastifyInstance } from "fastify";

import {
  atualizarEntidade,
  atualizarFuncao,
  atualizarPapel,
  atualizarSetor,
  criarEntidade,
  criarFuncao,
  criarPapel,
  criarSetor,
  excluirEntidade,
  excluirFuncao,
  excluirPapel,
  excluirSetor,
  GRUPOS_ENTIDADE,
  GerenteSetorInvalidoError,
  listEntidades,
  listFuncoesCompleto,
  listPapeis,
  listSetoresCompleto,
  type Entidade,
  type EntidadeInput,
  type Funcao,
  type FuncaoInput,
  type Papel,
  type PapelInput,
  type Setor,
  type SetorInput,
} from "../lib/tabelas.js";
import {
  definirLiberadoAntecipado,
  definirVisibilidade,
  definirVisibilidadeSetor,
  listModulosVisibilidade,
  listModulosVisibilidadeSetor,
  type ModuloVisibilidadeOverride,
  type ModuloVisibilidadeSetorOverride,
} from "../lib/modulosVisibilidade.js";
import { MssqlIndisponivelError } from "../lib/mssql.js";
import {
  CAMPOS_EDITAVEIS_USUARIO,
  campoEditavelValido,
  definirPermissaoEdicao,
  listPermissoesEdicao,
  type PermissaoEdicaoUsuario,
} from "../lib/permissoesEdicaoUsuario.js";
import {
  aplicarSincronizacao,
  gerarPreviewSincronizacao,
  type PreviewSincronizacao,
  type ResultadoAplicacao,
  type SelecaoSincronizacao,
} from "../lib/sincronizacaoFuncionarios.js";
import { bloquearColaborador, exigirPapeis } from "../plugins/auth.js";
import type { ApiListResponse, ApiResponse } from "../types/api.js";

/** Mapeia códigos de erro do Postgres para uma resposta 409 amigável. */
function tratarErroPg(
  error: unknown,
  mensagens: { unique?: string; fk?: string },
): { status: number; message: string } | null {
  const codigo = (error as { code?: string }).code;

  if (codigo === "23505" && mensagens.unique) {
    return { status: 409, message: mensagens.unique };
  }
  if (codigo === "23503" && mensagens.fk) {
    return { status: 409, message: mensagens.fk };
  }
  return null;
}

/**
 * Rotas da tela "Tabelas" — CRUD administrativo completo das tabelas de
 * apoio do ERP (entidades, setores, funções e papéis). Protegidas por JWT
 * (em dev, o decorator `authenticate` libera quando AUTH_ENABLED=false).
 * Escrita (criar/atualizar/excluir) restrita a ADMIN (nível 7) —
 * `exigirPapeis()` sem argumentos só inclui "ADMIN" no conjunto permitido
 * (ver plugins/auth.ts). Leitura (listar) usa `bloquearColaborador` — essas
 * listas alimentam dropdowns fora da tela "Tabelas" (ex.: editar usuário,
 * usado por RH/DP/Coordenador DP), então só o COLABORADOR fica de fora.
 */
export async function tabelasRoutes(app: FastifyInstance) {
  /* ── Entidades ──────────────────────────────────────────────────────── */

  app.get<{ Reply: ApiListResponse<Entidade> }>(
    "/tabelas/entidades",
    {
      onRequest: [app.authenticate, bloquearColaborador],
      schema: { tags: ["Tabelas — Entidades"], summary: "Lista todas as entidades" },
    },
    async () => {
      const entidades = await listEntidades();
      return { data: entidades, total: entidades.length };
    },
  );

  app.post<{
    Body: EntidadeInput;
    Reply: ApiResponse<Entidade> | { message: string };
  }>(
    "/tabelas/entidades",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Tabelas — Entidades"],
        summary: "Cria uma entidade",
        body: {
          type: "object",
          required: ["nome"],
          properties: {
            nome: { type: "string", minLength: 1 },
            cnpj: { type: ["string", "null"] },
            grupo: { type: ["string", "null"], enum: [...GRUPOS_ENTIDADE, null] },
            codigoAps: {
              type: ["integer", "null"],
              minimum: 100000,
              maximum: 999999,
            },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      try {
        const entidade = await criarEntidade(request.body);
        return reply.code(201).send({ data: entidade });
      } catch (error) {
        const tratado = tratarErroPg(error, {
          unique: "Já existe uma entidade com esse CNPJ ou código APS.",
        });
        if (tratado) return reply.code(tratado.status).send({ message: tratado.message });
        throw error;
      }
    },
  );

  app.patch<{
    Params: { id: string };
    Body: EntidadeInput;
    Reply: ApiResponse<Entidade> | { message: string };
  }>(
    "/tabelas/entidades/:id",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Tabelas — Entidades"],
        summary: "Atualiza uma entidade",
        body: {
          type: "object",
          required: ["nome"],
          properties: {
            nome: { type: "string", minLength: 1 },
            cnpj: { type: ["string", "null"] },
            grupo: { type: ["string", "null"], enum: [...GRUPOS_ENTIDADE, null] },
            codigoAps: {
              type: ["integer", "null"],
              minimum: 100000,
              maximum: 999999,
            },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      try {
        const entidade = await atualizarEntidade(request.params.id, request.body);
        if (!entidade) {
          return reply.code(404).send({ message: "Entidade não encontrada" });
        }
        return { data: entidade };
      } catch (error) {
        const tratado = tratarErroPg(error, {
          unique: "Já existe uma entidade com esse CNPJ ou código APS.",
        });
        if (tratado) return reply.code(tratado.status).send({ message: tratado.message });
        throw error;
      }
    },
  );

  app.delete<{ Params: { id: string }; Reply: { message: string } | undefined }>(
    "/tabelas/entidades/:id",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: { tags: ["Tabelas — Entidades"], summary: "Exclui uma entidade (cascata: funções e usuários)" },
    },
    async (request, reply) => {
      // Sem try/catch de FK: entities cascade (ON DELETE CASCADE) para
      // functions/users — a exclusão nunca falha por FK, mas apaga em
      // cascata todos os vínculos da entidade (o front confirma essa
      // consequência antes de chamar esta rota). `setor` é independente de
      // entidade, não é afetado.
      const excluida = await excluirEntidade(request.params.id);
      if (!excluida) {
        return reply.code(404).send({ message: "Entidade não encontrada" });
      }
      return reply.code(204).send(undefined);
    },
  );

  /* ── Setores ────────────────────────────────────────────────────────── */

  app.get<{ Reply: ApiListResponse<Setor> }>(
    "/tabelas/setores",
    {
      onRequest: [app.authenticate, bloquearColaborador],
      schema: { tags: ["Tabelas — Setores"], summary: "Lista todos os setores" },
    },
    async () => {
      const setores = await listSetoresCompleto();
      return { data: setores, total: setores.length };
    },
  );

  app.post<{
    Body: SetorInput;
    Reply: ApiResponse<Setor> | { message: string };
  }>(
    "/tabelas/setores",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Tabelas — Setores"],
        summary: "Cria um setor",
        body: {
          type: "object",
          required: ["nome"],
          properties: {
            nome: { type: "string", minLength: 1 },
            gestorId: { type: ["string", "null"], format: "uuid" },
            managerId: { type: ["string", "null"], format: "uuid" },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      try {
        const setor = await criarSetor(request.body, request.user);
        return reply.code(201).send({ data: setor });
      } catch (error) {
        if (error instanceof GerenteSetorInvalidoError) {
          return reply.code(400).send({ message: error.message });
        }
        const tratado = tratarErroPg(error, {
          unique: "Já existe um setor com esse nome.",
        });
        if (tratado) return reply.code(tratado.status).send({ message: tratado.message });
        throw error;
      }
    },
  );

  app.patch<{
    Params: { id: string };
    Body: SetorInput;
    Reply: ApiResponse<Setor> | { message: string };
  }>(
    "/tabelas/setores/:id",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Tabelas — Setores"],
        summary: "Atualiza um setor",
        body: {
          type: "object",
          required: ["nome"],
          properties: {
            nome: { type: "string", minLength: 1 },
            gestorId: { type: ["string", "null"], format: "uuid" },
            managerId: { type: ["string", "null"], format: "uuid" },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      try {
        const setor = await atualizarSetor(request.params.id, request.body, request.user);
        if (!setor) {
          return reply.code(404).send({ message: "Setor não encontrado" });
        }
        return { data: setor };
      } catch (error) {
        if (error instanceof GerenteSetorInvalidoError) {
          return reply.code(400).send({ message: error.message });
        }
        const tratado = tratarErroPg(error, {
          unique: "Já existe um setor com esse nome.",
        });
        if (tratado) return reply.code(tratado.status).send({ message: tratado.message });
        throw error;
      }
    },
  );

  app.delete<{ Params: { id: string }; Reply: { message: string } | undefined }>(
    "/tabelas/setores/:id",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: { tags: ["Tabelas — Setores"], summary: "Exclui um setor" },
    },
    async (request, reply) => {
      try {
        const excluido = await excluirSetor(request.params.id);
        if (!excluido) {
          return reply.code(404).send({ message: "Setor não encontrado" });
        }
        return reply.code(204).send(undefined);
      } catch (error) {
        const tratado = tratarErroPg(error, {
          fk: "Não é possível excluir: há usuários vinculados a este setor.",
        });
        if (tratado) return reply.code(tratado.status).send({ message: tratado.message });
        throw error;
      }
    },
  );

  /* ── Funções ────────────────────────────────────────────────────────── */

  app.get<{ Reply: ApiListResponse<Funcao> }>(
    "/tabelas/funcoes",
    {
      onRequest: [app.authenticate, bloquearColaborador],
      schema: { tags: ["Tabelas — Funções"], summary: "Lista todas as funções" },
    },
    async () => {
      const funcoes = await listFuncoesCompleto();
      return { data: funcoes, total: funcoes.length };
    },
  );

  app.post<{
    Body: FuncaoInput;
    Reply: ApiResponse<Funcao> | { message: string };
  }>(
    "/tabelas/funcoes",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Tabelas — Funções"],
        summary: "Cria uma função",
        body: {
          type: "object",
          required: ["nome"],
          properties: {
            nome: { type: "string", minLength: 1 },
            descricao: { type: ["string", "null"] },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      try {
        const funcao = await criarFuncao(request.body);
        return reply.code(201).send({ data: funcao });
      } catch (error) {
        const tratado = tratarErroPg(error, {
          unique: "Já existe uma função com esse nome.",
        });
        if (tratado) return reply.code(tratado.status).send({ message: tratado.message });
        throw error;
      }
    },
  );

  app.patch<{
    Params: { id: string };
    Body: FuncaoInput;
    Reply: ApiResponse<Funcao> | { message: string };
  }>(
    "/tabelas/funcoes/:id",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Tabelas — Funções"],
        summary: "Atualiza uma função",
        body: {
          type: "object",
          required: ["nome"],
          properties: {
            nome: { type: "string", minLength: 1 },
            descricao: { type: ["string", "null"] },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      try {
        const funcao = await atualizarFuncao(request.params.id, request.body);
        if (!funcao) {
          return reply.code(404).send({ message: "Função não encontrada" });
        }
        return { data: funcao };
      } catch (error) {
        const tratado = tratarErroPg(error, {
          unique: "Já existe uma função com esse nome.",
        });
        if (tratado) return reply.code(tratado.status).send({ message: tratado.message });
        throw error;
      }
    },
  );

  app.delete<{ Params: { id: string }; Reply: { message: string } | undefined }>(
    "/tabelas/funcoes/:id",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: { tags: ["Tabelas — Funções"], summary: "Exclui uma função" },
    },
    async (request, reply) => {
      try {
        const excluida = await excluirFuncao(request.params.id);
        if (!excluida) {
          return reply.code(404).send({ message: "Função não encontrada" });
        }
        return reply.code(204).send(undefined);
      } catch (error) {
        const tratado = tratarErroPg(error, {
          fk: "Não é possível excluir: há usuários vinculados a esta função.",
        });
        if (tratado) return reply.code(tratado.status).send({ message: tratado.message });
        throw error;
      }
    },
  );

  /* ── Papéis ─────────────────────────────────────────────────────────── */

  app.get<{ Reply: ApiListResponse<Papel> }>(
    "/tabelas/papeis",
    {
      onRequest: [app.authenticate, bloquearColaborador],
      schema: { tags: ["Tabelas — Papéis"], summary: "Lista todos os papéis" },
    },
    async () => {
      const papeis = await listPapeis();
      return { data: papeis, total: papeis.length };
    },
  );

  app.post<{
    Body: PapelInput;
    Reply: ApiResponse<Papel> | { message: string };
  }>(
    "/tabelas/papeis",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Tabelas — Papéis"],
        summary: "Cria um papel",
        body: {
          type: "object",
          required: ["codigo", "nome", "nivel"],
          properties: {
            codigo: { type: "string", minLength: 1 },
            nome: { type: "string", minLength: 1 },
            nivel: { type: "number" },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      try {
        const papel = await criarPapel(request.body);
        return reply.code(201).send({ data: papel });
      } catch (error) {
        const tratado = tratarErroPg(error, {
          unique: "Já existe um papel com esse código.",
        });
        if (tratado) return reply.code(tratado.status).send({ message: tratado.message });
        throw error;
      }
    },
  );

  app.patch<{
    Params: { id: string };
    Body: PapelInput;
    Reply: ApiResponse<Papel> | { message: string };
  }>(
    "/tabelas/papeis/:id",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Tabelas — Papéis"],
        summary: "Atualiza um papel",
        body: {
          type: "object",
          required: ["codigo", "nome", "nivel"],
          properties: {
            codigo: { type: "string", minLength: 1 },
            nome: { type: "string", minLength: 1 },
            nivel: { type: "number" },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      try {
        const papel = await atualizarPapel(request.params.id, request.body);
        if (!papel) {
          return reply.code(404).send({ message: "Papel não encontrado" });
        }
        return { data: papel };
      } catch (error) {
        const tratado = tratarErroPg(error, {
          unique: "Já existe um papel com esse código.",
        });
        if (tratado) return reply.code(tratado.status).send({ message: tratado.message });
        throw error;
      }
    },
  );

  app.delete<{ Params: { id: string }; Reply: { message: string } | undefined }>(
    "/tabelas/papeis/:id",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: { tags: ["Tabelas — Papéis"], summary: "Exclui um papel" },
    },
    async (request, reply) => {
      // Sem try/catch de FK: users.role_id é ON DELETE SET NULL — excluir um
      // papel em uso nunca falha, só desvincula os usuários (ficam sem papel).
      const excluido = await excluirPapel(request.params.id);
      if (!excluido) {
        return reply.code(404).send({ message: "Papel não encontrado" });
      }
      return reply.code(204).send(undefined);
    },
  );

  /* ── Visibilidade de módulos (sidebar + rota) por papel ────────────────
   * Diferente das listas acima (entidades/setores/funções/papéis), a leitura
   * aqui também é ADMIN-only (exigirPapeis(), não bloquearColaborador): só a
   * própria tela admin consome essa lista — não alimenta dropdown nenhum de
   * outra tela usada por DP/RH/Coordenador, então não há motivo pra abrir
   * pra mais papéis. Ver lib/modulosVisibilidade.ts e docs do plano da
   * feature (ModulosVisibilidadeAdmin.tsx no front). */

  app.get<{ Reply: ApiListResponse<ModuloVisibilidadeOverride> }>(
    "/tabelas/modulos-visibilidade",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Tabelas — Visibilidade de módulos"],
        summary: "Lista as exceções de visibilidade de módulo por papel",
      },
    },
    async () => {
      const excecoes = await listModulosVisibilidade();
      return { data: excecoes, total: excecoes.length };
    },
  );

  app.patch<{
    Params: { moduloCodigo: string; roleId: string };
    Body: { visivel: boolean };
    Reply: ApiResponse<ModuloVisibilidadeOverride> | { message: string };
  }>(
    "/tabelas/modulos-visibilidade/:moduloCodigo/:roleId",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Tabelas — Visibilidade de módulos"],
        summary: "Define se um papel vê/acessa um módulo",
        body: {
          type: "object",
          required: ["visivel"],
          properties: {
            visivel: { type: "boolean" },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const { moduloCodigo, roleId } = request.params;
      const atualizado = await definirVisibilidade(moduloCodigo, roleId, request.body.visivel);
      if (!atualizado) {
        return reply.code(404).send({ message: "Papel não encontrado" });
      }
      return { data: atualizado };
    },
  );

  app.patch<{
    Params: { moduloCodigo: string; roleId: string };
    Body: { liberadoAntecipado: boolean };
    Reply: ApiResponse<ModuloVisibilidadeOverride> | { message: string };
  }>(
    "/tabelas/modulos-visibilidade/:moduloCodigo/:roleId/liberado-antecipado",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Tabelas — Visibilidade de módulos"],
        summary: "Libera (ou não) um módulo antecipadamente pra um papel, durante o lançamento beta",
        body: {
          type: "object",
          required: ["liberadoAntecipado"],
          properties: {
            liberadoAntecipado: { type: "boolean" },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const { moduloCodigo, roleId } = request.params;
      const atualizado = await definirLiberadoAntecipado(
        moduloCodigo,
        roleId,
        request.body.liberadoAntecipado,
      );
      if (!atualizado) {
        return reply.code(404).send({ message: "Papel não encontrado" });
      }
      return { data: atualizado };
    },
  );

  /* ── Visibilidade de módulos (sidebar + rota) por SETOR ────────────────
   * Combinada com a de papel acima por E lógico (ver calcularModulosRestritos
   * em lib/authUser.ts). Mesma convenção de acesso: leitura também ADMIN-only. */

  app.get<{ Reply: ApiListResponse<ModuloVisibilidadeSetorOverride> }>(
    "/tabelas/modulos-visibilidade-setor",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Tabelas — Visibilidade de módulos"],
        summary: "Lista as exceções de visibilidade de módulo por setor",
      },
    },
    async () => {
      const excecoes = await listModulosVisibilidadeSetor();
      return { data: excecoes, total: excecoes.length };
    },
  );

  app.patch<{
    Params: { moduloCodigo: string; setorId: string };
    Body: { visivel: boolean };
    Reply: ApiResponse<ModuloVisibilidadeSetorOverride> | { message: string };
  }>(
    "/tabelas/modulos-visibilidade-setor/:moduloCodigo/:setorId",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Tabelas — Visibilidade de módulos"],
        summary: "Define se um setor vê/acessa um módulo",
        body: {
          type: "object",
          required: ["visivel"],
          properties: {
            visivel: { type: "boolean" },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const { moduloCodigo, setorId } = request.params;
      const atualizado = await definirVisibilidadeSetor(
        moduloCodigo,
        setorId,
        request.body.visivel,
      );
      if (!atualizado) {
        return reply.code(404).send({ message: "Setor não encontrado" });
      }
      return { data: atualizado };
    },
  );

  // Permissão de edição do cadastro de usuários por papel, campo a campo
  // (Sistema → Permissões). Só ADMIN. Ver lib/permissoesEdicaoUsuario.ts.
  app.get<{
    Reply: ApiResponse<{
      campos: { codigo: string; nome: string }[];
      permissoes: PermissaoEdicaoUsuario[];
    }>;
  }>(
    "/tabelas/permissoes-edicao-usuario",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: { tags: ["Tabelas — Permissões"], summary: "Catálogo de campos + permissões de edição por papel" },
    },
    async () => ({
      data: { campos: CAMPOS_EDITAVEIS_USUARIO.map((c) => ({ ...c })), permissoes: await listPermissoesEdicao() },
    }),
  );

  app.patch<{
    Params: { campoCodigo: string; roleId: string };
    Body: { podeEditar: boolean };
    Reply: ApiResponse<PermissaoEdicaoUsuario> | { message: string };
  }>(
    "/tabelas/permissoes-edicao-usuario/:campoCodigo/:roleId",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Tabelas — Permissões"],
        summary: "Define se um papel pode editar um campo do cadastro de usuários",
        params: {
          type: "object",
          required: ["campoCodigo", "roleId"],
          properties: {
            campoCodigo: { type: "string", maxLength: 50 },
            roleId: { type: "string", format: "uuid" },
          },
        },
        body: {
          type: "object",
          required: ["podeEditar"],
          properties: { podeEditar: { type: "boolean" } },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const { campoCodigo, roleId } = request.params;
      if (!campoEditavelValido(campoCodigo)) {
        return reply.code(400).send({ message: "Campo inválido." });
      }
      const atualizado = await definirPermissaoEdicao(campoCodigo, roleId, request.body.podeEditar);
      if (!atualizado) {
        return reply.code(404).send({ message: "Papel não encontrado" });
      }
      return { data: atualizado };
    },
  );

  // Sincronização de funcionários ERP ⇄ APS (pelo e-mail), em 2 etapas e só
  // ADMIN: preview (só leitura) → admin marca → aplicar. Não roda sozinha.
  // Ver lib/sincronizacaoFuncionarios.ts.
  app.get<{ Reply: ApiResponse<PreviewSincronizacao> | { message: string } }>(
    "/tabelas/sincronizar-funcionarios/preview",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: { tags: ["tabelas"], summary: "Preview da sincronização de funcionários com o APS" },
    },
    async (_request, reply) => {
      try {
        return { data: await gerarPreviewSincronizacao() };
      } catch (error) {
        if (error instanceof MssqlIndisponivelError) {
          return reply.status(503).send({ message: error.message });
        }
        throw error;
      }
    },
  );

  app.post<{ Body: SelecaoSincronizacao; Reply: ApiResponse<ResultadoAplicacao> | { message: string } }>(
    "/tabelas/sincronizar-funcionarios/aplicar",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["tabelas"],
        summary: "Aplica no ERP os itens marcados no preview",
        body: {
          type: "object",
          required: ["entrar", "sair", "reativar"],
          additionalProperties: false,
          properties: {
            entrar: { type: "array", maxItems: 2000, items: { type: "string", maxLength: 254 } },
            sair: { type: "array", maxItems: 2000, items: { type: "string", format: "uuid" } },
            reativar: { type: "array", maxItems: 2000, items: { type: "string", format: "uuid" } },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        return { data: await aplicarSincronizacao(request.body) };
      } catch (error) {
        if (error instanceof MssqlIndisponivelError) {
          return reply.status(503).send({ message: error.message });
        }
        throw error;
      }
    },
  );
}
