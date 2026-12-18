import mssql from "mssql";

import { getApiConfig } from "../plugins/env.js";

/**
 * Conexão com o banco legado SQL Server (dados dos funcionários da empresa).
 * SOMENTE LEITURA — usamos para consultar (por e-mail) e preencher o cadastro
 * do usuário no Postgres. Nunca escrevemos neste banco.
 *
 * Fluxo em 2 passos:
 *   1) Person_Email.char_0 = e-mail  → id_person
 *   2) v_employee (grande JOIN) filtrado por v_enrollment_employee_iud.id_person
 *      → nome, CPF, etc. E Person_Phone (por id_person) → telefone.
 */

/** Dados de um funcionário vindos do banco legado. */
export interface FuncionarioLegado {
  nome: string;
  cpf?: string | null;
  telefone?: string | null;
  /** Data de admissão (date_hired) no formato ISO "YYYY-MM-DD". */
  dataAdmissao?: string | null;
  /** Data de nascimento (date_birth) no formato ISO "YYYY-MM-DD". */
  dataNascimento?: string | null;
  /** Sexo binário: 1 = masculino, 0 = feminino (null se desconhecido). */
  sexo?: 0 | 1 | null;
  /** Código do estado civil no catálogo do Postgres (ex.: "CASADO") ou null. */
  estadoCivilCodigo?: string | null;
  /** Cidade (naturalidade). */
  cidade?: string | null;
  /** UF (sigla do estado). */
  uf?: string | null;
  /** PIS (11 dígitos, sem pontuação). */
  pis?: string | null;
  /** Código do banco (3 dígitos FEBRABAN). */
  numeroBanco?: string | null;
  /** Número da conta (sem o dígito). */
  numeroConta?: string | null;
  /** Dígito da conta. */
  digitoConta?: string | null;
  /** Código da entidade no legado (ex.: "164122") — mapeamento p/ FK é passo futuro. */
  entidade?: string | null;
  /** Código do departamento no legado (ex.: "101"). */
  departamento?: string | null;
  /**
   * Função/cargo do funcionário no legado (v_employee.job_title_name), ex.:
   * "Presidente", "Tesoureiro", "Gerente". Usada só para resolver o papel de
   * acesso inicial no 1º login — ver mapearFuncaoParaPapel() em database.ts.
   */
  funcao?: string | null;
  /** Código de matrícula/inscrição do funcionário no APS (enrollment_code). */
  codigoAps?: string | null;
  /**
   * Código APS + entidade combinados (ex.: "12345-164122"), para preencher
   * users.codigo_aps_entidade no 1º login. Null se faltar algum dos dois.
   */
  codigoApsEntidade?: string | null;
}

/** id_gender do legado → sexo binário (1 = masculino, 0 = feminino). */
function mapearSexo(idGender: number | null): 0 | 1 | null {
  if (idGender === 122) return 1; // Masculino
  if (idGender === 123) return 0; // Feminino
  return null;
}

/** id_marital_status do legado → código do catálogo estados_civis. */
function mapearEstadoCivil(id: number | null): string | null {
  switch (id) {
    case 1:
      return "CASADO";
    case 2:
      return "SOLTEIRO";
    case 3:
      return "DIVORCIADO";
    case 4:
      return "SEPARADO";
    case 6:
      return "VIUVO";
    // 5 = "Maritalmente" (união estável) não existe no catálogo (5 opções) → null.
    default:
      return null;
  }
}

/**
 * Entidades da ACEAM (lista da consulta oficial fornecida pelo RH) + 164113
 * (NT Store — "Operacional - Loja Manaus"): quem foi transferido pra loja só
 * tem vínculo ATIVO lá; sem ela, os vínculos antigos encerrados faziam a
 * pessoa parecer demitida na sincronização diária.
 */
const ENTITY_CODES = [164111, 164113, 164114, 164115, 164122, 164141, 164192];

/**
 * Educação (164122): o RH só cuida do escritório — departamentos 101
 * ("ADMINISTRATIVO - RADOAM") e 102 ("Obreiros" — ex.: Dalmo e Fabiano,
 * transferidos da 164111 pra cá). Os demais departamentos são das escolas
 * (administrativo de cada escola, professores, zeladoria...) e ficam FORA da
 * sincronização de funcionários (descartados).
 */
const ENTIDADE_EDUCACAO = "164122";
const DEPARTAMENTOS_ESCRITORIO_EDUCACAO = ["101", "102"];
const SQL_DEPTOS_ESCRITORIO = DEPARTAMENTOS_ESCRITORIO_EDUCACAO.map((d) => `'${d}'`).join(", ");

/** Condição SQL "vínculo no escopo do RH" para um alias de v_employee. */
function sqlVinculoNoEscopo(alias: string): string {
  return `${alias}.entity_code IN (${ENTITY_CODES.join(",")})
    AND (${alias}.entity_code <> '${ENTIDADE_EDUCACAO}'
         OR LTRIM(RTRIM(${alias}.department_code)) IN (${SQL_DEPTOS_ESCRITORIO}))`;
}

/**
 * As 3 localidades de `Locality_Holiday` relevantes para a ACEAM — uma por
 * nível geográfico (`v_locality.level`: 1 Federal, 2 Estado, 3 Município),
 * da hierarquia Brasil → AM → Manaus (sede da ACEAM, onde está a grande
 * maioria dos funcionários). O DP mantém manualmente os 3 níveis no legado,
 * um ano por vez. Ver `listarFeriadosLegado`.
 *
 * A cidade (nível Município) já foi `1710919` (São Gabriel da Cachoeira/AM)
 * por engano — essa cidade só tem 3 feriados cadastrados no legado, todos em
 * setembro, o que fazia a importação parecer "travada no mês atual" quando
 * testada nesse mês.
 */
