import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebglAddon } from '@xterm/addon-webgl'
import { WebLinksAddon } from '@xterm/addon-web-links'
import '@xterm/xterm/css/xterm.css'
import { TERMINAIS, type TemaId } from '../lib/tema'
import { useStore } from '../state/store'
import { TIPO_ARRASTE } from './Sidebar'

/**
 * Terminal embutido, no rodapé do mapa.
 *
 * Cada aba é um shell de verdade rodando no main (`node-pty`); aqui só se
 * desenha (xterm.js) e se repassa o teclado. As abas continuam vivas com o
 * painel escondido: fechar o painel não mata o que está rodando, fechar a aba sim.
 */

export const ALTURA_PADRAO_TERMINAL = 260
export const ALTURA_MINIMA_TERMINAL = 110

interface Aba {
  chave: number
  ilha: string | null
  /** Aba de sessão de um agente: roda o motor dele em vez do shell. */
  agente: string | null
  /** Sessão do motor a retomar (continuar uma conversa delegada). */
  sessao: string | null
  titulo: string
}

const FONTE = "'Cascadia Mono', 'Cascadia Code', Consolas, 'Courier New', monospace"

const CHAVE_FONTE = 'archipel:terminal-fonte'
const FONTE_PADRAO = 14
const FONTE_MINIMA = 9
const FONTE_MAXIMA = 28

/** Tamanho da letra, o mesmo em todas as abas e lembrado entre aberturas. */
function fonteSalva(): number {
  const n = Number(localStorage.getItem(CHAVE_FONTE))
  return Number.isFinite(n) && n >= FONTE_MINIMA && n <= FONTE_MAXIMA ? n : FONTE_PADRAO
}

/** Avisa todas as sessões abertas de que o tamanho da letra mudou. */
const EVENTO_FONTE = 'archipel:terminal-fonte'

function mudarFonte(novo: number): void {
  const limitado = Math.min(FONTE_MAXIMA, Math.max(FONTE_MINIMA, Math.round(novo)))
  localStorage.setItem(CHAVE_FONTE, String(limitado))
  window.dispatchEvent(new Event(EVENTO_FONTE))
}

interface Props {
  visivel: boolean
  altura: number
  onAltura: (altura: number) => void
  /** Espaço à direita ocupado pelo painel da ilha, para o terminal não ficar embaixo dele. */
  recuoDireita: number
}

