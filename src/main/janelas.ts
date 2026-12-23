import { app, BrowserWindow, screen, shell } from 'electron'
import { join } from 'node:path'

/**
 * As janelas do app: a principal (o mapa) e as de terminal, que nascem quando uma
 * aba é arrastada para fora. As duas carregam a mesma página; o `?terminal=1` diz
 * ao renderer para desenhar só o terminal.
 */

/** Altura da barra de abas da janela de terminal, casada com `.destacada .terminal-abas`. */
const ALTURA_ABAS = 38

let principal: BrowserWindow | null = null

export function definirPrincipal(janela: BrowserWindow): void {
  principal = janela
  janela.on('closed', () => {
    if (principal === janela) principal = null
    // Fechar o Archipel fecha tudo: sem o mapa, ninguém receberia as abas de volta.
    for (const outra of BrowserWindow.getAllWindows()) outra.destroy()
  })
}

export function janelaPrincipal(): BrowserWindow | null {
  return principal && !principal.isDestroyed() ? principal : null
}

/** O que toda janela do app tem em comum, seja o mapa ou um terminal. */
export const PREFERENCIAS_COMUNS: Electron.BrowserWindowConstructorOptions = {
  autoHideMenuBar: true,
  webPreferences: {
    preload: join(__dirname, '../preload/index.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true
  }
}

export function carregarPagina(janela: BrowserWindow, consulta: Record<string, string> = {}): void {
  // Links externos vão para o navegador, nunca abrem uma janela Electron.
  janela.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.env.ELECTRON_RENDERER_URL) {
    const url = new URL(process.env.ELECTRON_RENDERER_URL)
    for (const [chave, valor] of Object.entries(consulta)) url.searchParams.set(chave, valor)
    void janela.loadURL(url.toString())
  } else {
    void janela.loadFile(join(__dirname, '../renderer/index.html'), { query: consulta })
  }
}

/** Janela só de terminal, com a barra de abas debaixo do ponteiro, onde a aba foi solta. */
export function criarJanelaTerminal(): BrowserWindow {
  const cursor = screen.getCursorScreenPoint()
  const { workArea } = screen.getDisplayNearestPoint(cursor)
  const width = Math.min(960, workArea.width)
  const height = Math.min(600, workArea.height)
  const limitar = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v))
  const janela = new BrowserWindow({
    ...PREFERENCIAS_COMUNS,
    width,
    height,
    x: limitar(cursor.x - 100, workArea.x, workArea.x + workArea.width - width),
    y: limitar(cursor.y - 18, workArea.y, workArea.y + workArea.height - height),
    minWidth: 420,
    minHeight: 220,
    show: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#1e1e23', symbolColor: '#e6e6ea', height: ALTURA_ABAS - 1 },
    backgroundColor: '#141416',
    title: 'Archipel',
    ...(app.isPackaged ? {} : { icon: join(__dirname, '../../build/icon.png') })
  })
  janela.once('ready-to-show', () => janela.show())
  carregarPagina(janela, { terminal: '1' })
  return janela
}
