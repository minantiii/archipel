import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ID_VALIDO } from './registro'
import { semControles, tituloTemNome } from './titulo'

/**
 * Descobre qual conversa do Claude ou do Codex está em cada aba.
 *
 * Nada aqui adivinha pela pasta nem pela hora: duas sessões na mesma pasta seriam
 * trocadas. O Claude registra o próprio PID ao lado do id da conversa, e a árvore
 * de processos diz em qual aba ele nasceu. O Codex escreve o nome da conversa no
 * título do terminal.
 *
 * São arquivos internos deles, que podem mudar numa versão nova. Por isso toda
 * leitura falha em silêncio: sem o registro, a aba só deixa de ser retomável.
 */

export interface SessaoDoClaude {
  id: string
  pid: number
  /** Separa este processo de outro que o Windows ponha depois no mesmo PID. */
  processo: string
  pasta: string
  titulo: string | null
}

const pastaDoClaude = (): string => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
const pastaDoCodex = (): string => process.env.CODEX_HOME || join(homedir(), '.codex')

function titulo(bruto: unknown): string | null {
  if (typeof bruto !== 'string') return null
  const limpo = bruto.replace(/\s+/g, ' ').trim()
  return limpo ? (limpo.length > 90 ? `${limpo.slice(0, 89)}…` : limpo) : null
}

// --- Claude -------------------------------------------------------------------

/** Conversas já vistas no disco. Só o "sim" é guardado: o "não" muda na primeira mensagem. */
const comHistorico = new Set<string>()

/** Sem mensagem nenhuma o Claude não grava a conversa, e o `--resume` dela falharia. */
export async function claudeTemHistorico(id: string, base = pastaDoClaude()): Promise<boolean> {
  const chave = `${base}|${id}`
  if (comHistorico.has(chave)) return true
  const projetos = join(base, 'projects')
  for (const projeto of await fs.readdir(projetos).catch(() => [] as string[])) {
    const achou = await fs.stat(join(projetos, projeto, `${id}.jsonl`)).catch(() => null)
    if (!achou?.isFile()) continue
    comHistorico.add(chave)
    return true
  }
  return false
}

/** Sessões interativas do Claude abertas desde `desde` (ms): um JSON por processo. */
export async function conversasDoClaude(desde: number, base = pastaDoClaude()): Promise<SessaoDoClaude[]> {
  const pasta = join(base, 'sessions')
  const achadas: SessaoDoClaude[] = []
  for (const nome of await fs.readdir(pasta).catch(() => [] as string[])) {
    if (!/^\d+\.json$/.test(nome)) continue
    try {
      const s = JSON.parse(await fs.readFile(join(pasta, nome), 'utf8')) as Record<string, unknown>
      // `claude -p` (tarefa delegada) também se registra, mas não é uma aba.
      if (s.kind !== 'interactive' || s.entrypoint !== 'cli') continue
      if (typeof s.pid !== 'number' || typeof s.startedAt !== 'number' || s.startedAt < desde) continue
      if (typeof s.sessionId !== 'string' || !ID_VALIDO.test(s.sessionId)) continue
      if (typeof s.cwd !== 'string' || !(await claudeTemHistorico(s.sessionId, base))) continue
      achadas.push({
        id: s.sessionId,
        pid: s.pid,
        processo: `claude:${s.pid}:${s.startedAt}`,
        pasta: s.cwd,
        titulo: titulo(s.name)
      })
    } catch {
      // Arquivo no meio de uma gravação, ou de um processo que acabou de sair.
    }
  }
  return achadas
}

// --- Codex --------------------------------------------------------------------

/** `state_5.sqlite`: o número sobe quando o Codex muda o formato. */
async function bancoDoCodex(base: string, nome: string): Promise<string | null> {
  const versoes = (await fs.readdir(base).catch(() => [] as string[]))
    .flatMap((arquivo) => {
      const casa = new RegExp(`^${nome}_(\\d+)\\.sqlite$`).exec(arquivo)
      return casa ? [{ arquivo, versao: Number(casa[1]) }] : []
    })
    .sort((a, b) => b.versao - a.versao)
  return versoes[0] ? join(base, versoes[0].arquivo) : null
}

function consultar<T>(caminho: string, usar: (banco: DatabaseSync) => T): T {
  const banco = new DatabaseSync(caminho, { readOnly: true })
  try {
    return usar(banco)
  } finally {
    banco.close()
  }
}