const LOCALIDADES_ACEAM: { id: number; tipo: "NACIONAL" | "ESTADUAL" | "MUNICIPAL" }[] = [
  { id: 1710716, tipo: "NACIONAL" }, // Brasil (Federal)
  { id: 1710719, tipo: "ESTADUAL" }, // AM (Estado)
  { id: 1710905, tipo: "MUNICIPAL" }, // Manaus - AM (Município)
];

/**
 * Erro de indisponibilidade do legado (desabilitado ou inacessível) — mesmo
 * papel de LdapUnavailableError em lib/ldap.ts: a rota converte em 503, sem
 * confundir com um erro de regra de negócio comum.
 */
export class MssqlIndisponivelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MssqlIndisponivelError";
  }
}

// Consulta oficial do RH, reduzida às colunas usadas, filtrando pela ponte
// v_enrollment_employee_iud.id_person (essa view já é ligada por id_enrollment).
const QUERY_EMPLOYEE = `
SELECT TOP 1
  v_employee.name_full     AS nome,
  v_employee.enrollment_code AS Cod_APS,
  v_employee.code_national AS cpf,
  v_employee.date_hired    AS data_admissao,
  v_employee.date_birth    AS data_nascimento,
  v_employee.id_gender     AS id_gender,
  v_employee.id_marital_status AS id_marital_status,
  ISNULL(v_employee.np_char_3, v_employee.np_char_4) AS pis,
  v_locality.locality_state AS uf,
  v_locality.locality_name AS cidade,
  v_employee.entity_code   AS entity_code,
  v_employee.department_code AS department_code,
  v_employee.job_title_name AS funcao
FROM
  (v_enrollment_employee_iud RIGHT JOIN (((Employee RIGHT JOIN (Country AS Country_1 INNER JOIN (Country RIGHT JOIN (Marital_Status INNER JOIN (((((v_employee_iud INNER JOIN v_employee ON v_employee_iud.id_employee = v_employee.id_employee) INNER JOIN Gender ON v_employee.id_gender = Gender.id_gender) INNER JOIN Status ON v_employee.id_status = Status.id_status) INNER JOIN Employee_Group ON (v_employee.id_employee_group = Employee_Group.id_employee_group) AND (v_employee.id_employee_group = Employee_Group.id_employee_group)) INNER JOIN v_locality ON v_employee.birth_id_locality = v_locality.id_locality) ON Marital_Status.id_marital_status = v_employee.id_marital_status) ON Country.id_country = v_employee.citizenship_id_country) ON Country_1.id_country = v_locality.id_country) ON Employee.id_employee = v_employee.id_employee) INNER JOIN Virtual_Entity_Row ON v_employee_iud.t2_pk_country = Virtual_Entity_Row.id_virtual_entity_row) INNER JOIN Virtual_Entity_Row AS Virtual_Entity_Row_1 ON v_employee_iud.t2_pk_graduation = Virtual_Entity_Row_1.id_virtual_entity_row) ON v_enrollment_employee_iud.id_enrollment = v_employee.id_enrollment) LEFT JOIN Virtual_Entity_Row AS Virtual_Entity_Row_2 ON v_enrollment_employee_iud.t2_pk_termination = Virtual_Entity_Row_2.id_virtual_entity_row
WHERE v_employee.entity_code IN (${ENTITY_CODES.join(",")})
  AND v_enrollment_employee_iud.id_person = @idPerson
  AND (@idEnrollment IS NULL OR v_employee.id_enrollment = @idEnrollment)
-- Pessoa com vários vínculos (recontratação, outra entidade): prefere o ATIVO
-- e, entre os ativos, o que está no escopo do RH (não escola).
ORDER BY CASE WHEN v_employee.id_status = 128 THEN 0 ELSE 1 END,
         CASE WHEN v_employee.entity_code = '${ENTIDADE_EDUCACAO}'
               AND LTRIM(RTRIM(v_employee.department_code)) NOT IN (${SQL_DEPTOS_ESCRITORIO})
              THEN 1 ELSE 0 END,
         v_employee.date_hired DESC
`;

let _pool: Promise<mssql.ConnectionPool> | null = null;

/**
 * Pool de conexão preguiçoso (espelha getDatabase() em database.ts). Guarda a
 * promessa, não o pool pronto: chamadas simultâneas na 1ª conexão dividem o
 * mesmo pool em vez de abrir um cada. Se a conexão falhar, a próxima chamada
 * tenta de novo.
 */
function getMssql(): Promise<mssql.ConnectionPool> {
  _pool ??= conectarMssql().catch((error) => {
    _pool = null;
    throw error;
  });
  return _pool;
}

async function conectarMssql(): Promise<mssql.ConnectionPool> {
  const { mssql: config } = getApiConfig();

  const pool = new mssql.ConnectionPool({
    server: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    options: {
      encrypt: false,
      trustServerCertificate: true,
    },
    connectionTimeout: 5_000,
  });
  // Sem ouvinte, um erro numa conexão ociosa derrubaria o processo da API.
  pool.on("error", (error) => console.error("[mssql] erro no pool do APS:", error));

  return pool.connect();
}

/** Mantém só dígitos (ex.: "98101-0002" → "981010002"). */
function apenasDigitos(valor: string | null | undefined): string | null {
  if (!valor) return null;
  const limpo = valor.replace(/\D/g, "");
  return limpo || null;
}

/** Converte a data do legado para ISO "YYYY-MM-DD" (ou null). */
function paraDataISO(valor: Date | string | null | undefined): string | null {
  if (!valor) return null;
  const data = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(data.getTime())) return null;
  return data.toISOString().slice(0, 10);
}

