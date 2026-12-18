import { useMemo, useState, type ReactNode } from 'react'
import { DatabaseZap, Loader2, Save, Search } from 'lucide-react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { toast } from '@/hooks/use-toast'
import { tabelasService } from '@/features/tabelas/services'
import type {
  PreviewSincronizacao,
  ResultadoAplicacao,
  VinculoAps,
} from '@/features/tabelas/services/tabelasService'

function data(iso: string | null | undefined) {
  if (!iso) return '—'
  const [a, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}

function dataHora(iso: string | null | undefined) {
  if (!iso) return 'nunca'
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}

/** Lista técnica dos vínculos da pessoa no APS (inclusive fora da ACEAM). */
function Vinculos({ vinculos }: { vinculos: VinculoAps[] }) {
  return (
    <ul className="flex flex-col gap-1 font-mono text-[11px] leading-tight">
      {vinculos.map((v) => (
        <li key={v.idEnrollment} className={v.noEscopo ? '' : 'text-muted-foreground line-through decoration-muted-foreground/40'}>
          <Badge
            variant={v.status === 'A' ? 'default' : 'secondary'}
            className="mr-1 h-4 px-1 font-mono text-[10px]"
          >
            {v.status ?? '?'}
          </Badge>
          <span className="font-semibold">{v.chave ?? '—'}</span> · ent {v.entidadeCodigo ?? '—'} · mat {v.matricula ?? '—'} · dep {v.departamentoCodigo ?? '—'} · adm {data(v.dataAdmissao)}
          {v.dataDemissao && <> · dem {data(v.dataDemissao)}</>}
          {v.motivoForaEscopo && <span className="ml-1 italic">(fora ACEAM)</span>}
          <div className="pl-6 text-muted-foreground">
            {[v.departamento, v.funcao].filter(Boolean).join(' · ') || '—'}
          </div>
        </li>
      ))}
    </ul>
  )
}

interface Coluna<T> {
  titulo: string
  className?: string
  render: (item: T) => ReactNode
}

/** Tabela com checkbox por linha + "marcar todos" — cada seção do preview. */
function SecaoSelecionavel<T>({
  titulo,
  descricao,
  itens,
  chave,
  colunas,
  selecionados,
  onChange,
}: {
  titulo: string
  descricao: string
  itens: T[]
  chave: (item: T) => string
  colunas: Coluna<T>[]
  selecionados: Set<string>
  onChange: (proximo: Set<string>) => void
}) {
  const todos = itens.length > 0 && itens.every((i) => selecionados.has(chave(i)))
  const alguns = !todos && itens.some((i) => selecionados.has(chave(i)))

  function alternar(id: string, marcado: boolean) {
    const proximo = new Set(selecionados)
    if (marcado) proximo.add(id)
    else proximo.delete(id)
    onChange(proximo)
  }

  function alternarTodos(marcado: boolean) {
    const proximo = new Set(selecionados)
    for (const i of itens) {
      if (marcado) proximo.add(chave(i))
      else proximo.delete(chave(i))
    }
    onChange(proximo)
  }

  return (
    <Card className="shadow-none">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          {titulo}
          <Badge variant="secondary" className="tabular-nums">
            {itens.filter((i) => selecionados.has(chave(i))).length}/{itens.length} marcado(s)
          </Badge>
        </CardTitle>
        <CardDescription>{descricao}</CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {itens.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">Nenhum item.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={todos ? true : alguns ? 'indeterminate' : false}
                    onCheckedChange={(v) => alternarTodos(v === true)}
                    aria-label="Marcar todos"
                  />
                </TableHead>
                {colunas.map((c) => (
                  <TableHead key={c.titulo} className={c.className}>
                    {c.titulo}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {itens.map((item) => {
                const id = chave(item)
                return (
                  <TableRow key={id} data-state={selecionados.has(id) ? 'selected' : undefined}>
                    <TableCell className="align-top">
                      <Checkbox
                        checked={selecionados.has(id)}
                        onCheckedChange={(v) => alternar(id, v === true)}
                        aria-label={`Marcar ${id}`}
                      />
                    </TableCell>
                    {colunas.map((c) => (
                      <TableCell key={c.titulo} className={`align-top ${c.className ?? ''}`}>
                        {c.render(item)}
                      </TableCell>
                    ))}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}

function ResultadoCard({ r }: { r: ResultadoAplicacao }) {
  const linhas: [string, string[]][] = [
    ['Cadastrados', r.criados.map((x) => `${x.nome} <${x.email}>`)],
    ['Inativados', r.inativados.map((x) => `${x.nome} <${x.email}> dem ${data(x.dataDemissao)}`)],
    ['Reativados', r.reativados.map((x) => `${x.nome} <${x.email}>`)],
    ['Ignorados', r.ignorados.map((x) => `${x.email}: ${x.motivo}`)],
    ['Erros', r.erros.map((x) => `${x.email}: ${x.mensagem}`)],
  ]
  return (
    <Card className="shadow-none">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Resultado da última gravação</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 font-mono text-xs">
        {linhas
          .filter(([, itens]) => itens.length > 0)
          .map(([titulo, itens]) => (
            <div key={titulo}>
              <div className={`font-sans text-sm font-medium ${titulo === 'Erros' ? 'text-destructive' : ''}`}>
                {titulo} ({itens.length})
              </div>
              <ul className="mt-1 list-inside list-disc text-muted-foreground">
                {itens.map((t) => (
                  <li key={t} className="break-all">{t}</li>
                ))}
              </ul>
            </div>
          ))}
      </CardContent>
    </Card>
  )
}

/**
 * Sincronização ERP ⇄ APS pelo e-mail corporativo — só ADMIN, nunca roda
 * sozinha. "Gerar preview" só LÊ o APS e o ERP; o admin marca quem entra
 * (cadastro), quem sai (inativação, nada é excluído) e quem volta
 * (reativação), e só "Salvar no ERP" grava — o servidor ainda revalida cada
 * item no APS. Ver apps/api/src/lib/sincronizacaoFuncionarios.ts.
 */
export function SincronizacaoFuncionarios() {
  const [preview, setPreview] = useState<PreviewSincronizacao | null>(null)
  const [gerando, setGerando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [confirmar, setConfirmar] = useState(false)
  const [filtro, setFiltro] = useState('')
  const [entrar, setEntrar] = useState<Set<string>>(new Set())
  const [sair, setSair] = useState<Set<string>>(new Set())
  const [reativar, setReativar] = useState<Set<string>>(new Set())
  const [resultado, setResultado] = useState<ResultadoAplicacao | null>(null)

  const total = entrar.size + sair.size + reativar.size

  async function gerarPreview() {
    setGerando(true)
    try {
      const p = await tabelasService.getPreviewSincronizacao()
      setPreview(p)
      // Por segurança, nada vem marcado: o admin decide item a item.
      setEntrar(new Set())
      setSair(new Set())
      setReativar(new Set())
    } catch (e) {
      toast({ title: 'Falha ao gerar o preview', description: e instanceof Error ? e.message : 'Erro desconhecido.', variant: 'destructive' })
    } finally {
      setGerando(false)
    }
  }

  async function salvar() {
    setSalvando(true)
    try {
      const r = await tabelasService.aplicarSincronizacao({
        entrar: [...entrar],
        sair: [...sair],
        reativar: [...reativar],
      })
      setResultado(r)
      toast({
        title: 'Salvo no ERP',
        description: `${r.criados.length} cadastrado(s), ${r.inativados.length} inativado(s), ${r.reativados.length} reativado(s), ${r.ignorados.length} ignorado(s), ${r.erros.length} erro(s).`,
        duration: 6000,
      })
      setConfirmar(false)
      await gerarPreview()
    } catch (e) {
      toast({ title: 'Falha ao salvar no ERP', description: e instanceof Error ? e.message : 'Erro desconhecido.', variant: 'destructive' })
    } finally {
      setSalvando(false)
    }
  }

  const f = filtro.trim().toLowerCase()
  const casa = (...campos: (string | null | undefined)[]) =>
    !f || campos.some((c) => c?.toLowerCase().includes(f))

  const filtrado = useMemo(() => {
    if (!preview) return null
    return {
      // `?? []`: tolera resposta de uma versão anterior da API (ou preview
      // antigo mantido em memória pelo hot reload) sem alguma das listas.
      entrar: (preview.entrar ?? []).filter((i) => casa(i.nome, i.email, i.cpf, ...(i.vinculos ?? []).map((v) => v.chave))),
      sair: (preview.sair ?? []).filter((i) => casa(i.nome, i.nomeAps, i.email, i.cpfErp, i.chaveErp, ...(i.vinculos ?? []).map((v) => v.chave))),
      reativar: (preview.reativar ?? []).filter((i) => casa(i.nome, i.nomeAps, i.email, i.cpfErp, i.chaveErp)),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, f])

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Card className="sticky top-0 z-20 shadow-none">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <CardTitle>Sincronizar funcionários (ERP ⇄ APS)</CardTitle>
            <CardDescription>
              Origem: e-mails @adventistas.org em <code>Person_Email</code>. Escopo: entidades 164111,
              164113, 164114, 164115, 164122, 164141, 164192 — na <code>164122</code> só os{' '}
              <code>dep 101</code> e <code>dep 102</code> — escolas ficam de fora e não aparecem. Identificação ERP ⇄ APS: 1º{' '}
              <code>Código APS + Entidade</code> (único), 2º e-mail; CPF não identifica. Status{' '}
              <code>A</code> = ativo, <code>I</code> = inativo; vínculo riscado = fora da ACEAM. O
              preview só lê; nada é gravado até "Salvar no ERP". Ninguém é excluído — sair = inativar
              com data de demissão.
            </CardDescription>
            {preview && (
              <span className="font-mono text-xs text-muted-foreground">
                preview {dataHora(preview.geradoEm)} · {preview.emailsAps} e-mails no APS ·{' '}
                {preview.usuariosErp} usuários no ERP
              </span>
            )}
          </div>
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" onClick={gerarPreview} disabled={gerando || salvando} className="gap-2">
              {gerando ? <Loader2 className="size-4 animate-spin" /> : <DatabaseZap className="size-4" />}
              {preview ? 'Atualizar preview' : 'Gerar preview'}
            </Button>
            <Button onClick={() => setConfirmar(true)} disabled={!preview || total === 0 || salvando} className="gap-2">
              <Save className="size-4" />
              Salvar no ERP ({total})
            </Button>
          </div>
        </CardHeader>
        {preview && (
          <CardContent className="pt-0">
            <div className="relative max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={filtro}
                onChange={(e) => setFiltro(e.target.value)}
                placeholder="Filtrar por nome, e-mail, CPF ou código APS + entidade"
                className="pl-8"
              />
            </div>
          </CardContent>
        )}
      </Card>

      {resultado && <ResultadoCard r={resultado} />}

      {filtrado && (
        <>
          <SecaoSelecionavel
            titulo="Entrar no ERP (cadastrar)"
            descricao="Vínculo ATIVO no escopo e nenhum usuário no ERP com o mesmo Código APS + Entidade nem o mesmo e-mail. Cadastra a partir desse vínculo (sem registrar login) e importa as férias agendadas."
            itens={filtrado.entrar}
            chave={(i) => i.email}
            selecionados={entrar}
            onChange={setEntrar}
            colunas={[
              { titulo: 'Nome (APS)', render: (i) => <span className="font-medium">{i.nome}</span> },
              { titulo: 'E-mail', render: (i) => <span className="font-mono text-xs break-all">{i.email}</span> },
              { titulo: 'Cód. APS + Ent.', render: (i) => <span className="font-mono text-xs">{i.chave ?? '—'}</span> },
              { titulo: 'CPF', render: (i) => <span className="font-mono text-xs">{i.cpf ?? '—'}</span> },
              { titulo: 'Vínculos no APS', className: 'min-w-[22rem]', render: (i) => <Vinculos vinculos={i.vinculos} /> },
            ]}
          />
          <SecaoSelecionavel
            titulo="Sair do ERP (inativar)"
            descricao="Usuário ATIVO no ERP sem vínculo ativo no escopo. Confira os vínculos: transferência para escola ou entidade fora da ACEAM também aparece aqui."
            itens={filtrado.sair}
            chave={(i) => i.userId}
            selecionados={sair}
            onChange={setSair}
            colunas={[
              { titulo: 'Nome (ERP / APS)', render: (i) => <><div className="font-medium">{i.nome}</div><div className="text-xs text-muted-foreground">{i.nomeAps}</div></> },
              { titulo: 'E-mail', render: (i) => <span className="font-mono text-xs break-all">{i.email}</span> },
              { titulo: 'Cód. APS + Ent. (ERP)', render: (i) => <span className="font-mono text-xs">{i.chaveErp ?? '—'}</span> },
              { titulo: 'Ligado por', render: (i) => <Badge variant="outline" className="font-mono text-[10px]">{i.casouPor === 'CODIGO_APS_ENTIDADE' ? 'cód+ent' : 'e-mail'}</Badge> },
              { titulo: 'CPF (ERP)', render: (i) => <span className="font-mono text-xs">{i.cpfErp ?? '—'}</span> },
              { titulo: 'Último login', render: (i) => <span className="font-mono text-xs whitespace-nowrap">{dataHora(i.ultimoLogin)}</span> },
              { titulo: 'Demissão', render: (i) => <span className="font-mono text-xs whitespace-nowrap">{data(i.dataDemissao)}</span> },
              { titulo: 'Vínculos no APS', className: 'min-w-[22rem]', render: (i) => <Vinculos vinculos={i.vinculos} /> },
            ]}
          />
          <SecaoSelecionavel
            titulo="Voltar ao ERP (reativar)"
            descricao="Usuário INATIVO no ERP com vínculo ATIVO no escopo. Reativa e limpa a data de demissão."
            itens={filtrado.reativar}
            chave={(i) => i.userId}
            selecionados={reativar}
            onChange={setReativar}
            colunas={[
              { titulo: 'Nome (ERP / APS)', render: (i) => <><div className="font-medium">{i.nome}</div><div className="text-xs text-muted-foreground">{i.nomeAps}</div></> },
              { titulo: 'E-mail', render: (i) => <span className="font-mono text-xs break-all">{i.email}</span> },
              { titulo: 'Cód. APS + Ent. (ERP)', render: (i) => <span className="font-mono text-xs">{i.chaveErp ?? '—'}</span> },
              { titulo: 'Ligado por', render: (i) => <Badge variant="outline" className="font-mono text-[10px]">{i.casouPor === 'CODIGO_APS_ENTIDADE' ? 'cód+ent' : 'e-mail'}</Badge> },
              { titulo: 'CPF (ERP)', render: (i) => <span className="font-mono text-xs">{i.cpfErp ?? '—'}</span> },
              { titulo: 'Último login', render: (i) => <span className="font-mono text-xs whitespace-nowrap">{dataHora(i.ultimoLogin)}</span> },
              { titulo: 'Vínculos no APS', className: 'min-w-[22rem]', render: (i) => <Vinculos vinculos={i.vinculos} /> },
            ]}
          />
        </>
      )}

      <AlertDialog open={confirmar} onOpenChange={(o) => !salvando && setConfirmar(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Salvar no ERP?</AlertDialogTitle>
            <AlertDialogDescription>
              {entrar.size} cadastro(s), {sair.size} inativação(ões) e {reativar.size} reativação(ões). Cada
              item é conferido de novo no APS antes de gravar; o que tiver mudado é ignorado.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={salvando}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={salvando}
              onClick={(e) => {
                e.preventDefault()
                void salvar()
              }}
              className="gap-2"
            >
              {salvando && <Loader2 className="size-4 animate-spin" />}
              Salvar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
