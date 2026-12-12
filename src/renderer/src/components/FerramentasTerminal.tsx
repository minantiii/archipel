import { useEffect, useRef, useState } from 'react'
import type { Terminal } from '@xterm/xterm'
import { buscar, type Trecho } from '../lib/terminal'
import { useStore } from '../state/store'

export function BuscaTerminal({ term, fechar }: { term: Terminal; fechar: () => void }) {
  const pt = useStore((e) => e.idioma === 'pt')
  const [texto, setTexto] = useState('')
  const [pos, setPos] = useState(-1)
  const [itens, setItens] = useState<Trecho[]>([])
  const campo = useRef<HTMLInputElement>(null)

  function mostrar(lista: Trecho[], indice: number): void {
    setPos(indice)
    const trecho = lista[indice]
    if (!trecho) return term.clearSelection()
    term.scrollToLine(Math.max(0, trecho.y - Math.floor(term.rows / 2)))
    term.select(trecho.x, trecho.y, trecho.tamanho)
  }

  useEffect(() => {
    campo.current?.focus()
    let timer: number
    const atualizar = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const lista = buscar(term.buffer.active, term.cols, texto)
        setItens(lista)
        mostrar(lista, lista.length - 1)
      }, 110)
    }
    atualizar()
    const evento = term.onResize(atualizar)
    return () => { clearTimeout(timer); evento.dispose() }
  }, [term, texto])

  const avancar = (delta: number) => {
    if (itens.length) mostrar(itens, (pos + delta + itens.length) % itens.length)
  }
  const dica = pt ? 'Buscar no histórico' : 'Search scrollback'
  return <div className="terminal-busca" onKeyDown={(e) => {
    if (e.key === 'Escape') fechar()
    else if (e.key === 'Enter') avancar(e.shiftKey ? -1 : 1)
    else return
    e.preventDefault()
    e.stopPropagation()
  }}>
    <input ref={campo} aria-label={dica} placeholder={dica} value={texto} onChange={(e) => setTexto(e.target.value)} />
    <small>{pos + 1}/{itens.length}{itens.length === 10000 ? '+' : ''}</small>
    <button title="Shift+Enter" onClick={() => avancar(-1)}>↑</button>
    <button title="Enter" onClick={() => avancar(1)}>↓</button>
    <button title="Esc" onClick={fechar}>×</button>
  </div>
}

export function Desempenho({ term }: { term: Terminal }) {
  const pt = useStore((e) => e.idioma === 'pt')
  const [valores, setValores] = useState('…')
  useEffect(() => {
    let frames = 0
    let inicio = performance.now()
    let digitou = 0
    let latencia = '—'
    let memoria = '—'
    let quadro = 0
    const tecla = term.onKey(() => { digitou = performance.now() })
    const render = term.onRender(() => {
      if (!digitou) return
      latencia = (performance.now() - digitou).toFixed(1)
      digitou = 0
    })
    const medir = (agora: number) => {
      frames++
      if (agora - inicio >= 1000) {
        const fps = Math.round(frames * 1000 / (agora - inicio))
        void window.api.terminal.memoria().then((kb) => { memoria = kb ? (kb / 1024).toFixed(0) : '—' })
        setValores(fps + ' FPS   ·   ' + latencia + ' ms   ·   ' + memoria + ' MiB')
        inicio = agora
        frames = 0
      }
      quadro = requestAnimationFrame(medir)
    }
    quadro = requestAnimationFrame(medir)
    return () => { cancelAnimationFrame(quadro); tecla.dispose(); render.dispose() }
  }, [term])
  return <output className="terminal-metricas" title={pt
    ? 'Quadros da janela · última tecla até o próximo desenho · memória do processo da interface'
    : 'Window frames · last key to next render · renderer working set'}>{valores}</output>
}
