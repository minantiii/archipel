import { expect, it } from 'vitest'
import type { IBuffer } from '@xterm/xterm'
import { buscar, moverAba, nomeDaSessao } from './terminal'

function grade(...linhas: string[]): IBuffer {
  return {
    length: linhas.length,
    getLine(y: number) {
      if (y >= linhas.length) return undefined
      const texto = linhas[y].replace(/^>/, '')
      const celulas = [...texto].flatMap((c) => c === '船' ? [c, ''] : [c])
      return {
        length: celulas.length,
        isWrapped: linhas[y].startsWith('>'),
        translateToString: () => texto,
        getCell: (x: number) => ({
          getWidth: () => celulas[x] === '' ? 0 : celulas[x] === '船' ? 2 : 1,
          getChars: () => celulas[x]
        })
      }
    }
  } as unknown as IBuffer
}

it('move a aba sem trocar os objetos das sessões', () => {
  const abas = [{ id: 1 }, { id: 2 }, { id: 3 }]
  expect(moverAba(abas, 0, 2)[2]).toBe(abas[0])
  expect(moverAba(abas, 2, 0)[0]).toBe(abas[2])
  expect(moverAba(abas, -1, 1)).toBe(abas)
})

it('busca literal sem distinguir maiúsculas e cruza linhas quebradas pelo terminal', () => {
  const buffer = grade('AB$[', '>c]  ', 'c]  ')
  expect(buscar(buffer, 4, '$[C]')).toEqual([{ x: 2, y: 0, tamanho: 4 }])
  expect(buscar(buffer, 4, '  c]')).toEqual([])
  expect(buscar(buffer, 4, '')).toEqual([])
})

it('conta as duas células dos caracteres largos na seleção', () => {
  const buffer = grade('船1234')
  expect(buscar(buffer, 6, '船1')).toEqual([{ x: 0, y: 0, tamanho: 3 }])
  expect(buscar(buffer, 6, '34')).toEqual([{ x: 4, y: 0, tamanho: 2 }])
})

it('nomeDaSessao tira o enfeite do Claude e ignora o título do shell', () => {
  expect(nomeDaSessao('✳ Corrigir filial do pedido')).toBe('Corrigir filial do pedido')
  expect(nomeDaSessao('⠂ Corrigir filial do pedido')).toBe('Corrigir filial do pedido')
  expect(nomeDaSessao('npm run dev')).toBe('npm run dev')
  for (const t of ['', '✳ ', 'C:\\Program Files\\PowerShell\\7\\pwsh.exe', 'Windows PowerShell', 'Administrador: PowerShell 7', 'pwsh', 'claude.cmd'])
    expect(nomeDaSessao(t)).toBeNull()
})
