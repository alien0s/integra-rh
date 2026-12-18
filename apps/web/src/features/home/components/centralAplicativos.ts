import {
  BarChart3,
  BookOpen,
  Briefcase,
  Building2,
  Calculator,
  CalendarDays,
  Car,
  ClipboardList,
  Cloud,
  Clock,
  FileSearch,
  FileText,
  Globe,
  GraduationCap,
  HandCoins,
  Headphones,
  HeartPulse,
  Landmark,
  LayoutGrid,
  Mail,
  Monitor,
  Network,
  Package,
  PenLine,
  Presentation,
  Receipt,
  School,
  Scale,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Stethoscope,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'

export interface AppCentral {
  /** Identificador único (usado como key no React). */
  id: string
  nome: string
  /** Frase curta dizendo pra que serve. */
  descricao: string
  url: string
  /** Ícone usado quando não tem logo (ou quando a logo não carrega). */
  icon: LucideIcon
  /** Cor de fundo (hex) do ícone, na cor da marca. Sem ela, usa a cor do setor. */
  corMarca?: string
  /**
   * Caminho da logo, ex.: '/apps/dracma.png' (arquivo em apps/web/public/apps/).
   * Se o arquivo não existir, cai no ícone automaticamente.
   */
  logo?: string
}

export interface SetorCentral {
  id: string
  nome: string
  icon: LucideIcon
  /** Classes Tailwind do ícone do setor (fundo + cor), claro e escuro. */
  cor: string
  apps: AppCentral[]
}

export const SETORES_CENTRAL: SetorCentral[] = [
  {
    id: 'rh',
    nome: 'Recursos Humanos',
    icon: Users,
    cor: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-900/50 dark:text-indigo-400',
    apps: [
      {
        id: 'rh-online',
        nome: 'RH Online',
        descricao: 'Gestão de recursos humanos',
        url: 'https://rh-online.sdasystems.org/',
        icon: Users,
        logo: '/apps/rh-online.png',
      },
      {
        id: 'siga',
        nome: 'SIGA',
        descricao: 'Sistema integrado de gestão',
        url: 'https://siga.sdasystems.org/',
        icon: LayoutGrid,
        logo: '/apps/siga.jpg',
      },
      {
        id: 'ponto',
        nome: 'Ponto',
        descricao: 'Controle de frequência',
        url: 'https://stou.ifractal.com.br/adv/login.php',
        icon: Clock,
        corMarca: '#ca8a04',
      },
    ],
  },
  {
    id: 'contabilidade',
    nome: 'Contabilidade',
    icon: Calculator,
    cor: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/50 dark:text-emerald-400',
    apps: [
      {
        id: 'dracma',
        nome: 'Dracma',
        descricao: 'Sistema de contabilidade',
        url: 'https://dracma.sdasystems.org/',
        icon: Calculator,
        logo: '/apps/dracma.png',
      },
      {
        id: 'estoque',
        nome: 'Estoque',
        descricao: 'Controle de almoxarifado',
        url: 'https://estoque.eventodaigreja.com.br/login',
        icon: Package,
        logo: '/apps/estoque.svg',
      },
      {
        id: 'evento-igreja',
        nome: 'Evento da Igreja',
        descricao: 'Gestão de eventos',
        url: 'https://gestao.eventodaigreja.com.br/login',
        icon: CalendarDays,
        corMarca: '#db2777',
      },
      {
        id: 'santander',
        nome: 'Santander',
        descricao: 'Internet banking',
        url: 'https://www.santander.com.br/',
        icon: Landmark,
        corMarca: '#ec0000',
      },
      {
        id: 'bradesco',
        nome: 'Bradesco',
        descricao: 'Internet banking',
        url: 'https://www.ne12.bradesconetempresa.b.br/ibpjlogin/login.jsf',
        icon: Landmark,
        corMarca: '#cc0000',
      },
      {
        id: 'aans',
        nome: 'AANS',
        descricao: 'Assistência e administração',
        url: 'https://aans.sdasystems.org/app/entity-selection',
        icon: Receipt,
        logo: '/apps/aans.png',
      },
    ],
  },
  {
    id: 'educacao',
    nome: 'Educação',
    icon: GraduationCap,
    cor: 'bg-sky-100 text-sky-600 dark:bg-sky-900/50 dark:text-sky-400',
    apps: [
      {
        id: '7edu',
        nome: '7EDU',
        descricao: 'Portal educação adventista',
        url: 'https://7edu-br.educadventista.org/',
        icon: GraduationCap,
        logo: '/apps/7edu.png',
      },
      {
        id: 'hub',
        nome: 'HUB',
        descricao: 'Hub educacional',
        url: 'https://hub-br.eaportal.org/',
        icon: School,
        logo: '/apps/hub.png',
      },
      {
        id: 'eaportal',
        nome: 'EAportal',
        descricao: 'Portal de acesso EAD',
        url: 'https://login.eaportal.org/',
        icon: BookOpen,
        logo: '/apps/eaportal.png',
      },
    ],
  },
  {
    id: 'escritorio',
    nome: 'Escritório',
    icon: Building2,
    cor: 'bg-amber-100 text-amber-600 dark:bg-amber-900/50 dark:text-amber-400',
    apps: [
      {
        id: 'fortec',
        nome: 'Fortec',
        descricao: 'Sistema Fortec',
        url: 'https://fortec.unb.org.br/',
        icon: ShieldCheck,
        corMarca: '#1d6fdb',
      },
      {
        id: '7adv',
        nome: '7 ADV',
        descricao: 'Tesouraria de igrejas e auditoria',
        url: 'https://apps.powerapps.com/play/e/9f4ae611-d59c-ec5f-9fcd-658c9cc3fce6/a/68ba4f44-c7e8-4570-afd5-25cb00a6baa9?tenantId=01ee7ae0-42ba-41a5-bb7b-8d4af8db7f07',
        icon: Landmark,
        corMarca: '#059669',
      },
      {
        id: 'veiculos',
        nome: 'Veículos',
        descricao: 'Controle de frota',
        url: 'https://apps.powerapps.com/play/e/9f4ae611-d59c-ec5f-9fcd-658c9cc3fce6/a/4234c8ff-7087-49e1-ae89-f796f29abe58?tenantId=01ee7ae0-42ba-41a5-bb7b-8d4af8db7f07&hint=75599a0e-d7fc-4af3-b91c-8379f2e8fe7d',
        icon: Car,
        corMarca: '#6b7280',
      },
      {
        id: 'auditorio',
        nome: 'Gestão de Auditório',
        descricao: 'Reserva e controle de auditório',
        url: 'https://script.google.com/a/macros/7unob.org/s/AKfycbyrv_HhNRPVRmzfUCW8f6XLTLudSbiUWrZce6WcyBqQSL_n08sBUiPdOhgCF4SRclXW/exec',
        icon: Presentation,
        corMarca: '#7c3aed',
      },
    ],
  },
  {
    id: 'remessa',
    nome: 'Remessa',
    icon: Send,
    cor: 'bg-orange-100 text-orange-600 dark:bg-orange-900/50 dark:text-orange-400',
    apps: [
      {
        id: 'subvencoes',
        nome: 'Subvenções',
        descricao: 'Gestão de subvenções',
        url: 'https://apps.powerapps.com/play/e/9f4ae611-d59c-ec5f-9fcd-658c9cc3fce6/a/c975dc19-02fb-4116-b70a-07f349306516?tenantId=01ee7ae0-42ba-41a5-bb7b-8d4af8db7f07&hint=c10f5dc7-fd25-4932-ac23-4c6ea995c8dc',
        icon: HandCoins,
        corMarca: '#0ea5e9',
      },
      {
        id: 'acms-remessa',
        nome: 'ACMS',
        descricao: 'Portal ACMS',
        url: 'https://www.acmsnet.org/',
        icon: Network,
        logo: '/apps/acms.png',
      },
    ],
  },
  {
    id: 'dp',
    nome: 'Departamento Pessoal',
    icon: Briefcase,
    cor: 'bg-rose-100 text-rose-600 dark:bg-rose-900/50 dark:text-rose-400',
    apps: [
      {
        id: 'abm',
        nome: 'ABM',
        descricao: 'Sistema ABM',
        url: 'https://sad-us-fm-1.identity.live.ws.sdasystems.org/app/account/SignIn?rparams=id%3da7E4K03mgkuleqZODuDNOA%3bwreply%3dhttps%3a%2f%2fabm.sdasystems.org%2f%3blang%3dpt-BR%3brp%3da7ff7787-cb88-42ca-8a02-c7a5fc5e8401%3bdt%3d2020-11-18+13%3a23%3a41Z%3b',
        icon: Network,
        corMarca: '#1a3a6b',
      },
      {
        id: 'jotform',
        nome: 'JotForm',
        descricao: 'Formulários online',
        url: 'https://www.jotform.com/pt/login/',
        icon: ClipboardList,
        corMarca: '#ff6100',
      },
      {
        id: 'portal-empregador',
        nome: 'Portal do Empregador',
        descricao: 'MTE — Ministério do Trabalho',
        url: 'https://servicos.mte.gov.br/empregador/#/home',
        icon: Building2,
        corMarca: '#1d5c2e',
      },
      {
        id: 'swile',
        nome: 'Swile',
        descricao: 'Benefícios e vale refeição',
        url: 'https://dash-rh.swile.com.br/auth/login',
        icon: Wallet,
        corMarca: '#7b2fbe',
      },
      {
        id: 'pulso-dp',
        nome: 'Pulso DP',
        descricao: 'Gestão departamento pessoal',
        url: 'https://pulso-radar-hero.lovable.app/login',
        icon: Sparkles,
        corMarca: '#e11d48',
      },
      {
        id: 'soc',
        nome: 'SOC',
        descricao: 'Saúde e segurança do trabalho',
        url: 'https://sistema.soc.com.br/WebSoc/',
        icon: Stethoscope,
        corMarca: '#0369a1',
      },
      {
        id: 'det',
        nome: 'DET',
        descricao: 'Domicílio Eletrônico Trabalhista',
        url: 'https://det.sit.trabalho.gov.br/login?r=%2Fservicos',
        icon: Scale,
        corMarca: '#374151',
      },
      {
        id: 'proasa',
        nome: 'Proasa',
        descricao: 'Plano de saúde adventista',
        url: 'https://op-prd.adventisthealth.com.br/mvsaudeweb/#/login/empresa',
        icon: HeartPulse,
        corMarca: '#065f46',
      },
      {
        id: 'receita-federal',
        nome: 'Receita Federal',
        descricao: 'Consulta CPF e serviços',
        url: 'https://servicos.receita.fazenda.gov.br/servicos/cpf/consultasituacao/consultapublica.asp',
        icon: FileSearch,
        corMarca: '#15803d',
      },
    ],
  },
  {
    id: 'secretaria',
    nome: 'Secretaria',
    icon: FileText,
    cor: 'bg-purple-100 text-purple-600 dark:bg-purple-900/50 dark:text-purple-400',
    apps: [
      {
        id: 'asas',
        nome: 'ASAS',
        descricao: 'Sistema secretaria adventista',
        url: 'https://asas.sdasystems.org',
        icon: Network,
        corMarca: '#1a3a6b',
      },
      {
        id: 'acms-secretaria',
        nome: 'ACMS',
        descricao: 'Portal ACMS',
        url: 'https://www.acmsnet.org/',
        icon: Network,
        logo: '/apps/acms.png',
      },
      {
        id: 'adobe-sign',
        nome: 'Adobe Sign',
        descricao: 'Assinatura digital',
        url: 'http://adventistas.na4.adobesign.com/',
        icon: PenLine,
        corMarca: '#ff0000',
      },
      {
        id: '7stars',
        nome: '7 Stars',
        descricao: 'Portal 7 Stars',
        url: 'https://7stars.unob.org.br/login',
        icon: Star,
        corMarca: '#1e1b4b',
      },
      {
        id: 'relatorio-secretaria',
        nome: 'Relatório secretaria',
        descricao: 'Report Power BI',
        url: 'https://app.powerbi.com/home?cmpid=pbi-home-body-snn-signin&experience=power-bi',
        icon: BarChart3,
        corMarca: '#d4a90a',
      },
      {
        id: 'declaracoes',
        nome: 'Declarações e documentos oficiais',
        descricao: 'Documentos e declarações oficiais',
        url: 'https://institucional.adventistas.org/pt/documentos-e-declaracoes-oficiais/',
        icon: FileText,
        corMarca: '#6b7280',
      },
      {
        id: 'vivid-faith',
        nome: 'Vivid Faith',
        descricao: 'Portal Vivid Faith',
        url: 'https://vividfaith.com/login.jsp?a=1758035863129',
        icon: Globe,
        corMarca: '#3b82f6',
      },
    ],
  },
  {
    id: 'ti',
    nome: 'Tecnologia da Informação',
    icon: Monitor,
    cor: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    apps: [
      {
        id: 'm365',
        nome: 'Microsoft 365',
        descricao: 'Office online',
        url: 'https://www.office.com/',
        icon: LayoutGrid,
        corMarca: '#d83b01',
      },
      {
        id: 'outlook',
        nome: 'Outlook',
        descricao: 'E-mail online',
        url: 'https://outlook.cloud.microsoft/mail/',
        icon: Mail,
        corMarca: '#0078d4',
      },
      {
        id: 'onedrive',
        nome: 'OneDrive',
        descricao: 'Armazenamento em nuvem',
        url: 'https://onedrive.live.com/',
        icon: Cloud,
        corMarca: '#0364b8',
      },
      {
        id: 'suporte-ti',
        nome: 'Suporte TI',
        descricao: 'WhatsApp da TI',
        url: 'https://wa.me/559221256914',
        icon: Headphones,
        corMarca: '#25d366',
      },
      {
        id: 'planner',
        nome: 'Planner',
        descricao: 'Gestão de tarefas TI',
        url: 'https://planner.cloud.microsoft/webui/plan/-YUBwHw9VEyZibQTqdgYD2QAEgLs/view/board?tid=01ee7ae0-42ba-41a5-bb7b-8d4af8db7f07',
        icon: ClipboardList,
        corMarca: '#31752f',
      },
    ],
  },
]

/** Total de links (sem contar repetidos como o ACMS). */
export const TOTAL_APPS = new Set(SETORES_CENTRAL.flatMap((s) => s.apps.map((a) => a.url))).size