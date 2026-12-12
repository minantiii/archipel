import { useEffect, useRef, useState } from 'react'
import { BuscaTerminal, Desempenho } from './FerramentasTerminal'
import { moverAba } from '../lib/terminal'
import { DelegarTerminal } from './DelegarTerminal'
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
  mapa: string | null
  retomada?: string | null
  novaSaida?: boolean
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
  const raiz = useStore((e) => e.raiz)
  const terminais = useRef(new Map<number, Terminal>())
  const listaAbas = useRef<HTMLDivElement>(null)
  const pt = useStore((e) => e.idioma === 'pt')
  const time = useStore((e) => e.time)
  const [cheia, setCheia] = useState(false)
  const [ia, setIa] = useState(false)
  const [busca, setBusca] = useState(false)
  const [metricas, setMetricas] = useState(false)
  const painel = useRef<HTMLElement>(null)
  const [dupla, setDupla] = useState<[number, number] | null>(null)
  const [eixo, setEixo] = useState<'colunas' | 'linhas'>('colunas')
  const anterior = useRef<number | null>(null)
  const [fracao, setFracao] = useState(50)
  const atual = terminais.current.get(ativa ?? -1)
  const [salvas, setSalvas] = useState<{ agente: string; sessao: string }[]>([])
  const chaveSalvas = 'archipel:sessoes:' + raiz
  const [carregada, setCarregada] = useState('')
  const proximaChave = useRef(1)
  const ultimoPedido = useRef(0)

  // As sessões avisam a saída por callback guardado; o ref evita fechar sobre uma
  // lista velha, e é atualizado na hora para dois efeitos do mesmo quadro se verem.
  const abasAtuais = useRef(abas)
  abasAtuais.current = abas

  function atualizar(chave: number, mudanca: Partial<Aba>): void {
    const novas = abasAtuais.current.map((a) => a.chave === chave ? { ...a, ...mudanca } : a)
    abasAtuais.current = novas
    setAbas(novas)
  }

  useEffect(() => {
    if (!raiz || !time || carregada === chaveSalvas) return
    setCarregada(chaveSalvas)
    try {
      const itens = JSON.parse(localStorage.getItem(chaveSalvas) ?? '[]')
      setSalvas(itens.filter((s: { agente: string; sessao: string }) =>
        time.agentes.some((a) => a.nome === s.agente) && /^[\w-]{1,100}$/.test(s.sessao)))
    } catch { setSalvas([]) }
  }, [chaveSalvas, time, raiz, carregada])

  useEffect(() => {
    if (!raiz || carregada !== chaveSalvas || !time) return
    const sessoes = abas.flatMap((a) => a.mapa === raiz && a.agente && a.retomada
      ? [{ agente: a.agente, sessao: a.retomada }] : [])
    localStorage.setItem(chaveSalvas, JSON.stringify([...salvas, ...sessoes]))
  }, [abas, salvas, chaveSalvas, raiz, time, carregada])

  const novaAba = (
    ilha: string | null,
    agente: string | null = null,
    sessao: string | null = null
  ): number => {
    const chave = proximaChave.current++
    const titulo = agente ? `⛵ ${agente}${sessao ? ' ↺' : ''}` : (ilha ?? '…')
    const lista = [...abasAtuais.current, { chave, ilha, agente, sessao, titulo, mapa: raiz, retomada: sessao }]
    abasAtuais.current = lista
    setAbas(lista)
    setAtiva(chave)
    return chave
  }

  function dividir(sentido: typeof eixo): void {
    if (ativa === null) return
    if (dupla && eixo === sentido) {
      setDupla(null)
    } else if (!dupla) {
      const outra = abas.find((a) => a.chave !== ativa)?.chave ?? novaAba(useStore.getState().selecionado)
      setDupla([ativa, outra])
      setFracao(50)
    }
    setEixo(sentido)
    if (sentido === 'linhas' && altura < 420 && !cheia)
      onAltura(Math.min(alturaMaxima(), 480))
  }

  function telaCheia(): void {
    setCheia((valor) => !valor)
    atual?.focus()
  }

  useEffect(() => {
    if (!visivel) setCheia(false)
    if (!visivel || ativa === null) return
    for (const a of abasAtuais.current) {
      if (a.novaSaida && (a.chave === ativa || dupla?.includes(a.chave))) atualizar(a.chave, { novaSaida: false })
    }
    const antes = anterior.current
    anterior.current = ativa
    setDupla((par) => {
      if (!par || par.includes(ativa)) return par
      return antes === par[0] ? [ativa, par[1]] : [par[0], ativa]
    })
    setBusca(false)
  }, [visivel, ativa, dupla])

  useEffect(() => {
    if (!cheia) return
    window.api.terminal.telaCheia(true)
    return () => window.api.terminal.telaCheia(false)
  }, [cheia])

  useEffect(() => {
    const ouvir = (e: KeyboardEvent) => {
      if (!visivel || e.key !== 'F11') return
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) setCheia((valor) => !valor)
    }
    window.addEventListener('keydown', ouvir, true)
    return () => window.removeEventListener('keydown', ouvir, true)
  }, [visivel])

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
    setDupla((par) => par?.includes(chave) ? null : par)
    setAtiva((agora) => agora === chave ? (dupla?.find((id) => id !== chave) ?? resto.at(-1)?.chave ?? null) : agora)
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

  useEffect(() => {
    if (visivel) listaAbas.current?.querySelector('.ativa')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [ativa, visivel, recuoDireita])

  function atalhos(e: React.KeyboardEvent): void {
    if (!e.ctrlKey || e.altKey || e.metaKey) return
    if ((e.target as HTMLElement).closest('.console-ia') && e.code === 'KeyF') return
    if (e.code === 'KeyF' && !e.shiftKey) {
      setBusca(true)
      painel.current?.querySelector<HTMLInputElement>('.terminal-busca input')?.select()
    } else if (e.key === 'Tab' && abas.length) {
      const i = abas.findIndex((a) => a.chave === ativa)
      setAtiva(abas[(i + (e.shiftKey ? -1 : 1) + abas.length) % abas.length].chave)
    } else if (e.shiftKey && e.code === 'KeyT') {
      novaAba(useStore.getState().selecionado)
    } else if (e.shiftKey && e.code === 'KeyD' && raiz) {
      e.currentTarget.querySelector<HTMLButtonElement>('.terminal-delegar')?.click()
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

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
      ref={painel} className={cheia ? 'painel-terminal tela-cheia' : 'painel-terminal'} onKeyDownCapture={atalhos}
      style={{
        height: altura,
        marginRight: recuoDireita,
        display: visivel ? undefined : 'none'
      }}
      aria-label={t.terminalTitulo}
    >
      <div className="alca-terminal" onPointerDown={comecarRedimensionar} />
      <header className="terminal-abas">
        <div className="terminal-lista" ref={listaAbas}>
          {abas.map((aba) => (
            <div
              key={aba.chave}
              className={aba.chave === ativa ? 'terminal-aba ativa' : 'terminal-aba'}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('application/x-archipel-aba', String(aba.chave))
              }}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('application/x-archipel-aba')) e.preventDefault()
              }}
              onDrop={(e) => {
                const origem = Number(e.dataTransfer.getData('application/x-archipel-aba'))
                if (!origem) return
                e.preventDefault()
                e.stopPropagation()
                const lista = abasAtuais.current
                const nova = moverAba(lista, lista.findIndex((a) => a.chave === origem), lista.indexOf(aba))
                abasAtuais.current = nova
                setAbas(nova)
                atual?.focus()
              }}
              onClick={() => {
                setAtiva(aba.chave)
                terminais.current.get(aba.chave)?.focus()
              }}
              onAuxClick={(e) => e.button === 1 && pedirParaFechar(aba)}
              title={aba.titulo + ' · Ctrl+Tab'}
            >
              {aba.novaSaida && <i className="terminal-novidade" title={pt ? 'Nova saída' : 'New output'} />}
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
        </div>
        <button
          className="terminal-nova-aba"
          onClick={() => novaAba(useStore.getState().selecionado)}
          title={t.terminalNovaAba + ' · Ctrl+Shift+T'}
          aria-label={t.terminalNovaAba}
        >
          +
        </button>
        <div className="terminal-ferramentas">
          {salvas.length > 0 && <button className="terminal-retomar"
            title={pt ? 'Retomar agentes do mapa. O Codex pode pedir a conversa.' : 'Restore agents. Codex may ask which session.'}
            onClick={() => {
              for (const s of salvas) novaAba(null, s.agente, s.sessao)
              setSalvas([])
            }}>↺ {salvas.length}</button>}
          <button title="Ctrl+F" aria-label={pt ? 'Buscar' : 'Find'} onClick={() => setBusca(!busca)}>⌕</button>
          <button title={pt ? 'Lado a lado' : 'Side by side'} aria-pressed={!!dupla && eixo === 'colunas'} onClick={() => dividir('colunas')}>◫</button>
          <button title={pt ? 'Um sobre o outro' : 'Stacked'} aria-pressed={!!dupla && eixo === 'linhas'} onClick={() => dividir('linhas')}>⬒</button>
          <button className="terminal-fps" title={pt ? 'Desempenho' : 'Performance'} aria-pressed={metricas} onClick={() => setMetricas(!metricas)}>FPS</button>
          <button title="F11" aria-label={pt ? 'Tela cheia' : 'Fullscreen'} onClick={telaCheia}>⛶</button>
          {raiz && <button className="terminal-delegar" aria-pressed={ia} title={t.agentesAlternar + ' · Ctrl+Shift+D'}
            onMouseDown={(e) => e.preventDefault()} onClick={() => {
              if (!ia && altura < 380 && !cheia) onAltura(Math.min(alturaMaxima(), 480))
              setIa(!ia)
              if (ia) atual?.focus()
            }}>✦ {pt ? 'IA' : 'AI'} {time?.conversas.filter((c) => c.status === 'trabalhando').length || ''}</button>}
        </div>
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
      <div className="terminal-area">
        <div className={'terminal-corpo ' + (dupla ? eixo : '')}
          style={{ '--fracao': fracao + '%' } as React.CSSProperties}>
          {abas.map((aba) => {
            const pos = dupla ? dupla.indexOf(aba.chave) : aba.chave === ativa ? 0 : -1
            const aparece = visivel && pos >= 0
            return <div key={aba.chave} data-pos={pos} className={'terminal-quadro' + (aba.chave === ativa ? ' foco' : '')}
              style={{ display: aparece ? undefined : 'none', order: pos * 2 }}
              onPointerDownCapture={() => setAtiva(aba.chave)}>
              <Sessao
                registrar={(term) => {
                  if (term) terminais.current.set(aba.chave, term)
                  else terminais.current.delete(aba.chave)
                }}
                ilha={aba.ilha}
                agente={aba.agente}
                sessao={aba.sessao}
                ativa={visivel && aba.chave === ativa}
                visivel={aparece}
                tema={tema}
                onSaida={() => {
                  if (!aparece && !aba.novaSaida) atualizar(aba.chave, { novaSaida: true })
                }}
                onTitulo={(titulo, retomada) => atualizar(aba.chave, {
                  titulo: aba.agente ? aba.titulo : titulo,
                  retomada
                })}
                onSaiu={() => fecharAba(aba.chave)}
              />
            </div>
          })}
          {dupla && <div className="terminal-divisor" style={{ order: 1 }} onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
          }} onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
            const r = e.currentTarget.parentElement!.getBoundingClientRect()
            const v = eixo === 'colunas' ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height
            setFracao(Math.max(20, Math.min(80, v * 100)))
          }} />}
          {visivel && busca && atual && <BuscaTerminal key={ativa} term={atual}
            fechar={() => { setBusca(false); atual.clearSelection(); atual.focus() }} />}
        </div>
        {raiz && <DelegarTerminal key={raiz} raiz={raiz} visivel={visivel && ia}
          sairTelaCheia={() => setCheia(false)}
          fechar={() => setIa(false)}
          comparar={(a, b) => {
            const chaves = [a, b].map((nome) =>
              abas.find((aba) => aba.mapa === raiz && aba.agente === nome && !aba.sessao)?.chave
              ?? novaAba(null, nome))
            setEixo('colunas')
            setFracao(50)
            setDupla([chaves[0], chaves[1]])
            setAtiva(chaves[0])
            setIa(false)
            terminais.current.get(chaves[0])?.focus()
          }}
          selecao={() => atual?.getSelection() ?? ''}
          focar={() => atual?.focus()}
          abrir={(nome) => {
            setIa(false)
            const existente = abas.find((a) => a.mapa === raiz && a.agente === nome && !a.sessao)
            if (existente) { setAtiva(existente.chave); terminais.current.get(existente.chave)?.focus() }
            else novaAba(null, nome)
          }}
        />}
      </div>
      {visivel && metricas && atual && <Desempenho term={atual} />}
    </section>
  )
}

