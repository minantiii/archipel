import { describe, expect, it } from 'vitest'
import { leitorDeTitulo, tituloTemNome } from './titulo'

const ler = (...pedacos: string[]): string[] => {
  const vistos: string[] = []
  const leitor = leitorDeTitulo((t) => vistos.push(t))
  pedacos.forEach(leitor)
  return vistos
}

describe('leitorDeTitulo', () => {
  it('lê títulos com os dois finais e ignora outras sequências', () => {
    expect(ler('a\x1b]0;um\x07b\x1b]8;;http://x\x1b\\c\x1b]2;dois\x1b\\')).toEqual(['um', 'dois'])
  })
  it('junta título partido em qualquer ponto', () => {
    const inteiro = 'x\x1b]0;Olá | mapa\x1b\\y'
    for (let i = 1; i < inteiro.length; i++) {
      expect(ler(inteiro.slice(0, i), inteiro.slice(i))).toEqual(['Olá | mapa'])
    }
  })
  it('título vazio conta: é como o Codex se despede', () => {
    expect(ler('\x1b]0;\x07')).toEqual([''])
  })
})

describe('tituloTemNome', () => {
  it('reconhece com ou sem o símbolo girando', () => {
    expect(tituloTemNome('Responda com ok | mapa', 'Responda com ok')).toBe(true)
    expect(tituloTemNome('⠼ Responda com ok | mapa', 'Responda com ok')).toBe(true)
  })
  it('aceita nome encurtado, mas não nome parecido', () => {
    expect(tituloTemNome('Liste pendências… | mapa', 'Liste pendências do projeto')).toBe(true)
    expect(tituloTemNome('Responda | mapa', 'Responda com ok')).toBe(false)
  })
  it('ignora caractere de controle gravado no nome', () => {
    expect(tituloTemNome('Sobre vulcf | mapa', 'Sobre vulc\u0000f')).toBe(true)
  })
  it('título sem pasta não é do Codex', () => {
    expect(tituloTemNome('Testar', 'Testar')).toBe(false)
    expect(tituloTemNome('', 'Testar')).toBe(false)
  })
})
