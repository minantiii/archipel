import { useEffect, useRef, useState } from 'react'
import { useStore } from '../state/store'
import { ItemConversa } from './PainelAgentes'

interface Props {
  raiz: string
  selecao: () => string
  focar: () => void
  abrir: (nome: string) => void
  comparar: (a: string, b: string) => void
  visivel: boolean
  sairTelaCheia: () => void
  fechar: () => void
}

export function DelegarTerminal({ raiz, selecao, focar, abrir, comparar, visivel, sairTelaCheia, fechar }: Props) {
  const t = useStore((e) => e.t)
  const pt = useStore((e) => e.idioma === 'pt')
  const time = useStore((e) => e.time)
  const campo = useRef<HTMLTextAreaElement>(null)
  const [nome, setNome] = useState('')
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  const [aberta, setAberta] = useState<string | null>(null)
  const [par, setPar] = useState('')
  const [filtro, setFiltro] = useState('')
  const agentes = time?.agentes ?? []
  const alvo = agentes.find((a) => a.nome === nome) ?? (nome ? undefined : agentes[0])
  const colegas = agentes.filter((a) => a.nome !== alvo?.nome && a.motor !== alvo?.motor)
  const colega = colegas.find((a) => a.nome === par) ?? colegas.find((a) => a.ilha === alvo?.ilha) ?? colegas[0]
  const conversas = (time?.conversas ?? []).filter((c) => c.para === alvo?.nome || c.de === alvo?.nome)
  const lista = useRef<HTMLUListElement>(null)
  const busca = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!visivel) return
    const trecho = selecao()
    if (trecho) setTexto((atual) => atual || trecho)
    campo.current?.focus()
  }, [visivel])

  async function enviar(): Promise<void> {
    if (!alvo || enviando || !texto.trim() || texto.length > 64000) return
    setEnviando(true)
    setErro('')
    try {
      const id = await window.api.agentes.delegar(raiz, alvo.nome, texto)
      setTexto('')
      setFiltro('')
      setAberta(id)
      lista.current?.scrollTo(0, 0)
    } catch (e) {
      setErro(String(e))
    } finally {
      setEnviando(false)
      requestAnimationFrame(() => campo.current?.focus())
    }
  }

  if (!visivel) return null
  return (
    <aside className="console-ia" aria-label={t.agentesAlternar} onKeyDown={(e) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        busca.current?.focus()
      }
      if (e.key === 'Escape') { fechar(); focar() }
      e.stopPropagation()
    }}>
      <header>
        <select aria-label={t.agentes} value={alvo?.nome ?? ''} disabled={enviando}
          onChange={(e) => { setNome(e.target.value); setAberta(null); setFiltro('') }}>
          {!alvo && <option value="" disabled>{t.agentes}</option>}
          {agentes.map((a) => (
            <option key={a.nome} value={a.nome}>
              {a.nome} · {a.motor} · {a.ilha ?? t.agenteRaiz}
              {time?.conversas.some((c) => c.para === a.nome && c.status === 'trabalhando') ? ' · ' + t.agenteStatus.trabalhando : ''}
            </option>
          ))}
        </select>
        <button title={t.agenteNovo} onClick={() => {
          sairTelaCheia()
          fechar()
          useStore.getState().novoAgenteNaIlha(useStore.getState().selecionado)
        }}>＋</button>
        <button disabled={!alvo} onClick={() => { if (alvo) abrir(alvo.nome) }}>{t.agenteIniciar}</button>
        <button title="Esc" onClick={() => { fechar(); focar() }}>×</button>
      </header>
      {alvo ? <>
        {colega && <div className="console-par">
          <select aria-label={pt ? 'Segundo agente' : 'Second agent'} value={colega.nome}
            onChange={(e) => setPar(e.target.value)}>
            {colegas.map((a) => <option key={a.nome} value={a.nome}>{a.nome} · {a.motor} · {a.ilha ?? t.agenteRaiz}</option>)}
          </select>
          <button title={alvo.nome + ' + ' + colega.nome} onClick={() => comparar(alvo.nome, colega.nome)}>
            ◫ {pt ? 'Abrir em dupla' : 'Open side by side'}
          </button>
        </div>}
        <input ref={busca} placeholder={pt ? 'Buscar nas conversas' : 'Search conversations'}
          value={filtro} onChange={(e) => setFiltro(e.target.value)} />
        <ul ref={lista} className="lista-conversas">
          {!conversas.length && <li>{alvo.funcao || t.terminalRascunho}</li>}
          {conversas.filter((c) => (c.tarefa + ' ' + c.resposta).toLowerCase().includes(filtro.toLowerCase())).map((c) =>
            <ItemConversa key={c.id} conversa={c} aberta={aberta === c.id}
              onAlternar={() => setAberta(aberta === c.id ? null : c.id)} />)}
        </ul>
        {erro && <small role="alert">{erro}</small>}
        <textarea ref={campo} rows={2} value={texto} disabled={enviando}
          aria-label={t.conversaTarefa} placeholder={t.terminalRascunho}
          onKeyDown={(e) => {
            if (e.ctrlKey && e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void enviar()
            }
          }}
          onChange={(e) => setTexto(e.target.value)} />
        <footer>
          <button disabled={enviando} onMouseDown={(e) => e.preventDefault()} onClick={() => {
            const trecho = selecao()
            if (trecho) setTexto((s) => s ? s + '\n' + trecho : trecho)
            campo.current?.focus()
          }}>{pt ? '+ Seleção' : '+ Selection'}</button>
          <small title={t.terminalNovaConversa}>{texto.length} / 64000</small>
          <button className="enviar-ia" title={t.terminalNovaConversa + ' · Ctrl+Enter'}
            disabled={enviando || !texto.trim() || texto.length > 64000} onClick={() => void enviar()}>
            {enviando ? '…' : t.terminalDelegar + ' ↑'}
          </button>
        </footer>
      </> : <p>{t.agentesVazio}</p>}
    </aside>
  )
}
