import postgres from 'postgres';

import { aposCommit, comSavepoint, getDatabase, rodaComoUsuario } from './database.js';
import { sincronizarFeriasAgendadaLegado, sincronizarFeriasLegado } from './ferias.js';
import { registrarErro } from './logs.js';
import { emitirParaPapeis } from './notificacoes.js';
import { sincronizarQualificacoesLegado } from './qualificacoes-legado.js';
import {
  buscarFuncionarioLegado,
  type FuncionarioLegado,
} from './mssql.js';

/**
 * Callback de falha pro `comSavepoint` dos syncs legados do login — grava em
 * `logs_erros` (além do console.error que o próprio comSavepoint já faz).
 * Ver comentário em database.ts: um sync que falha só em dev (ex.: MSSQL
 * legado inalcançável) não bloqueia o login, mas ficava completamente
 * invisível — isso dificultava investigar "entra em produção mas não em
 * desenvolvimento" pra um usuário específico.
 */
function aoFalharSyncLogin(contexto: string, usuario: { id: string; email: string }) {
  return (error: unknown) => {
    registrarErro({
      origem: 'backend',
      modulo: 'auth',
      rota: 'login:sync-legado',
      codigo: `SYNC_LEGADO_FALHOU:${contexto}`,
      statusHttp: null,
      mensagem: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? (error.stack ?? null) : null,
      usuarioId: usuario.id,
      usuarioNome: null,
      usuarioEmail: usuario.email,
    }).catch((falhaAoLogar) => {
      console.error('[logs] falha ao gravar log de sync de login:', falhaAoLogar);
    });
  };
}

/**
 * Identidade "de sistema" da sincronização pós-login — mesma razão de
 * `USUARIO_SISTEMA_LOGIN` em auth.routes.ts (ver RLS em 006_users.sql).
 */
const USUARIO_SISTEMA_SYNC = { id: 'sistema:login-sync', papelCodigo: 'ADMIN' };

/** Sincronizações com o APS feitas no login, na ordem: a 1ª grava o CPF que as outras usam. */
const SYNCS_LOGIN = {
  dadosLegado: (u: { id: string; email: string }) => sincronizarDadosLegado(u.id, u.email),
  feriasLegado: (u: { id: string }) => sincronizarFeriasLegado(u.id),
  feriasAgendadaLegado: (u: { id: string }) => sincronizarFeriasAgendadaLegado(u.id),
  qualificacoesLegado: (u: { id: string }) => sincronizarQualificacoesLegado(u.id),
};

type SyncLogin = keyof typeof SYNCS_LOGIN;

/** Quem está sincronizando agora — dois logins seguidos não repetem o trabalho. */
const sincronizando = new Set<string>();

/**
 * Agenda a sincronização com o APS para DEPOIS do login (pós-commit, sem
 * ninguém esperando). Só para quem já tem cadastro: o token usa dados lidos
 * antes da sincronização, então esperar por ela só atrasava a entrada — e um
 * APS lento segurava o login inteiro.
 *
 * Cada etapa roda na própria transação, para não segurar a linha de `users`
 * travada durante as consultas ao APS das etapas seguintes. Falha numa etapa
 * não impede as outras (log igual ao de antes).
 */
function agendarSyncLegado(usuario: { id: string; email: string }): void {
  aposCommit(() => void sincronizarAposLogin(usuario));
}

async function sincronizarAposLogin(usuario: { id: string; email: string }): Promise<void> {
  if (sincronizando.has(usuario.id)) return;
  sincronizando.add(usuario.id);
  try {
    for (const etapa of Object.keys(SYNCS_LOGIN) as SyncLogin[]) {
      const aoFalhar = aoFalharSyncLogin(etapa, usuario);
      await rodaComoUsuario(USUARIO_SISTEMA_SYNC, () =>
        comSavepoint<unknown>(() => SYNCS_LOGIN[etapa](usuario), aoFalhar),
      ).catch((error) => {
        // Falha fora do savepoint (ex.: Postgres fora do ar ou erro no commit).
        console.error(`[usuarios] falha na sincronização pós-login (${etapa}):`, error);
        aoFalhar(error);
      });
    }
  } finally {
    sincronizando.delete(usuario.id);
  }
}

/** Usuário da aplicação, já resolvido com nomes de setor/função. */
export interface AppUser {
  papelCodigo: string | null;
  id: string;
  email: string;
  nome: string;
  avatarUrl: string | null;
  setor: string | null;
  funcao: string | null;
  /** FALSE = desligado: não entra por nenhum login (ver paraAuthUser em authUser.ts). */
  ativo: boolean;
}

/** Login recusado porque a pessoa está inativa no sistema (users.is_active = FALSE). */
export class UsuarioInativoError extends Error {
  readonly statusCode = 403;
  readonly code = "USUARIO_INATIVO";
  /** Quem tentou entrar, para o log de erros (ainda não há sessão nesse ponto). */
  readonly usuarioEmail: string;

  constructor(usuarioEmail: string) {
    super("Seu acesso está inativo. Procure o RH.");
    this.name = "UsuarioInativoError";
    this.usuarioEmail = usuarioEmail;
  }
}

/** Dados vindos do Microsoft Graph durante o login SSO. */
export interface MicrosoftProfile {
  email: string;
  nome: string;
  avatarUrl?: string | null;
}

// LEFT JOIN: setor/função podem estar nulos enquanto o RH não preenche.
const SELECT_APP_USER = (sql: ReturnType<typeof postgres>) => sql`
  SELECT u.id,
         u.email,
         u.nome,
         u.avatar_url AS "avatarUrl",
         u.is_active  AS ativo,
         s.nome       AS setor,
         f.nome       AS funcao,
         r.codigo     AS "papelCodigo"
  FROM users u
  LEFT JOIN setor      s ON s.id = u.setor_id
  LEFT JOIN functions  f ON f.id = u.function_id
  LEFT JOIN roles      r ON r.id = u.role_id
`;

/**
 * Resolve o usuário autenticado via Microsoft SSO. O login bem-sucedido na
 * Microsoft já é a credencial de confiança.
 * - Se já existe (match por email): atualiza last_login_at e nome (o nome vem
 *   sempre do perfil atual da Microsoft). O avatar NÃO é tocado aqui: quem
 *   decide gravar a foto da Microsoft é o plugin microsoft-oauth.ts, só quando
 *   o usuário ainda não tem foto (não sobrescreve upload manual).
 * - Se não existe: cria o registro com email, nome e avatar. Os demais campos
 *   (setor, função, data de admissão, etc.) são preenchidos pelo RH depois.
 */
export async function findOrCreateUser(profile: MicrosoftProfile): Promise<AppUser> {
  const sql = getDatabase();

  const existing = await sql<AppUser[]>`
    ${SELECT_APP_USER(sql)}
    WHERE u.email = ${profile.email}
    LIMIT 1
  `;

  if (existing.length > 0) {
    const user = existing[0];

    await sql`
      UPDATE users
      SET last_login_at = NOW(),
          nome          = ${profile.nome}
      WHERE id = ${user.id}
    `;
    agendarSyncLegado({ id: user.id, email: profile.email });

    return { ...user, nome: profile.nome };
  }

  // Primeiro login: cria com email, nome e avatar. RH completa o resto.
  // Papel base COLABORADOR por padrão (RH ajusta depois).
  const [created] = await sql<{ id: string }[]>`
    INSERT INTO users (email, nome, avatar_url, role_id, last_login_at)
    VALUES (
      ${profile.email}, ${profile.nome}, ${profile.avatarUrl ?? null},
      (SELECT id FROM roles WHERE codigo = 'COLABORADOR'), NOW()
    )
    RETURNING id
  `;

  const [user] = await sql<AppUser[]>`
    ${SELECT_APP_USER(sql)}
    WHERE u.id = ${created.id}
  `;

  // CPF normalmente ainda não existe aqui (SSO não enriquece no 1º login) —
  // a função já trata isso (no-op sem CPF), mas fica pronta pro dia que
  // criar com enriquecimento também.
  const usuarioParaLogNovo = { id: user.id, email: profile.email };
  await comSavepoint(
    () => sincronizarFeriasLegado(user.id),
    aoFalharSyncLogin('feriasLegado', usuarioParaLogNovo),
  );
  await comSavepoint(
    () => sincronizarFeriasAgendadaLegado(user.id),
    aoFalharSyncLogin('feriasAgendadaLegado', usuarioParaLogNovo),
  );
  await comSavepoint(
    () => sincronizarQualificacoesLegado(user.id),
    aoFalharSyncLogin('qualificacoesLegado', usuarioParaLogNovo),
  );

  return user;
}

