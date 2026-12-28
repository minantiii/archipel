import { randomUUID } from 'node:crypto'
import { fluxoTerminal } from './fluxoTerminal'
import { app, BrowserWindow, clipboard, ipcMain, webContents, type WebContents } from 'electron'
import { promises as fs } from 'node:fs'
import { basename, delimiter, extname, join } from 'node:path'
import { spawn, type IPty } from 'node-pty'
import {
  CANAIS,
  type AgenteFora,
  type ChegadaTerminal,
  type MotorAgente,
  type PacoteTerminal
} from '@shared/types'
import { obterRaiz } from './vault/config'
import { ambienteDoArchipel, sessaoDoAgente } from './agentes/ipc'
import { comandoRetomar } from './agentes/motores'
import {
  acharConversa,
  anotarConversa,
  conversasParaRetomar,
  cuidarDasConversas,
  esquecerConversa,
  soltarConversa,
  type AbaVigiada
} from './conversas'
import { ID_VALIDO } from './conversas/registro'
import { leitorDeTitulo } from './conversas/titulo'
import { criarJanelaTerminal, janelaPrincipal } from './janelas'

/**
 * O terminal embutido do Archipel: um shell de verdade (via `node-pty`), que o
 * renderer desenha com o xterm.js no painel embaixo do mapa.
 *
 * O renderer nunca escolhe caminho nem programa: pede "abra na ilha X" e quem
 * resolve a pasta, sempre dentro da raiz do mapa, é este lado.
 */

interface Sessao extends AbaVigiada {
  pty: IPty
  fluxo: ReturnType<typeof fluxoTerminal>
  dono: WebContents
  /** Saída guardada enquanto a aba muda de janela. `null` = entrega direto ao dono. */
  transito: string | null
  /** A aba desenhada, à espera de a janela nova assumir. */
  pacote: PacoteTerminal | null
  /** A janela nova já soube que a aba chegou. */
  anunciada: boolean
}

const sessoes = new Map<number, Sessao>()
let proximoId = 1
let saindo = false

/** PowerShell 7 quando instalado; senão o Windows PowerShell que vem com o sistema. */
async function shellPadrao(): Promise<string> {
  if (process.platform !== 'win32') return process.env.SHELL ?? '/bin/bash'
  return (await acharNoPath('pwsh')) ?? (await acharNoPath('powershell')) ?? 'powershell.exe'
}

/**
 * A pasta onde o shell nasce: a da ilha, se ela existir dentro da raiz; senão
 * a própria raiz. O `basename` impede que um id como `..\..\Windows` saia do mapa.
 */
async function pastaInicial(ilha: string | null): Promise<string> {
  const raiz = await obterRaiz()
  if (!raiz) return process.env.USERPROFILE ?? process.cwd()
  if (!ilha || basename(ilha) !== ilha) return raiz
  const caminho = join(raiz, ilha)
  try {
    if ((await fs.stat(caminho)).isDirectory()) return caminho
  } catch {
    // Ilha ausente no disco: cai na raiz em vez de falhar.
  }
  return raiz
}

/**
 * Caminho completo de um programa no PATH. O `node-pty` não procura sozinho, e
 * `claude`/`agy` instalados por usuário moram em pastas como `~/.local/bin`.
 */
async function acharNoPath(programa: string): Promise<string | null> {
  const extensoes = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : ['']
  for (const pasta of (process.env.PATH ?? '').split(delimiter)) {
    if (!pasta) continue
    for (const ext of extensoes) {
      const caminho = join(pasta, programa + ext)
      try {
        if ((await fs.stat(caminho)).isFile()) return caminho
      } catch {
        // Próximo.
      }
    }
  }
  return null
}

/**
 * O ambiente do app sem as marcas de uma sessão do Claude Code. Se o Archipel
 * foi aberto de dentro de uma (pelo terminal dela), o `claude` das abas se
 * acharia uma sessão filha e não guardaria as conversas.
 */
