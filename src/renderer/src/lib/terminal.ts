import type { IBuffer } from '@xterm/xterm'

export function moverAba<T>(abas: T[], origem: number, destino: number): T[] {
  if (origem === destino || origem < 0 || destino < 0 || origem >= abas.length || destino >= abas.length) return abas
  const nova = abas.slice()
  nova.splice(destino, 0, ...nova.splice(origem, 1))
  return nova
}

export interface Trecho { x: number; y: number; tamanho: number }

/** Índices JS contam UTF-16, a grade do terminal conta células, inclusive as duplas. */
export function buscar(buffer: IBuffer, colunas: number, texto: string): Trecho[] {
  if (!texto) return []
  const encontrados: Trecho[] = []
  const padrao = new RegExp(texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
  for (let y = 0; y < buffer.length; y++) {
    const inicio = y
    let linha = buffer.getLine(y)?.translateToString(false) ?? ''
    while (buffer.getLine(y + 1)?.isWrapped) {
      linha += buffer.getLine(++y)!.translateToString(false)
    }
    padrao.lastIndex = 0
    if (!padrao.test(linha)) continue
    const posicoes: number[] = []
    for (let l = inicio; l <= y; l++) {
      const parte = buffer.getLine(l)!
      for (let x = 0; x < parte.length; x++) {
        const celula = parte.getCell(x)!
        if (!celula.getWidth()) continue
        const indice = (l - inicio) * colunas + x
        for (let i = 0; i < (celula.getChars().length || 1); i++) posicoes.push(indice)
      }
    }
    padrao.lastIndex = 0
    for (const m of linha.matchAll(padrao)) {
      const de = posicoes[m.index!]
      const ate = posicoes[m.index! + m[0].length] ?? (y - inicio + 1) * colunas
      encontrados.push({ x: de % colunas, y: inicio + Math.floor(de / colunas), tamanho: ate - de })
      if (encontrados.length === 10000) return encontrados
    }
  }
  return encontrados
}

/** Enfeite no começo do título: o Claude Code gira um símbolo enquanto trabalha. */
const ENFEITE = /^[\s\u2800-\u28ff\u2190-\u21ff\u2500-\u27bf·•*]+/u
/** Título que é só o shell se anunciando, não o nome de uma sessão. */
const SO_O_SHELL =
  /^(?:(?:administrator|administrador): *)?(?:[a-z]:[\\/]|\\\\|(?:windows )?powershell|pwsh\b|cmd\b)|\.(?:exe|cmd|bat)$/i

/**
 * O nome da sessão a partir do título que o programa manda ao terminal. `null`
 * quando não há nome de verdade, e aí a aba mostra a pasta.
 */
export function nomeDaSessao(titulo: string): string | null {
  const limpo = titulo.replace(ENFEITE, '').trim()
  return limpo && !SO_O_SHELL.test(limpo) ? limpo : null
}