/**
 * Separa "conta-dígito" (ex.: "03034691-2") em número (máx. 8 dígitos) e dígito.
 * Sem hífen, trata tudo como conta e o dígito fica null.
 */
function parseConta(account: string | null | undefined): {
  numeroConta: string | null;
  digitoConta: string | null;
} {
  if (!account) return { numeroConta: null, digitoConta: null };
  const [contaRaw, digitoRaw] = account.split("-");
  const numeroConta = (contaRaw ?? "").replace(/\D/g, "").slice(0, 8) || null;
  const digitoConta = digitoRaw
    ? (digitoRaw.replace(/[^0-9xX]/g, "")[0] ?? null)
    : null;
  return { numeroConta, digitoConta };
}

/**
 * Junta o código de matrícula do APS (enrollment_code) com o código da
 * entidade (entity_code) num único código, para preencher
 * users.codigo_aps_entidade (ex.: enrollment_code "12345" + entity_code
 * "164122" → "12345-164122"). Retorna null se faltar algum dos dois.
 * Trunca em 20 caracteres (limite da coluna, VARCHAR(20)).
 */
function montarCodigoApsEntidade(
  codigoAps: string | null,
  entityCode: string | null,
): string | null {
  if (!codigoAps || !entityCode) return null;
  return `${codigoAps}${entityCode}`.slice(0, 20);
}

/**
 * Busca um funcionário no banco legado pelo e-mail (apenas consulta).
 * Retorna null se: o legado está desabilitado, o e-mail não existe, ou o
 * funcionário não pertence às entidades da ACEAM.
 *
 * Alguns e-mails têm MAIS DE UM id_person em Person_Email no APS (cadastro
 * antigo/desligado + o atual, normalmente depois de uma transferência de
 * entidade) — escolher qualquer um (TOP 1 sem critério) podia trazer o
 * registro desligado e, como `sincronizarDadosLegado` corrige código
 * APS/entidade automaticamente no login, isso sobrescrevia o cadastro com
 * dado desatualizado (ex.: Davi Souza e Maria Batalha, nov/2026). Por isso,
 * entre os id_person de um mesmo e-mail, prioriza quem tem vínculo ATIVO
 * (id_status = 128) em qualquer entidade — desempate pelo id_person mais
 * recente.
 */
export async function buscarFuncionarioLegado(
  email: string,
): Promise<FuncionarioLegado | null> {
  const { mssql: config } = getApiConfig();

  if (!config.enabled) {
    return null;
  }

  const pool = await getMssql();

  // Passo 1: e-mail → id_person (entre duplicados, prioriza quem tem vínculo ativo).
  const emailRes = await pool
    .request()
    .input("email", mssql.VarChar, email)
    .query<{ id_person: number }>(
      `SELECT TOP 1 x.id_person
       FROM (SELECT DISTINCT id_person FROM Person_Email WHERE char_0 = @email) x
       ORDER BY
         (SELECT COUNT(*) FROM v_enrollment_employee_iud vi
          JOIN v_employee ve ON ve.id_enrollment = vi.id_enrollment
          WHERE vi.id_person = x.id_person AND ve.id_status = 128) DESC,
         x.id_person DESC`,
    );

  const idPerson = emailRes.recordset[0]?.id_person;
  if (!idPerson) {
    return null;
  }

  return buscarFuncionarioLegadoPorPessoa(idPerson);
}

/**
 * Dados de um funcionário pelo id_person do APS. Com `idEnrollment`, usa
 * exatamente aquele vínculo (sincronização: cria a partir do vínculo ativo
 * no escopo, não de um vínculo de escola ou antigo). Somente leitura.
 */
export async function buscarFuncionarioLegadoPorPessoa(
  idPerson: number,
  idEnrollment?: number,
): Promise<FuncionarioLegado | null> {
  const { mssql: config } = getApiConfig();
  if (!config.enabled) return null;
  const pool = await getMssql();

  // id_person (+ vínculo) → dados do funcionário.
  const empRes = await pool
    .request()
    .input("idPerson", mssql.Int, idPerson)
    .input("idEnrollment", mssql.Int, idEnrollment ?? null)
    .query<{
      nome: string;
      Cod_APS: string | null;
      cpf: string | null;
      data_admissao: Date | string | null;
      data_nascimento: Date | string | null;
      id_gender: number | null;
      id_marital_status: number | null;
      pis: string | null;
      uf: string | null;
      cidade: string | null;
      entity_code: string | null;
      department_code: string | null;
      funcao: string | null;
    }>(QUERY_EMPLOYEE);

  const emp = empRes.recordset[0];
  if (!emp) {
    return null;
  }

  // Dados bancários (Person_Bank_Account + v_bank): pega a conta principal
  // (maior percentual → mais recente). account_number = "<conta>-<dígito>".
  const bancoRes = await pool
    .request()
    .input("idPerson", mssql.Int, idPerson)
    .query<{ numero_banco: string | null; account_number: string | null }>(
      `SELECT TOP 1 vb.bank_code AS numero_banco, pba.account_number
       FROM Person_Bank_Account pba
       JOIN v_bank vb ON vb.id_bank = pba.Id_bank
       WHERE pba.id_person = @idPerson
       ORDER BY pba.percentage DESC, pba.id_bank_account DESC`,
    );

  const banco = bancoRes.recordset[0];
  const { numeroConta, digitoConta } = parseConta(banco?.account_number);

  // Telefone (Person_Phone): char_0 = DDD, char_1 = número.
  const telRes = await pool
    .request()
    .input("idPerson", mssql.Int, idPerson)
    .query<{ char_0: string | null; char_1: string | null }>(
      `SELECT TOP 1 char_0, char_1 FROM Person_Phone
       WHERE id_person = @idPerson AND char_1 IS NOT NULL
       ORDER BY id_phone DESC`,
    );

  const tel = telRes.recordset[0];
  const telefoneDigitos = tel
    ? apenasDigitos(`${tel.char_0 ?? ""}${tel.char_1 ?? ""}`)
    : null;
  // O front usa a máscara +55 (DDD) ... — prefixa o país (Brasil) quando o
  // legado traz só DDD + número (≤ 11 dígitos).
  const telefone =
    telefoneDigitos && telefoneDigitos.length <= 11
      ? `55${telefoneDigitos}`
      : telefoneDigitos;

  return {
    nome: emp.nome,
    cpf: apenasDigitos(emp.cpf),
    telefone,
    dataAdmissao: paraDataISO(emp.data_admissao),
    dataNascimento: paraDataISO(emp.data_nascimento),
    sexo: mapearSexo(emp.id_gender),
    estadoCivilCodigo: mapearEstadoCivil(emp.id_marital_status),
    cidade: emp.cidade?.trim() || null,
    uf: emp.uf?.trim() || null,
    pis: apenasDigitos(emp.pis),
    numeroBanco: banco?.numero_banco?.trim() || null,
    numeroConta,
    digitoConta,
    entidade: emp.entity_code ?? null,
    departamento: emp.department_code ?? null,
    funcao: emp.funcao?.trim() || null,
    codigoAps: emp.Cod_APS?.trim() || null,
    codigoApsEntidade: montarCodigoApsEntidade(
      emp.Cod_APS?.trim() || null,
      emp.entity_code ?? null,
    ),
  };
}

