import { randomUUID } from 'node:crypto';

import { uploadObject } from './storage.js';
import { updateUserAvatar, type AppUser } from './usuarios.js';

/** Foto importada de um provedor externo (Microsoft Graph, AD/LDAP). */
export interface FotoImportada {
  buffer: Buffer;
  contentType: string;
}

/**
 * Só preenche a foto importada se o usuário ainda não tem nenhuma (não
 * sobrescreve upload manual) ou se tem apenas a versão antiga em base64
 * (data URI), que é migrada para o storage.
 */
export function podeSubstituirAvatar(valor: string | null | undefined): boolean {
  return !valor || valor.startsWith('data:');
}

/**
 * Valor de `avatar` que vai dentro do JWT. O token vai em todo cabeçalho de
 * requisição e, no SSO, num cookie (limite de ~4 KB), então NUNCA pode carregar
 * a imagem em si (data URI): só um caminho curto. Foto no storage → rota de
 * stream da API.
 */
export function avatarParaToken(userId: string, valor: string | null | undefined): string | undefined {
  if (!valor || valor.startsWith('data:')) return undefined;
  if (valor.startsWith('http')) return valor;
  return `/usuarios/${userId}/avatar`;
}

/** Converte um data URI base64 (ex.: thumbnailPhoto do AD) em buffer. */
export function fotoDeDataUri(dataUri: string | null | undefined): FotoImportada | null {
  const match = /^data:([^;,]+);base64,(.+)$/.exec(dataUri ?? '');
  if (!match) return null;

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0) return null;

  return { buffer, contentType: match[1] };
}

function extensaoDe(contentType: string): string {
  if (contentType.includes('png')) return '.png';
  if (contentType.includes('webp')) return '.webp';
  return '.jpg';
}

/**
 * Sobe a foto no MinIO (`avatars/{userId}/{uuid}.ext`) e grava só a chave em
 * `users.avatar_url`. Retorna o usuário atualizado (ou null se o id não existir).
 * Chamar dentro de `comSavepoint` no login: falha aqui não pode derrubar o login.
 */
export async function salvarFotoImportada(
  userId: string,
  foto: FotoImportada,
): Promise<AppUser | null> {
  const key = `avatars/${userId}/${randomUUID()}${extensaoDe(foto.contentType)}`;
  await uploadObject(key, foto.buffer, foto.contentType);
  return updateUserAvatar(userId, key);
}