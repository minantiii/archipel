import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import type { DatabaseSync as Banco } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  claudeTemHistorico,
  codexDaAba,
  codexTemHistorico,
  conversasDoClaude,
  conversasDoCodex,
  raizDoProcesso,
  type ConversaDoCodex
} from './detectar'

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as { DatabaseSync: typeof Banco }

let base: string
beforeEach(async () => {
  base = await fs.mkdtemp(join(tmpdir(), 'archipel-conversas-'))
})
afterEach(() => fs.rm(base, { recursive: true, force: true }))

describe('Claude', () => {
  const sessao = async (pid: number, resto: object = {}): Promise<void> => {
    await fs.mkdir(join(base, 'sessions'), { recursive: true })
    const dados = { pid, sessionId: `s${pid}`, cwd: 'C:\\ilha', startedAt: 2000, kind: 'interactive', entrypoint: 'cli', ...resto }
    await fs.writeFile(join(base, 'sessions', `${pid}.json`), JSON.stringify(dados))
  }
  const historico = async (id: string): Promise<void> => {
    await fs.mkdir(join(base, 'projects', 'C--ilha'), { recursive: true })
    await fs.writeFile(join(base, 'projects', 'C--ilha', `${id}.jsonl`), '')
  }

  it('acha a sessão interativa que já tem mensagem', async () => {
    await sessao(10, { name: 'Próximos  passos' })
    await historico('s10')
    expect(await conversasDoClaude(1000, base)).toEqual([
      { id: 's10', pid: 10, processo: 'claude:10:2000', pasta: 'C:\\ilha', titulo: 'Próximos passos' }
    ])
  })

  it('ignora tarefa delegada, sessão velha, conversa vazia e arquivo quebrado', async () => {
    await sessao(1, { entrypoint: 'sdk-cli' })
    await sessao(2, { startedAt: 500 })
    await sessao(3)
    await fs.writeFile(join(base, 'sessions', '4.json'), '{"pid":')
    for (const id of ['s1', 's2', 's4']) await historico(id)
    expect(await conversasDoClaude(1000, base)).toEqual([])
    expect(await claudeTemHistorico('s3', base)).toBe(false)
  })

  it('sem a pasta do Claude, não há conversa', async () => {
    expect(await conversasDoClaude(0, join(base, 'nada'))).toEqual([])
  })
})

describe('Codex', () => {
  const montar = (threads: [id: string, nome: string | null, fonte: string][]): void => {
    // A versão mais alta é a que vale: a antiga fica para trás no disco.
    new DatabaseSync(join(base, 'state_4.sqlite')).close()
    const estado = new DatabaseSync(join(base, 'state_5.sqlite'))
    estado.exec(
      'CREATE TABLE threads (id TEXT, name TEXT, cwd TEXT, source TEXT, rollout_path TEXT, archived INTEGER, updated_at INTEGER)'
    )
    for (const [id, nome, fonte] of threads) {
      estado
        .prepare('INSERT INTO threads VALUES (?, ?, ?, ?, ?, 0, 7)')
        .run(id, nome, '\\\\?\\C:\\ilha', fonte, join(base, `${id}.jsonl`))
    }
    estado.close()
  }

  it('lista só as interativas com nome', async () => {
    montar([['a', 'Testar', 'vscode'], ['b', 'Delegada', 'exec'], ['c', null, 'cli'], ['d', 'Sub', '{"subagent":"x"}']])
    expect(await conversasDoCodex(base)).toEqual([{ id: 'a', nome: 'Testar', pasta: 'C:\\ilha', mexidaEm: 7000 }])
  })

  it('só é retomável com o arquivo da conversa no disco', async () => {
    montar([['a', 'A', 'cli'], ['b', 'B', 'cli']])
    await fs.writeFile(join(base, 'a.jsonl'), '')
    expect(await codexTemHistorico('a', base)).toBe(true)
    expect(await codexTemHistorico('b', base)).toBe(false)
  })

  it('formato desconhecido não derruba nada', async () => {
    new DatabaseSync(join(base, 'state_9.sqlite')).close()
    expect(await conversasDoCodex(base)).toEqual([])
    expect(await codexTemHistorico('a', base)).toBe(false)
  })
})

describe('codexDaAba', () => {
  const c = (id: string, nome: string, mexidaEm: number): ConversaDoCodex => ({ id, nome, pasta: 'C:\\ilha', mexidaEm })
  const aba = (titulo: string, id?: string) => ({ titulo, abertaEm: 5000, conversa: id ? { id } : null })
  const livre = (): boolean => false

  it('acha pelo nome no título, e a recente ganha da antiga de mesmo nome', () => {
    const lista = [c('nova', 'Testar', 6000), c('velha', 'Testar', 1000), c('outra', 'Mapa', 7000)]
    expect(codexDaAba(aba('⠋ Testar | ilha'), lista, livre)?.id).toBe('nova')
  })
  it('retomada sem mensagem nova: vale a única com o nome', () => {
    expect(codexDaAba(aba('Testar | ilha'), [c('velha', 'Testar', 1000)], livre)?.id).toBe('velha')
  })
  it('em dúvida, não escolhe; mas a que já era da aba continua', () => {
    const lista = [c('x', 'Testar', 6000), c('y', 'Testar', 7000)]
    expect(codexDaAba(aba('Testar | ilha'), lista, livre)).toBeNull()
    expect(codexDaAba(aba('Testar | ilha', 'x'), lista, livre)?.id).toBe('x')
    expect(codexDaAba(aba('Testar | ilha'), lista, (id) => id === 'x')?.id).toBe('y')
  })
  it('depois de sair do Codex, o título é do shell', () => {
    expect(codexDaAba(aba('C:\\Windows\\powershell.exe', 'x'), [c('x', 'Testar', 6000)], livre)).toBeNull()
  })
})

describe('raizDoProcesso', () => {
  const pais = new Map([[30, 20], [20, 10], [10, 1], [50, 51], [51, 50]])
  it('sobe até a aba e conta os passos', () => {
    expect(raizDoProcesso(pais, 30, new Set([10]))).toEqual({ raiz: 10, passos: 2 })
    expect(raizDoProcesso(pais, 10, new Set([10]))).toEqual({ raiz: 10, passos: 0 })
  })
  it('processo de fora e ciclo não são de ninguém', () => {
    expect(raizDoProcesso(pais, 30, new Set([99]))).toBeNull()
    expect(raizDoProcesso(pais, 50, new Set([99]))).toBeNull()
  })
})