export function ambienteLimpo(): NodeJS.ProcessEnv {
  const ambiente = { ...process.env }
  for (const chave of Object.keys(ambiente)) {
    if (chave === 'CLAUDECODE' || chave.startsWith('CLAUDE_CODE_CHILD')) delete ambiente[chave]
  }
  return ambiente
}

interface Programa {
  arquivo: string
  args: string[]
  cwd: string
  /** A conversa que já se sabe qual é, antes de o motor abrir. */
  conversa?: { motor: MotorAgente; id: string }
}

/**
 * Uma conversa que rodava num terminal comum: abre o shell na pasta dela e chama o
 * motor lá dentro, para sair dele devolver o shell, como antes.
 */
async function programaDaConversa(id: string): Promise<Programa> {
  const salva = await acharConversa(id, await obterRaiz())
  if (!salva) throw new Error('Esta conversa não está mais na lista.')
  const pasta = await fs.stat(salva.pasta).catch(() => null)
  if (!pasta?.isDirectory()) throw new Error(`A pasta desta conversa não existe mais: ${salva.pasta}`)

  const { programa, args } = comandoRetomar(salva.motor, salva.id)
  const caminho = await acharNoPath(programa)
  if (!caminho) throw new Error(`Não encontrei "${programa}" no PATH.`)
  const conversa = { motor: salva.motor, id: salva.id }
  if (process.platform !== 'win32') return { arquivo: caminho, args, cwd: salva.pasta, conversa }
  // O id já foi validado ao ler o registro; o caminho pode ter aspas simples.
  const linha = `& '${caminho.replace(/'/g, "''")}' ${args.join(' ')}`
  return { arquivo: await shellPadrao(), args: ['-NoExit', '-Command', linha], cwd: salva.pasta, conversa }
}

/** O que a aba roda: o shell padrão, uma conversa retomada, ou o motor de um agente. */
async function programaDaAba(
  ilha: string | null,
  agente: string | null,
  sessao: string | null
): Promise<Programa> {
  if (!agente && sessao) return programaDaConversa(sessao)
  if (!agente) return { arquivo: await shellPadrao(), args: [], cwd: await pastaInicial(ilha) }

  const { comando, pasta, agente: dados } = await sessaoDoAgente(agente, sessao)
  let id = sessao
  if (comando.programa === 'claude' && !sessao) {
    id = randomUUID()
    comando.args.unshift('--session-id', id)
  }
  // O Codex não aceita um id escolhido aqui: o dele aparece depois, em `conversas/`.
  const conversa = id ? { motor: dados.motor, id } : undefined
  const caminho = await acharNoPath(comando.programa)
  if (!caminho) {
    // Sem o motor instalado, a aba abre um shell explicando, em vez de sumir.
    const aviso = `Não encontrei "${comando.programa}" no PATH. Instale-o para usar o agente ${agente}.`
    return {
      arquivo: await shellPadrao(),
      args: process.platform === 'win32' ? ['-NoExit', '-Command', `Write-Host '${aviso}'`] : [],
      cwd: pasta
    }
  }
  // `.cmd` não roda direto pelo ConPTY: passa pelo `cmd.exe`.
  if (['.cmd', '.bat'].includes(extname(caminho).toLowerCase())) {
    return { arquivo: 'cmd.exe', args: ['/d', '/c', caminho, ...comando.args], cwd: pasta, conversa }
  }
  return { arquivo: caminho, args: comando.args, cwd: pasta, conversa }
}

/**
 * O que colar quando a área de transferência não tem texto: o xterm só sabe colar
 * texto, então imagem vira um PNG temporário e arquivo copiado no Explorer vira o
 * caminho dele. CLIs como o `claude` reconhecem o caminho de uma imagem colada e
 * a anexam.
 */