/**
 * Reconhece o papel de acesso inicial a partir da função/cargo do funcionário
 * no legado (`legado.funcao`, vindo de v_employee.job_title_name — ver
 * buscarFuncionarioLegado() em mssql.ts).
 *
 * Reconhecimento atual (2026-08-19): só "Presidente", "Tesoureiro" e "Gerente"
 * têm papel próprio; qualquer outra função (ou função ausente/não localizada
 * no legado) cai no papel base COLABORADOR. RH ajusta manualmente depois,
 * se necessário, pela tela de Usuários.
 */
function mapearFuncaoParaPapel(funcao: string | null | undefined): string {
  const normalizado = funcao?.trim().toUpperCase() ?? "";
  if (normalizado.includes("PRESIDENTE")) return "PRESIDENTE";
  if (normalizado.includes("TESOUREIRO")) return "TESOUREIRO";
  if (normalizado.includes("GERENTE")) return "GESTOR";
  return "COLABORADOR";
}

/**
 * Insere um usuário já enriquecido com os dados do banco legado (quando houver).
 * Papel resolvido a partir da função do legado — ver mapearFuncaoParaPapel().
 * Retorna o id criado. A credencial não fica aqui (login só por LDAP/SSO).
 *
 * `codigo_aps_entidade` (users): código de matrícula do APS + código da
 * entidade combinados (ex.: "1119164122"), já vem pronto em
 * `legado.codigoApsEntidade` (montado em mssql.ts a partir de
 * v_employee.enrollment_code + v_employee.entity_code).
 * `codigo_aps` (users): o mesmo código de matrícula do APS, isolado (ex.:
 * "1119"), vindo de `legado.codigoAps`.
 * Ambos preenchidos só aqui, no 1º acesso — igual aos demais campos vindos
 * do legado (cpf, telefone, data_admissao, etc.), não são atualizados em
 * logins seguintes.
 */
export async function inserirUsuarioComLegado(
  sql: ReturnType<typeof postgres>,
  input: {
    email: string;
    nome: string;
    legado: FuncionarioLegado | null;
    /**
     * false quando o cadastro é criado pela sincronização com o APS (a pessoa
     * ainda não logou) — aí last_login_at fica NULL. Padrão: true (login).
     */
    registrarLogin?: boolean;
  },
): Promise<string> {
  const l = input.legado;
  // Entidade: casa o Cod_Entidade do APS (ex.: "164122") com entities.codigo_aps.
  const entidadeCodigoAps =
    l?.entidade && /^\d{6}$/.test(l.entidade) ? Number(l.entidade) : null;

  const [created] = await sql<{ id: string }[]>`
    INSERT INTO users (
      entity_id, email, nome, cpf, telefone,
      data_admissao, data_nascimento, sexo, estado_civil_id,
      cidade, estado, pis,
      numero_banco, numero_conta, digito_conta,
      role_id, last_login_at, codigo_aps_entidade, codigo_aps
    )
    VALUES (
      (SELECT id FROM entities WHERE codigo_aps = ${entidadeCodigoAps} LIMIT 1),
      ${input.email}, ${input.nome}, ${l?.cpf ?? null}, ${l?.telefone ?? null},
      ${l?.dataAdmissao ?? null}, ${l?.dataNascimento ?? null}, ${l?.sexo ?? null},
      (SELECT id FROM estados_civis WHERE codigo = ${l?.estadoCivilCodigo ?? null}),
      ${l?.cidade ?? null}, ${l?.uf ?? null}, ${l?.pis ?? null},
      ${l?.numeroBanco ?? null}, ${l?.numeroConta ?? null}, ${l?.digitoConta ?? null},
      (SELECT id FROM roles WHERE codigo = ${mapearFuncaoParaPapel(l?.funcao)}),
      ${input.registrarLogin === false ? null : sql`NOW()`},
      ${l?.codigoApsEntidade ?? null}, ${l?.codigoAps ?? null}
    )
    RETURNING id
  `;
  return created.id;
}

/**
 * Sincroniza o cadastro com o funcionário no legado (APS) — chamado em TODO
 * login (ver findOrCreateUser/findOrCreateUsuarioLocal abaixo), não só no
 * 1º acesso. Compara o que já
 * está em `users` com o que o APS tem agora e corrige o que estiver
 * desatualizado (ex.: funcionário corrigiu o nome, mudou de estado civil,
 * cidade, conta bancária, função ou entidade no RH) — sem precisar de
 * reimport manual.
 *
 * Regras:
 * - Só sobrescreve um campo quando o APS tem um valor para ele (nunca apaga
 *   um dado já preenchido por causa de uma resposta vazia/parcial do
 *   legado) e só grava quando pelo menos um campo realmente mudou — evita
 *   tocar `updated_at` à toa em todo login de quem já está em dia.
 * - `telefone` e `estado_civil_id` são EXCEÇÃO: continuam só sendo
 *   preenchidos quando ainda estão vazios, nunca sobrescritos depois disso —
 *   diferente dos demais, esses dois também podem ser ajustados manualmente
 *   dentro do próprio sistema (telefone em PATCH /auth/me pelo colaborador OU
 *   em PATCH /usuarios/:usuarioId pelo ADMIN; estado civil em PATCH /auth/me
 *   pelo colaborador, no modal de autoatendimento — nesses casos o
 *   DP/Coordenador DP é notificado pra replicar a mudança no APS, ver
 *   notificarDpParaAtualizarAps), então o APS não é a única fonte de verdade
 *   pra eles depois do cadastro inicial.
 * - `function_id` e `entity_id` SÃO corrigidos quando divergirem do APS
 *   (reativado — antes ficavam de fora: função nunca era tocada depois do 1º
 *   acesso, e entidade só era preenchida quando ainda vazia). `role_id` e
 *   `setor_id` continuam intocados — papel e setor seguem sendo decisão
 *   manual do RH, sem equivalente direto no legado.
 *   - Função: casa `legado.funcao` (job_title_name, texto livre) com
 *     `functions.nome` por igualdade (sem acento/caixa diferente não casa —
 *     só nome idêntico, ignorando espaços/maiúsculas); sem match no catálogo
 *     local, não mexe (não cria função nova, nem limpa a atual).
 *   - Entidade: casa `legado.entidade` (Cod_Entidade) com `entities.codigo_aps`,
 *     igual já era feito pro preenchimento inicial.
 *
 * Erros (legado indisponível, etc.) propagam pro `comSavepoint` do call site
 * — nunca derrubam o login por causa disso.
 */
