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
