import { app } from 'electron'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import type { ConversaSalva } from '@shared/types'
import { escreverAtomico } from '../vault/io'
import {
  claudeTemHistorico,
  codexDaAba,
  codexTemHistorico,
  conversasDoClaude,
  conversasDoCodex,
  estaVivo,
  paisDosProcessos,
  raizDoProcesso,
  type SessaoDoClaude
} from './detectar'
import { anotar, encerrar, interpretar } from './registro'

/**
 * Liga cada aba do terminal à conversa que roda nela e guarda isso em
 * `%APPDATA%\archipel\conversas.json`, para retomar depois.
 *
 * O registro é gravado enquanto a conversa está aberta, e não na saída: queda de
 * energia não avisa. O que sobra marcado como `aberta` é o que estava na tela.
 */

const INTERVALO_MS = 5000

/**
 * Quanto se espera para dar uma conversa por encerrada. Ao desligar, o Windows
 * mata o Claude e o Codex antes do Archipel; sem a espera, isso pareceria a
 * pessoa saindo deles, e nada voltaria no dia seguinte.
 */
const ESPERA_PARA_ENCERRAR_MS = 10000

export interface AbaVigiada {
  pid: number
  abertaEm: number
  agente: string | null
  mapa: string | null
  /** O último título que o programa da aba mandou ao terminal. */
  titulo: string
  /** `vista`: já apareceu rodando, então sumir quer dizer que a pessoa saiu dela. */
  conversa: { id: string; vista: boolean } | null
}

let lista: ConversaSalva[] | null = null
let fila: Promise<unknown> = Promise.resolve()
let aoMudar = (): void => undefined
let abas: () => AbaVigiada[] = () => []
let saindo = false

const caminho = (): string => join(app.getPath('userData'), 'conversas.json')

async function carregar(): Promise<ConversaSalva[]> {
  lista ??= interpretar(await fs.readFile(caminho(), 'utf8').catch(() => ''))
  return lista
}

/** Uma alteração por vez, para duas nunca partirem da mesma lista velha. */
function alterar(mudar: (atual: ConversaSalva[]) => ConversaSalva[]): Promise<void> {
  const vez = fila.then(async () => {
    lista = mudar(await carregar())
    await escreverAtomico(caminho(), JSON.stringify(lista, null, 2))
    aoMudar()
  })
  fila = vez.catch((erro) => console.error('Não deu para gravar as conversas:', erro))
  return fila as Promise<void>
}

const emUso = (id: string): boolean => abas().some((a) => a.conversa?.id === id)

export function anotarConversa(conversa: Omit<ConversaSalva, 'vistaEm' | 'aberta'>): Promise<void> {
  return alterar((atual) => anotar(atual, { ...conversa, vistaEm: new Date().toISOString(), aberta: true }))
}

/** A aba fechou, ou o motor saiu dela. */
export function soltarConversa(aba: AbaVigiada): void {
  const id = aba.conversa?.id
  aba.conversa = null
  if (!id || saindo) return
  setTimeout(() => {
    if (!saindo && !emUso(id)) void alterar((atual) => encerrar(atual, id, new Date().toISOString()))
  }, ESPERA_PARA_ENCERRAR_MS)
  aoMudar()
}

export async function acharConversa(id: string, mapa: string | null): Promise<ConversaSalva | null> {
  return (await carregar()).find((c) => c.id === id && c.mapa === mapa) ?? null
}

/** O que dá para retomar neste mapa: fora o que já está aberto e o que sumiu do disco. */
export async function conversasParaRetomar(mapa: string | null): Promise<ConversaSalva[]> {
  const candidatas = (await carregar()).filter((c) => c.mapa === mapa && !emUso(c.id))
  const existem = await Promise.all(
    candidatas.map((c) =>
      c.motor === 'claude' ? claudeTemHistorico(c.id) : c.motor === 'codex' ? codexTemHistorico(c.id) : true
    )
  )
  return candidatas.filter((_, i) => existem[i])
}

