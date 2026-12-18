import type { FastifyInstance } from "fastify";

import { paraAuthUser, paraAuthUserDeDetalhado } from "../lib/authUser.js";
import {
  fotoDeDataUri,
  podeSubstituirAvatar,
  salvarFotoImportada,
} from "../lib/avatar.js";
import { comSavepoint, rodaComoUsuario } from "../lib/database.js";
import { signAuthToken } from "../lib/jwt.js";
import { authenticateWithLdap, LdapUnavailableError } from "../lib/ldap.js";
import { getMicrosoftPhotoByEmail } from "../lib/microsoft.js";
import { registrarErro } from "../lib/logs.js";
import {
  atualizarPerfilProprio,
  findOrCreateUsuarioLocal,
  getUsuarioPorId,
  UsuarioInativoError,
  type UsuarioDetalhado,
} from "../lib/usuarios.js";
import {
  PAPEIS_QUE_PODEM_PERSONIFICAR,
  type AuthTokenResponse,
  type AuthUser,
  type LoginRequestBody,
  type UpdateMeuPerfilBody,
} from "../types/auth.js";
import type { ApiResponse } from "../types/api.js";

/** Domínio corporativo permitido. */
const DOMINIO_CORP = "@adventistas.org";

function emailValido(email: string) {
  return email.trim().toLowerCase().endsWith(DOMINIO_CORP);
}

function podePersonificar(papelCodigo: string | undefined): boolean {
  return Boolean(
    papelCodigo &&
      (PAPEIS_QUE_PODEM_PERSONIFICAR as readonly string[]).includes(papelCodigo),
  );
}

/**
 * Identidade "de sistema" pro login/1º acesso (`/auth/login`) — ele
 * cria/atualiza a PRÓPRIA linha de quem está logando, mas isso acontece ANTES de existir um JWT (é o processo que
 * decide quem a pessoa é), então não tem como usar o id dela em
 * `rodaComoUsuario`. `papel: ADMIN` satisfaz as policies de RLS de `users`
 * (ver 006_users.sql) — mesma convenção do cron job de comunicação e do
 * script test-vr.ts.
 */
const USUARIO_SISTEMA_LOGIN = { id: "sistema:login", papelCodigo: "ADMIN" };

/**
 * Registra uma tentativa de login que falhou (credenciais inválidas, LDAP
 * fora do ar etc.) — motivado por um caso real: um usuário conseguia entrar
 * em produção mas não em desenvolvimento, e não havia NADA em logs_erros pra
 * investigar (login falho sempre foi um 401/503 direto, nunca lançado, então
 * nunca chegava no app.setErrorHandler global). Não tem usuário autenticado
 * ainda nesse ponto — só o e-mail tentado, que é o dado que importa pra
 * filtrar "o que aconteceu com ESSA pessoa". Nunca lança (mesma garantia de
 * registrarErroDaRequisicao).
 */
function registrarFalhaLogin(
  rota: string,
  codigo: string,
  mensagem: string,
  email: string,
): void {
  registrarErro({
    origem: "backend",
    modulo: "auth",
    rota,
    codigo,
    statusHttp: null,
    mensagem,
    stack: null,
    usuarioId: null,
    usuarioNome: null,
    usuarioEmail: email,
  }).catch((falhaAoLogar) => {
    console.error("[logs] falha ao gravar log de falha de login:", falhaAoLogar);
  });
}