/** Um vínculo (matrícula) de uma pessoa no APS — exibido no preview técnico. */
export interface VinculoAps {
  idEnrollment: number;
  matricula: string | null;
  entidadeCodigo: string | null;
  entidadeNome: string | null;
  /**
   * Código APS + entidade (ex.: "1046164122") — identificador ÚNICO do
   * vínculo (o código APS sozinho se repete entre entidades). Mesmo formato
   * de users.codigo_aps_entidade.
   */
  chave: string | null;
  /** Vínculo no escopo do RH: entidade ACEAM e, na 164122, só os deptos 101/102. */
  noEscopo: boolean;
  /** Por que está fora do escopo (null quando noEscopo). */
  motivoForaEscopo: "FORA_ACEAM" | "ESCOLA" | null;
  status: string | null; // "A" ativo / "I" inativo
  dataAdmissao: string | null;
  dataDemissao: string | null;
  departamentoCodigo: string | null;
  departamento: string | null;
  funcao: string | null;
  cpf: string | null;
}

/**
 * Situação de um e-mail corporativo no APS — ver listarFuncionariosApsPorEmail.
 * `noEscopo` = a pessoa tem algum vínculo (ativo ou não) no escopo do RH;
 * quem só tem vínculo de escola/fora da ACEAM é descartado na sincronização.
 * `ativo` = tem vínculo ATIVO no escopo; senão, `dataDemissao` é a maior data
 * de demissão desses vínculos. `vinculos` traz TODOS os vínculos da pessoa
 * (inclusive escola e fora da ACEAM) pro admin conferir.
 */
export interface SituacaoFuncionarioAps {
  email: string;
  nome: string;
  idPerson: number;
  noEscopo: boolean;
  ativo: boolean;
  dataDemissao: string | null;
  vinculos: VinculoAps[];
}

/**
 * Lista todos os e-mails @adventistas.org do APS de pessoas com algum vínculo
 * nas entidades da ACEAM, com escopo, situação (ativo/demitido) e todos os
 * vínculos — base do preview de sincronização de funcionários
 * (lib/sincronizacaoFuncionarios.ts). Somente leitura.
 */