export default function PainelTerminal({
  visivel,
  altura,
  onAltura,
  recuoDireita
}: Props): React.JSX.Element {
  const t = useStore((e) => e.t)
  const tema = useStore((e) => e.tema)
  const pedido = useStore((e) => e.pedidoTerminal)
  const alternarTerminal = useStore((e) => e.alternarTerminal)
  const [abas, setAbas] = useState<Aba[]>([])
  const [ativa, setAtiva] = useState<number | null>(null)
  const proximaChave = useRef(1)
  const ultimoPedido = useRef(0)

  // As sessões avisam a saída por callback guardado; o ref evita fechar sobre uma
  // lista velha, e é atualizado na hora para dois efeitos do mesmo quadro se verem.
  const abasAtuais = useRef(abas)
  abasAtuais.current = abas

  const novaAba = (
    ilha: string | null,
    agente: string | null = null,
    sessao: string | null = null
  ): void => {
    const chave = proximaChave.current++
    const titulo = agente ? `⛵ ${agente}${sessao ? ' ↺' : ''}` : (ilha ?? '…')
    const lista = [...abasAtuais.current, { chave, ilha, agente, sessao, titulo }]
    abasAtuais.current = lista
    setAbas(lista)
    setAtiva(chave)
  }

  // Maximizar guarda a altura de antes para o segundo clique voltar a ela.
  const alturaAntes = useRef<number | null>(null)
  const alturaMaxima = (): number => Math.max(ALTURA_MINIMA_TERMINAL, window.innerHeight - 200)
  const maximizado = altura >= alturaMaxima() - 2
  const alternarMaximizar = (): void => {
    if (maximizado) {
      onAltura(alturaAntes.current ?? ALTURA_PADRAO_TERMINAL)
      alturaAntes.current = null
    } else {
      alturaAntes.current = altura
      onAltura(alturaMaxima())
    }
  }

  /** Fechar a aba mata o processo; numa sessão de agente isso perde a conversa em andamento. */
  const pedirParaFechar = (aba: Aba): void => {
    if (aba.agente && !window.confirm(t.terminalConfirmarFechar(aba.titulo))) return
    fecharAba(aba.chave)
  }

  const fecharAba = (chave: number): void => {
    const resto = abasAtuais.current.filter((a) => a.chave !== chave)
    abasAtuais.current = resto
    setAbas(resto)
    setAtiva((agora) => (agora === chave ? (resto[resto.length - 1]?.chave ?? null) : agora))
    // Sem aba nenhuma, o painel não tem o que mostrar.
    if (resto.length === 0 && useStore.getState().terminalVisivel) alternarTerminal()
  }

  // Pedido vindo de fora (menu da ilha): abre uma aba na pasta pedida.
  useEffect(() => {
    if (!pedido || pedido.vez === ultimoPedido.current) return
    ultimoPedido.current = pedido.vez
    novaAba(pedido.ilha, pedido.agente ?? null, pedido.sessao ?? null)
  }, [pedido])

  // Abriu o painel sem aba nenhuma: nasce uma na ilha selecionada, ou na raiz.
  useEffect(() => {
    if (!visivel || abasAtuais.current.length > 0) return
    novaAba(useStore.getState().selecionado)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visivel])

  /** Arrasta a borda de cima para mudar a altura. */
  const comecarRedimensionar = (evento: React.PointerEvent): void => {
    evento.preventDefault()
    const inicioY = evento.clientY
    const inicioAltura = altura
    const maxima = Math.max(ALTURA_MINIMA_TERMINAL, window.innerHeight - 200)
    document.body.classList.add('redimensionando-terminal')
    const mover = (e: PointerEvent): void => {
      const nova = inicioAltura + (inicioY - e.clientY)
      onAltura(Math.min(maxima, Math.max(ALTURA_MINIMA_TERMINAL, nova)))
    }
    const soltar = (): void => {
      document.body.classList.remove('redimensionando-terminal')
      window.removeEventListener('pointermove', mover)
      window.removeEventListener('pointerup', soltar)
    }
    window.addEventListener('pointermove', mover)
    window.addEventListener('pointerup', soltar)
  }

  return (
    <section
      className="painel-terminal"
      style={{
        height: altura,
        marginRight: recuoDireita,
        display: visivel ? undefined : 'none'
      }}
      aria-label={t.terminalTitulo}
    >
      <div className="alca-terminal" onPointerDown={comecarRedimensionar} />
      <header className="terminal-abas">
        {abas.map((aba) => (
          <div
            key={aba.chave}
            className={aba.chave === ativa ? 'terminal-aba ativa' : 'terminal-aba'}
            onClick={() => setAtiva(aba.chave)}
            onAuxClick={(e) => e.button === 1 && pedirParaFechar(aba)}
            title={aba.titulo}
          >
            <span>{aba.titulo}</span>
            <button
              className="terminal-fechar-aba"
              onClick={(e) => {
                e.stopPropagation()
                pedirParaFechar(aba)
              }}
              aria-label={t.terminalFecharAba}
            >
              ×
            </button>
          </div>
        ))}
        <button
          className="terminal-nova-aba"
          onClick={() => novaAba(useStore.getState().selecionado)}
          title={t.terminalNovaAba}
          aria-label={t.terminalNovaAba}
        >
          +
        </button>
        <button
          className="terminal-maximizar"
          onClick={alternarMaximizar}
          title={maximizado ? t.terminalRestaurar : t.terminalMaximizar}
          aria-label={maximizado ? t.terminalRestaurar : t.terminalMaximizar}
        >
          {maximizado ? '❐' : '▢'}
        </button>
        <button className="terminal-esconder" onClick={alternarTerminal} title={t.terminalEsconder}>
          ⌄
        </button>
      </header>
      <div className="terminal-corpo">
        {abas.map((aba) => (
          <Sessao
            key={aba.chave}
            ilha={aba.ilha}
            agente={aba.agente}
            sessao={aba.sessao}
            ativa={visivel && aba.chave === ativa}
            tema={tema}
            onTitulo={(titulo) =>
              !aba.agente &&
              setAbas((atuais) => atuais.map((a) => (a.chave === aba.chave ? { ...a, titulo } : a)))
            }
            onSaiu={() => fecharAba(aba.chave)}
          />
        ))}
      </div>
    </section>
  )
}