export const esquecerConversa = (id: string): Promise<void> =>
  alterar((atual) => atual.filter((c) => c.id !== id))

/** De qual aba é cada Claude já visto. `null` = de nenhuma, para não perguntar de novo. */
const donos = new Map<string, { aba: AbaVigiada; passos: number } | null>()

/** O Claude de cada aba, pela árvore de processos. */
async function claudePorAba(vigiadas: AbaVigiada[]): Promise<Map<AbaVigiada, SessaoDoClaude>> {
  // Processo mais velho que todas as abas não nasceu em nenhuma delas.
  const desde = Math.min(...vigiadas.map((a) => a.abertaEm))
  const vivas = (await conversasDoClaude(desde)).filter((c) => estaVivo(c.pid))

  if (vivas.some((c) => !donos.has(c.processo))) {
    const pais = await paisDosProcessos()
    // Sem a árvore não há resposta: tenta de novo na próxima volta.
    if (pais.size > 0) {
      const raizes = new Set(vigiadas.map((a) => a.pid))
      for (const c of vivas) {
        if (donos.has(c.processo)) continue
        const achado = raizDoProcesso(pais, c.pid, raizes)
        const aba = achado && vigiadas.find((a) => a.pid === achado.raiz)
        donos.set(c.processo, aba ? { aba, passos: achado.passos } : null)
      }
    }
  }

  const porAba = new Map<AbaVigiada, SessaoDoClaude>()
  // Um Claude chamado de dentro de outro fica mais fundo: vale o que está na tela.
  const ordem = vivas
    .flatMap((c) => {
      const dono = donos.get(c.processo)
      return dono ? [{ c, dono }] : []
    })
    .sort((a, b) => a.dono.passos - b.dono.passos)
  for (const { c, dono } of ordem) if (!porAba.has(dono.aba)) porAba.set(dono.aba, c)
  return porAba
}

async function vigiar(): Promise<void> {
  const vigiadas = abas().filter((a) => a.pid > 0)
  if (vigiadas.length === 0) {
    donos.clear()
    return
  }
  const claudes = await claudePorAba(vigiadas)
  const codex = await conversasDoCodex()

  for (const aba of vigiadas) {
    // Fechada enquanto se olhava o disco.
    if (!abas().includes(aba)) continue
    const claude = claudes.get(aba)
    const doCodex = claude
      ? null
      : codexDaAba(aba, codex, (id) => abas().some((a) => a !== aba && a.conversa?.id === id))
    const atual = claude
      ? { motor: 'claude' as const, id: claude.id, pasta: claude.pasta, titulo: claude.titulo }
      : doCodex && { motor: 'codex' as const, id: doCodex.id, pasta: doCodex.pasta, titulo: doCodex.nome }

    if (!atual) {
      // Antes de ser vista rodando, a conversa retomada ainda pode estar abrindo.
      if (aba.conversa?.vista) soltarConversa(aba)
      continue
    }
    const salva = (await carregar()).find((c) => c.id === atual.id)
    const mesma = aba.conversa?.id === atual.id
    if (!mesma) soltarConversa(aba)
    aba.conversa = { id: atual.id, vista: true }
    if (mesma && salva?.aberta && (atual.titulo ?? salva.titulo) === salva.titulo) continue
    await anotarConversa({ ...atual, agente: aba.agente, mapa: aba.mapa })
  }
}

export function cuidarDasConversas(abasAbertas: () => AbaVigiada[], avisar: () => void): void {
  abas = abasAbertas
  aoMudar = avisar
  app.on('before-quit', () => (saindo = true))
  const proxima = (): void => {
    setTimeout(() => {
      if (saindo) return
      void vigiar()
        .catch((erro) => console.error('Não deu para ver as conversas abertas:', erro))
        .finally(proxima)
    }, INTERVALO_MS)
  }
  proxima()
}