export async function listarFuncionariosApsPorEmail(): Promise<SituacaoFuncionarioAps[]> {
  const { mssql: config } = getApiConfig();
  if (!config.enabled) {
    throw new MssqlIndisponivelError("Integração com o sistema legado (APS) está desabilitada.");
  }

  type Linha = {
    email: string;
    id_person: number;
    nome: string;
    id_enrollment: number;
    enrollment_code: string | null;
    entity_code: string | null;
    entity_name: string | null;
    status_code: string | null;
    date_hired: Date | string | null;
    date_termination: Date | string | null;
    department_code: string | null;
    department_name: string | null;
    job_title_name: string | null;
    code_national: string | null;
    no_escopo: number;
  };
  let linhas: Linha[];
  try {
    const pool = await getMssql();
    const res = await pool.request().query<Linha>(
      `SELECT DISTINCT
          LOWER(LTRIM(RTRIM(pe.char_0))) AS email,
          vi.id_person,
          ve.name_full       AS nome,
          ve.id_enrollment,
          ve.enrollment_code,
          ve.entity_code,
          ve.entity_name,
          ve.status_code,
          ve.date_hired,
          ve.date_termination,
          ve.department_code,
          ve.department_name,
          ve.job_title_name,
          ve.code_national,
          CASE WHEN ${sqlVinculoNoEscopo("ve")} THEN 1 ELSE 0 END AS no_escopo
       FROM Person_Email pe
       JOIN v_enrollment_employee_iud vi ON vi.id_person = pe.id_person
       JOIN v_employee ve                ON ve.id_enrollment = vi.id_enrollment
       WHERE pe.char_0 LIKE '%@adventistas.org'
         AND pe.id_person IN (
           SELECT vi2.id_person
           FROM v_enrollment_employee_iud vi2
           JOIN v_employee ve2 ON ve2.id_enrollment = vi2.id_enrollment
           WHERE ve2.entity_code IN (${ENTITY_CODES.join(",")})
         )`,
    );
    linhas = res.recordset;
  } catch {
    throw new MssqlIndisponivelError("Não foi possível conectar ao sistema legado (APS).");
  }

  const aceam = new Set(ENTITY_CODES.map(String));
  const porEmail = new Map<string, SituacaoFuncionarioAps>();
  for (const l of linhas) {
    let p = porEmail.get(l.email);
    if (!p) {
      p = { email: l.email, nome: l.nome?.trim() ?? "", idPerson: l.id_person, noEscopo: false, ativo: false, dataDemissao: null, vinculos: [] };
      porEmail.set(l.email, p);
    }
    if (p.vinculos.some((v) => v.idEnrollment === l.id_enrollment)) continue;
    const entidade = l.entity_code?.trim() || null;
    const matricula = l.enrollment_code?.trim() || null;
    const noEscopo = l.no_escopo === 1;
    p.vinculos.push({
      idEnrollment: l.id_enrollment,
      matricula,
      entidadeCodigo: entidade,
      entidadeNome: l.entity_name?.trim() || null,
      chave: montarCodigoApsEntidade(matricula, entidade),
      noEscopo,
      motivoForaEscopo: noEscopo ? null : aceam.has(entidade ?? "") ? "ESCOLA" : "FORA_ACEAM",
      status: l.status_code?.trim() || null,
      dataAdmissao: paraDataISO(l.date_hired),
      dataDemissao: paraDataISO(l.date_termination),
      departamentoCodigo: l.department_code?.trim() || null,
      departamento: l.department_name?.trim() || null,
      funcao: l.job_title_name?.trim() || null,
      cpf: apenasDigitos(l.code_national),
    });
  }

  for (const p of porEmail.values()) {
    const noEscopo = p.vinculos.filter((v) => v.noEscopo);
    p.noEscopo = noEscopo.length > 0;
    p.ativo = noEscopo.some((v) => v.status === "A");
    p.dataDemissao = p.ativo
      ? null
      : noEscopo.map((v) => v.dataDemissao).filter((d): d is string => !!d).sort().at(-1) ?? null;
    p.vinculos.sort((x, y) => (x.status === y.status ? (y.dataAdmissao ?? "").localeCompare(x.dataAdmissao ?? "") : x.status === "A" ? -1 : 1));
  }
  return [...porEmail.values()];
}

/** Um evento de férias (S-2230, motivo 15) vindo do eSocial. */
export interface FeriasEsocialLegado {
  idEvento: number;
  matricula: string | null;
  dataInicio: string | null; // ISO "YYYY-MM-DD"
  dataFim: string | null; // ISO "YYYY-MM-DD" (pode ser null — ver skip em sincronizarFeriasLegado)
}

/**
 * Busca somente o último período de férias já encerrado no APS, por CPF.
 * Ordena pelo fim do período (não pela ordem de transmissão); retificações
 * do mesmo período usam o maior id_evento como desempate. Somente leitura.
 */
export async function buscarUltimaFeriasEsocial(
  cpf: string,
): Promise<FeriasEsocialLegado | null> {
  const { mssql: config } = getApiConfig();
  if (!config.enabled || !cpf) return null;

  const pool = await getMssql();
  const res = await pool
    .request()
    .input("cpf", mssql.VarChar, cpf)
    .query<{
      id_evento: number;
      matricula: string | null;
      inicio: Date | string | null;
      fim: Date | string | null;
    }>(
      `SELECT TOP 1
          e.id_evento,
          e.xml_envio.value('(//matricula)[1]',   'varchar(60)') AS matricula,
          e.xml_envio.value('(//dtIniAfast)[1]',  'date')        AS inicio,
          e.xml_envio.value('(//dtTermAfast)[1]', 'date')        AS fim
       FROM dbo.eSocial_Eventos e
       WHERE e.cod_layout = 'S2230'
         AND e.exclusao = 0
         AND e.xml_envio.value('(//codMotAfast)[1]', 'varchar(2)') = '15'
         AND e.xml_envio.value('(//cpfTrab)[1]',     'varchar(14)') = @cpf
         AND e.xml_envio.value('(//dtIniAfast)[1]',  'date') > '1900-01-01'
         AND e.xml_envio.exist('//dtTermAfast[1]') = 1
         AND e.xml_envio.value('(//dtTermAfast)[1]', 'date')
             >= e.xml_envio.value('(//dtIniAfast)[1]', 'date')
         AND e.xml_envio.value('(//dtTermAfast)[1]', 'date') < CAST(GETDATE() AS date)
       ORDER BY fim DESC, inicio DESC, e.id_evento DESC`,
    );

  const r = res.recordset[0];
  if (!r) return null;

  return {
    idEvento: r.id_evento,
    matricula: r.matricula?.trim() || null,
    dataInicio: paraDataISO(r.inicio),
    dataFim: paraDataISO(r.fim),
  };
}

/**
 * Uma férias AGENDADA (ainda não realizada) no APS, vinda do pagamento de
 * férias previsto (TEMP_Payment), não do eSocial — diferente de
 * FeriasEsocialLegado: isso é um lançamento de folha (pode mudar até lá), não
 * um evento regulatório já transmitido. Ver sincronizarFeriasAgendadaLegado
 * em lib/ferias.ts: vira ferias_solicitacoes (APROVADO), dedupada por
 * `idPagamento` (ferias_solicitacoes.legado_pagamento_id).
 */
