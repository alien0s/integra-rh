import { formatDistanceToNowStrict } from 'date-fns'
import { ptBR } from 'date-fns/locale'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Card, CardContent } from '@/components/ui/card'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { useUsuariosOnline } from '@/features/usuarios/hooks'

const MAX_AVATARES = 5

const avatarClassName =
  'h-7 w-7 rounded-md border border-border/60 shadow-none'
const avatarFallbackClassName =
  'rounded-md bg-primary/10 text-[10px] font-semibold text-primary'

/**
 * Card pequeno e técnico acima da tabela de Usuários, resumindo presença numa
 * linha só: quem está online agora (heartbeat via AuthContext, ver
 * useUsuariosOnline/registrarPresenca), os últimos a sair dessa janela e
 * quantos entraram hoje.
 */
export function UsuariosOnlineCard() {
  const { online, ultimosOnline, entraramHoje, isLoading } = useUsuariosOnline()
  const total = online.length
  const visiveis = online.slice(0, MAX_AVATARES)
  const restantes = total - visiveis.length

  return (
    <Card className="shadow-none">
      <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-sm">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            {total > 0 && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            )}
            <span
              className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                total > 0 ? 'bg-emerald-500' : 'bg-muted-foreground/40'
              }`}
            />
          </span>

          <span className="font-medium text-muted-foreground">
            {isLoading
              ? 'Verificando…'
              : total > 0
                ? `${total} online`
                : 'Ninguém online agora'}
          </span>

          {total > 0 && (
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="flex cursor-pointer items-center gap-1"
                  aria-label="Ver quem está online"
                >
                  {visiveis.map((usuario) => (
                    <Avatar key={usuario.id} className={avatarClassName}>
                      <AvatarImage src={usuario.fotoUrl} alt={usuario.nome} className="rounded-md" />
                      <AvatarFallback className={avatarFallbackClassName}>
                        {usuario.iniciais}
                      </AvatarFallback>
                    </Avatar>
                  ))}
                  {restantes > 0 && (
                    <span className="flex h-7 w-7 items-center justify-center rounded-md border border-border/60 text-[10px] font-medium text-muted-foreground">
                      +{restantes}
                    </span>
                  )}
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-56">
                <ul className="flex flex-col gap-1.5">
                  {online.map((usuario) => (
                    <li key={usuario.id} className="flex items-center gap-2 text-sm">
                      <Avatar className={avatarClassName}>
                        <AvatarImage src={usuario.fotoUrl} alt={usuario.nome} className="rounded-md" />
                        <AvatarFallback className={avatarFallbackClassName}>
                          {usuario.iniciais}
                        </AvatarFallback>
                      </Avatar>
                      {usuario.nome}
                    </li>
                  ))}
                </ul>
              </PopoverContent>
            </Popover>
          )}
        </div>

        <span className="text-muted-foreground/40">•</span>

        <span className="text-muted-foreground">
          Últimos online:{' '}
          {ultimosOnline.length > 0
            ? ultimosOnline
                .map(
                  (usuario) =>
                    `${usuario.nome} (${formatDistanceToNowStrict(new Date(usuario.ultimoAcesso), {
                      addSuffix: true,
                      locale: ptBR,
                    })})`,
                )
                .join(', ')
            : '—'}
        </span>

        <span className="text-muted-foreground/40">•</span>

        <span className="text-muted-foreground">{entraramHoje} entraram hoje</span>
      </CardContent>
    </Card>
  )
}