async function arquivoDaAreaDeTransferencia(): Promise<string | null> {
  if (process.platform === 'win32') {
    // Arquivo copiado no Explorer: caminho em UTF-16, terminado em NUL.
    const nome = clipboard.readBuffer('FileNameW').toString('utf16le').replace(/\0.*$/s, '')
    if (nome) return nome
  }
  const imagem = clipboard.readImage()
  if (imagem.isEmpty()) return null
  const pasta = join(app.getPath('temp'), 'archipel-imagens')
  await fs.mkdir(pasta, { recursive: true })
  const agora = new Date()
  const carimbo = agora.toISOString().replace(/[:.]/g, '-')
  const caminho = join(pasta, `imagem-${carimbo}.png`)
  await fs.writeFile(caminho, imagem.toPNG())
  return caminho
}

function fechar(id: number): void {
  const sessao = sessoes.get(id)
  if (!sessao) return
  sessoes.delete(id)
  soltarConversa(sessao)
  try {
    sessao.pty.kill()
  } catch {
    // O processo já tinha saído.
  }
  avisarFora()
}

/** A saída do shell vai para o dono do momento, ou espera, se a aba está mudando de janela. */
function novoFluxo(id: number, pty: IPty): Sessao['fluxo'] {
  return fluxoTerminal(pty, (dados) => {
    const sessao = sessoes.get(id)
    if (!sessao) return
    if (sessao.transito !== null) sessao.transito += dados
    else if (!sessao.dono.isDestroyed()) sessao.dono.send(CANAIS.terminalDados, id, dados)
  })
}

const vigiados = new WeakSet<WebContents>()

/** Fechar uma janela leva junto os shells que são dela, e só eles. */
function vigiarDono(dono: WebContents): void {
  if (vigiados.has(dono)) return
  vigiados.add(dono)
  dono.once('destroyed', () => {
    for (const [id, sessao] of [...sessoes]) if (sessao.dono === dono) fechar(id)
  })
}

/** Conta à janela do mapa quais agentes estão em janelas separadas, por causa dos barcos. */
function avisarFora(): void {
  const principal = janelaPrincipal()
  if (!principal || saindo) return
  const fora: AgenteFora[] = [...sessoes.values()].flatMap((s) =>
    s.agente && s.dono !== principal.webContents ? [{ agente: s.agente }] : []
  )
  principal.webContents.send(CANAIS.terminalFora, fora)
}

/**
 * Janela de terminal com o fechamento seguro: o X devolve as abas ao Archipel em
 * vez de matar o que roda nelas.
 */
function abrirJanelaTerminal(): WebContents {
  const janela = criarJanelaTerminal()
  const conteudo = janela.webContents
  let devolvendo = false
  janela.on('close', (evento) => {
    const temAbas = [...sessoes.values()].some((s) => s.dono === conteudo)
    if (saindo || !temAbas || !janelaPrincipal()) return
    evento.preventDefault()
    if (devolvendo) return
    devolvendo = true
    conteudo.send(CANAIS.terminalDevolver)
    // Se a janela travou, o segundo clique no X volta a tentar.
    setTimeout(() => (devolvendo = false), 4000)
  })
  // Janela travada não devolve nada: aí fecha mesmo, em vez de ficar presa na tela.
  conteudo.on('render-process-gone', () => janela.destroy())
  return conteudo
}

function destinoDaAba(destino: unknown): WebContents {
  if (typeof destino === 'number') {
    const alvo = webContents.fromId(destino)
    if (alvo && !alvo.isDestroyed() && BrowserWindow.fromWebContents(alvo)) return alvo
  }
  if (destino !== 'nova') {
    const principal = janelaPrincipal()
    if (principal) return principal.webContents
  }
  return abrirJanelaTerminal()
}

/** Mata todos os shells: ao fechar o app, nenhum fica órfão rodando escondido. */
export function fecharTerminais(): void {
  for (const id of [...sessoes.keys()]) fechar(id)
}