export async function sincronizarDadosLegado(
  userId: string,
  email: string,
): Promise<void> {
  const sql = getDatabase();

  const legado = await buscarFuncionarioLegado(email);
  if (!legado) return;

  const [atual] = await sql<
    {
      nome: string;
      cpf: string | null;
      telefone: string | null;
      entityId: string | null;
      functionId: string | null;
      dataAdmissao: string | null;
      dataNascimento: string | null;
      sexo: number | null;
      estadoCivilCodigo: string | null;
      cidade: string | null;
      estado: string | null;
      pis: string | null;
      numeroBanco: string | null;
      numeroConta: string | null;
      digitoConta: string | null;
      codigoAps: string | null;
      codigoApsEntidade: string | null;
    }[]
  >`
    SELECT
      u.nome, u.cpf, u.telefone,
      u.entity_id                              AS "entityId",
      u.function_id                            AS "functionId",
      to_char(u.data_admissao, 'YYYY-MM-DD')   AS "dataAdmissao",
      to_char(u.data_nascimento, 'YYYY-MM-DD') AS "dataNascimento",
      u.sexo,
      ec.codigo                                AS "estadoCivilCodigo",
      u.cidade, u.estado, u.pis,
      u.numero_banco                           AS "numeroBanco",
      u.numero_conta                           AS "numeroConta",
      u.digito_conta                           AS "digitoConta",
      u.codigo_aps                             AS "codigoAps",
      u.codigo_aps_entidade                    AS "codigoApsEntidade"
    FROM users u
    LEFT JOIN estados_civis ec ON ec.id = u.estado_civil_id
    WHERE u.id = ${userId}
    LIMIT 1
  `;
  if (!atual) return;

  // Resolve as FKs a partir do que o APS mandou — só entram na comparação se
  // acharem um registro correspondente no catálogo local (ver docstring).
  const entidadeCodigoAps =
    legado.entidade && /^\d{6}$/.test(legado.entidade) ? Number(legado.entidade) : null;
  const [entidadeResolvida] = entidadeCodigoAps
    ? await sql<{ id: string }[]>`
        SELECT id FROM entities WHERE codigo_aps = ${entidadeCodigoAps} LIMIT 1
      `
    : [];
  const novoEntityId = entidadeResolvida?.id ?? null;

  const [funcaoResolvida] = legado.funcao
    ? await sql<{ id: string }[]>`
        SELECT id FROM functions WHERE lower(trim(nome)) = lower(trim(${legado.funcao})) LIMIT 1
      `
    : [];
  const novoFunctionId = funcaoResolvida?.id ?? null;

  // Campos "de verdade do APS": entram na comparação e podem ser corrigidos.
  const candidatos: [string, unknown, unknown][] = [
    ["nome", legado.nome, atual.nome],
    ["cpf", legado.cpf, atual.cpf],
    ["data de admissão", legado.dataAdmissao, atual.dataAdmissao],
    ["data de nascimento", legado.dataNascimento, atual.dataNascimento],
    ["sexo", legado.sexo, atual.sexo],
    // "estado civil" NÃO entra aqui — é exceção "preenche só se vazio" (ver
    // vaiPreencherEstadoCivil abaixo).
    ["cidade", legado.cidade, atual.cidade],
    ["estado", legado.uf, atual.estado],
    ["pis", legado.pis, atual.pis],
    ["banco", legado.numeroBanco, atual.numeroBanco],
    ["conta", legado.numeroConta, atual.numeroConta],
    ["dígito da conta", legado.digitoConta, atual.digitoConta],
    ["código APS", legado.codigoAps, atual.codigoAps],
    ["código APS+entidade", legado.codigoApsEntidade, atual.codigoApsEntidade],
    ["função", novoFunctionId, atual.functionId],
    ["entidade", novoEntityId, atual.entityId],
  ];
  const alterados = candidatos
    .filter(([, novo, velho]) => novo !== null && novo !== undefined && novo !== velho)
    .map(([campo]) => campo);

  const vaiPreencherTelefone = atual.telefone === null && legado.telefone !== null;
  const vaiPreencherEstadoCivil =
    atual.estadoCivilCodigo === null && legado.estadoCivilCodigo !== null;

  if (alterados.length === 0 && !vaiPreencherTelefone && !vaiPreencherEstadoCivil) {
    return;
  }

  await sql`
    UPDATE users SET
      nome                = COALESCE(${legado.nome ?? null}, nome),
      cpf                 = COALESCE(${legado.cpf ?? null}, cpf),
      data_admissao       = COALESCE(${legado.dataAdmissao ?? null}, data_admissao),
      data_nascimento     = COALESCE(${legado.dataNascimento ?? null}, data_nascimento),
      sexo                = COALESCE(${legado.sexo ?? null}, sexo),
      cidade              = COALESCE(${legado.cidade ?? null}, cidade),
      estado              = COALESCE(${legado.uf ?? null}, estado),
      pis                 = COALESCE(${legado.pis ?? null}, pis),
      numero_banco        = COALESCE(${legado.numeroBanco ?? null}, numero_banco),
      numero_conta        = COALESCE(${legado.numeroConta ?? null}, numero_conta),
      digito_conta        = COALESCE(${legado.digitoConta ?? null}, digito_conta),
      codigo_aps          = COALESCE(${legado.codigoAps ?? null}, codigo_aps),
      codigo_aps_entidade = COALESCE(${legado.codigoApsEntidade ?? null}, codigo_aps_entidade),
      function_id         = COALESCE(${novoFunctionId}, function_id),
      entity_id           = COALESCE(${novoEntityId}, entity_id),
      -- Exceção: só preenche se ainda estiver vazio (edição manual protegida — ver docstring).
      telefone            = COALESCE(telefone, ${legado.telefone ?? null}),
      estado_civil_id     = COALESCE(estado_civil_id, (SELECT id FROM estados_civis WHERE codigo = ${legado.estadoCivilCodigo ?? null}))
    WHERE id = ${userId}
  `;

  if (vaiPreencherTelefone) alterados.push("telefone");
  if (vaiPreencherEstadoCivil) alterados.push("estado civil");
  console.log(`[usuarios] dados de ${userId} sincronizados com o APS: ${alterados.join(", ")}`);
}

/**
 * Atualiza o avatar (chave do objeto no storage) de um usuário.
 * Retorna o usuário atualizado ou null se o id não existir.
 */
export async function updateUserAvatar(
  userId: string,
  avatarUrl: string,
): Promise<AppUser | null> {
  const sql = getDatabase();

  const updated = await sql`
    UPDATE users SET avatar_url = ${avatarUrl} WHERE id = ${userId}
  `;

  if (updated.count === 0) {
    return null;
  }

  const [user] = await sql<AppUser[]>`
    ${SELECT_APP_USER(sql)}
    WHERE u.id = ${userId}
  `;

  return user;
}

/**
 * Remove o avatar de um usuário (avatar_url = NULL).
 * Retorna o usuário atualizado ou null se o id não existir.
 */
export async function removerAvatarUsuario(userId: string): Promise<AppUser | null> {
  const sql = getDatabase();

  const updated = await sql`
    UPDATE users SET avatar_url = NULL WHERE id = ${userId}
  `;

  if (updated.count === 0) {
    return null;
  }

  const [user] = await sql<AppUser[]>`
    ${SELECT_APP_USER(sql)}
    WHERE u.id = ${userId}
  `;

  return user;
}

/* ──────────────────────────────────────────────────────────────────────────
 * Listagem de usuários (consumida pela tela de Usuários do front)
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * Usuário com os dados completos para a listagem/perfil, já com os nomes de
 * setor, função e gestor resolvidos via JOIN. Campos opcionais podem
 * estar nulos enquanto o RH não preenche.
 */
