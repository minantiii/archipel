import { useEffect, useRef } from 'react'
import type { ConversaSalva, MotorAgente } from '@shared/types'
import { haQuantoTempo } from '../lib/datas'

const MOTOR: Record<MotorAgente, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini' }

interface Props {
  conversas: ConversaSalva[]
  pt: boolean
  onRetomar: (conversas: ConversaSalva[]) => void
  onEsquecer: (id: string) => void
  fechar: () => void
}

/** Conversas de Claude e Codex que já passaram pelos terminais deste mapa. */
export default function ConversasTerminal({ conversas, pt, onRetomar, onEsquecer, fechar }: Props): React.JSX.Element {
  const caixa = useRef<HTMLDivElement>(null)
  const aoFechar = useRef(fechar)
  aoFechar.current = fechar
  const abertas = conversas.filter((c) => c.aberta)

  useEffect(() => {
    caixa.current?.focus()
    const fora = (e: PointerEvent): void => {
      const alvo = e.target as Element
      // O próprio botão alterna a lista: fechar aqui a faria reabrir no clique.
      if (!caixa.current?.contains(alvo) && !alvo.closest('.terminal-retomar')) aoFechar.current()
    }
    window.addEventListener('pointerdown', fora, true)
    return () => window.removeEventListener('pointerdown', fora, true)
  }, [])

  return (
    <div
      ref={caixa}
      className="terminal-conversas"
      role="dialog"
      aria-label={pt ? 'Retomar conversa' : 'Resume conversation'}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        fechar()
      }}
    >
      {abertas.length > 0 && (
        <button className="terminal-conversas-todas" onClick={() => onRetomar(abertas)}>
          ↺ {pt
            ? abertas.length === 1 ? 'Reabrir a que estava aberta' : `Reabrir as ${abertas.length} que estavam abertas`
            : abertas.length === 1 ? 'Reopen the one that was open' : `Reopen the ${abertas.length} that were open`}
        </button>
      )}
      <ul>
        {conversas.map((c) => (
          <li key={c.id}>
            <button className="terminal-conversa" onClick={() => onRetomar([c])} title={`${c.titulo ?? ''}\n${c.pasta}`.trim()}>
              <span>
                {c.aberta && <i className="terminal-novidade" title={pt ? 'Estava aberta' : 'Was open'} />}
                {c.titulo ?? (c.agente ? `⛵ ${c.agente}` : pt ? 'Conversa sem nome' : 'Unnamed conversation')}
              </span>
              <small>
                {[
                  MOTOR[c.motor],
                  c.titulo && c.agente && `⛵ ${c.agente}`,
                  c.pasta.split(/[\\/]/).filter(Boolean).pop(),
                  haQuantoTempo(c.vistaEm, pt ? 'pt-BR' : 'en')
                ].filter(Boolean).join(' · ')}
              </small>
            </button>
            <button
              className="terminal-esquecer"
              onClick={() => onEsquecer(c.id)}
              title={pt ? 'Tirar da lista (a conversa não é apagada)' : 'Remove from the list (the conversation is kept)'}
              aria-label={pt ? 'Tirar da lista' : 'Remove from the list'}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
