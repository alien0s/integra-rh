/**
 * Resumo da velocidade medida nos navegadores dos usuários, lido do log do PM2
 * (linhas "Velocidade" — ver POST /logs/velocidade). Só leitura.
 *
 *   pnpm --filter @erp/api velocidade [dias=7] [arquivo de log]
 *
 * O valor mostrado é o p75, o mesmo critério do Google: 3 em cada 4 medidas
 * foram iguais ou melhores. "!" = fora da meta.
 */
import { createReadStream } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

const METAS = { LCP: 2500, INP: 200, CLS: 0.1, TTFB: 800 } as const;
type Metrica = keyof typeof METAS;

interface Linha {
  time: number;
  velocidade: {
    aparelho: string;
    medidas: { id: string; metrica: Metrica; valor: number; pagina: string }[];
  };
}

const dias = Number(process.argv[2]) || 7;
const arquivo = process.argv[3] ?? join(homedir(), ".pm2/logs/integra-api-out-0.log");
const desde = Date.now() - dias * 24 * 60 * 60 * 1000;

// Por id: se o navegador mandou um valor mais novo da mesma medida, vale o último.
const medidas = new Map<string, { grupo: string; metrica: Metrica; valor: number }>();

for await (const texto of createInterface({ input: createReadStream(arquivo) })) {
  if (!texto.includes('"msg":"Velocidade"')) continue;
  let linha: Linha;
  try {
    linha = JSON.parse(texto) as Linha;
  } catch {
    continue; // linha cortada (ex.: API reiniciada no meio da escrita)
  }
  if (linha.time < desde) continue;
  for (const m of linha.velocidade.medidas) {
    medidas.set(m.id, {
      grupo: `${m.pagina} | ${linha.velocidade.aparelho}`,
      metrica: m.metrica,
      valor: m.valor,
    });
  }
}

const grupos = new Map<string, Record<Metrica, number[]>>();
for (const { grupo, metrica, valor } of medidas.values()) {
  const valores = grupos.get(grupo) ?? { LCP: [], INP: [], CLS: [], TTFB: [] };
  valores[metrica].push(valor);
  grupos.set(grupo, valores);
}

function p75(metrica: Metrica, valores: number[]) {
  if (valores.length === 0) return "-";
  const ordenados = [...valores].sort((a, b) => a - b);
  const valor = ordenados[Math.ceil(ordenados.length * 0.75) - 1]!;
  const texto = metrica === "CLS" ? valor.toFixed(3) : `${Math.round(valor)} ms`;
  return valor > METAS[metrica] ? `${texto} !` : texto;
}

if (grupos.size === 0) {
  console.log(`Nenhuma medida nos últimos ${dias} dias em ${arquivo}`);
} else {
  console.log(`Últimos ${dias} dias, p75. "!" = fora da meta (LCP 2500 ms, INP 200 ms, CLS 0.1, TTFB 800 ms)`);
  console.table(
    [...grupos]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([grupo, v]) => ({
        "página | aparelho": grupo,
        medidas: Math.max(...Object.values(v).map((lista) => lista.length)),
        LCP: p75("LCP", v.LCP),
        INP: p75("INP", v.INP),
        CLS: p75("CLS", v.CLS),
        TTFB: p75("TTFB", v.TTFB),
      })),
  );
}