export interface UsuarioDetalhado {
  id: string;
  nome: string;
  email: string;
  funcao: string;
  setor: string;
  entidade: string | null;
  /** Grupo/união da entidade do usuário (UNoB, ANRA, ACeAm, Asur, AAmaR, MLa) ou null. */
  entidadeGrupo: string | null;
  status: "Ativo" | "Inativo";
  fotoUrl: string;
  iniciais: string;
  telefone: string | null;
  cpf: string | null;
  salario: number | null;
  dataAdmissao: string | null;
  dataDemissao: string | null;
  gestor: string | null;
  ultimoAcesso: string | null;
  /** Papel/perfil de acesso (código, ex.: "ADMIN") — único por usuário. */
  papelCodigo: string | null;
  /** Nome do papel para exibição (ex.: "Administrador do sistema"). */
  papel: string | null;
  /** Data de nascimento "DD/MM/AAAA". */
  dataNascimento: string | null;
  /** Sexo: 1 = masculino, 0 = feminino. */
  sexo: number | null;
  /** Estado civil (nome, ex.: "Solteiro(a)"). */
  estadoCivil: string | null;
  cidade: string | null;
  /** UF (2 letras). */
  estado: string | null;
  pis: string | null;
  /** Código do banco (3 dígitos). */
  numeroBanco: string | null;
  numeroConta: string | null;
  digitoConta: string | null;
  /** Código de matrícula do funcionário no APS (enrollment_code), ex.: "1119". */
  codigoAps: string | null;
  /** Código APS + código da entidade combinados, ex.: "1119164122". */
  codigoApsEntidade: string | null;
  /** Tipo de vínculo (CLT): "COLABORADOR" (padrão) ou "APRENDIZ/ESTAGIÁRIO". */
  tipoFuncionario: string;
}

/** Linha crua retornada pela query (sem as iniciais, derivadas no JS). */
type UsuarioRow = Omit<UsuarioDetalhado, "iniciais">;

/**
 * Papéis que veem os dados sensíveis de RH de QUALQUER usuário (CPF,
 * salário, conta bancária, PIS, data de nascimento, sexo, estado civil,
 * cidade/UF). Os demais papéis só veem esses campos no PRÓPRIO cadastro —
 * ver `mascararCamposSensiveis`, aplicada em GET /usuarios e
 * GET /usuarios/:usuarioId (usuarios.routes.ts).
 */
const PAPEIS_QUE_VEEM_DADOS_SENSIVEIS = new Set(["ADMIN", "RH", "DP"]);

/**
 * Zera os campos sensíveis de RH de `usuario` quando quem está vendo não é
 * RH/DP/ADMIN nem o próprio dono do cadastro. Nome, e-mail, setor, função,
 * entidade, telefone, gestor e papel continuam visíveis pra todo mundo —
 * são dados de "catálogo interno", não financeiros/identificação.
 */
export function mascararCamposSensiveis(
  usuario: UsuarioDetalhado,
  requester: { id: string; papelCodigo?: string },
): UsuarioDetalhado {
  // `papelCodigo` undefined = auth desativada (modo dev, ver plugins/auth.ts)
  // — passa livre, mesma convenção de `exigirPapeis`/`bloquearColaborador`.
  const podeVerTudo =
    usuario.id === requester.id ||
    requester.papelCodigo === undefined ||
    PAPEIS_QUE_VEEM_DADOS_SENSIVEIS.has(requester.papelCodigo);

  if (podeVerTudo) return usuario;

  return {
    ...usuario,
    cpf: null,
    salario: null,
    dataNascimento: null,
    sexo: null,
    estadoCivil: null,
    cidade: null,
    estado: null,
    pis: null,
    numeroBanco: null,
    numeroConta: null,
    digitoConta: null,
  };
}

/** Deriva as iniciais (primeiro + último nome) para o fallback do avatar. */
function gerarIniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  const primeira = partes[0]?.[0] ?? "";
  const ultima = partes.length > 1 ? partes[partes.length - 1][0] : "";
  return `${primeira}${ultima}`.toUpperCase();
}

/**
 * Converte o valor de `avatar_url` numa URL exibível pelo front:
 * - vazio                     → "" (front usa o fallback com iniciais)
 * - data URI / URL http(s)    → usado como está (foto do Microsoft Graph)
 * - chave do storage (upload) → caminho da API que faz stream do objeto
 *   (`/usuarios/:id/avatar`), servido pela própria API — o navegador nunca
 *   acessa o MinIO direto. O front prefixa com a base "/api".
 */
function montarAvatarUrl(id: string, valor: string): string {
  if (!valor) return "";
  if (valor.startsWith("http") || valor.startsWith("data:")) {
    return valor;
  }
  return `/usuarios/${id}/avatar`;
}

/**
 * Lê a chave (key) do avatar de um usuário no storage. Usado pela rota que
 * faz stream da imagem. Retorna null se o usuário não tem avatar de storage.
 */
export async function getUsuarioAvatarKey(id: string): Promise<string | null> {
  const sql = getDatabase();
  const [row] = await sql<{ avatar_url: string | null }[]>`
    SELECT avatar_url FROM users WHERE id = ${id} LIMIT 1
  `;

  const valor = row?.avatar_url;
  // Só é "chave de storage" se não for data URI / URL http.
  if (!valor || valor.startsWith("http") || valor.startsWith("data:")) {
    return null;
  }
  return valor;
}

/**
 * SELECT base dos usuários com JOINs (setor, função e gestor).
 * Datas e salário já vêm formatados/convertidos para o formato do front:
 * - datas: "DD/MM/AAAA" (e "DD/MM/AAAA HH:MI" no último acesso)
 * - salário: float (numeric do Postgres viria como string)
 * - status: derivado de is_active
 */
const SELECT_USUARIO_DETALHADO = (sql: ReturnType<typeof postgres>) => sql`
  SELECT
    u.id,
    u.nome,
    u.email,
    COALESCE(f.nome, '')                              AS funcao,
    COALESCE(s.nome, '')                              AS setor,
    en.nome                                            AS entidade,
    en.grupo                                           AS "entidadeGrupo",
    CASE WHEN u.is_active THEN 'Ativo' ELSE 'Inativo' END AS status,
    COALESCE(u.avatar_url, '')                        AS "fotoUrl",
    u.telefone,
    u.cpf,
    u.salario::float8                                 AS salario,
    to_char(u.data_admissao, 'DD/MM/YYYY')            AS "dataAdmissao",
    to_char(u.data_demissao, 'DD/MM/YYYY')            AS "dataDemissao",
    m.nome                                            AS gestor,
    to_char(u.last_login_at, 'DD/MM/YYYY HH24:MI')    AS "ultimoAcesso",
    r.codigo                                          AS "papelCodigo",
    r.nome                                            AS papel,
    to_char(u.data_nascimento, 'DD/MM/YYYY')          AS "dataNascimento",
    u.sexo                                            AS sexo,
    ec.nome                                           AS "estadoCivil",
    u.cidade,
    u.estado,
    u.pis,
    u.numero_banco                                    AS "numeroBanco",
    u.numero_conta                                    AS "numeroConta",
    u.digito_conta                                    AS "digitoConta",
    u.codigo_aps                                      AS "codigoAps",
    u.codigo_aps_entidade                             AS "codigoApsEntidade",
    u.tipo_funcionario                                AS "tipoFuncionario"
  FROM users u
  LEFT JOIN setor         s  ON s.id = u.setor_id
  LEFT JOIN entities      en ON en.id = u.entity_id
  LEFT JOIN functions     f  ON f.id = u.function_id
  LEFT JOIN users         m  ON m.id = COALESCE((to_jsonb(s)->>'manager_id')::uuid, s.gestor_id)
  LEFT JOIN roles         r  ON r.id = u.role_id
  LEFT JOIN estados_civis ec ON ec.id = u.estado_civil_id
`;

/** Filtros/paginação de listUsuarios — todos opcionais (ver doc da função). */
export interface ListUsuariosParams {
  /** 1-based; informar `page` OU `pageSize` já liga a paginação (ver doc). */
  page?: number;
  pageSize?: number;
  /** Busca livre — só nome e e-mail (setor/função têm os filtros por id abaixo). */
  busca?: string;
  setorIds?: string[];
  funcaoIds?: string[];
}

