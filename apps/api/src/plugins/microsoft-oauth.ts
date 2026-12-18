import oauthPlugin, { type OAuth2Namespace } from '@fastify/oauth2';
import type { FastifyInstance } from 'fastify';

import { paraAuthUser } from '../lib/authUser.js';
import { podeSubstituirAvatar, salvarFotoImportada } from '../lib/avatar.js';
import { comSavepoint, rodaComoUsuario } from '../lib/database.js';
import { registrarErro } from '../lib/logs.js';
import { findOrCreateUser } from '../lib/usuarios.js';
import { signAuthToken, verifyAuthToken } from '../lib/jwt.js';
import { getMicrosoftUserInfo, getMicrosoftUserPhoto } from '../lib/microsoft.js';
import { getApiConfig } from './env.js';

/**
 * Identidade "de sistema" pro callback do SSO Microsoft — mesma razão de
 * `USUARIO_SISTEMA_LOGIN` em auth.routes.ts: cria/atualiza a PRÓPRIA linha
 * de quem está logando, antes de existir um JWT. Ver RLS em
 * db/migrations/006_users.sql.
 */
const USUARIO_SISTEMA_LOGIN = { id: 'sistema:login-microsoft', papelCodigo: 'ADMIN' };

/**
 * Entrega do login ao front sem passar o token pela URL (onde ficaria no
 * histórico do navegador e nos logs): o callback grava este cookie, que o
 * JavaScript não lê e só vale por 1 minuto, e a tela de login o troca pelo
 * token em POST /auth/microsoft/sessao, que já o apaga.
 */
const COOKIE_SESSAO = 'sso_sessao';
const VALIDADE_COOKIE_S = 60;

declare module 'fastify' {
  interface FastifyInstance {
    microsoftOAuth2: OAuth2Namespace;
  }
}

/** Traduz erros (em especial do PostgreSQL) numa mensagem clara do motivo. */
function descreverErro(error: unknown): string {
  const e = error as {
    code?: string;
    message?: string;
    detail?: string;
    column_name?: string;
    constraint_name?: string;
  };

  switch (e?.code) {
    case '23502': // not_null_violation
      return `O campo "${e.column_name ?? '?'}" é obrigatório no banco e não foi preenchido. Torne-o opcional ou peça ao RH para completar o cadastro.`;
    case '23514': // check_violation
      return String(e.constraint_name ?? '').includes('email')
        ? 'E-mail não autorizado: o login precisa ser de uma conta @adventistas.org.'
        : `Restrição do banco violada: ${e.constraint_name ?? 'desconhecida'}.`;
    case '23505': // unique_violation
      return `Registro já existente: ${e.detail ?? 'violação de unicidade'}.`;
    default:
      return e?.message ?? 'Erro desconhecido ao processar o login.';
  }
}

