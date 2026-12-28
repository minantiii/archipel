import { describe, expect, it } from 'vitest'
import type { ConversaSalva } from '@shared/types'
import { anotar, encerrar, interpretar, LIMITE } from './registro'

const conversa = (id: string, resto: Partial<ConversaSalva> = {}): ConversaSalva => ({
  motor: 'claude',
  id,
  pasta: 'C:\\mapa\\ilha',
  agente: null,
  mapa: 'C:\\mapa',
  titulo: null,
  vistaEm: '2026-12-28T12:00:00.000Z',
  aberta: true,
  ...resto
})

describe('registro de conversas', () => {
  it('sobrevive a ida e volta pelo disco', () => {
    const lista = [conversa('a1', { titulo: 'Olá', agente: 'revisor' }), conversa('b2', { motor: 'codex', aberta: false })]
    expect(interpretar(JSON.stringify(lista))).toEqual(lista)
  })

  it('arquivo estragado vira lista vazia, e item estranho sai sozinho', () => {
    expect(interpretar('')).toEqual([])
    expect(interpretar('{"a":1}')).toEqual([])
    const bruto = JSON.stringify([null, { motor: 'outro', id: 'x', pasta: 'p' }, conversa('ok')])
    expect(interpretar(bruto).map((c) => c.id)).toEqual(['ok'])
  })

  it('recusa id que escaparia do argumento na linha de comando', () => {
    const ids = ['--dangerously-skip-permissions', "a'; calc", 'a b', '', 'a\n']
    expect(interpretar(JSON.stringify(ids.map((id) => conversa(id))))).toEqual([])
  })

  it('anotar põe no topo sem repetir e sem perder o título', () => {
    const lista = anotar([conversa('a'), conversa('b', { titulo: 'Mapa', aberta: false })], conversa('b'))
    expect(lista.map((c) => c.id)).toEqual(['b', 'a'])
    expect(lista[0]).toMatchObject({ titulo: 'Mapa', aberta: true })
  })

  it('tem teto', () => {
    let lista: ConversaSalva[] = []
    for (let i = 0; i < LIMITE + 5; i++) lista = anotar(lista, conversa(`c${i}`))
    expect(lista).toHaveLength(LIMITE)
    expect(lista[0].id).toBe(`c${LIMITE + 4}`)
  })

  it('encerrar mantém a conversa na lista', () => {
    const [a, b] = encerrar([conversa('a'), conversa('b')], 'a', '2026-12-29T00:00:00.000Z')
    expect(a).toMatchObject({ id: 'a', aberta: false, vistaEm: '2026-12-29T00:00:00.000Z' })
    expect(b.aberta).toBe(true)
  })
})