export async function codexTemHistorico(id: string, base = pastaDoCodex()): Promise<boolean> {
  try {
    const estado = await bancoDoCodex(base, 'state')
    if (!estado) return false
    const linha = consultar(estado, (b) =>
      b.prepare('SELECT rollout_path AS arquivo FROM threads WHERE id = ? AND archived = 0').get(id)
    ) as { arquivo: string } | undefined
    return !!linha && (await fs.stat(linha.arquivo)).isFile()
  } catch {
    return false
  }
}

export interface ConversaDoCodex {
  id: string
  nome: string
  pasta: string
  /** Última atividade, em ms. */
  mexidaEm: number
}

/**
 * Conversas interativas do Codex que já têm nome. As delegadas (`exec`) e as de
 * subagentes ficam de fora.
 *
 * O processo não serve para achar a aba: um servidor só, em segundo plano, roda as
 * conversas de todas elas e continua vivo depois que a pessoa sai.
 */
export async function conversasDoCodex(base = pastaDoCodex()): Promise<ConversaDoCodex[]> {
  try {
    const estado = await bancoDoCodex(base, 'state')
    if (!estado) return []
    const linhas = consultar(estado, (b) =>
      b
        .prepare(
          `SELECT id, name, cwd, updated_at FROM threads
           WHERE archived = 0 AND source IN ('cli', 'vscode') AND name IS NOT NULL AND name <> ''
           ORDER BY updated_at DESC LIMIT 500`
        )
        .all()
    ) as unknown as { id: string; name: string; cwd: string; updated_at: number }[]
    return linhas
      .filter((l) => ID_VALIDO.test(l.id))
      .map((l) => ({
        id: l.id,
        nome: semControles(l.name),
        pasta: l.cwd.replace(/^\\\\\?\\(?!UNC\\)/, ''),
        mexidaEm: l.updated_at * 1000
      }))
  } catch {
    return []
  }
}

/**
 * A conversa do Codex que uma aba mostra, pelo nome que ele escreve no título.
 * Com mais de uma candidata, nenhuma: retomar a conversa errada é pior que não retomar.
 */
export function codexDaAba(
  aba: { titulo: string; abertaEm: number; conversa: { id: string } | null },
  conversas: readonly ConversaDoCodex[],
  emOutraAba: (id: string) => boolean
): ConversaDoCodex | null {
  const iguais = conversas.filter((c) => tituloTemNome(aba.titulo, c.nome))
  const mesma = iguais.find((c) => c.id === aba.conversa?.id)
  if (mesma) return mesma
  const livres = iguais.filter((c) => !emOutraAba(c.id))
  // O banco guarda segundos inteiros: sem a folga, a primeira mensagem ficaria "antes".
  const recentes = livres.filter((c) => c.mexidaEm >= aba.abertaEm - 1000)
  const candidatas = recentes.length > 0 ? recentes : livres
  return candidatas.length === 1 ? candidatas[0] : null
}

// --- Processos ----------------------------------------------------------------

/** Pai de cada processo vivo. Custa um PowerShell no Windows: só se pede para PID novo. */
export function paisDosProcessos(): Promise<Map<number, number>> {
  const [programa, args] =
    process.platform === 'win32'
      ? [
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            'Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }'
          ]
        ]
      : ['ps', ['-axo', 'pid=,ppid=']]
  return new Promise((pronto) => {
    execFile(programa, args, { windowsHide: true, timeout: 15000, maxBuffer: 4 << 20 }, (_erro, saida) => {
      const pais = new Map<number, number>()
      for (const linha of String(saida ?? '').split(/\r?\n/)) {
        const [pid, pai] = linha.trim().split(/\s+/).map(Number)
        if (pid && Number.isFinite(pai)) pais.set(pid, pai)
      }
      pronto(pais)
    })
  })
}

/** Sobe de pai em pai até uma das raízes. `passos` diz quão fundo o processo estava. */
export function raizDoProcesso(
  pais: ReadonlyMap<number, number>,
  pid: number,
  raizes: ReadonlySet<number>
): { raiz: number; passos: number } | null {
  let atual: number | undefined = pid
  // O limite também corta ciclos, que PIDs reaproveitados podem formar.
  for (let passos = 0; passos < 32 && atual; passos++) {
    if (raizes.has(atual)) return { raiz: atual, passos }
    atual = pais.get(atual)
  }
  return null
}

export function estaVivo(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (erro) {
    return (erro as NodeJS.ErrnoException).code === 'EPERM'
  }
}