export function registrarTerminal(): void {
  app.on('before-quit', () => (saindo = true))

  cuidarDasConversas(
    () => [...sessoes.values()],
    () => {
      const principal = janelaPrincipal()
      if (principal && !saindo) principal.webContents.send(CANAIS.terminalConversasMudaram)
    }
  )
  ipcMain.handle(CANAIS.terminalConversas, async () => conversasParaRetomar(await obterRaiz()))
  ipcMain.handle(CANAIS.terminalEsquecerConversa, async (_evento, id: unknown): Promise<void> => {
    if (typeof id === 'string') await esquecerConversa(id)
  })

  ipcMain.handle(CANAIS.terminalSoltar, (evento, id: unknown): boolean => {
    const sessao = typeof id === 'number' ? sessoes.get(id) : undefined
    if (!sessao || sessao.dono !== evento.sender || sessao.transito !== null) return false
    // O que já estava na fila ainda é do dono antigo; dali em diante, espera.
    sessao.fluxo.finalizar()
    sessao.transito = ''
    sessao.fluxo = novoFluxo(id as number, sessao.pty)
    sessao.pty.resume()
    return true
  })

  ipcMain.handle(CANAIS.terminalEntregar, (evento, id: number, pacote: PacoteTerminal, destino: unknown): void => {
    const sessao = sessoes.get(id)
    if (!sessao || sessao.dono !== evento.sender || sessao.transito === null) return
    const alvo = destinoDaAba(destino)
    sessao.pacote = pacote
    sessao.anunciada = false
    sessao.dono = alvo
    vigiarDono(alvo)
    // Janela recém-criada ainda não ouve nada: ela pergunta por `chegadas` ao abrir.
    alvo.send(CANAIS.terminalChegou)
    const janela = BrowserWindow.fromWebContents(alvo)
    if (janela?.isVisible()) janela.focus()
    avisarFora()

    // Janela de terminal que entregou a última aba não tem mais o que mostrar. Quem
    // fecha é o main: a página que já tentou fechar uma vez não consegue de novo.
    const origem = BrowserWindow.fromWebContents(evento.sender)
    if (origem && origem !== janelaPrincipal()) {
      setImmediate(() => {
        const vazia = ![...sessoes.values()].some((s) => s.dono === evento.sender)
        if (vazia && !origem.isDestroyed()) origem.close()
      })
    }
  })

  ipcMain.handle(CANAIS.terminalChegadas, (evento): ChegadaTerminal[] =>
    [...sessoes].flatMap(([id, sessao]) => {
      if (sessao.dono !== evento.sender || !sessao.pacote || sessao.anunciada) return []
      sessao.anunciada = true
      const { titulo, nome, ilha, agente, mapa } = sessao.pacote
      return [{ id, titulo, nome, ilha, agente, mapa }]
    })
  )

  ipcMain.handle(CANAIS.terminalAdotar, (evento, id: number) => {
    const sessao = sessoes.get(id)
    if (!sessao?.pacote || sessao.dono !== evento.sender) throw new Error('A sessão já terminou.')
    const { conteudo, colunas, linhas } = sessao.pacote
    const resto = sessao.transito ?? ''
    sessao.pacote = null
    sessao.transito = null
    return { conteudo, colunas, linhas, resto }
  })

  ipcMain.on(CANAIS.terminalPuxar, (evento, janela: unknown, chave: unknown) => {
    if (typeof janela !== 'string' || typeof chave !== 'number') return
    for (const outra of BrowserWindow.getAllWindows()) {
      if (outra.webContents !== evento.sender)
        outra.webContents.send(CANAIS.terminalPediram, janela, chave, evento.sender.id)
    }
  })

  ipcMain.on(CANAIS.terminalTelaCheia, (evento, ativa: boolean) => {
    const janela = BrowserWindow.fromWebContents(evento.sender)
    if (janela && typeof ativa === 'boolean') janela.setFullScreen(ativa)
  })
  ipcMain.handle(
    CANAIS.terminalAbrir,
    async (
      evento,
      ilha: unknown,
      colunas: unknown,
      linhas: unknown,
      agente: unknown,
      sessao: unknown
    ) => {
      const nomeAgente = typeof agente === 'string' && agente ? agente : null
      // Id de sessão vai como argumento do motor: só letras, números e traços.
      const idSessao = typeof sessao === 'string' && ID_VALIDO.test(sessao) ? sessao : null
      const { arquivo, args, cwd, conversa } = await programaDaAba(
        typeof ilha === 'string' ? ilha : null,
        nomeAgente,
        idSessao
      )
      const mapaDaAba = await obterRaiz()
      const cols = typeof colunas === 'number' && colunas > 0 ? Math.floor(colunas) : 80
      const rows = typeof linhas === 'number' && linhas > 0 ? Math.floor(linhas) : 24

      const opcoes = {
        name: 'xterm-256color',
        cols,
        rows,
        cwd,
        env: {
          ...ambienteLimpo(),
          COLORTERM: 'truecolor',
          // Qualquer aba consegue passar tarefa a um agente com o `delegar`.
          ...(await ambienteDoArchipel(nomeAgente))
        } as Record<string, string>,
        useConpty: true
      }
      // O ConPTY que vem no Windows 10 às vezes não apaga uma célula no redesenho
      // (sobra uma letra digitada na caixa do Claude/Codex). O `node-pty` traz o
      // conpty.dll novo (o mesmo do Windows Terminal); se ele não carregar, usa o do sistema.
      let pty: IPty
      const abertaEm = Date.now()
      try {
        pty = spawn(arquivo, args, { ...opcoes, useConptyDll: process.platform === 'win32' })
      } catch {
        pty = spawn(arquivo, args, opcoes)
      }

      const id = proximoId++
      const dono = evento.sender
      const sessaoNova: Sessao = {
        pty,
        dono,
        fluxo: novoFluxo(id, pty),
        transito: null,
        pacote: null,
        anunciada: true,
        agente: nomeAgente,
        mapa: mapaDaAba,
        abertaEm,
        // Lido na hora: o `node-pty` só sabe o PID depois que o ConPTY conecta.
        get pid() {
          return pty.pid
        },
        titulo: '',
        conversa: conversa ? { id: conversa.id, vista: false } : null
      }
      sessoes.set(id, sessaoNova)
      if (conversa) {
        void anotarConversa({ ...conversa, pasta: cwd, agente: nomeAgente, mapa: mapaDaAba, titulo: null })
      }
      vigiarDono(dono)
      const lerTitulo = leitorDeTitulo((titulo) => (sessaoNova.titulo = titulo))
      pty.onData((dados) => {
        lerTitulo(dados)
        sessaoNova.fluxo.receber(dados)
      })
      pty.onExit(({ exitCode }) => {
        sessaoNova.fluxo.finalizar()
        sessoes.delete(id)
        soltarConversa(sessaoNova)
        if (!sessaoNova.dono.isDestroyed()) sessaoNova.dono.send(CANAIS.terminalSaiu, id, exitCode)
        avisarFora()
      })
      avisarFora()

      return { id, pasta: cwd }
    }
  )

  ipcMain.on(CANAIS.terminalConsumiu, (evento, id: number, tamanho: number) => {
    const sessao = sessoes.get(id)
    if (sessao?.dono === evento.sender) sessao.fluxo.consumiu(tamanho)
  })

  ipcMain.on(CANAIS.terminalEscrever, (_evento, id: unknown, dados: unknown) => {
    if (typeof id !== 'number' || typeof dados !== 'string') return
    sessoes.get(id)?.pty.write(dados)
  })

  ipcMain.on(
    CANAIS.terminalRedimensionar,
    (_evento, id: unknown, colunas: unknown, linhas: unknown) => {
      if (typeof id !== 'number' || typeof colunas !== 'number' || typeof linhas !== 'number')
        return
      if (colunas < 2 || linhas < 1) return
      try {
        sessoes.get(id)?.pty.resize(Math.floor(colunas), Math.floor(linhas))
      } catch {
        // Redimensionar um shell que acabou de sair lança; não há o que fazer.
      }
    }
  )

  ipcMain.handle(CANAIS.terminalColarArquivo, () => arquivoDaAreaDeTransferencia())

  ipcMain.on(CANAIS.terminalFechar, (evento, id: unknown) => {
    // A aba que mudou de janela não é mais de quem a soltou.
    if (typeof id === 'number' && sessoes.get(id)?.dono === evento.sender) fechar(id)
  })
}
