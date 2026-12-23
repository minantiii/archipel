import { useEffect, useRef, useState } from 'react'
import { BuscaTerminal } from './FerramentasTerminal'
import EncaixeTerminal, { type AlvoEncaixe } from './EncaixeTerminal'
import { moverAba, nomeDaSessao } from '../lib/terminal'
import {
  area,
  contar,
  encaixar,
  montar,
  retirar,
  segueModelo,
  trocar,
  type Modelo,
  type Quadros
} from '../lib/divisao'
import type { AgenteFora, DestinoTerminal, PacoteTerminal } from '@shared/types'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { SerializeAddon } from '@xterm/addon-serialize'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebglAddon } from '@xterm/addon-webgl'
import { WebLinksAddon } from '@xterm/addon-web-links'
import '@xterm/xterm/css/xterm.css'
import { TERMINAIS, type TemaId } from '../lib/tema'
import { useStore } from '../state/store'
import { TIPO_ARRASTE } from './Sidebar'

/**
 * Terminal embutido, no rodapé do mapa ou numa janela só dele (`destacada`).
 *
 * Cada aba é um shell de verdade rodando no main (`node-pty`); aqui só se
 * desenha (xterm.js) e se repassa o teclado. As abas continuam vivas com o
 * painel escondido: fechar o painel não mata o que está rodando, fechar a aba sim.
 *
 * Uma aba pode mudar de janela sem parar o processo: a tela dela é serializada
 * aqui, o main troca o dono do shell e a outra janela a redesenha.
 */

export const ALTURA_PADRAO_TERMINAL = 260
export const ALTURA_MINIMA_TERMINAL = 110

/** Tipo do arraste de uma aba. Tem que ser minúsculo: o navegador o normaliza. */
const TIPO_ABA = 'application/x-archipel-aba'
/** Quem é esta janela, para uma aba solta saber se veio daqui ou de outra. */
const ESTA_JANELA = crypto.randomUUID()
/** Aba de outra janela enquanto é arrastada: ainda não tem chave aqui. */
const DE_FORA = -99
/** Espessura da divisória entre dois terminais. */
const DIVISORIA = 5

interface Aba {
  chave: number
  ilha: string | null
  /** Aba de sessão de um agente: roda o motor dele em vez do shell. */
  agente: string | null
  /** Sessão do motor a retomar (continuar uma conversa delegada). */
  sessao: string | null
  /** A pasta, ou o agente. */
  titulo: string
  /** O nome que o programa deu à sessão (o Claude resume a conversa no título). */
  nome: string | null
  mapa: string | null
  retomada?: string | null
  novaSaida?: boolean
  /** Shell que já roda e chegou de outra janela, em vez de um novo. */
  adotar?: number
}

const rotulo = (aba: Aba): string =>
  aba.agente && aba.nome ? `${aba.titulo} · ${aba.nome}` : (aba.nome ?? aba.titulo)

const ehAba = (e: DragEvent | React.DragEvent): boolean =>
  e.dataTransfer?.types.includes(TIPO_ABA) === true

function lerArraste(e: DragEvent | React.DragEvent): { janela: string; chave: number } | null {
  try {
    const dados = JSON.parse(e.dataTransfer?.getData(TIPO_ABA) ?? '')
    return typeof dados.janela === 'string' && typeof dados.chave === 'number' ? dados : null
  } catch {
    return null
  }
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
  altura?: number
  onAltura?: (altura: number) => void
  /** Espaço à direita ocupado pelo painel da ilha, para o terminal não ficar embaixo dele. */
  recuoDireita?: number
  /** Agentes em janelas separadas: contam para retomar depois. */
  fora?: AgenteFora[]
  /** O painel é a janela inteira, fora do mapa. */
  destacada?: boolean
}

/** O terminal desenhado, pronto para viajar. */
type Desenho = Pick<PacoteTerminal, 'conteudo' | 'colunas' | 'linhas'> & { id: number }

const semAltura = (): void => undefined
const NINGUEM_FORA: AgenteFora[] = []

