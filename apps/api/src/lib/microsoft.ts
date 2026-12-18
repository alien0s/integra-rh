import { getApiConfig } from '../plugins/env.js';

/** Limite de cada chamada ao Graph: ele nunca deve prender o login. */
const GRAPH_TIMEOUT_MS = 5000;

export interface MicrosoftUser {
  id: string;
  displayName: string;
  mail: string | null;
  userPrincipalName: string;
  jobTitle?: string | null;
  department?: string | null;
}

export async function getMicrosoftUserInfo(accessToken: string): Promise<MicrosoftUser> {
  const url =
    'https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName,jobTitle,department';

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Microsoft Graph error: ${response.status} ${response.statusText}`);
  }

  return response.json() as Promise<MicrosoftUser>;
}

export async function getMicrosoftUserAvatar(accessToken: string): Promise<string | null> {
  try {
    const response = await fetch('https://graph.microsoft.com/v1.0/me/photo/$value', {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
    });

    if (!response.ok) return null;

    const buffer = await response.arrayBuffer();
    const base64 = Buffer.from(buffer).toString('base64');
    return `data:image/jpeg;base64,${base64}`;
  } catch {
    return null;
  }
}

export interface MicrosoftPhoto {
  buffer: Buffer;
  contentType: string;
}

/**
 * Baixa a foto do usuário logado no Microsoft Graph como binário (240x240).
 * Retorna null se o usuário não tiver foto (404) ou se o Graph falhar —
 * a foto nunca deve impedir o login.
 *
 * Diferente de getMicrosoftUserAvatar (data URI base64), aqui devolvemos o
 * buffer para ser salvo no storage (MinIO); no banco/JWT vai só a chave.
 */
export async function getMicrosoftUserPhoto(accessToken: string): Promise<MicrosoftPhoto | null> {
  try {
    const response = await fetch('https://graph.microsoft.com/v1.0/me/photos/240x240/$value', {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
    });

    if (response.status === 404) return null; // usuário sem foto

    if (!response.ok) {
      console.warn(`[microsoft] Graph não devolveu a foto: ${response.status} ${response.statusText}`);
      return null;
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length === 0) return null;

    return {
      buffer,
      contentType: response.headers.get('content-type') ?? 'image/jpeg',
    };
  } catch (error) {
    console.warn('[microsoft] Falha ao buscar a foto no Graph:', error);
    return null;
  }
}

/* ──────────────────────────────────────────────────────────────────────────
 * Foto por e-mail, SEM o usuário logado no Microsoft (login por LDAP).
 *
 * No login LDAP não existe access token do usuário, então usamos o token do
 * PRÓPRIO APP (client credentials) com a permissão de APLICATIVO
 * `ProfilePhoto.Read.All` (ou `User.Read.All`) — requer consentimento de
 * administrador no Azure (App registrations > API permissions).
 * ────────────────────────────────────────────────────────────────────────── */

let tokenApp: { valor: string; expiraEm: number } | null = null;

/**
 * Enquanto a TI não libera o acesso, o .env fica com os valores de exemplo do
 * .env.example — sem esta checagem, cada login de quem não tem foto faria uma
 * chamada à Microsoft que sempre falha.
 */
function appMicrosoftConfigurado(clientId: string, clientSecret: string, tenantId: string): boolean {
  const guid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const clientIdValido = guid.test(clientId) && !clientId.startsWith('00000000-');
  // O locatário pode vir como ID ou como domínio (ex.: empresa.onmicrosoft.com).
  const tenantValido = guid.test(tenantId) || tenantId.includes('.');
  return clientIdValido && tenantValido && Boolean(clientSecret);
}

/** Token do app (client credentials), com cache em memória até perto de expirar. */
async function getMicrosoftAppToken(): Promise<string | null> {
  if (tokenApp && tokenApp.expiraEm > Date.now() + 60_000) return tokenApp.valor;

  const { clientId, clientSecret, tenantId } = getApiConfig().microsoft;
  if (!appMicrosoftConfigurado(clientId, clientSecret, tenantId)) return null;

  const response = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials',
    }),
    signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
  });

  if (!response.ok) {
    console.warn(`[microsoft] Falha ao obter token do app: ${response.status} ${await response.text()}`);
    return null;
  }

  const json = (await response.json()) as { access_token: string; expires_in: number };
  tokenApp = { valor: json.access_token, expiraEm: Date.now() + json.expires_in * 1000 };
  return tokenApp.valor;
}

/**
 * Baixa a foto (240x240) de um usuário pelo e-mail/UPN usando o token do app.
 * Retorna null se o usuário não tem foto, se faltar permissão ou se o Graph
 * falhar — a foto nunca deve impedir o login.
 */
export async function getMicrosoftPhotoByEmail(email: string): Promise<MicrosoftPhoto | null> {
  try {
    const token = await getMicrosoftAppToken();
    if (!token) return null;

    const response = await fetch(
      `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(email)}/photos/240x240/$value`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS) },
    );

    if (response.status === 404) return null; // sem foto
    if (!response.ok) {
      // 403 aqui = falta consentimento de admin pra ProfilePhoto.Read.All.
      console.warn(`[microsoft] Graph não devolveu a foto de ${email}: ${response.status}`);
      return null;
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length === 0) return null;

    return { buffer, contentType: response.headers.get('content-type') ?? 'image/jpeg' };
  } catch (error) {
    console.warn(`[microsoft] Falha ao buscar a foto de ${email} no Graph:`, error);
    return null;
  }
}