import type { Usuario } from '@/features/usuarios/types'

/**
 * Geração de arquivos (Excel/PDF) com a lista de usuários.
 * Tabela simples: Nome, E-mail, Função, Setor e Telefone.
 *
 * As bibliotecas (pesadas) só são baixadas na hora de exportar.
 */

const CABECALHO = ['Nome', 'E-mail', 'Função', 'Setor', 'Telefone']

/** Converte os usuários em linhas [nome, email, funcao, setor, telefone]. */
function linhas(usuarios: Usuario[]): string[][] {
  return usuarios.map((u) => [
    u.nome,
    u.email,
    u.funcao,
    u.setor,
    u.telefone ?? '',
  ])
}

/** Gera e baixa uma planilha .xlsx com os usuários. */
export async function exportarUsuariosExcel(usuarios: Usuario[]): Promise<void> {
  const XLSX = await import('xlsx')
  const dados = usuarios.map((u) => ({
    Nome: u.nome,
    'E-mail': u.email,
    Função: u.funcao,
    Setor: u.setor,
    Telefone: u.telefone ?? '',
  }))

  const planilha = XLSX.utils.json_to_sheet(dados)
  const pasta = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(pasta, planilha, 'Usuários')
  XLSX.writeFile(pasta, 'usuarios.xlsx')
}

/** Gera e baixa um PDF com os usuários em tabela. */
export async function exportarUsuariosPdf(usuarios: Usuario[]): Promise<void> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ])
  const doc = new jsPDF()
  doc.setFontSize(14)
  doc.text('Usuários', 14, 16)

  autoTable(doc, {
    startY: 22,
    head: [CABECALHO],
    body: linhas(usuarios),
    styles: { fontSize: 9 },
    headStyles: { fillColor: [37, 99, 235] }, // blue-600
  })

  doc.save('usuarios.pdf')
}