export default function PainelTerminal({
  visivel,
  altura = ALTURA_PADRAO_TERMINAL,
  onAltura = semAltura,
  recuoDireita = 0,
  fora = NINGUEM_FORA,
  destacada = false
}: Props): React.JSX.Element {
  const t = useStore((e) => e.t)
  const tema = useStore((e) => e.tema)
  const pedido = useStore((e) => e.pedidoTerminal)
  const alternarTerminal = useStore((e) => e.alternarTerminal)
  const [abas, setAbas] = useState<Aba[]>([])
  const [ativa, setAtiva] = useState<number | null>(null)
  const raiz = useStore((e) => e.raiz)
  const terminais = useRef(new Map<number, Terminal>())
  const saidas = useRef(new Map<number, () => Promise<Desenho | null>>())
  const listaAbas = useRef<HTMLDivElement>(null)
  const pt = useStore((e) => e.idioma === 'pt')
  const time = useStore((e) => e.time)
  const [cheia, setCheia] = useState(false)
  const [busca, setBusca] = useState(false)
  const painel = useRef<HTMLElement>(null)
  const [quadros, setQuadros] = useState<Quadros | null>(null)
  /** Onde ficam as divisórias, em % da largura e da altura. */
  const [corte, setCorte] = useState({ x: 50, y: 50 })
  /** Aba no ar: a chave dela, ou `DE_FORA`. */
  const [arrastando, setArrastando] = useState<number | null>(null)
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
  const quadrosAtuais = useRef(quadros)
  quadrosAtuais.current = quadros
  const ativaAtual = useRef(ativa)
  ativaAtual.current = ativa

  function guardarAbas(lista: Aba[]): void {
    abasAtuais.current = lista
    setAbas(lista)
  }

  function atualizar(chave: number, mudanca: Partial<Aba>): void {
    guardarAbas(abasAtuais.current.map((a) => (a.chave === chave ? { ...a, ...mudanca } : a)))
  }

  /** Única porta para mudar o que aparece: a aba ativa está sempre na divisão. */
  function mostrar(q: Quadros | null, chave: number | null): void {
    quadrosAtuais.current = q
    ativaAtual.current = chave
    setQuadros(q)
    setAtiva(chave)
  }

  /** Escolhe a aba. Se ela estava escondida, entra no lugar da que tinha o foco. */
  const ativar = (chave: number): void =>
    mostrar(trocar(quadrosAtuais.current, ativaAtual.current, chave), chave)

  useEffect(() => {
    if (destacada || !raiz || !time || carregada === chaveSalvas) return
    setCarregada(chaveSalvas)
    try {
      const itens = JSON.parse(localStorage.getItem(chaveSalvas) ?? '[]')
      setSalvas(itens.filter((s: { agente: string; sessao: string }) =>
        time.agentes.some((a) => a.nome === s.agente) && /^[\w-]{1,100}$/.test(s.sessao)))
    } catch { setSalvas([]) }
  }, [chaveSalvas, time, raiz, carregada, destacada])

  // Só a janela do mapa grava: ela sabe das próprias abas e das que estão fora.
  useEffect(() => {
    if (destacada || !raiz || carregada !== chaveSalvas || !time) return
    const sessoes = abas.flatMap((a) => a.mapa === raiz && a.agente && a.retomada
      ? [{ agente: a.agente, sessao: a.retomada }] : [])
    const separadas = fora.flatMap((f) => f.mapa === raiz && f.sessao && !sessoes.some((s) => s.sessao === f.sessao)
      ? [{ agente: f.agente, sessao: f.sessao }] : [])
    localStorage.setItem(chaveSalvas, JSON.stringify([...salvas, ...sessoes, ...separadas]))
  }, [abas, salvas, chaveSalvas, raiz, time, carregada, fora, destacada])

  /** Põe a aba na lista, sem mexer no que está na tela. */
  function criarAba(dados: Partial<Aba>): number {
    const chave = proximaChave.current++
    const { agente = null, sessao = null, ilha = null } = dados
    const titulo = agente ? `⛵ ${agente}${sessao ? ' ↺' : ''}` : (ilha ?? '…')
    guardarAbas([
      ...abasAtuais.current,
      { titulo, nome: null, mapa: raiz, retomada: sessao, ...dados, chave, ilha, agente, sessao }
    ])
    return chave
  }

  const novaAba = (ilha: string | null, agente: string | null = null, sessao: string | null = null): void =>
    ativar(criarAba({ ilha, agente, sessao }))

  /** Abas que podem dividir a tela com esta: primeiro as que já aparecem. */
  function companheiras(chave: number): number[] {
    const vistas = [...new Set(quadrosAtuais.current ?? [])]
    const todas = abasAtuais.current.map((a) => a.chave)
    return [...vistas, ...todas.filter((c) => !vistas.includes(c))].filter((c) => c !== chave)
  }

  /** Lugar negativo é terminal que falta: nasce agora, na ilha selecionada. */
  function preencher(q: Quadros): Quadros {
    const novas = new Map<number, number>()
    return q.map((c) => {
      if (c >= 0) return c
      if (!novas.has(c)) novas.set(c, criarAba({ ilha: useStore.getState().selecionado }))
      return novas.get(c)!
    }) as Quadros
  }

  /** A divisão que resulta de soltar a aba no alvo. Pura: serve à prévia e ao soltar. */
  function simular(chave: number, alvo: AlvoEncaixe): Quadros {
    const outras = companheiras(chave)
    return 'modelo' in alvo
      ? montar(alvo.modelo, alvo.lugar, chave, outras)
      : encaixar(quadrosAtuais.current, chave, alvo.zona, outras[0] ?? -1)
  }

  function encaixarAba(chave: number, alvo: AlvoEncaixe | null): void {
    if (!alvo) return ativar(chave)
    const q = preencher(simular(chave, alvo))
    if ('modelo' in alvo) setCorte({ x: 50, y: 50 })
    mostrar(q, chave)
    crescerSePreciso(q)
  }

  /** Um em cima do outro num painel baixo deixaria os dois ilegíveis. */
  function crescerSePreciso(q: Quadros): void {
    const empilhado = q[0] !== q[2] || q[1] !== q[3]
    if (empilhado && !destacada && !cheia && altura < 420) onAltura(Math.min(alturaMaxima(), 480))
  }

  function dividir(modelo: Modelo): void {
    if (ativa === null) return
    if (segueModelo(quadros, modelo)) mostrar([ativa, ativa, ativa, ativa], ativa)
    else encaixarAba(ativa, { modelo, lugar: 0 })
    atual?.focus()
  }

  function telaCheia(): void {
    setCheia((valor) => !valor)
    atual?.focus()
  }

  useEffect(() => {
    if (!visivel) setCheia(false)
    if (!visivel || ativa === null) return
    for (const a of abasAtuais.current) {
      if (a.novaSaida && quadros?.includes(a.chave)) atualizar(a.chave, { novaSaida: false })
    }
  }, [visivel, ativa, quadros])

  useEffect(() => setBusca(false), [visivel, ativa])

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
    if (aba.agente && !window.confirm(t.terminalConfirmarFechar(rotulo(aba)))) return
    fecharAba(aba.chave)
  }

  const fecharAba = (chave: number): void => {
    const resto = abasAtuais.current.filter((a) => a.chave !== chave)
    if (resto.length === abasAtuais.current.length) return
    guardarAbas(resto)
    const q = retirar(quadrosAtuais.current, chave)
    const foco = ativaAtual.current
    if (q) mostrar(q, foco !== null && q.includes(foco) ? foco : q[0])
    else {
      const ultima = resto.at(-1)?.chave ?? null
      mostrar(ultima === null ? null : [ultima, ultima, ultima, ultima], ultima)
    }
    if (resto.length > 0) return
    // Sem aba nenhuma, não há o que mostrar.
    if (destacada) window.close()
    else if (useStore.getState().terminalVisivel) alternarTerminal()
  }

  // --- Abas entre janelas -------------------------------------------------------

  const viajando = useRef(new Set<number>())
  /** Onde encaixar a aba de outra janela que acabou de ser solta aqui. */
  const lugarDaChegada = useRef<AlvoEncaixe | null>(null)

  /** Manda a aba para outra janela, com o que está na tela e sem parar o processo. */
  async function mandar(chave: number, destino: DestinoTerminal): Promise<void> {
    if (viajando.current.has(chave)) return
    viajando.current.add(chave)
    try {
      const desenho = await saidas.current.get(chave)?.()
      const aba = abasAtuais.current.find((a) => a.chave === chave)
      if (!desenho || !aba) return
      const { id, ...tela } = desenho
      const { titulo, nome, ilha, agente, mapa, retomada = null } = aba
      await window.api.terminal.entregar(id, { ...tela, titulo, nome, ilha, agente, mapa, retomada }, destino)
      fecharAba(chave)
    } finally {
      viajando.current.delete(chave)
    }
  }

  async function receberChegadas(): Promise<void> {
    for (const { id, ...dados } of await window.api.terminal.chegadas()) {
      const chave = criarAba({ ...dados, adotar: id })
      encaixarAba(chave, lugarDaChegada.current)
      lugarDaChegada.current = null
      if (!destacada) useStore.setState({ terminalVisivel: true })
    }
  }

  function soltarAba(e: DragEvent | React.DragEvent, alvo: AlvoEncaixe | null): void {
    const arraste = lerArraste(e)
    setArrastando(null)
    if (!arraste) return
    if (arraste.janela === ESTA_JANELA) return encaixarAba(arraste.chave, alvo)
    lugarDaChegada.current = alvo
    window.api.terminal.puxar(arraste.janela, arraste.chave)
  }

  // Os ouvintes entram uma vez só; por aqui eles alcançam as funções do último desenho.
  const acoes = useRef({ mandar, receberChegadas, soltarAba })
  acoes.current = { mandar, receberChegadas, soltarAba }

  useEffect(() => {
    void acoes.current.receberChegadas()
    const parar = [
      window.api.terminal.aoChegar(() => void acoes.current.receberChegadas()),
      window.api.terminal.aoPedirem((janela, chave, destino) => {
        if (janela === ESTA_JANELA) void acoes.current.mandar(chave, destino)
      }),
      window.api.terminal.aoDevolver(async () => {
        for (const aba of [...abasAtuais.current]) await acoes.current.mandar(aba.chave, 'principal')
      })
    ]
    return () => parar.forEach((p) => p())
  }, [])

  /*
   * Aba solta fora do painel: no mapa, sai para uma janela própria; vinda de
   * outra janela, entra no painel. Ouve a janela inteira, porque o mapa não sabe
   * nada de abas. O que cai dentro do painel é tratado lá.
   */
  useEffect(() => {
    const dentro = (e: DragEvent): boolean => !!painel.current?.contains(e.target as Node)
    const entrar = (e: DragEvent): void => {
      if (ehAba(e)) setArrastando((atual) => atual ?? DE_FORA)
    }
    const sair = (e: DragEvent): void => {
      // Sem `relatedTarget`, o ponteiro deixou a janela. A aba daqui segue no ar até o `dragend`.
      if (ehAba(e) && !e.relatedTarget) setArrastando((atual) => (atual === DE_FORA ? null : atual))
    }
    const passar = (e: DragEvent): void => {
      if (!ehAba(e) || dentro(e)) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = 'move'
    }
    const soltar = (e: DragEvent): void => {
      if (!ehAba(e) || dentro(e)) return
      e.preventDefault()
      const arraste = lerArraste(e)
      if (arraste?.janela === ESTA_JANELA) {
        setArrastando(null)
        void acoes.current.mandar(arraste.chave, 'nova')
      } else acoes.current.soltarAba(e, null)
    }
    window.addEventListener('dragenter', entrar)
    window.addEventListener('dragleave', sair)
    window.addEventListener('dragover', passar)
    window.addEventListener('drop', soltar)
    return () => {
      window.removeEventListener('dragenter', entrar)
      window.removeEventListener('dragleave', sair)
      window.removeEventListener('dragover', passar)
      window.removeEventListener('drop', soltar)
    }
  }, [])

  /** Terminou o arraste sem ninguém aceitar: se foi fora da janela, a aba vira uma. */
  function terminarArraste(e: React.DragEvent, chave: number): void {
    setArrastando(null)
    if (e.dataTransfer.dropEffect !== 'none') return
    const fora =
      e.screenX < window.screenX ||
      e.screenY < window.screenY ||
      e.screenX > window.screenX + window.outerWidth ||
      e.screenY > window.screenY + window.outerHeight
    // A única aba de uma janela separada já está onde queria chegar.
    if (fora && !(destacada && abasAtuais.current.length === 1)) void mandar(chave, 'nova')
  }

  // Pedido vindo de fora (menu da ilha): abre uma aba na pasta pedida.
  useEffect(() => {
    if (!pedido || pedido.vez === ultimoPedido.current) return
    ultimoPedido.current = pedido.vez
    novaAba(pedido.ilha, pedido.agente ?? null, pedido.sessao ?? null)
  }, [pedido])

  // Abriu o painel sem aba nenhuma: nasce uma na ilha selecionada, ou na raiz.
  useEffect(() => {
    if (destacada || !visivel || abasAtuais.current.length > 0) return
    novaAba(useStore.getState().selecionado)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visivel])

  useEffect(() => {
    if (visivel) listaAbas.current?.querySelector('.ativa')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [ativa, visivel, recuoDireita])

  // A janela separada se anuncia na barra de tarefas pelo nome da sessão.
  const abaAtiva = abas.find((a) => a.chave === ativa)
  const tituloJanela = destacada && abaAtiva ? rotulo(abaAtiva) : null
  useEffect(() => {
    if (tituloJanela) document.title = `${tituloJanela} — Archipel`
  }, [tituloJanela])

  function atalhos(e: React.KeyboardEvent): void {
    if (!e.ctrlKey || e.altKey || e.metaKey) return
    if (e.code === 'KeyF' && !e.shiftKey) {
      setBusca(true)
      painel.current?.querySelector<HTMLInputElement>('.terminal-busca input')?.select()
    } else if (e.key === 'Tab' && abas.length) {
      const i = abas.findIndex((a) => a.chave === ativa)
      ativar(abas[(i + (e.shiftKey ? -1 : 1) + abas.length) % abas.length].chave)
    } else if (e.shiftKey && e.code === 'KeyT') {
      novaAba(useStore.getState().selecionado)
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

  /** Divisória arrastável: a de pé, a deitada, ou o cruzamento, que move as duas. */
  const divisoria = (eixo: 'x' | 'y' | 'xy', gridColumn: string, gridRow: string): React.JSX.Element => (
    <div
      key={'divisoria-' + eixo}
      className={'terminal-divisor eixo-' + eixo}
      style={{ gridColumn, gridRow }}
      onDoubleClick={() => setCorte({ x: 50, y: 50 })}
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const r = e.currentTarget.parentElement!.getBoundingClientRect()
        const limitar = (v: number): number => Math.max(15, Math.min(85, v * 100))
        setCorte((c) => ({
          x: eixo === 'y' ? c.x : limitar((e.clientX - r.left) / r.width),
          y: eixo === 'x' ? c.y : limitar((e.clientY - r.top) / r.height)
        }))
      }}
    />
  )

  const dividido = contar(quadros) > 1
  const divisorias: React.JSX.Element[] = []
  if (quadros) {
    // Trilhas da grade: 1 e 3 são os quadrantes, 2 é a divisória.
    const [a, b, c, d] = quadros
    const temX = a !== b || c !== d
    const temY = a !== c || b !== d
    if (temX) divisorias.push(divisoria('x', '2', `${a !== b ? 1 : 3} / ${c !== d ? 4 : 2}`))
    if (temY) divisorias.push(divisoria('y', `${a !== c ? 1 : 3} / ${b !== d ? 4 : 2}`, '2'))
    if (temX && temY) divisorias.push(divisoria('xy', '2', '2'))
  }

  const classes = ['painel-terminal', cheia && 'tela-cheia', destacada && 'destacada'].filter(Boolean).join(' ')

  return (
    <section
      ref={painel} className={classes} onKeyDownCapture={atalhos}
      style={{
        height: destacada ? undefined : altura,
        marginRight: recuoDireita,
        display: visivel ? undefined : 'none'
      }}
      aria-label={t.terminalTitulo}
    >
      {!destacada && <div className="alca-terminal" onPointerDown={comecarRedimensionar} />}
      <header className="terminal-abas">
        <div className="terminal-lista" ref={listaAbas}>
          {abas.map((aba) => (
            <div
              key={aba.chave}
              className={aba.chave === ativa ? 'terminal-aba ativa' : 'terminal-aba'}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData(TIPO_ABA, JSON.stringify({ janela: ESTA_JANELA, chave: aba.chave }))
                // Depois do quadro: mexer na página durante o `dragstart` cancela o arraste.
                setTimeout(() => setArrastando(aba.chave))
              }}
              onDragEnd={(e) => terminarArraste(e, aba.chave)}
              onDragOver={(e) => {
                if (ehAba(e)) e.preventDefault()
              }}
              onDrop={(e) => {
                const arraste = lerArraste(e)
                if (!arraste) return
                e.preventDefault()
                e.stopPropagation()
                if (arraste.janela !== ESTA_JANELA) return soltarAba(e, null)
                setArrastando(null)
                const lista = abasAtuais.current
                guardarAbas(moverAba(lista, lista.findIndex((a) => a.chave === arraste.chave), lista.indexOf(aba)))
                atual?.focus()
              }}
              onClick={() => {
                ativar(aba.chave)
                terminais.current.get(aba.chave)?.focus()
              }}
              onAuxClick={(e) => e.button === 1 && pedirParaFechar(aba)}
              title={(aba.nome ? `${rotulo(aba)}\n${aba.titulo}` : aba.titulo) + ' · Ctrl+Tab'}
            >
              {aba.novaSaida && <i className="terminal-novidade" title={pt ? 'Nova saída' : 'New output'} />}
              <span>{rotulo(aba)}</span>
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
          <button title={pt ? 'Lado a lado' : 'Side by side'} aria-pressed={dividido && segueModelo(quadros, 'colunas')} onClick={() => dividir('colunas')}>◫</button>
          <button title={pt ? 'Um sobre o outro' : 'Stacked'} aria-pressed={dividido && segueModelo(quadros, 'linhas')} onClick={() => dividir('linhas')}>⬒</button>
          <button title={pt ? 'Quatro terminais' : 'Four terminals'} aria-pressed={dividido && segueModelo(quadros, 'quatro')} onClick={() => dividir('quatro')}>⊞</button>
          {destacada
            ? <button title={pt ? 'Devolver ao Archipel' : 'Send back to Archipel'} aria-label={pt ? 'Devolver ao Archipel' : 'Send back to Archipel'}
                onClick={() => ativa !== null && void mandar(ativa, 'principal')}>⇲</button>
            : <button title={pt ? 'Abrir em outra janela' : 'Open in its own window'} aria-label={pt ? 'Abrir em outra janela' : 'Open in its own window'}
                onClick={() => ativa !== null && void mandar(ativa, 'nova')}>⇱</button>}
          <button title="F11" aria-label={pt ? 'Tela cheia' : 'Fullscreen'} onClick={telaCheia}>⛶</button>
        </div>
        {!destacada && <>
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
        </>}
      </header>
      <div className="terminal-area">
        <div
          className={dividido ? 'terminal-corpo dividido' : 'terminal-corpo'}
          style={{
            gridTemplateColumns: `minmax(0, ${corte.x}fr) ${DIVISORIA}px minmax(0, ${100 - corte.x}fr)`,
            gridTemplateRows: `minmax(0, ${corte.y}fr) ${DIVISORIA}px minmax(0, ${100 - corte.y}fr)`
          }}
        >
          {abas.map((aba) => {
            const onde = area(quadros, aba.chave)
            const aparece = visivel && onde !== null
            return <div key={aba.chave} className={'terminal-quadro' + (aba.chave === ativa ? ' foco' : '')}
              style={onde
                ? {
                    gridColumn: `${onde.coluna[0] * 2 + 1} / ${onde.coluna[1] * 2 + 2}`,
                    gridRow: `${onde.linha[0] * 2 + 1} / ${onde.linha[1] * 2 + 2}`
                  }
                : { display: 'none' }}
              onPointerDownCapture={() => ativar(aba.chave)}>
              <Sessao
                registrar={(term, entregar) => {
                  if (term && entregar) {
                    terminais.current.set(aba.chave, term)
                    saidas.current.set(aba.chave, entregar)
                  } else {
                    terminais.current.delete(aba.chave)
                    saidas.current.delete(aba.chave)
                  }
                }}
                ilha={aba.ilha}
                agente={aba.agente}
                sessao={aba.sessao}
                adotar={aba.adotar ?? null}
                ativa={visivel && aba.chave === ativa}
                visivel={aparece}
                tema={tema}
                onSaida={() => {
                  if (!aparece && !aba.novaSaida) atualizar(aba.chave, { novaSaida: true })
                }}
                onPasta={(pasta, retomada) => atualizar(aba.chave, {
                  titulo: aba.agente ? aba.titulo : pasta,
                  retomada
                })}
                onNome={(bruto) => {
                  // O Claude reescreve o título a cada giro do símbolo: só o nome importa.
                  const nome = nomeDaSessao(bruto)
                  if (abasAtuais.current.find((a) => a.chave === aba.chave)?.nome !== nome)
                    atualizar(aba.chave, { nome })
                }}
                onSaiu={() => fecharAba(aba.chave)}
              />
            </div>
          })}
          {divisorias}
          {visivel && arrastando !== null && (
            <EncaixeTerminal
              corte={corte}
              dica={destacada ? null : pt ? 'Solte no mapa ou fora da janela para abrir em outra janela' : 'Drop on the map or outside to open in its own window'}
              simular={(alvo) => area(simular(arrastando, alvo), arrastando)}
              aceita={ehAba}
              onSoltar={soltarAba}
            />
          )}
          {visivel && busca && atual && <BuscaTerminal key={ativa} term={atual}
            fechar={() => { setBusca(false); atual.clearSelection(); atual.focus() }} />}
        </div>
      </div>
    </section>
  )
}

interface PropsSessao {
  registrar: (term: Terminal | null, entregar?: () => Promise<Desenho | null>) => void
  ilha: string | null
  agente: string | null
  sessao: string | null
  /** Shell que já roda, vindo de outra janela. */
  adotar: number | null
  ativa: boolean
  tema: TemaId
  visivel: boolean
  onSaida: () => void
  onPasta: (pasta: string, retomada: string | null) => void
  onNome: (titulo: string) => void
  onSaiu: () => void
}

function Sessao({ registrar, ilha, agente, sessao, adotar, ativa, visivel, tema, onSaida, onPasta, onNome, onSaiu }: PropsSessao): React.JSX.Element {
  const caixa = useRef<HTMLDivElement | null>(null)
  const terminal = useRef<Terminal | null>(null)
  const ajuste = useRef<FitAddon | null>(null)
  const idPty = useRef<number | null>(null)
  const callbacks = useRef({ onPasta, onNome, onSaiu, onSaida })
  callbacks.current = { onPasta, onNome, onSaiu, onSaida }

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
    const serializador = new SerializeAddon()
    term.loadAddon(serializador)
    term.open(elemento)
    // Prepara a mudança de janela: segura a saída no main, espera o xterm desenhar o
    // que já chegou e devolve a tela inteira. Dali em diante o shell não é mais daqui.
    registrar(term, async () => {
      const id = idPty.current
      if (id === null || !(await window.api.terminal.soltar(id))) return null
      await new Promise<void>((pronto) => term.write('', pronto))
      idPty.current = null
      return { id, conteudo: serializador.serialize(), colunas: term.cols, linhas: term.rows }
    })
    term.onTitleChange((titulo) => callbacks.current.onNome(titulo))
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

    const ligar = (id: number): void => {
      idPty.current = id
      for (const [de, dados] of pendente) if (de === id) escrever(id, dados)
      pendente.length = 0
      if (entrada) enviar(entrada)
      entrada = ''
      term.onResize(({ cols, rows }) => {
        if (idPty.current === id) window.api.terminal.redimensionar(id, cols, rows)
      })
      // O painel pode ter mudado de tamanho enquanto o processo abria: confere uma vez,
      // senão o Claude/Codex desenha para a largura antiga.
      window.api.terminal.redimensionar(id, term.cols, term.rows)
    }

    const abrir = async (): Promise<void> => {
      const { id, pasta, retomada } = await window.api.terminal.abrir(ilha, term.cols, term.rows, agente, sessao)
      if (encerrado) return window.api.terminal.fechar(id)
      callbacks.current.onPasta(pasta.split(/[\\/]/).filter(Boolean).pop() ?? pasta, retomada)
      ligar(id)
    }

    const assumir = async (id: number): Promise<void> => {
      // Um instante de espera: o StrictMode monta e desmonta uma vez no desenvolvimento,
      // e a tela que vem do main só pode ser buscada uma vez.
      await Promise.resolve()
      if (encerrado) return
      const { conteudo, colunas, linhas, resto } = await window.api.terminal.adotar(id)
      if (encerrado) return window.api.terminal.fechar(id)
      // Redesenha no tamanho de origem e só então ajusta: as linhas quebram no lugar certo.
      term.resize(colunas, linhas)
      await new Promise<void>((pronto) => term.write(conteudo, pronto))
      if (encerrado) return window.api.terminal.fechar(id)
      if (resto) escrever(id, resto)
      if (elemento.offsetWidth > 0) fit.fit()
      ligar(id)
    }

    void (adotar === null ? abrir() : assumir(adotar)).catch((erro: unknown) => {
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