export interface FeriasAgendadaLegado {
  /**
   * De onde veio: PAGAMENTO (TEMP_Payment) ou AGENDA (agenda de férias,
   * Virtual_Relationship_Row 143982 "AGENDA_FERIAS"). As duas fontes quase
   * não se repetem (nov/2026: 20 no pagamento, 65 na agenda, 4 em comum).
   */
  fonte: "PAGAMENTO" | "AGENDA";
  /** tp.id_payment (só PAGAMENTO) → ferias_solicitacoes.legado_pagamento_id. */
  idPagamento: number | null;
  /**
   * "<id_virtual_relationship_row>/<período 1..3>" (só AGENDA). A agenda não
   * tem id por período; a linha é reescrita no lugar quando o DP muda as
   * datas, então essa chave fica estável e identifica a solicitação.
   */
  chaveAgenda: string | null;
  dataInicio: string; // ISO "YYYY-MM-DD"
  dataFim: string; // ISO "YYYY-MM-DD"
  diasGozo: number;
  diasAbono: number;
  dataPagamento: string | null; // ISO "YYYY-MM-DD"
}

/**
 * Busca férias já agendadas (futuras) no APS, por CPF — duas fontes, não o
 * eSocial (que só confirma a folga depois de encerrada):
 *   1) pagamento de férias previsto (dbo.TEMP_Payment, id_type_payment 98628);
 *   2) agenda de férias (dbo.Virtual_Relationship_Row 143982, até 3 períodos
 *      por matrícula: datetime_1..3 início, int_1..3 dias).
 * Pagamento vem primeiro — se os dois trazem o mesmo período, a
 * sincronização fica com o do pagamento (o da agenda cai na sobreposição).
 * Somente leitura.
 */
export async function buscarFeriasAgendadasLegado(
  cpf: string,
): Promise<FeriasAgendadaLegado[]> {
  const { mssql: config } = getApiConfig();
  if (!config.enabled || !cpf) return [];

  const pool = await getMssql();

  // CPF → matrícula (id_enrollment), pra filtrar pagamento/agenda pela
  // pessoa. Uma mesma pessoa pode ter vários vínculos (entidades/históricos)
  // no legado — filtra pelas entidades da ACEAM (igual a QUERY_EMPLOYEE e
  // buscarQualificacoesLegado) e prioriza o vínculo ATIVO (id_status 128,
  // ver dbo.Status), senão TOP 1 pode pegar um vínculo antigo/encerrado.
  // Filtra por id_enrollment (não pelo código da matrícula, que se repete
  // entre entidades diferentes).
  const empRes = await pool
    .request()
    .input("cpf", mssql.VarChar, cpf)
    .query<{ id_enrollment: number }>(
      `SELECT TOP 1 v_employee.id_enrollment
       FROM v_employee
       WHERE v_employee.code_national = @cpf
         AND v_employee.entity_code IN (${ENTITY_CODES.join(",")})
       ORDER BY CASE WHEN v_employee.id_status = 128 THEN 0 ELSE 1 END`,
    );
  const idEnrollment = empRes.recordset[0]?.id_enrollment;
  if (!idEnrollment) return [];

  const res = await pool
    .request()
    .input("idEnrollment", mssql.Int, idEnrollment)
    .query<{
      id_payment: number;
      ferias_inicio: Date | string;
      ferias_fim: Date | string;
      dias_gozo: number;
      dias_abono: number | null;
      data_pagamento: Date | string | null;
    }>(
      `SELECT
          tp.id_payment                                       AS id_payment,
          CAST(tp.datetime_2 AS date)                         AS ferias_inicio,
          CAST(DATEADD(DAY, tp.int_1 - 1, tp.datetime_2) AS date) AS ferias_fim,
          tp.int_1                                            AS dias_gozo,
          ISNULL(tp.int_0, 0)                                 AS dias_abono,
          CAST(tp.datetime_0 AS date)                         AS data_pagamento
       FROM dbo.TEMP_Payment tp WITH (NOLOCK)
       WHERE tp.id_type_payment = 98628
         AND tp.id_enrollment = @idEnrollment
         AND tp.datetime_2 >= CAST(GETDATE() AS date)
       ORDER BY tp.datetime_2`,
    );

  const pagamentos: FeriasAgendadaLegado[] = res.recordset.map((r) => ({
    fonte: "PAGAMENTO",
    idPagamento: r.id_payment,
    chaveAgenda: null,
    dataInicio: paraDataISO(r.ferias_inicio)!,
    dataFim: paraDataISO(r.ferias_fim)!,
    diasGozo: r.dias_gozo,
    diasAbono: r.dias_abono ?? 0,
    dataPagamento: paraDataISO(r.data_pagamento),
  }));

  // Agenda de férias: T1_pk = id_enrollment (bigint). Abono do período em
  // int_4..6 (int_6 é do 3º período).
  const agendaRes = await pool
    .request()
    .input("idEnrollment", mssql.BigInt, idEnrollment)
    .query<{
      id_row: number | string;
      periodo: number;
      ferias_inicio: Date | string;
      ferias_fim: Date | string;
      dias: number;
      abono_dias: number | null;
    }>(
      `SELECT
          vr.id_virtual_relationship_row                       AS id_row,
          ag.periodo,
          CAST(ag.inicio AS date)                              AS ferias_inicio,
          CAST(DATEADD(DAY, ag.dias - 1, ag.inicio) AS date)   AS ferias_fim,
          ag.dias,
          ag.abono_dias
       FROM dbo.Virtual_Relationship_Row vr WITH (NOLOCK)
       CROSS APPLY (VALUES
           (1, vr.datetime_1, vr.int_1, vr.int_4),
           (2, vr.datetime_2, vr.int_2, vr.int_5),
           (3, vr.datetime_3, vr.int_3, vr.int_6)
       ) ag (periodo, inicio, dias, abono_dias)
       WHERE vr.id_virtual_relationship = 143982
         AND vr.T1_pk = @idEnrollment
         AND ag.inicio >= CAST(GETDATE() AS date)
         AND ag.dias > 0
       ORDER BY ag.inicio`,
    );

  const agenda: FeriasAgendadaLegado[] = agendaRes.recordset.map((r) => ({
    fonte: "AGENDA",
    idPagamento: null,
    chaveAgenda: `${r.id_row}/${r.periodo}`,
    dataInicio: paraDataISO(r.ferias_inicio)!,
    dataFim: paraDataISO(r.ferias_fim)!,
    diasGozo: r.dias,
    diasAbono: r.abono_dias ?? 0,
    dataPagamento: null,
  }));

  return [...pagamentos, ...agenda];
}

