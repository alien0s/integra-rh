import type { FastifyRequest } from "fastify";

/**
 * Parâmetros de URL que valem como credencial: quem lê o log poderia usá-los.
 * `token` = JWT do login (stream antigo e /reference); `code`/`state` = retorno
 * do SSO Microsoft.
 */
const PARAMETROS_SECRETOS = new Set(["token", "code", "state"]);

function nomeDoParametro(par: string): string {
  const nome = par.split("=", 1)[0]!;
  try {
    return decodeURIComponent(nome).toLowerCase();
  } catch {
    return nome.toLowerCase();
  }
}

/** Troca o valor dos parâmetros secretos por "[oculto]", mantendo o resto da URL. */
export function ocultarSegredosDaUrl(url: string): string {
  const inicio = url.indexOf("?");
  if (inicio === -1) return url;
  const query = url
    .slice(inicio + 1)
    .split("&")
    .map((par) =>
      PARAMETROS_SECRETOS.has(nomeDoParametro(par)) ? `${par.split("=", 1)[0]}=[oculto]` : par,
    )
    .join("&");
  return `${url.slice(0, inicio)}?${query}`;
}

/** Como a requisição aparece no log: os campos padrão do Fastify, sem segredos. */
export function serializarRequisicao(request: FastifyRequest) {
  return {
    method: request.method,
    url: ocultarSegredosDaUrl(request.url),
    host: request.host,
    remoteAddress: request.ip,
    remotePort: request.socket?.remotePort,
  };
}