interface PropsSessao {
  ilha: string | null
  agente: string | null
  sessao: string | null
  ativa: boolean
  tema: TemaId
  onTitulo: (titulo: string) => void
  onSaiu: () => void
}

function Sessao({ ilha, agente, sessao, ativa, tema, onTitulo, onSaiu }: PropsSessao): React.JSX.Element {
  const caixa = useRef<HTMLDivElement | null>(null)
  const terminal = useRef<Terminal | null>(null)
  const ajuste = useRef<FitAddon | null>(null)
  const idPty = useRef<number | null>(null)
  const callbacks = useRef({ onTitulo, onSaiu })
  callbacks.current = { onTitulo, onSaiu }

  useEffect(() => {
    const elemento = caixa.current
    if (!elemento) return
    let encerrado = false

    const term = new Terminal({
      fontFamily: FONTE,
      fontSize: fonteSalva(),
      lineHeight: 1.15,
      cursorBlink: true,
      cursorStyle: 'bar',
      scrollback: 20000,
      allowTransparency: false,
      // O addon de Unicode 11 usa a API proposta do xterm.
      allowProposedApi: true,
      theme: TERMINAIS[useStore.getState().tema]
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    // Largura certa de emoji, caixas e símbolos que o Claude e o Codex desenham;
    // sem isto as colunas se desalinham e a tela "suja" a cada redesenho.
    term.loadAddon(new Unicode11Addon())
    term.unicode.activeVersion = '11'
    // Links http(s) clicáveis (Ctrl+clique); a janela abre no navegador do sistema.
    term.loadAddon(new WebLinksAddon())
    term.open(elemento)
    // WebGL redesenha rápido e sem piscar os painéis que o Claude/Codex atualizam
    // o tempo todo. Se a placa de vídeo não der conta, cai no desenho padrão.
    try {
      const webgl = new WebglAddon()
      webgl.onContextLoss(() => webgl.dispose())
      term.loadAddon(webgl)
    } catch {
      // Sem WebGL: segue com o renderizador comum.
    }
    terminal.current = term
    ajuste.current = fit
    if (elemento.offsetWidth > 0) fit.fit()

    // Escreve no processo; antes de ele abrir (`idPty` nulo) não há para onde.
    const enviar = (dados: string): void => {
      if (idPty.current !== null) window.api.terminal.escrever(idPty.current, dados)
    }

    const copiarSelecao = (): boolean => {
      if (!term.hasSelection()) return false
      void navigator.clipboard.writeText(term.getSelection())
      return true
    }

    // Caminhos com espaço vão entre aspas, como faz o Windows Terminal ao arrastar.
    const colarCaminhos = (caminhos: string[]): void => {
      const texto = caminhos.map((c) => (/\s/.test(c) ? `"${c}"` : c)).join(' ')
      if (texto) term.paste(texto)
    }

    // O xterm só cola texto. Sem texto na área de transferência, imagem (print) ou
    // arquivo copiado vira o caminho no disco, que o `claude` e afins anexam.
    const colarDaAreaDeTransferencia = async (): Promise<void> => {
      let texto = ''
      try {
        texto = await navigator.clipboard.readText()
      } catch {
        // Sem permissão de leitura: tenta como arquivo.
      }
      if (texto) {
        term.paste(texto)
        return
      }
      const caminho = await window.api.terminal.colarArquivo()
      if (caminho) colarCaminhos([caminho])
    }

    // Atalhos. O Ctrl+C só copia quando há seleção; sem ela, é a interrupção de sempre.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true
      const tecla = e.key.toLowerCase()
      const ctrl = e.ctrlKey && !e.altKey && !e.metaKey

      if (ctrl && !e.shiftKey && tecla === 'c' && term.hasSelection()) {
        copiarSelecao()
        term.clearSelection()
        return false
      }
      // Ctrl+Shift+C: copiar sempre (o mesmo do Windows Terminal).
      if (ctrl && e.shiftKey && tecla === 'c') {
        copiarSelecao()
        return false
      }
      // Ctrl+V, Ctrl+Shift+V e Shift+Insert ficam com o navegador, que dispara o
      // `paste` tratado logo abaixo.
      if ((ctrl && tecla === 'v') || (e.shiftKey && !e.ctrlKey && e.key === 'Insert')) return false

      // Shift+Enter: nova linha na mensagem do Claude/Codex sem enviar (Esc+Enter).
      if (agente && e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.altKey) {
        enviar('\x1b\r')
        return false
      }

      // Zoom da letra: Ctrl+= / Ctrl+- / Ctrl+0.
      if (ctrl && !e.shiftKey && (e.key === '=' || e.key === '+')) {
        mudarFonte(term.options.fontSize! + 1)
        return false
      }
      if (ctrl && !e.shiftKey && e.key === '-') {
        mudarFonte(term.options.fontSize! - 1)
        return false
      }
      if (ctrl && !e.shiftKey && e.key === '0') {
        mudarFonte(FONTE_PADRAO)
        return false
      }
      return true
    })

    const aoColar = (e: ClipboardEvent): void => {
      if (e.clipboardData?.getData('text/plain')) return
      e.preventDefault()
      e.stopPropagation()
      void window.api.terminal.colarArquivo().then((caminho) => {
        if (caminho) colarCaminhos([caminho])
      })
    }
    elemento.addEventListener('paste', aoColar, true)

    // Botão direito, como no Windows Terminal: com seleção copia, sem seleção cola.
    const aoBotaoDireito = (e: MouseEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      if (copiarSelecao()) term.clearSelection()
      else void colarDaAreaDeTransferencia()
    }
    elemento.addEventListener('contextmenu', aoBotaoDireito, true)

    // Ctrl + roda do mouse muda o tamanho da letra.
    const aoRolar = (e: WheelEvent): void => {
      if (!e.ctrlKey) return
      e.preventDefault()
      e.stopPropagation()
      mudarFonte(term.options.fontSize! + (e.deltaY < 0 ? 1 : -1))
    }
    elemento.addEventListener('wheel', aoRolar, { capture: true, passive: false })

    const aoMudarFonte = (): void => {
      term.options.fontSize = fonteSalva()
      if (elemento.offsetWidth > 0) fit.fit()
    }
    window.addEventListener(EVENTO_FONTE, aoMudarFonte)

    // Arrastar para o terminal: arquivos viram caminhos; texto solto (link, trecho
    // de outro app) vira o próprio texto. Tudo na fase de captura e sem deixar subir,
    // para a cortina de "soltar para mover ao mapa" e os ouvintes da janela não
    // atrapalharem. O `dragenter` também precisa de `preventDefault`: sem ele o
    // Chromium às vezes recusa o drop.
    const traz = (e: DragEvent, tipo: string): boolean => !!e.dataTransfer?.types.includes(tipo)
    // Ilha arrastada da lista também leva `text/plain`, mas é do mapa, não do terminal.
    const aceita = (e: DragEvent): boolean =>
      !traz(e, TIPO_ARRASTE) && (traz(e, 'Files') || traz(e, 'text/plain'))
    const aoArrastarPorCima = (e: DragEvent): void => {
      if (!aceita(e)) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer!.dropEffect = 'copy'
    }
    const aoSoltar = (e: DragEvent): void => {
      if (!aceita(e)) return
      e.preventDefault()
      e.stopPropagation()
      const arquivos = [...(e.dataTransfer?.files ?? [])]
      if (arquivos.length > 0) {
        colarCaminhos(arquivos.map((a) => window.api.sistema.caminhoDoArquivo(a)).filter(Boolean))
      } else {
        const texto = e.dataTransfer?.getData('text/plain') ?? ''
        if (texto) term.paste(texto)
      }
      term.focus()
    }
    const segurarArraste = (e: DragEvent): void => {
      if (!aceita(e)) return
      e.preventDefault()
      e.stopPropagation()
    }
    const alvosDoArraste: Array<[string, (e: DragEvent) => void]> = [
      ['dragenter', segurarArraste],
      ['dragleave', segurarArraste],
      ['dragover', aoArrastarPorCima],
      ['drop', aoSoltar]
    ]
    for (const [nome, ouvinte] of alvosDoArraste) {
      elemento.addEventListener(nome, ouvinte as EventListener, true)
    }

    // A saída pode chegar antes de o `abrir` responder: guarda até saber o id.
    const pendente: Array<[number, string]> = []
    const pararDeOuvir = window.api.terminal.aoReceber((id, dados) => {
      if (idPty.current === null) pendente.push([id, dados])
      else if (id === idPty.current) term.write(dados)
    })
    const pararDeOuvirSaida = window.api.terminal.aoSair((id) => {
      if (id === idPty.current) callbacks.current.onSaiu()
    })

    // A aba de agente conta como "em sessão" no barco enquanto existir.
    if (agente) useStore.getState().marcarAgenteAberto(agente, true)

    void window.api.terminal.abrir(ilha, term.cols, term.rows, agente, sessao).then(({ id, pasta }) => {
      if (encerrado) {
        window.api.terminal.fechar(id)
        return
      }
      idPty.current = id
      for (const [de, dados] of pendente) if (de === id) term.write(dados)
      pendente.length = 0
      callbacks.current.onTitulo(pasta.split(/[\\/]/).filter(Boolean).pop() ?? pasta)
      term.onData((dados) => window.api.terminal.escrever(id, dados))
      term.onResize(({ cols, rows }) => window.api.terminal.redimensionar(id, cols, rows))
      // O painel pode ter mudado de tamanho enquanto o processo abria: confere uma vez,
      // senão o Claude/Codex desenha para a largura antiga.
      window.api.terminal.redimensionar(id, term.cols, term.rows)
    }).catch((erro: unknown) => {
      // Agente apagado ou motor que não abriu: o motivo fica escrito na aba.
      term.write(`\r\n${erro instanceof Error ? erro.message : String(erro)}\r\n`)
    })

    const observador = new ResizeObserver(() => {
      if (elemento.offsetWidth > 0 && elemento.offsetHeight > 0) fit.fit()
    })
    observador.observe(elemento)

    return () => {
      encerrado = true
      if (agente) useStore.getState().marcarAgenteAberto(agente, false)
      observador.disconnect()
      elemento.removeEventListener('paste', aoColar, true)
      elemento.removeEventListener('contextmenu', aoBotaoDireito, true)
      elemento.removeEventListener('wheel', aoRolar, true)
      window.removeEventListener(EVENTO_FONTE, aoMudarFonte)
      for (const [nome, ouvinte] of alvosDoArraste) {
        elemento.removeEventListener(nome, ouvinte as EventListener, true)
      }
      pararDeOuvir()
      pararDeOuvirSaida()
      if (idPty.current !== null) window.api.terminal.fechar(idPty.current)
      term.dispose()
    }
    // A sessão nasce uma vez; trocar de ilha é abrir outra aba.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (terminal.current) terminal.current.options.theme = TERMINAIS[tema]
  }, [tema])

  // Ao aparecer, reajusta ao tamanho (escondida ela não tinha medida) e pega o foco.
  useEffect(() => {
    if (!ativa) return
    const quadro = requestAnimationFrame(() => {
      if (caixa.current && caixa.current.offsetWidth > 0) ajuste.current?.fit()
      terminal.current?.focus()
    })
    return () => cancelAnimationFrame(quadro)
  }, [ativa])

  return (
    <div className="terminal-sessao" ref={caixa} style={{ display: ativa ? undefined : 'none' }} />
  )
}
