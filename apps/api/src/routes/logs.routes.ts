import type { FastifyInstance } from "fastify";

import {
  listLogsErros,
  registrarErroCliente,
  type ErroClienteInput,
  type LogErro,
} from "../lib/logs.js";
import { exigirPapeis } from "../plugins/auth.js";
import type { ApiListResponse } from "../types/api.js";

const LIMITE_MAXIMO = 200;

/** Web Vitals de um carregamento de página (ver apps/web/src/lib/velocidade.ts). */
interface VelocidadeInput {
  aparelho: "celular" | "computador";
  medidas: {
    id: string;
    metrica: "LCP" | "INP" | "CLS" | "TTFB";
    valor: number;
    pagina: string;
  }[];
}

/**
 * Log de erros — leitura (ADMIN, ferramenta de diagnóstico interna) e
 * reporte de erros de front-end (qualquer usuário autenticado — ver
 * lib/logs.ts e o app.setErrorHandler em app.ts, que grava o lado backend).
 */
export async function logsRoutes(app: FastifyInstance) {
  app.get<{ Querystring: { limit?: string }; Reply: ApiListResponse<LogErro> }>(
    "/logs",
    {
      onRequest: [app.authenticate, exigirPapeis()],
      schema: {
        tags: ["Logs"],
        summary: "Lista os últimos logs de erros inesperados do backend (ADMIN)",
      },
    },
    async (request) => {
      const limite = Math.min(Number(request.query.limit) || 100, LIMITE_MAXIMO);
      const data = await listLogsErros(limite);
      return { data, total: data.length };
    },
  );

  app.post<{ Body: ErroClienteInput; Reply: { message: string } }>(
    "/logs/cliente",
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ["Logs"],
        summary: "Reporta um erro que aconteceu só no navegador (nunca virou requisição)",
        body: {
          type: "object",
          required: ["modulo", "rota", "mensagem"],
          properties: {
            modulo: { type: "string", minLength: 1 },
            rota: { type: "string", minLength: 1 },
            codigo: { type: "string" },
            mensagem: { type: "string", minLength: 1 },
            stack: { type: ["string", "null"] },
          },
          additionalProperties: false,
        },
      },
    },
    async (request) => {
      await registrarErroCliente(request.body, request.user);
      return { message: "Registrado" };
    },
  );

  // Sem login de propósito: a tela de login também é medida, e o envio na
  // saída da página (sendBeacon) não leva o header. Por isso o formato é
  // fechado e pequeno, e nada vai pro banco — nem quando vem inválido (o
  // errorHandler próprio evita o global, que gravaria em logs_erros).
  app.post<{ Body: VelocidadeInput }>(
    "/logs/velocidade",
    {
      errorHandler: (_erro, _request, reply) => {
        reply.code(400).send({ message: "Formato inválido" });
      },
      bodyLimit: 8 * 1024,
      schema: {
        tags: ["Logs"],
        summary: "Registra no log a velocidade medida no navegador (Web Vitals, anônimo)",
        security: [],
        body: {
          type: "object",
          required: ["aparelho", "medidas"],
          properties: {
            aparelho: { type: "string", enum: ["celular", "computador"] },
            medidas: {
              type: "array",
              minItems: 1,
              maxItems: 20,
              items: {
                type: "object",
                required: ["id", "metrica", "valor", "pagina"],
                properties: {
                  id: { type: "string", pattern: "^[\\w-]{1,60}$" },
                  metrica: { type: "string", enum: ["LCP", "INP", "CLS", "TTFB"] },
                  valor: { type: "number", minimum: 0, maximum: 600000 },
                  pagina: { type: "string", pattern: "^/[a-z/:-]{0,60}$" },
                },
                additionalProperties: false,
              },
            },
          },
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      request.log.info({ velocidade: request.body }, "Velocidade");
      return reply.code(204).send();
    },
  );
}
