/**
 * Acompanha o título que os programas mandam ao terminal (`ESC ] 0 ; texto BEL`).
 * A saída chega em pedaços, e um título pode vir partido entre dois deles.
 */
export function leitorDeTitulo(aoMudar: (titulo: string) => void): (dados: string) => void {
  let resto = ''
  return (dados) => {
    const texto = resto + dados
    // eslint-disable-next-line no-control-regex
    for (const [, titulo] of texto.matchAll(/\x1b\][02];([^\x07\x1b]*)(?:\x07|\x1b\\)/g)) aoMudar(titulo)
    // Só o começo de uma sequência ainda sem fim; o teto evita juntar lixo para sempre.
    // eslint-disable-next-line no-control-regex
    resto = /\x1b(?:\][^\x07\x1b]{0,1024}\x1b?)?$/.exec(texto.slice(-1100))?.[0] ?? ''
  }
}

/** Sem caracteres de controle: o Codex às vezes grava um no nome, e o tira no título. */
export const semControles = (texto: string): string =>
  texto.replace(/\p{Cc}/gu, '').replace(/\s+/g, ' ').trim()

/**
 * Se este título é de uma sessão do Codex com este nome. Ele escreve
 * `⠋ Nome da conversa | pasta`, e encurta com reticências um nome comprido.
 */
export function tituloTemNome(titulo: string, nome: string): boolean {
  const partes = titulo.replace(/^[\s\u2800-\u28ff]+/, '').split(' | ')
  if (partes.length < 2) return false
  const limpo = semControles(nome)
  return partes.some((parte) => {
    const texto = semControles(parte)
    const cortada = /^(.{8,}?)(?:…|\.\.\.)$/.exec(texto)
    return texto === limpo || (!!cortada && limpo.startsWith(cortada[1]))
  })
}