interface PropsSessao {
  registrar: (term: Terminal | null) => void
  ilha: string | null
  agente: string | null
  sessao: string | null
  ativa: boolean
  tema: TemaId
  visivel: boolean
  onSaida: () => void
  onTitulo: (titulo: string, retomada: string | null) => void
  onSaiu: () => void
}

function Sessao({ registrar, ilha, agente, sessao, ativa, visivel, tema, onSaida, onTitulo, onSaiu }: PropsSessao): React.JSX.Element {
  const caixa = useRef<HTMLDivElement | null>(null)
  const terminal = useRef<Terminal | null>(null)
  const ajuste = useRef<FitAddon | null>(null)
  const idPty = useRef<number | null>(null)
  const callbacks = useRef({ onTitulo, onSaiu, onSaida })
  callbacks.current = { onTitulo, onSaiu, onSaida }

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
    registrar(term)
    terminal.current = term
    ajuste.current = fit
    if (elemento.offsetWidth > 0) fit.fit()

    let entrada = ''
    let falhou = false
    const enviar = (dados: string): void => {
      if (encerrado || falhou) return
      if (idPty.current === null) entrada += dados
      else window.api.terminal.escrever(idPty.current, dados)
    }
    term.onData(enviar)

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
    let lidos = 0
    const escrever = (id: number, dados: string): void => {
      callbacks.current.onSaida()
      term.write(dados, () => {
        lidos += dados.length
        if (lidos >= 16384 && !encerrado) {
          window.api.terminal.consumiu(id, lidos)
          lidos = 0
        }
      })
    }
    const pendente: Array<[number, string]> = []
    const pararDeOuvir = window.api.terminal.aoReceber((id, dados) => {
      if (idPty.current === null) pendente.push([id, dados])
      else if (id === idPty.current) escrever(id, dados)
    })
    const pararDeOuvirSaida = window.api.terminal.aoSair((id) => {
      if (id === idPty.current) callbacks.current.onSaiu()
    })

    // A aba de agente conta como "em sessão" no barco enquanto existir.
    if (agente) useStore.getState().marcarAgenteAberto(agente, true)

    void window.api.terminal.abrir(ilha, term.cols, term.rows, agente, sessao).then(({ id, pasta, retomada }) => {
      if (encerrado) {
        window.api.terminal.fechar(id)
        return
      }
      idPty.current = id
      for (const [de, dados] of pendente) if (de === id) escrever(id, dados)
      pendente.length = 0
      callbacks.current.onTitulo(pasta.split(/[\\/]/).filter(Boolean).pop() ?? pasta, retomada)
      if (entrada) enviar(entrada)
      entrada = ''
      term.onResize(({ cols, rows }) => window.api.terminal.redimensionar(id, cols, rows))
      // O painel pode ter mudado de tamanho enquanto o processo abria: confere uma vez,
      // senão o Claude/Codex desenha para a largura antiga.
      window.api.terminal.redimensionar(id, term.cols, term.rows)
    }).catch((erro: unknown) => {
      if (encerrado) return
      falhou = true
      entrada = ''
      pendente.length = 0
      pararDeOuvir()
      pararDeOuvirSaida()
      // Agente apagado ou motor que não abriu: o motivo fica escrito na aba.
      term.write(`\r\n${erro instanceof Error ? erro.message : String(erro)}\r\n`)
    })

    const observador = new ResizeObserver(() => {
      if (elemento.offsetWidth > 0 && elemento.offsetHeight > 0) fit.fit()
    })
    observador.observe(elemento)

    return () => {
      encerrado = true
      registrar(null)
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
      idPty.current = null
      term.dispose()
    }
    // A sessão nasce uma vez; trocar de ilha é abrir outra aba.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (terminal.current) terminal.current.options.theme = TERMINAIS[tema]
  }, [tema])

  // A aba oculta continua interpretando a saída, mas libera o contexto de GPU.
  useEffect(() => {
    const term = terminal.current
    if (!term || !visivel) return
    let webgl: WebglAddon | null = null
    const liberar = () => {
      const atual = webgl
      webgl = null
      atual?.dispose()
    }
    try {
      webgl = new WebglAddon()
      webgl.onContextLoss(liberar)
      term.loadAddon(webgl)
    } catch {
      webgl = null
    }
    return liberar
  }, [visivel])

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
    <div className="terminal-sessao" ref={caixa} style={{ display: visivel ? undefined : 'none' }} />
  )
}