export async function authRoutes(app: FastifyInstance) {
  /**
   * Login por e-mail + senha validado no LDAP (Microsoft AD). Na primeira vez,
   * cria o usuário local (enriquecendo com o banco legado). A senha NÃO é
   * guardada aqui — a credencial vive no AD.
   */
  app.post<{
    Body: LoginRequestBody;
    Reply: AuthTokenResponse | { message: string };
  }>(
    "/auth/login",
    {
      schema: {
        tags: ["Autenticação"],
        summary: "Login com e-mail e senha do AD (LDAP)",
        body: {
          type: "object",
          required: ["email", "password"],
          properties: {
            email: { type: "string", format: "email" },
            password: { type: "string", minLength: 1 },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const email = request.body.email.trim().toLowerCase();
      const { password } = request.body;

      if (!emailValido(email)) {
        return reply
          .code(400)
          .send({ message: `Use seu e-mail corporativo (${DOMINIO_CORP}).` });
      }

      let resultadoLdap;
      try {
        resultadoLdap = await authenticateWithLdap(email, password);
        if (!resultadoLdap.ok) {
          registrarFalhaLogin(
            "POST /auth/login",
            resultadoLdap.motivo === "NAO_ENCONTRADO"
              ? "LOGIN_LDAP_NAO_ENCONTRADO"
              : "LOGIN_LDAP_SENHA_INVALIDA",
            resultadoLdap.motivo === "NAO_ENCONTRADO"
              ? "Conta não encontrada no AD (filtro/base de busca)."
              : "Bind no AD falhou — senha incorreta.",
            email,
          );
          return reply.code(401).send({ message: "Credenciais inválidas" });
        }
      } catch (error) {
        if (error instanceof LdapUnavailableError) {
          request.log.error({ error }, "LDAP indisponível");
          registrarFalhaLogin("POST /auth/login", "LOGIN_LDAP_INDISPONIVEL", error.message, email);
          return reply
            .code(503)
            .send({ message: "Serviço de autenticação (LDAP) indisponível." });
        }
        throw error;
      }

      return rodaComoUsuario(USUARIO_SISTEMA_LOGIN, async () => {
        let user = await findOrCreateUsuarioLocal(email);

        // Só preenche a foto se o usuário ainda não tiver nenhuma (não
        // sobrescreve upload manual) ou tiver só a versão antiga em base64
        // (migrada pro storage). Ordem: 1º a foto do perfil Microsoft 365
        // (Graph, pelo e-mail — é a que a pessoa vê no Teams/Outlook), 2º o
        // thumbnailPhoto do AD. A imagem vai pro MinIO e só a chave fica no
        // banco. Best-effort: falha isolada num savepoint, o login segue.
        if (user.ativo && podeSubstituirAvatar(user.avatarUrl)) {
          const userId = user.id;
          const atualizado = await comSavepoint(
            async () => {
              const foto =
                (await getMicrosoftPhotoByEmail(email)) ??
                fotoDeDataUri(resultadoLdap.avatarDataUri);
              return foto ? salvarFotoImportada(userId, foto) : null;
            },
            (error) => request.log.warn({ error }, "Falha ao salvar a foto do usuário"),
          );
          if (atualizado) user = atualizado;
        }

        const authUser = await paraAuthUser(user);
        return { token: signAuthToken(authUser), user: authUser };
      });
    },
  );

  app.get<{
    Reply: ApiResponse<AuthUser> | { message: string };
  }>(
    "/auth/me",
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ["Autenticação"],
        summary: "Dados do usuário autenticado (a partir do token)",
      },
    },
    async (request) => {
      // GET /auth/me não toca o banco (só devolve o que já está no JWT) —
      // sem rodaComoUsuario de propósito, nada a proteger aqui.
      return {
        data: request.user,
      };
    },
  );

  /**
   * Atualização do próprio perfil (self-service): telefone e estado civil.
   * Não altera setor/função/papéis (isso é da tela de Usuários / RH). CPF não
   * é editável — só vem do sistema legado (ver sincronizarDadosLegado).
   */
  app.patch<{
    Body: UpdateMeuPerfilBody;
    Reply: ApiResponse<UsuarioDetalhado> | { message: string };
  }>(
    "/auth/me",
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ["Autenticação"],
        summary: "Atualiza o próprio perfil (telefone, estado civil)",
        body: {
          type: "object",
          properties: {
            telefone: { type: ["string", "null"] },
            estadoCivilCodigo: {
              type: ["string", "null"],
              enum: ["SOLTEIRO", "CASADO", "SEPARADO", "DIVORCIADO", "VIUVO", null],
            },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      return rodaComoUsuario(request.user, async () => {
        const atualizado = await atualizarPerfilProprio(
          request.user.id,
          request.body,
        );

        if (!atualizado) {
          return reply.code(404).send({ message: "Usuário não encontrado" });
        }

        return { data: atualizado };
      });
    },
  );

  /**
   * Personificação: RH/Admin passam a acessar o sistema como outro usuário.
   * Troca o token (não é só cosmético) — a partir daqui TODAS as chamadas
   * (férias, uploads, etc.) resolvem naturalmente para o usuário personificado,
   * porque `request.user` passa a ser ele. `personificadoPor` fica gravado no
   * token pra UI mostrar o aviso e pra rota de encerrar saber pra quem voltar.
   */
  app.post<{
    Params: { usuarioId: string };
    Reply: AuthTokenResponse | { message: string };
  }>(
    "/auth/personificar/:usuarioId",
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ["Autenticação"],
        summary: "RH/Admin passam a acessar o sistema como outro usuário",
      },
    },
    async (request, reply) => {
      const ator = request.user;

      // Checa personificação em cadeia ANTES do papel: uma vez personificando,
      // request.user.papelCodigo passa a ser o papel do ALVO (não do ator
      // original), então essa checagem não pode depender dele.
      if (ator.personificadoPor) {
        return reply.code(409).send({
          message: "Encerre a personificação atual antes de iniciar outra.",
        });
      }

      if (!podePersonificar(ator.papelCodigo)) {
        return reply
          .code(403)
          .send({ message: "Sem permissão para personificar outro usuário." });
      }

      const { usuarioId } = request.params;

      if (usuarioId === ator.id) {
        return reply
          .code(400)
          .send({ message: "Você não pode personificar a si mesmo." });
      }

      return rodaComoUsuario(ator, async () => {
        const alvo = await getUsuarioPorId(usuarioId);
        if (!alvo) {
          return reply.code(404).send({ message: "Usuário não encontrado" });
        }

        const authUser: AuthUser = {
          ...(await paraAuthUserDeDetalhado(alvo)),
          personificadoPor: { id: ator.id, email: ator.email, nome: ator.nome },
        };

        return { token: signAuthToken(authUser), user: authUser };
      });
    },
  );

  /** Encerra a personificação ativa e volta a autenticar como o usuário real. */
  app.post<{
    Reply: AuthTokenResponse | { message: string };
  }>(
    "/auth/encerrar-personificacao",
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ["Autenticação"],
        summary: "Encerra a personificação e volta ao usuário real",
      },
    },
    async (request, reply) => {
      const sessao = request.user;

      if (!sessao.personificadoPor) {
        return reply.code(400).send({ message: "Não há personificação ativa." });
      }

      return rodaComoUsuario(sessao, async () => {
        const original = await getUsuarioPorId(sessao.personificadoPor!.id);
        if (!original) {
          return reply
            .code(404)
            .send({ message: "Usuário original não encontrado" });
        }

        // Devolve uma sessão nova: vale a mesma regra dos logins.
        if (original.status === "Inativo") throw new UsuarioInativoError(original.email);

        const authUser = await paraAuthUserDeDetalhado(original);
        return { token: signAuthToken(authUser), user: authUser };
      });
    },
  );
}
