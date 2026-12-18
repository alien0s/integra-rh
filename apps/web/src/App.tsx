import { Suspense } from "react"
import { Navigate, Route, Routes } from "react-router-dom"

import { Toaster as SonnerToaster } from "sonner"

import { Toaster } from "@/components/ui/toaster"
import { useTheme } from "@/components/theme-provider"
import {
  LoginPage,
  RequireAuth,
  RequireModulo,
  RequireLancamentoBeta,
  RedirectSeLogado,
} from "@/features/auth"
import { LANDING_ROUTE } from "@/lib/auth"
import { lazyRota } from "@/lib/lazy-rota"
import { ErroPaginaBoundary } from "@/components/erro-pagina-boundary"
// Direto do arquivo, não do barrel: o index de cursos/components traria todas
// as telas e modais de Cursos pro JS inicial.
import { DetalheQualificacaoDialog } from "@/features/cursos/components/DetalheQualificacaoDialog"
import { VisualizadorArquivoDialog } from "@/features/visualizador-arquivo"

// Cada página é um arquivo JS à parte. O caminho no fim permite baixá-la
// antes do clique (ver precarregarRotasQuandoOcioso no AppSidebar). O login
// fica no JS inicial de propósito: é a primeira tela, separar só atrasaria.
const HomePage = lazyRota(() =>
  import("@/features/home").then((m) => ({ default: m.HomePage })),
  "/home",
)
const FeriasPage = lazyRota(() =>
  import("@/features/ferias").then((m) => ({ default: m.FeriasPage })),
  "/ferias",
)
const PontoPage = lazyRota(() =>
  import("@/features/ponto").then((m) => ({ default: m.PontoPage })),
  "/ponto",
)
const UsuariosPage = lazyRota(() =>
  import("@/features/usuarios").then((m) => ({ default: m.UsuariosPage })),
  "/usuarios",
)
const UsuarioPerfil = lazyRota(() =>
  import("@/pages/usuarios/UsuarioPerfil").then((m) => ({ default: m.UsuarioPerfil })),
)
const MeuPerfil = lazyRota(() =>
  import("@/pages/usuarios/MeuPerfil").then((m) => ({ default: m.MeuPerfil })),
  "/meu-perfil",
)
const TabelasPage = lazyRota(() =>
  import("@/features/tabelas").then((m) => ({ default: m.TabelasPage })),
  "/tabelas",
)
const CursosPage = lazyRota(() =>
  import("@/features/cursos").then((m) => ({ default: m.CursosPage })),
  "/cursos",
)
const VrPage = lazyRota(() =>
  import("@/features/vr").then((m) => ({ default: m.VrPage })),
  "/vr",
)
const PresencaCultoPage = lazyRota(() =>
  import("@/features/presenca-culto").then((m) => ({ default: m.PresencaCultoPage })),
  "/presenca-culto",
)
const ConfiguracoesPage = lazyRota(() =>
  import("@/features/configuracoes").then((m) => ({ default: m.ConfiguracoesPage })),
  "/configuracoes",
)
const LogsPage = lazyRota(() =>
  import("@/features/logs").then((m) => ({ default: m.LogsPage })),
  "/logs",
)

/**
 * Rotas principais da aplicação web.
 * /login é pública; todo o resto exige sessão (RequireAuth).
 */
