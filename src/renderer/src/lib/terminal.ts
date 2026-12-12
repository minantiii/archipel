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