/**
 * Mesma informação de `buscarFeriasAgendadasLegado`, mas pra TODO MUNDO nas
 * entidades em escopo de uma vez (2 round-trips no total, não N) — usado pra
 * comparar, na Visão Geral de férias, se uma solicitação já aprovada
 * internamente bate com o que o RH já lançou no APS (ver anexarSituacaoAps em
 * lib/ferias.ts). Diferente da versão por CPF, aqui o vínculo (id_enrollment)
 * já vem direto de cada linha do pagamento/agenda — sem a ambiguidade de
 * "qual vínculo escolher pra esse CPF" (não precisa do `id_status = 128`).
 * Agrupado por CPF (`code_national`) em JS. Somente leitura.
 */
export async function buscarFeriasAgendadasLegadoEmLote(): Promise<
  Map<string, FeriasAgendadaLegado[]>
> {
  const { mssql: config } = getApiConfig();
  if (!config.enabled) return new Map();

  const pool = await getMssql();

  const res = await pool.request().query<{
    cpf: string | null;
    id_payment: number;
    ferias_inicio: Date | string;
    ferias_fim: Date | string;
    dias_gozo: number;
    dias_abono: number | null;
    data_pagamento: Date | string | null;
  }>(
    `SELECT
        ve.code_national                                    AS cpf,
        tp.id_payment                                       AS id_payment,
        CAST(tp.datetime_2 AS date)                         AS ferias_inicio,
        CAST(DATEADD(DAY, tp.int_1 - 1, tp.datetime_2) AS date) AS ferias_fim,
        tp.int_1                                            AS dias_gozo,
        ISNULL(tp.int_0, 0)                                 AS dias_abono,
        CAST(tp.datetime_0 AS date)                         AS data_pagamento
     FROM dbo.TEMP_Payment tp WITH (NOLOCK)
     JOIN v_employee ve ON ve.id_enrollment = tp.id_enrollment
     WHERE tp.id_type_payment = 98628
       AND ve.entity_code IN (${ENTITY_CODES.join(",")})
       AND tp.datetime_2 >= DATEADD(DAY, -60, CAST(GETDATE() AS date))`,
  );

  const agendaRes = await pool.request().query<{
    cpf: string | null;
    id_row: number | string;
    periodo: number;
    ferias_inicio: Date | string;
    ferias_fim: Date | string;
    dias: number;
    abono_dias: number | null;
  }>(
    `SELECT
        ve.code_national                                     AS cpf,
        vr.id_virtual_relationship_row                       AS id_row,
        ag.periodo,
        CAST(ag.inicio AS date)                              AS ferias_inicio,
        CAST(DATEADD(DAY, ag.dias - 1, ag.inicio) AS date)   AS ferias_fim,
        ag.dias,
        ag.abono_dias
     FROM dbo.Virtual_Relationship_Row vr WITH (NOLOCK)
     JOIN v_employee ve ON ve.id_enrollment = vr.T1_pk
     CROSS APPLY (VALUES
         (1, vr.datetime_1, vr.int_1, vr.int_4),
         (2, vr.datetime_2, vr.int_2, vr.int_5),
         (3, vr.datetime_3, vr.int_3, vr.int_6)
     ) ag (periodo, inicio, dias, abono_dias)
     WHERE vr.id_virtual_relationship = 143982
       AND ve.entity_code IN (${ENTITY_CODES.join(",")})
       AND ag.inicio >= DATEADD(DAY, -60, CAST(GETDATE() AS date))
       AND ag.dias > 0`,
  );

  const porCpf = new Map<string, FeriasAgendadaLegado[]>();
  function adicionar(cpf: string | null, item: FeriasAgendadaLegado) {
    const chave = cpf?.replace(/\D/g, "") ?? "";
    if (chave.length !== 11) return;
    const atual = porCpf.get(chave) ?? [];
    atual.push(item);
    porCpf.set(chave, atual);
  }

  for (const r of res.recordset) {
    adicionar(r.cpf, {
      fonte: "PAGAMENTO",
      idPagamento: r.id_payment,
      chaveAgenda: null,
      dataInicio: paraDataISO(r.ferias_inicio)!,
      dataFim: paraDataISO(r.ferias_fim)!,
      diasGozo: r.dias_gozo,
      diasAbono: r.dias_abono ?? 0,
      dataPagamento: paraDataISO(r.data_pagamento),
    });
  }
  for (const r of agendaRes.recordset) {
    adicionar(r.cpf, {
      fonte: "AGENDA",
      idPagamento: null,
      chaveAgenda: `${r.id_row}/${r.periodo}`,
      dataInicio: paraDataISO(r.ferias_inicio)!,
      dataFim: paraDataISO(r.ferias_fim)!,
      diasGozo: r.dias,
      diasAbono: r.abono_dias ?? 0,
      dataPagamento: null,
    });
  }

  return porCpf;
}

/** Um curso/formação (catálogo CURSO, entidade virtual 98664) do legado. */
export interface CursoLegado {
  /** T2_pk — id do curso no catálogo CURSO (98664). Chave de dedup/origem. */
  idCurso: number;
  nome: string;
  /** Instituição de ensino (char_2). */
  instituicao: string | null;
  /** Data de conclusão (datetime_0), ISO "YYYY-MM-DD". */
  conclusao: string | null;
}

