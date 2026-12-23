import { describe, expect, it } from 'vitest'
import { area, contar, encaixar, montar, retirar, segueModelo, trocar, zonaDoPonto, type Quadros } from './divisao'

const [A, B, C, D, E] = [1, 2, 3, 4, 5]

describe('encaixar', () => {
  it('chega a quatro terminais arrastando um de cada vez', () => {
    let q = encaixar([A, A, A, A], B, 'esquerda', null)
    expect(q).toEqual([B, A, B, A])
    q = encaixar(q, C, 'cima-esquerda', null)
    expect(q).toEqual([C, A, B, A])
    q = encaixar(q, D, 'cima-direita', null)
    expect(q).toEqual([C, D, B, A])
  })
  it('canto com um terminal só vira metade, sem buraco', () => {
    expect(encaixar([A, A, A, A], B, 'cima-esquerda', null)).toEqual([B, A, B, A])
  })
  it('a única aba visível divide com a reserva', () => {
    expect(encaixar([A, A, A, A], A, 'direita', B)).toEqual([B, A, B, A])
    expect(encaixar([A, A, A, A], A, 'direita', null)).toEqual([A, A, A, A])
  })
  it('quem já aparecia troca de lugar', () => {
    expect(encaixar([A, B, A, B], A, 'direita', null)).toEqual([B, A, B, A])
    expect(encaixar([A, B, C, D], D, 'cima-esquerda', null)).toEqual([D, B, C, A])
  })
  it('aba nova por cima esconde a que estava ali', () => {
    expect(encaixar([A, B, C, D], E, 'cima-direita', null)).toEqual([A, E, C, D])
    expect(encaixar([A, B, C, D], E, 'cheio', null)).toEqual([E, E, E, E])
  })
  it('nunca deixa área que não seja retângulo nem perde a aba arrastada', () => {
    const zonas = ['cheio', 'esquerda', 'direita', 'cima', 'baixo', 'cima-esquerda', 'cima-direita', 'baixo-esquerda', 'baixo-direita'] as const
    let q: Quadros = [A, A, A, A]
    for (let n = 0; n < 2000; n++) {
      const aba = 1 + ((n * 7) % 5)
      q = encaixar(q, aba, zonas[(n * 11 + (n >> 3)) % 9], n % 2 ? 9 : null)
      expect(q).toContain(aba)
      for (const c of new Set(q)) {
        const r = area(q, c)!
        const lados = (r.coluna[1] - r.coluna[0] + 1) * (r.linha[1] - r.linha[0] + 1)
        expect(q.filter((v) => v === c)).toHaveLength(lados)
      }
    }
  })
})

it('retirar devolve o espaço aos vizinhos', () => {
  expect(retirar([A, B, A, B], A)).toEqual([B, B, B, B])
  expect(contar(retirar([A, B, C, D], D))).toBe(3)
  expect(retirar([A, A, A, A], A)).toBeNull()
})

it('montar usa as abas abertas e marca com negativo o que falta criar', () => {
  expect(montar('colunas', 1, A, [B])).toEqual([B, A, B, A])
  const q = montar('quatro', 0, A, [A, B])
  expect(q.slice(0, 2)).toEqual([A, B])
  expect(new Set(q).size).toBe(4)
  expect(q[2]).toBeLessThan(0)
  expect(segueModelo(q, 'quatro')).toBe(true)
  expect(segueModelo(q, 'colunas')).toBe(false)
})

it('trocar mantém a divisão ao escolher uma aba escondida', () => {
  expect(trocar([A, B, A, B], B, C)).toEqual([A, C, A, C])
  expect(trocar([A, B, A, B], A, B)).toEqual([A, B, A, B])
  expect(trocar(null, null, A)).toEqual([A, A, A, A])
})

it('zonaDoPonto separa cantos, bordas e meio', () => {
  expect(zonaDoPonto(0.05, 0.05)).toBe('cima-esquerda')
  expect(zonaDoPonto(0.95, 0.5)).toBe('direita')
  expect(zonaDoPonto(0.5, 0.95)).toBe('baixo')
  expect(zonaDoPonto(0.5, 0.5)).toBe('cheio')
})