export interface ListUsuariosResultado {
  usuarios: UsuarioDetalhado[];
  /** Total de linhas que BATEM no filtro (antes do LIMIT) — pro front montar "Página X de Y". */
  total: number;
}

/** WHERE compartilhado entre a busca paginada e a contagem — só toca colunas de `users` (u), sem JOIN. */
function condicoesListaUsuarios(
  sql: ReturnType<typeof postgres>,
  params: Pick<ListUsuariosParams, "busca" | "setorIds" | "funcaoIds">,
) {
  const busca = params.busca?.trim();
  return sql`
    WHERE TRUE
      ${busca ? sql`AND (u.nome ILIKE ${"%" + busca + "%"} OR u.email ILIKE ${"%" + busca + "%"})` : sql``}
      ${params.setorIds?.length ? sql`AND u.setor_id = ANY(${params.setorIds}::uuid[])` : sql``}
      ${params.funcaoIds?.length ? sql`AND u.function_id = ANY(${params.funcaoIds}::uuid[])` : sql``}
  `;
}

/**
 * Lista usuários cadastrados, ordenados por nome. Sem `page`/`pageSize`,
 * devolve todo mundo que bater no filtro (comportamento de sempre — usado
 * pela visão em quadro e pela busca local da tela de Usuários). Informando
 * `page` e/ou `pageSize`, pagina DE VERDADE no banco (`LIMIT`/`OFFSET`,
 * índice em `users(nome)` — ver migration 053) em vez de trazer a tabela
 * inteira só pra cortar no front; `total` então reflete o total FILTRADO
 * (antes do corte), não o total geral da tabela — é o que a paginação da
 * tabela usa pra calcular "Página X de Y".
 */
export async function listUsuarios(
  params: ListUsuariosParams = {},
): Promise<ListUsuariosResultado> {
  const sql = getDatabase();
  const temPaginacao = params.page !== undefined || params.pageSize !== undefined;
  const pagina = Math.max(1, params.page ?? 1);
  // Teto de 100 — evita que um pageSize absurdo vindo da query string
  // devolva a tabela inteira de novo, contornando o propósito da paginação.
  const tamanhoPagina = Math.min(100, Math.max(1, params.pageSize ?? 20));

  const rows = await sql<UsuarioRow[]>`
    ${SELECT_USUARIO_DETALHADO(sql)}
    ${condicoesListaUsuarios(sql, params)}
    ORDER BY u.nome
    ${temPaginacao ? sql`LIMIT ${tamanhoPagina} OFFSET ${(pagina - 1) * tamanhoPagina}` : sql``}
  `;

  const usuarios = rows.map((row) => ({
    ...row,
    fotoUrl: montarAvatarUrl(row.id, row.fotoUrl),
    iniciais: gerarIniciais(row.nome),
  }));

  if (!temPaginacao) {
    return { usuarios, total: usuarios.length };
  }

  // Contagem à parte (sem os JOINs pesados de SELECT_USUARIO_DETALHADO —
  // o filtro só toca colunas de `users`) em vez de COUNT(*) OVER() na
  // mesma query: mantém SELECT_USUARIO_DETALHADO reaproveitável por
  // getUsuarioPorId (linha abaixo) sem carregar um total ali também.
  const [{ total }] = await sql<{ total: number }[]>`
    SELECT COUNT(*)::int AS total FROM users u ${condicoesListaUsuarios(sql, params)}
  `;
  return { usuarios, total };
}

/** Um aniversariante do mês, pro card do dashboard (/home). */
export interface AniversarianteDTO {
  id: string;
  nome: string;
  /** Dia do aniversário (1-31). */
  dia: number;
  /** Mês do aniversário (1-12) — sempre o mês corrente, ver listAniversariantesDoMes. */
  mes: number;
  fotoUrl: string;
  iniciais: string;
}

/**
 * Lista os ativos que fazem aniversário no mês corrente, ordenados pelo dia
 * (sem considerar o ano de nascimento — `EXTRACT(MONTH/DAY ...)` ignora isso
 * de propósito). Usa `data_nascimento`, preenchido pelo legado no 1º login
 * (ver `sincronizarDadosLegado`) — quem não tem essa data (nunca logou,
 * ou o legado não tinha o dado) simplesmente não aparece aqui.
 */
export async function listAniversariantesDoMes(): Promise<AniversarianteDTO[]> {
  const sql = getDatabase();
  const rows = await sql<{ id: string; nome: string; dia: number; avatar_url: string }[]>`
    SELECT id, nome, EXTRACT(DAY FROM data_nascimento)::int AS dia, avatar_url
    FROM users
    WHERE is_active = TRUE
      AND data_nascimento IS NOT NULL
      AND EXTRACT(MONTH FROM data_nascimento) = EXTRACT(MONTH FROM CURRENT_DATE)
    ORDER BY dia
  `;
  const mes = new Date().getMonth() + 1;
  return rows.map((row) => ({
    id: row.id,
    nome: row.nome,
    dia: row.dia,
    mes,
    fotoUrl: montarAvatarUrl(row.id, row.avatar_url),
    iniciais: gerarIniciais(row.nome),
  }));
}

/** Janela de inatividade após a qual um usuário deixa de contar como online. */
const JANELA_ONLINE_MINUTOS = 5;

/** Registra o "heartbeat" de presença do usuário (ver POST /usuarios/presenca). */
export async function registrarPresenca(usuarioId: string): Promise<void> {
  const sql = getDatabase();
  await sql`UPDATE users SET last_seen_at = now() WHERE id = ${usuarioId}`;
}

export interface UsuarioOnlineDTO {
  id: string;
  nome: string;
  fotoUrl: string;
  iniciais: string;
}

export interface UsuarioUltimoOnlineDTO extends UsuarioOnlineDTO {
  /** Último heartbeat (ISO) — já fora da janela de "online agora". */
  ultimoAcesso: string;
}

export interface PresencaResumoDTO {
  /** Com heartbeat dentro da janela de "online agora". */
  online: UsuarioOnlineDTO[];
  /** Mais recentes a sair da janela de online, ordenados do mais recente pro mais antigo. */
  ultimosOnline: UsuarioUltimoOnlineDTO[];
  /** Quantos ativos fizeram login hoje (last_login_at). */
  entraramHoje: number;
}

const MAX_ULTIMOS_ONLINE = 5;

function mapUsuarioOnline(row: { id: string; nome: string; avatar_url: string }): UsuarioOnlineDTO {
  return {
    id: row.id,
    nome: row.nome,
    fotoUrl: montarAvatarUrl(row.id, row.avatar_url),
    iniciais: gerarIniciais(row.nome),
  };
}

/**
 * Resumo de presença pro card acima da tabela de Usuários: quem está online
 * agora (heartbeat nos últimos `JANELA_ONLINE_MINUTOS` minutos — ver
 * registrarPresenca), os últimos a sair dessa janela, e quantos ativos
 * fizeram login hoje. Alimenta GET /usuarios/online.
 */
export async function getPresencaResumo(): Promise<PresencaResumoDTO> {
  const sql = getDatabase();

  const onlineRows = await sql<{ id: string; nome: string; avatar_url: string }[]>`
    SELECT id, nome, avatar_url
    FROM users
    WHERE is_active = TRUE
      AND last_seen_at > now() - (${JANELA_ONLINE_MINUTOS}::text || ' minutes')::interval
    ORDER BY nome
  `;

  const ultimosRows = await sql<
    { id: string; nome: string; avatar_url: string; last_seen_at: string }[]
  >`
    SELECT id, nome, avatar_url, last_seen_at
    FROM users
    WHERE is_active = TRUE
      AND last_seen_at IS NOT NULL
      AND last_seen_at <= now() - (${JANELA_ONLINE_MINUTOS}::text || ' minutes')::interval
    ORDER BY last_seen_at DESC
    LIMIT ${MAX_ULTIMOS_ONLINE}
  `;

  const [{ total: entraramHoje }] = await sql<{ total: number }[]>`
    SELECT COUNT(*)::int AS total
    FROM users
    WHERE is_active = TRUE
      AND last_login_at >= date_trunc('day', now())
  `;

  return {
    online: onlineRows.map(mapUsuarioOnline),
    ultimosOnline: ultimosRows.map((row) => ({
      ...mapUsuarioOnline(row),
      ultimoAcesso: new Date(row.last_seen_at).toISOString(),
    })),
    entraramHoje,
  };
}