/** Formação acadêmica de um funcionário vinda do legado (EAV/virtual). */
export interface QualificacoesLegado {
  idEmployee: number;
  /** Grau de instrução — 1 valor-resumo por pessoa (relacionamento 98695). */
  escolaridade: string | null;
  /** Cursos/formações — 0..N por pessoa (relacionamento 98694). */
  cursos: CursoLegado[];
}

/**
 * Busca a formação acadêmica de um funcionário no legado, pelo CPF — banco
 * EAV/virtual (v_virtual_relationship_row + v_virtual_entity_row), chave
 * T1_pk = id_employee. Resolve CPF → id_employee via `v_employee.code_national`
 * (mesma `v_employee` de `QUERY_EMPLOYEE`, filtrando pelas entidades da
 * ACEAM). Ver sincronizarQualificacoesLegado em lib/qualificacoes-legado.ts.
 * Somente leitura.
 */
export async function buscarQualificacoesLegado(
  cpf: string,
): Promise<QualificacoesLegado | null> {
  const { mssql: config } = getApiConfig();
  if (!config.enabled || !cpf) return null;

  const pool = await getMssql();

  // CPF → id_employee.
  const empRes = await pool
    .request()
    .input("cpf", mssql.VarChar, cpf)
    .query<{ id_employee: number }>(
      `SELECT TOP 1 v_employee.id_employee
       FROM v_employee
       WHERE v_employee.code_national = @cpf
         AND v_employee.entity_code IN (${ENTITY_CODES.join(",")})`,
    );
  const idEmployee = empRes.recordset[0]?.id_employee;
  if (!idEmployee) return null;

  // Escolaridade: EMPLOYEE/GRAU_INSTRUCAO (relacionamento 98695, catálogo 98663).
  const escRes = await pool
    .request()
    .input("idEmployee", mssql.Int, idEmployee)
    .query<{ escolaridade: string }>(
      `SELECT grau.name AS escolaridade
       FROM v_virtual_relationship_row r
       JOIN v_virtual_entity_row grau
            ON grau.id_virtual_entity = 98663
           AND grau.id_virtual_entity_row = r.T2_pk
       WHERE r.id_virtual_relationship = 98695
         AND r.T1_pk = @idEmployee`,
    );

  // Cursos: EMPLOYEE/CURSO (relacionamento 98694, catálogo 98664).
  // Instituição = char_2 (char_1 não é a coluna certa — confirmado: char_2
  // vem preenchida em 994/1007 linhas do legado inteiro, char_1 em só 7).
  const cursosRes = await pool
    .request()
    .input("idEmployee", mssql.Int, idEmployee)
    .query<{
      id_curso: number;
      curso: string;
      instituicao: string | null;
      conclusao: Date | string | null;
    }>(
      `SELECT
          r.T2_pk AS id_curso,
          curso.name AS curso,
          r.char_2 AS instituicao,
          r.datetime_0 AS conclusao
       FROM v_virtual_relationship_row r
       JOIN v_virtual_entity_row curso
            ON curso.id_virtual_entity = 98664
           AND curso.id_virtual_entity_row = r.T2_pk
       WHERE r.id_virtual_relationship = 98694
         AND r.T1_pk = @idEmployee
       ORDER BY r.datetime_0`,
    );

  return {
    idEmployee,
    escolaridade: escRes.recordset[0]?.escolaridade?.trim() || null,
    cursos: cursosRes.recordset.map((r) => ({
      idCurso: r.id_curso,
      nome: r.curso,
      instituicao: r.instituicao?.trim() || null,
      conclusao: paraDataISO(r.conclusao),
    })),
  };
}

/** Um feriado (nacional, estadual ou municipal) vindo do legado (Locality_Holiday). */
export interface FeriadoLegado {
  data: string; // ISO "YYYY-MM-DD"
  nome: string;
  tipo: "NACIONAL" | "ESTADUAL" | "MUNICIPAL";
}

/**
 * Lista os feriados de um ano cadastrados manualmente pelo DP no legado
 * (tabela `Locality_Holiday`, nos 3 níveis geográficos da ACEAM — Brasil, AM
 * e Manaus, ver `LOCALIDADES_ACEAM`). Somente leitura. Lança
 * `MssqlIndisponivelError` se o legado estiver desabilitado ou inacessível —
 * a rota converte isso em 503.
 */
export async function listarFeriadosLegado(ano: number): Promise<FeriadoLegado[]> {
  const { mssql: config } = getApiConfig();

  if (!config.enabled) {
    throw new MssqlIndisponivelError(
      "Integração com o sistema legado (APS) está desabilitada.",
    );
  }

  try {
    const pool = await getMssql();
    const porLocalidade = new Map(LOCALIDADES_ACEAM.map((l) => [l.id, l.tipo]));
    const request = pool.request().input("ano", mssql.Int, ano);
    LOCALIDADES_ACEAM.forEach((l, i) => request.input(`idLocality${i}`, mssql.Int, l.id));

    const res = await request.query<{
      id_locality: number;
      date: Date | string;
      description: string;
    }>(
      `SELECT id_locality, date, description FROM Locality_Holiday
       WHERE id_locality IN (${LOCALIDADES_ACEAM.map((_, i) => `@idLocality${i}`).join(", ")})
         AND YEAR(date) = @ano`,
    );

    return res.recordset
      .map((r) => ({
        data: paraDataISO(r.date),
        nome: r.description?.trim() ?? "",
        tipo: porLocalidade.get(r.id_locality) ?? "MUNICIPAL",
      }))
      .filter((f): f is FeriadoLegado => Boolean(f.data && f.nome));
  } catch (error) {
    if (error instanceof MssqlIndisponivelError) throw error;
    throw new MssqlIndisponivelError(
      "Não foi possível conectar ao sistema legado (APS).",
    );
  }
}