export async function microsoftOAuthPlugin(app: FastifyInstance) {
  const config = getApiConfig();
  const opcoesCookie = {
    path: '/',
    httpOnly: true,
    sameSite: 'strict',
    // Em HTTP puro o navegador descartaria um cookie "secure".
    secure: config.frontendUrl.startsWith('https://'),
  } as const;

  await app.register(oauthPlugin, {
    name: 'microsoftOAuth2',
    credentials: {
      client: {
        id: config.microsoft.clientId,
        secret: config.microsoft.clientSecret,
      },
      auth: {
        authorizeHost: 'https://login.microsoftonline.com',
        authorizePath: `/${config.microsoft.tenantId}/oauth2/v2.0/authorize`,
        tokenHost: 'https://login.microsoftonline.com',
        tokenPath: `/${config.microsoft.tenantId}/oauth2/v2.0/token`,
      },
    },
    scope: ['openid', 'profile', 'email', 'User.Read'],
    // Sem startRedirectPath: usamos a rota própria abaixo para injetar login_hint.
    callbackUri: config.microsoft.redirectUri,
  });

  // Início do fluxo OAuth2. Recebe o email digitado na tela de login e o repassa
  // como login_hint, fazendo a Microsoft já abrir com o email preenchido.
  app.get<{ Querystring: { login_hint?: string } }>(
    '/auth/microsoft',
    {
      schema: {
        tags: ['Autenticação'],
        summary: 'Inicia o login via SSO Microsoft (redireciona para a Microsoft)',
      },
    },
    async (request, reply) => {
      const uri = await app.microsoftOAuth2.generateAuthorizationUri(request, reply);
      const loginHint = request.query.login_hint?.trim();

      if (!loginHint) {
        return reply.redirect(uri);
      }

      const authUrl = new URL(uri);
      authUrl.searchParams.set('login_hint', loginHint);
      return reply.redirect(authUrl.toString());
    },
  );

  app.get(
    '/auth/microsoft/callback',
    {
      schema: {
        tags: ['Autenticação'],
        summary: 'Callback do SSO Microsoft — troca o code por uma sessão e redireciona ao front',
      },
    },
    async (request, reply) => {
      // Preenchido assim que o Graph devolve o e-mail — usado no log de
      // falha abaixo (quem estava tentando entrar), quando o erro acontece
      // DEPOIS disso (ex.: findOrCreateUser).
      let email: string | null = null;

      try {
        const tokenResponse =
          await app.microsoftOAuth2.getAccessTokenFromAuthorizationCodeFlow(request, reply);
        const accessToken = tokenResponse.token.access_token as string;

        const [msUser, foto] = await Promise.all([
          getMicrosoftUserInfo(accessToken),
          getMicrosoftUserPhoto(accessToken),
        ]);

        // Minúsculo como nos outros logins: a Microsoft pode devolver com
        // maiúsculas, e aí não acharia a pessoa e criaria um cadastro duplicado.
        const emailMsUser = (msUser.mail ?? msUser.userPrincipalName).trim().toLowerCase();
        email = emailMsUser;

        const token = await rodaComoUsuario(USUARIO_SISTEMA_LOGIN, async () => {
          let dbUser = await findOrCreateUser({
            email: emailMsUser,
            nome: msUser.displayName,
          });

          // Foto da Microsoft: só preenche se o usuário ainda não tem nenhuma
          // (não sobrescreve upload manual) ou se tem só a versão antiga
          // importada em base64 (data URI) — essa é migrada pro storage.
          // Best-effort: qualquer falha (MinIO, SQL) é isolada num savepoint e
          // nunca derruba o login.
          if (foto && dbUser.ativo && podeSubstituirAvatar(dbUser.avatarUrl)) {
            const userId = dbUser.id;
            const atualizado = await comSavepoint(
              () => salvarFotoImportada(userId, foto),
              (error) => request.log.warn({ error }, 'Falha ao salvar a foto da Microsoft'),
            );
            if (atualizado) dbUser = atualizado;
          }

          return signAuthToken(await paraAuthUser(dbUser));
        });

        return reply
          .setCookie(COOKIE_SESSAO, token, { ...opcoesCookie, maxAge: VALIDADE_COOKIE_S })
          .redirect(`${config.frontendUrl}/login?sso=ok`);
      } catch (error) {
        const motivo = descreverErro(error);
        request.log.error({ error }, `Falha no login Microsoft: ${motivo}`);
        registrarErro({
          origem: 'backend',
          modulo: 'auth',
          rota: 'GET /auth/microsoft/callback',
          codigo: 'LOGIN_MICROSOFT_FALHOU',
          statusHttp: null,
          mensagem: motivo,
          stack: error instanceof Error ? (error.stack ?? null) : null,
          usuarioId: null,
          usuarioNome: null,
          usuarioEmail: email,
        }).catch((falhaAoLogar) => {
          console.error('[logs] falha ao gravar log de falha de login Microsoft:', falhaAoLogar);
        });
        return reply.redirect(
          `${config.frontendUrl}/login?error=${encodeURIComponent(motivo)}`,
        );
      }
    },
  );

  // Segunda metade do login: a tela de login chega aqui logo após o callback.
  app.post<{ Reply: { token: string } | { message: string } }>(
    '/auth/microsoft/sessao',
    {
      schema: {
        tags: ['Autenticação'],
        summary: 'Conclui o SSO Microsoft — troca o cookie do callback pelo token (uso único)',
        security: [],
      },
    },
    async (request, reply) => {
      const token = request.cookies[COOKIE_SESSAO];
      reply.clearCookie(COOKIE_SESSAO, opcoesCookie).header('Cache-Control', 'no-store');

      try {
        if (!token) throw new Error('Cookie ausente');
        verifyAuthToken(token);
      } catch {
        return reply
          .code(401)
          .send({ message: 'O login com a Microsoft expirou. Entre novamente.' });
      }
      return reply.send({ token });
    },
  );
}