export function App() {
  const { resolvedTheme } = useTheme()

  return (
    <>
      {/*
        Um Suspense só, em volta das rotas, sem fallback visual (nada em vez
        de um skeleton genérico): o AppLayout de cada página (sidebar, nav,
        header) já renderiza instantâneo — authUser vem sincronamente do JWT
        decodificado em AuthContext — e o conteúdo tem seu próprio skeleton
        específico assim que monta (ex.: FeriasResumoCardsSkeleton,
        VisaoGeralCicloSkeleton). Um skeleton genérico aqui só imitava mal a
        sidebar de verdade por cima da tela em branco de 1 frame do download
        do chunk — pior que não mostrar nada.
        Nas navegações internas o React Router mantém a tela atual até a
        próxima chegar (não recai no fallback).
      */}
      <ErroPaginaBoundary>
        <Suspense fallback={null}>
          <Routes>
            <Route
              path="/login"
              element={
                <RedirectSeLogado>
                  <LoginPage />
                </RedirectSeLogado>
              }
            />

            {/* Rotas protegidas */}
            <Route element={<RequireAuth />}>
              {/* Liberada a todo mundo (inclusive COLABORADOR) — sempre o próprio
                  usuário logado, nunca outra pessoa. Também é o destino do
                  redirect de módulo oculto/bloqueado (RequireModulo) e do
                  lançamento beta (RequireLancamentoBeta) — por isso fica FORA
                  desses guards, nunca pode virar uma rota bloqueada. */}
              <Route path="/meu-perfil" element={<MeuPerfil />} />

              {/* Configurações não é um módulo do sidebar (sem moduloCodigo, não
                  entra na matriz "Visibilidade de módulos") — continua só com o
                  bloqueio geral do lançamento beta (ADMIN por enquanto). */}
              <Route element={<RequireLancamentoBeta />}>
                <Route path="/configuracoes" element={<ConfiguracoesPage />} />
              </Route>

              {/* Logs (diagnóstico de erros inesperados do backend) também não é
                  módulo do sidebar — ferramenta interna, só ADMIN, mesma regra
                  de /configuracoes acima. */}
              <Route element={<RequireLancamentoBeta />}>
                <Route path="/logs" element={<LogsPage />} />
              </Route>

              {/* Cada módulo do sidebar passa só por RequireModulo — já cobre
                  visibilidade (configurável em /tabelas) E o cadeado do
                  lançamento beta (liberação antecipada por papel, mesma tela). */}
              <Route element={<RequireModulo moduloCodigo="home" />}>
                <Route path="/home" element={<HomePage />} />
              </Route>

              <Route element={<RequireModulo moduloCodigo="ferias" />}>
                <Route path="/ferias" element={<FeriasPage />} />
              </Route>

              <Route element={<RequireModulo moduloCodigo="ponto" />}>
                <Route path="/ponto" element={<PontoPage />} />
              </Route>

              <Route element={<RequireModulo moduloCodigo="usuarios" />}>
                <Route path="/usuarios" element={<UsuariosPage />} />
                <Route path="/usuarios/:usuarioId" element={<UsuarioPerfil />} />
              </Route>

              <Route element={<RequireModulo moduloCodigo="tabelas" />}>
                <Route path="/tabelas" element={<TabelasPage />} />
              </Route>

              <Route element={<RequireModulo moduloCodigo="cursos" />}>
                <Route path="/cursos" element={<CursosPage />} />
              </Route>

              <Route element={<RequireModulo moduloCodigo="vr" />}>
                <Route path="/vr" element={<VrPage />} />
              </Route>

              <Route element={<RequireModulo moduloCodigo="presenca_culto" />}>
                <Route path="/presenca-culto" element={<PresencaCultoPage />} />
              </Route>

            </Route>

            <Route path="/" element={<Navigate to={LANDING_ROUTE} replace />} />
            <Route path="*" element={<Navigate to={LANDING_ROUTE} replace />} />
          </Routes>
        </Suspense>
      </ErroPaginaBoundary>
      <Toaster />
      {/* Visualizador universal de arquivo (imagem/PDF) — montado uma vez
          aqui; qualquer módulo abre chamando abrirArquivo(), sem precisar de
          contexto/provider (ver features/visualizador-arquivo). */}
      <VisualizadorArquivoDialog />
      {/* Detalhe de uma qualificação (formação/curso/idioma), aberto ao
          clicar numa notificação — montado uma vez aqui (não na página de
          origem) pra sobreviver à navegação pra /cursos que acontece junto
          (ver features/cursos/lib/detalheQualificacaoStore). */}
      <DetalheQualificacaoDialog />
      {/* Sonner: cards de notificação acionável (aprovar/recusar) que aparecem
          ao logar e em tempo quase real. Os cards acionáveis usam `unstyled`
          POR TOAST (controlam a própria aparência); os toasts informativos usam
          o estilo padrão do Sonner — por isso `theme` precisa acompanhar o
          tema do app (Sistema/Dia/Noite), senão ficam sempre claros mesmo no
          escuro. `font-sans` mantém a fonte Geist do app. */}
      <SonnerToaster
        position="bottom-right"
        theme={resolvedTheme}
        toastOptions={{ className: 'font-sans' }}
        richColors={false}
      />
    </>
  )
}
