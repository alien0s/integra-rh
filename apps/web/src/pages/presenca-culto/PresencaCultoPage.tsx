import { useCallback, useEffect, useState } from 'react'
import { CalendarCheck, ListChecks, Settings2, Trophy, Users } from 'lucide-react'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AppLayout } from '@/features/app/components'
import {
  AprovacoesTab,
  ConfiguracoesTab,
  EquipeTab,
  MinhaPresencaTab,
  RankingTab,
} from '@/features/presenca-culto/components'
import { presencaCultoService } from '@/features/presenca-culto/services'

/**
 * Página da Presença no Culto.
 *   - Minha presença: todo mundo.
 *   - Equipe: só quem é líder de alguém (mesma regra de aprovação da API).
 *   - Aprovações: quem tem algo esperando a sua decisão, e sempre pra quem
 *     tem a visão geral (chefia do RH, Admin e Tesoureiro — vem da API).
 *     O contador mostra as pendências.
 *   - Ranking: gestão do RH (todos) e líderes (só a equipe).
 *   - Configurações: gestão do RH (chefia do setor de RH + admins).
 * O backend continua sendo a fonte da verdade das permissões.
 */
export function PresencaCultoPage() {
  const [tab, setTab] = useState('minha')
  // Vem da API: chefia do setor de RH + ADMIN (gestão); + Tesoureiro (visão geral)
  const [visaoGeral, setVisaoGeral] = useState(false)
  const [gestao, setGestao] = useState(false)
  const [temEquipe, setTemEquipe] = useState(false)
  const [pendentes, setPendentes] = useState(0)

  useEffect(() => {
    presencaCultoService
      .permissoes()
      .then((p) => {
        setVisaoGeral(p.visao_geral)
        setGestao(p.gestao)
      })
      .catch(() => {
        setVisaoGeral(false)
        setGestao(false)
      })

    presencaCultoService
      .equipe()
      .then((lista) => setTemEquipe(lista.length > 0))
      .catch(() => setTemEquipe(false))

    presencaCultoService
      .minhasAprovacoes()
      .then((fila) => setPendentes(fila.lider.length + fila.final.length))
      .catch(() => setPendentes(0))
  }, [])

  const atualizarPendentes = useCallback((total: number) => setPendentes(total), [])

  // Depois que a aba aparece, fica até sair da página — senão ela sumiria
  // debaixo do usuário ao decidir a última pendência.
  const [jaTevePendencia, setJaTevePendencia] = useState(false)
  useEffect(() => {
    if (pendentes > 0) setJaTevePendencia(true)
  }, [pendentes])

  const mostrarAprovacoes = visaoGeral || pendentes > 0 || jaTevePendencia
  const mostrarRanking = gestao || temEquipe

  return (
    <Tabs value={tab} onValueChange={setTab} className="flex w-full flex-col">
      <AppLayout
        title="Presença no culto"
        description="Home / Gestão de Pessoas / Presença no culto"
        tabs={
          <TabsList className="h-9">
            <TabsTrigger value="minha" className="px-5">
              <CalendarCheck className="mr-2 h-4 w-4" />
              Minha presença
            </TabsTrigger>
            {temEquipe && (
              <TabsTrigger value="equipe" className="px-5">
                <Users className="mr-2 h-4 w-4" />
                Equipe
              </TabsTrigger>
            )}
            {mostrarAprovacoes && (
              <TabsTrigger value="aprovacoes" className="px-5">
                <ListChecks className="mr-2 h-4 w-4" />
                Aprovações
                {pendentes > 0 && (
                  <span className="ml-2 rounded-full bg-amber-500 px-1.5 text-[11px] font-semibold leading-5 text-white">
                    {pendentes}
                  </span>
                )}
              </TabsTrigger>
            )}
            {mostrarRanking && (
              <TabsTrigger value="ranking" className="px-5">
                <Trophy className="mr-2 h-4 w-4" />
                Ranking
              </TabsTrigger>
            )}
            {gestao && (
              <TabsTrigger value="configuracoes" className="px-5">
                <Settings2 className="mr-2 h-4 w-4" />
                Configurações
              </TabsTrigger>
            )}
          </TabsList>
        }
      >
        <TabsContent value="minha">
          <MinhaPresencaTab />
        </TabsContent>

        {temEquipe && (
          <TabsContent value="equipe">
            <EquipeTab />
          </TabsContent>
        )}

        {mostrarAprovacoes && (
          <TabsContent value="aprovacoes">
            <AprovacoesTab visaoGeral={visaoGeral} onFilaMudou={atualizarPendentes} />
          </TabsContent>
        )}

        {mostrarRanking && (
          <TabsContent value="ranking">
            <RankingTab />
          </TabsContent>
        )}

        {gestao && (
          <TabsContent value="configuracoes">
            <ConfiguracoesTab />
          </TabsContent>
        )}
      </AppLayout>
    </Tabs>
  )
}