/** Remove acentos, baixa a caixa e tira pontuação — pra comparar nomes sem
 * ruído de grafia (ex.: "José" vs "jose", OCR trocando maiúsculas). */
function normalizarNome(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, "")
    .trim()
    .replace(/\s+/g, " ");
}

/** Distância de edição (Levenshtein) entre duas strings já normalizadas. */
function distanciaLevenshtein(a: string, b: string): number {
  const linhas = a.length + 1;
  const colunas = b.length + 1;
  const matriz: number[][] = Array.from({ length: linhas }, () => new Array(colunas).fill(0));

  for (let i = 0; i < linhas; i++) matriz[i][0] = i;
  for (let j = 0; j < colunas; j++) matriz[0][j] = j;

  for (let i = 1; i < linhas; i++) {
    for (let j = 1; j < colunas; j++) {
      const custo = a[i - 1] === b[j - 1] ? 0 : 1;
      matriz[i][j] = Math.min(
        matriz[i - 1][j] + 1,
        matriz[i][j - 1] + 1,
        matriz[i - 1][j - 1] + custo,
      );
    }
  }
  return matriz[a.length][b.length];
}

/** 1 = nomes idênticos (já normalizados), 0 = completamente diferentes. */
function similaridadeNomes(a: string, b: string): number {
  const na = normalizarNome(a);
  const nb = normalizarNome(b);
  if (!na || !nb) return 0;
  const maiorTamanho = Math.max(na.length, nb.length);
  if (maiorTamanho === 0) return 1;
  return 1 - distanciaLevenshtein(na, nb) / maiorTamanho;
}

/** Um candidato a usuário pra um nome detectado num documento (ver lib/ia/leitorDiploma.ts). */
export interface CandidatoUsuario {
  id: string;
  nome: string;
  setor: string;
  fotoUrl: string;
  /** 0 a 1 — 1 = nome idêntico. Acima de ~0.85 costuma ser a pessoa certa. */
  score: number;
}

/**
 * Sugere os usuários ativos cujo nome mais se parece com `nomeDetectado`
 * (extraído de um diploma/certificado por IA) — comparação em memória por
 * distância de edição, suficiente pro tamanho do quadro de funcionários
 * (não precisa de busca fuzzy no banco, ex.: pg_trgm). Quem chama decide o
 * limiar de confiança (a tela de revisão mostra os candidatos pro RH
 * confirmar, nunca associa sozinho).
 */
