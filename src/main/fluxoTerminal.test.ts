import { expect, it, vi } from 'vitest'
import { fluxoTerminal } from './fluxoTerminal'

function criar() {
  const pty = { pause: vi.fn(), resume: vi.fn() }
  const dados: string[] = []
  return { pty, dados, fluxo: fluxoTerminal(pty, (texto) => dados.push(texto)) }
}

it('entrega a primeira tecla sem espera e agrupa a rajada na ordem original', async () => {
  const { fluxo, dados } = criar()
  fluxo.receber('a')
  for (let i = 0; i < 1000; i++) fluxo.receber('⛵' + i)
  expect(dados).toEqual(['a'])
  await new Promise<void>((resolve) => setImmediate(resolve))
  expect(dados).toEqual(['a', Array.from({ length: 1000 }, (_, i) => '⛵' + i).join('')])
})

it('pausa só a aba sobrecarregada e retoma após o consumo confirmado', () => {
  const { fluxo, dados, pty } = criar()
  const outra = criar()
  const bloco = 'x'.repeat(32768)
  for (let i = 0; i < 8; i++) fluxo.receber(bloco)
  expect(pty.pause).toHaveBeenCalledTimes(1)
  expect(outra.pty.pause).not.toHaveBeenCalled()
  fluxo.consumiu(Infinity)
  fluxo.consumiu(-1)
  fluxo.consumiu(9999999)
  fluxo.consumiu(5 * bloco.length)
  expect(pty.resume).not.toHaveBeenCalled()
  fluxo.consumiu(bloco.length)
  expect(pty.resume).toHaveBeenCalledTimes(1)
  expect(dados.join('')).toBe(bloco.repeat(8))
})

it('entrega o último trecho uma vez antes de sair', async () => {
  const { fluxo, dados } = criar()
  fluxo.receber('a')
  fluxo.receber('b')
  fluxo.finalizar()
  await new Promise<void>((resolve) => setImmediate(resolve))
  expect(dados).toEqual(['a', 'b'])
})