export async function buscarUsuariosPorNomeAproximado(
  nomeDetectado: string,
  limite = 5,
): Promise<CandidatoUsuario[]> {
  const sql = getDatabase();
  const candidatos = await sql<{ id: string; nome: string; setor: string; avatar_url: string }[]>`
    SELECT u.id, u.nome, COALESCE(s.nome, '') AS setor, COALESCE(u.avatar_url, '') AS avatar_url
    FROM users u
    LEFT JOIN setor s ON s.id = u.setor_id
    WHERE u.is_active
  `;

  return candidatos
    .map((c) => ({
      id: c.id,
      nome: c.nome,
      setor: c.setor,
      fotoUrl: montarAvatarUrl(c.id, c.avatar_url),
      score: similaridadeNomes(nomeDetectado, c.nome),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limite);
}

/**
 * Busca um usuário pelo id. Retorna null se não existir.
 */
export async function getUsuarioPorId(
  id: string,
): Promise<UsuarioDetalhado | null> {
  const sql = getDatabase();

  const [row] = await sql<UsuarioRow[]>`
    ${SELECT_USUARIO_DETALHADO(sql)}
    WHERE u.id = ${id}
    LIMIT 1
  `;

  if (!row) {
    return null;
  }

  return {
    ...row,
    fotoUrl: montarAvatarUrl(row.id, row.fotoUrl),
    iniciais: gerarIniciais(row.nome),
  };
}

/* ──────────────────────────────────────────────────────────────────────────
 * Edição de usuário (modal) — listas de opções e update
 * ────────────────────────────────────────────────────────────────────────── */

/** Opção genérica id/nome para dropdowns (setores, funções). */
export interface OpcaoSelecao {
  id: string;
  nome: string;
  /** Só nos setores: nome do gestor atual (para avisar antes de substituir). */
  gestorNome?: string | null;
}

/** Lista de setores (para o dropdown de edição) + gestor atual de cada um. */
export async function listSetores(): Promise<OpcaoSelecao[]> {
  const sql = getDatabase();
  return sql<OpcaoSelecao[]>`
    SELECT s.id, s.nome, g.nome AS "gestorNome"
    FROM setor s
    LEFT JOIN users g ON g.id = s.gestor_id
    ORDER BY s.nome
  `;
}

/** Lista de funções (para o dropdown de edição). */
export async function listFuncoes(): Promise<OpcaoSelecao[]> {
  const sql = getDatabase();
  return sql<OpcaoSelecao[]>`
    SELECT id, nome FROM functions ORDER BY nome
  `;
}

/** Campos editáveis de um usuário. */
/**
 * Campos editáveis via PATCH /usuarios/:usuarioId. CPF não está aqui de
 * propósito — só o sistema legado escreve CPF (ver
 * inserirUsuarioComLegado/sincronizarDadosLegado).
 */
export interface AtualizarUsuarioInput {
  telefone: string | null;
  setorId: string | null;
  entidadeId: string | null;
  funcaoId: string | null;
  /** Código do papel/perfil de acesso (ex.: "ADMIN") ou null. */
  roleCodigo: string | null;
  /** Tipo de vínculo (CLT): "COLABORADOR" ou "APRENDIZ/ESTAGIÁRIO". Omitido = mantém o atual. */
  tipoFuncionario?: string;
}

/** Resolve o id do papel a partir do código (ou null). */
async function resolverRoleId(
  sql: ReturnType<typeof postgres>,
  roleCodigo: string | null,
): Promise<string | null> {
  if (!roleCodigo) return null;
  const [role] = await sql<{ id: string }[]>`
    SELECT id FROM roles WHERE codigo = ${roleCodigo} LIMIT 1
  `;
  return role?.id ?? null;
}

/**
 * Notifica DP/COORDENADOR DP que telefone e/ou estado civil de alguém foram
 * alterados AQUI (fora do APS) — o APS continua sendo o cadastro oficial pros
 * demais sistemas (folha, etc.), então alguém do DP precisa replicar a
 * mudança lá manualmente. Chamada tanto quando o PRÓPRIO colaborador edita
 * seu telefone/estado civil (`atualizarPerfilProprio`, PATCH /auth/me) quanto
 * quando um ADMIN corrige o telefone de outra pessoa (`atualizarUsuario`,
 * PATCH /usuarios/:usuarioId) — estado civil só é editável pelo primeiro
 * caminho.
 *
 * `atorId` é quem fez a edição de verdade — pode ser diferente do dono do
 * cadastro (`usuarioId`) no caminho do ADMIN. `emitirParaPapeis` já exclui o
 * próprio `atorId` da lista de destinatários: um DP que edita os PRÓPRIOS
 * dados não notifica a si mesmo. `referenciaId` aponta sempre para o DONO do
 * cadastro, nunca para o ator — é o perfil que precisa ser corrigido no APS.
 *
 * Best-effort, roda num SAVEPOINT (`comSavepoint`): se o INSERT falhar, não
 * derruba a atualização de perfil já salva na MESMA transação (um
 * `try/catch` comum deixaria a transação principal abortada — ver
 * comSavepoint em database.ts).
 */
async function notificarDpParaAtualizarAps(
  usuarioId: string,
  atorId: string,
  campos: string[],
  nomeDono?: string,
): Promise<void> {
  if (campos.length === 0) return;

  const deQuem = atorId !== usuarioId && nomeDono ? ` de ${nomeDono}` : "";
  await comSavepoint(() =>
    emitirParaPapeis(["DP", "COORDENADOR DP"], {
      atorId,
      tipo: "DIVERGENCIA_APS",
      acao: `atualizou ${campos.join(" e ")}${deQuem} — atualize também no APS`,
      detalhe: null,
      referenciaTabela: "users",
      referenciaId: usuarioId,
      requerAcao: false,
    }),
  );
}

/**
 * Atualiza os campos editáveis de um usuário (cpf, telefone, setor,
 * função e papel). Retorna o usuário atualizado ou null se não existir.
 *
 * `participa_vr` é recalculado automaticamente aqui, com base no setor/
 * função que ESTÃO SENDO SALVOS agora (não os antigos) — assim, mover
 * alguém pra Setor Distrital + Pastor Distrital (ou tirar de lá) já
 * atualiza a participação no VR na hora, sem precisar rodar SQL manual
 * de novo (ver migration 019_users_participa_vr.sql pro ajuste inicial).
 *
 * `atorId` é quem está fazendo a edição (o ADMIN logado, nunca o dono do
 * cadastro) — usado só para notificar DP/COORDENADOR DP quando o telefone
 * muda (ver notificarDpParaAtualizarAps).
 */
export async function atualizarUsuario(
  id: string,
  input: AtualizarUsuarioInput,
  atorId: string,
): Promise<UsuarioDetalhado | null> {
  const sql = getDatabase();

  const roleId = await resolverRoleId(sql, input.roleCodigo);

  const [antes] = await sql<{ telefone: string | null; nome: string }[]>`
    SELECT telefone, nome FROM users WHERE id = ${id} LIMIT 1
  `;
  if (!antes) return null;

  // CPF não entra aqui de propósito — só o legado escreve (ver
  // inserirUsuarioComLegado/sincronizarDadosLegado abaixo).
  const updated = await sql`
    UPDATE users SET
      entity_id     = ${input.entidadeId},
      telefone      = ${input.telefone},
      setor_id      = ${input.setorId},
      function_id   = ${input.funcaoId},
      role_id       = ${roleId},
      tipo_funcionario = COALESCE(${input.tipoFuncionario ?? null}, tipo_funcionario),
      participa_vr  = NOT (
        COALESCE((SELECT nome FROM setor WHERE id = ${input.setorId}), '') = 'Distrital'
        AND COALESCE((SELECT nome FROM functions WHERE id = ${input.funcaoId}), '') = 'Pastor Distrital'
      )
    WHERE id = ${id}
  `;

  if (updated.count === 0) {
    return null;
  }

  if (input.telefone !== antes.telefone) {
    await notificarDpParaAtualizarAps(id, atorId, ["telefone"], antes.nome);
  }

  return getUsuarioPorId(id);
}

/** Exclui um usuário. Retorna false se o id não existir. */
export async function excluirUsuario(id: string): Promise<boolean> {
  const sql = getDatabase();
  const deleted = await sql`DELETE FROM users WHERE id = ${id}`;
  return deleted.count > 0;
}

/* ──────────────────────────────────────────────────────────────────────────
 * Importação de usuários (planilha CSV/Excel)
 * ────────────────────────────────────────────────────────────────────────── */

/** Retorna o id do usuário com esse e-mail, ou null. */
export async function getUsuarioIdPorEmail(
  email: string,
): Promise<string | null> {
  const sql = getDatabase();
  const [u] = await sql<{ id: string }[]>`
    SELECT id FROM users WHERE email = ${email} LIMIT 1
  `;
  return u?.id ?? null;
}

/**
 * Preenche entidade/setor de um usuário SÓ quando estão vazios (não
 * sobrescreve valores já definidos). Retorna true se algo foi preenchido.
 * Usado na reimportação para completar quem já existe.
 */
export async function preencherVinculosVazios(
  id: string,
  input: { entityId: string | null; setorId: string | null },
): Promise<boolean> {
  const sql = getDatabase();
  const updated = await sql`
    UPDATE users SET
      entity_id = COALESCE(entity_id, ${input.entityId}),
      setor_id  = COALESCE(setor_id, ${input.setorId})
    WHERE id = ${id}
      AND (
        (entity_id IS NULL AND ${input.entityId}::uuid IS NOT NULL)
        OR (setor_id IS NULL AND ${input.setorId}::uuid IS NOT NULL)
      )
  `;
  return updated.count > 0;
}

/**
 * Resolve a entidade a partir de uma referência da planilha: código APS
 * (6 dígitos) ou nome (case-insensitive). Retorna o id ou null.
 */
export async function resolverEntidadePorReferencia(
  ref: string,
): Promise<string | null> {
  const sql = getDatabase();
  const limpo = ref.trim();

  if (/^\d{6}$/.test(limpo)) {
    const [porAps] = await sql<{ id: string }[]>`
      SELECT id FROM entities WHERE codigo_aps = ${Number(limpo)} LIMIT 1
    `;
    if (porAps) return porAps.id;
  }

  const [porNome] = await sql<{ id: string }[]>`
    SELECT id FROM entities WHERE lower(nome) = lower(${limpo}) LIMIT 1
  `;
  return porNome?.id ?? null;
}

/** Setor para casamento por nome na importação. */
export interface SetorParaMatch {
  id: string;
  nome: string;
}

/** Lista (id, nome) dos setores, para casar por nome na importação. */
export async function listSetoresParaMatch(): Promise<SetorParaMatch[]> {
  const sql = getDatabase();
  return sql<SetorParaMatch[]>`
    SELECT id, nome FROM setor ORDER BY nome
  `;
}

/**
 * Cria um usuário vindo de importação (planilha): e-mail, nome, entidade e
 * setor (quando casaram); papel base COLABORADOR. Os demais dados vêm
 * do APS no 1º login.
 */
export async function criarUsuarioImportado(input: {
  email: string;
  nome: string;
  entityId: string | null;
  setorId: string | null;
}): Promise<void> {
  const sql = getDatabase();
  await sql`
    INSERT INTO users (entity_id, setor_id, email, nome, role_id)
    VALUES (
      ${input.entityId}, ${input.setorId}, ${input.email}, ${input.nome},
      (SELECT id FROM roles WHERE codigo = 'COLABORADOR')
    )
  `;
}

/**
 * Atribui alguém como gerente (papel GESTOR) de um setor, a partir do e-mail.
 * Se o e-mail já existe em `users`: só atualiza setor_id + role_id (não mexe
 * no resto do cadastro, nem na entidade). Se não existe: cria um registro
 * mínimo — email, nome provisório (prefixo do e-mail, mesmo fallback usado
 * em findOrCreateUsuarioLocal), setor, papel GESTOR e
 * a MESMA ENTIDADE de quem está criando (`criadoPorUserId`, o usuário
 * autenticado na rota). Os demais dados (cpf, telefone, nome oficial, etc.)
 * são preenchidos pelo APS no 1º login dessa pessoa, via
 * sincronizarDadosLegado() — que também corrige esse nome provisório.
 *
 * Existe para NÃO depender só da função vinda do legado (job_title_name),
 * que nem sempre indica corretamente quem é gerente — ver mapearFuncaoParaPapel.
 */
export async function atribuirGerente(input: {
  email: string;
  setorId: string;
  criadoPorUserId: string;
}): Promise<UsuarioDetalhado> {
  const sql = getDatabase();

  const existenteId = await getUsuarioIdPorEmail(input.email);

  if (existenteId) {
    await sql`
      UPDATE users SET
        setor_id = ${input.setorId},
        role_id  = (SELECT id FROM roles WHERE codigo = 'GESTOR')
      WHERE id = ${existenteId}
    `;
    // Registra também quem é o gestor DO setor (usado pelo fluxo de férias
    // para rotear a 1ª etapa de aprovação — setor.gestor_id é a fonte da verdade).
    await sql`UPDATE setor SET gestor_id = ${existenteId} WHERE id = ${input.setorId}`;
    return (await getUsuarioPorId(existenteId))!;
  }

  const [created] = await sql<{ id: string }[]>`
    INSERT INTO users (email, nome, setor_id, role_id, entity_id)
    VALUES (
      ${input.email},
      ${input.email.split("@")[0]},
      ${input.setorId},
      (SELECT id FROM roles WHERE codigo = 'GESTOR'),
      (SELECT entity_id FROM users WHERE id = ${input.criadoPorUserId})
    )
    RETURNING id
  `;
  await sql`UPDATE setor SET gestor_id = ${created.id} WHERE id = ${input.setorId}`;
  return (await getUsuarioPorId(created.id))!;
}

/** Lançado quando já existe um usuário com o e-mail informado (ver `criarUsuario`). */
export class UsuarioJaExisteError extends Error {
  constructor(message = "Já existe um usuário com esse e-mail.") {
    super(message);
    this.name = "UsuarioJaExisteError";
  }
}

/** Campos de um usuário criado manualmente pelo ADMIN (ver POST /usuarios). */
export interface CriarUsuarioInput {
  nome: string;
  email: string;
  entidadeId: string;
  setorId: string;
  /** Código do papel/perfil de acesso (ex.: "COLABORADOR", "ADMIN"). */
  roleCodigo: string;
  /** Tipo de vínculo (CLT): "COLABORADOR" ou "APRENDIZ/ESTAGIÁRIO". */
  tipoFuncionario: string;
}

/**
 * Cria um usuário já com cadastro completo — ação do ADMIN (`POST /usuarios`).
 * Ao contrário de `atribuirGerente`/`criarUsuarioImportado` (registros
 * mínimos, completados pelo APS no 1º login), aqui entidade/setor/papel/
 * tipo de vínculo já vêm preenchidos pelo admin na hora. Os demais dados
 * (cpf, telefone, datas, salário...) continuam vindo do legado no 1º login,
 * via `sincronizarDadosLegado` — esta função nunca os toca, e a senha
 * fica nula de propósito (login é sempre por LDAP/AD, nunca local).
 *
 * Lança `UsuarioJaExisteError` se o e-mail já estiver em uso (checado por
 * e-mail puro, igual `atribuirGerente`/`findOrCreateUsuarioLocal` — mesma
 * pessoa não deveria ter dois cadastros em entidades diferentes).
 */
export async function criarUsuario(input: CriarUsuarioInput): Promise<UsuarioDetalhado> {
  const sql = getDatabase();

  if (await getUsuarioIdPorEmail(input.email)) {
    throw new UsuarioJaExisteError();
  }

  const roleId = await resolverRoleId(sql, input.roleCodigo);

  const [created] = await sql<{ id: string }[]>`
    INSERT INTO users (nome, email, entity_id, setor_id, role_id, tipo_funcionario)
    VALUES (
      ${input.nome}, ${input.email}, ${input.entidadeId}, ${input.setorId},
      ${roleId}, ${input.tipoFuncionario}
    )
    RETURNING id
  `;

  return (await getUsuarioPorId(created.id))!;
}

/**
 * Resolve o usuário local após um login bem-sucedido no LDAP (Microsoft AD).
 * Se já existe (por e-mail): atualiza last_login_at e retorna. Se não existe:
 * cria o registro enriquecendo com o banco legado (nome/cpf/telefone/admissão).
 * A senha NÃO é armazenada — a credencial fica no AD.
 */
export async function findOrCreateUsuarioLocal(email: string): Promise<AppUser> {
  const sql = getDatabase();

  const [existente] = await sql<AppUser[]>`
    ${SELECT_APP_USER(sql)}
    WHERE u.email = ${email}
  `;
  if (existente) {
    await sql`UPDATE users SET last_login_at = NOW() WHERE id = ${existente.id}`;
    agendarSyncLegado({ id: existente.id, email });
    return existente;
  }

  const legado = await buscarFuncionarioLegado(email);
  const nome = legado?.nome ?? email.split("@")[0] ?? email;

  const id = await inserirUsuarioComLegado(sql, {
    email,
    nome,
    legado,
  });

  const [user] = await sql<AppUser[]>`
    ${SELECT_APP_USER(sql)}
    WHERE u.id = ${id}
  `;

  // Aqui o CPF já pode vir preenchido na hora (inserirUsuarioComLegado
  // acima), então o sync já roda valendo no 1º login desta pessoa.
  const usuarioParaLogNovo = { id, email };
  await comSavepoint(
    () => sincronizarFeriasLegado(id),
    aoFalharSyncLogin('feriasLegado', usuarioParaLogNovo),
  );
  await comSavepoint(
    () => sincronizarFeriasAgendadaLegado(id),
    aoFalharSyncLogin('feriasAgendadaLegado', usuarioParaLogNovo),
  );
  await comSavepoint(
    () => sincronizarQualificacoesLegado(id),
    aoFalharSyncLogin('qualificacoesLegado', usuarioParaLogNovo),
  );

  return user;
}

/**
 * Atualização do próprio perfil (self-service): telefone e estado civil. Não
 * toca em setor/função/papéis — diferente de atualizarUsuario (RH). CPF não
 * é editável em lugar nenhum (nem aqui, nem em atualizarUsuario) — só o
 * sistema legado escreve CPF (ver inserirUsuarioComLegado abaixo).
 *
 * Telefone e estado civil, uma vez editados aqui, não são mais sobrescritos
 * pelo APS no próximo login (ver sincronizarDadosLegado) — por isso, quando
 * mudam, DP/COORDENADOR DP são notificados pra replicar a mudança lá
 * manualmente (notificarDpParaAtualizarAps).
 */
export async function atualizarPerfilProprio(
  id: string,
  input: { telefone: string | null; estadoCivilCodigo?: string | null },
): Promise<UsuarioDetalhado | null> {
  const sql = getDatabase();

  const [antes] = await sql<
    { telefone: string | null; estadoCivilCodigo: string | null }[]
  >`
    SELECT u.telefone, ec.codigo AS "estadoCivilCodigo"
    FROM users u
    LEFT JOIN estados_civis ec ON ec.id = u.estado_civil_id
    WHERE u.id = ${id}
    LIMIT 1
  `;
  if (!antes) return null;

  const updated = await sql`
    UPDATE users SET
      telefone        = ${input.telefone},
      estado_civil_id = COALESCE(
        (SELECT id FROM estados_civis WHERE codigo = ${input.estadoCivilCodigo ?? null}),
        estado_civil_id
      )
    WHERE id = ${id}
  `;

  if (updated.count === 0) {
    return null;
  }

  const camposAlterados: string[] = [];
  if (input.telefone !== antes.telefone) camposAlterados.push("telefone");
  if (
    input.estadoCivilCodigo != null &&
    input.estadoCivilCodigo !== antes.estadoCivilCodigo
  ) {
    camposAlterados.push("estado civil");
  }
  if (camposAlterados.length > 0) {
    await notificarDpParaAtualizarAps(id, id, camposAlterados);
  }

  return getUsuarioPorId(id);
}
