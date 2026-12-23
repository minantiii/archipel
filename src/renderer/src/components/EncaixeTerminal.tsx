import { useRef, useState } from 'react'
import { area, MODELOS, zonaDoPonto, type Modelo, type Zona } from '../lib/divisao'

/** Onde a aba vai cair: uma zona do painel, ou um lugar numa divisão pronta. */
export type AlvoEncaixe = { zona: Zona } | { modelo: Modelo; lugar: number }

type Area = ReturnType<typeof area>

interface Props {
  corte: { x: number; y: number }
  dica: string | null
  /** A área que a aba ocuparia no alvo. */
  simular: (alvo: AlvoEncaixe) => Area
  aceita: (e: React.DragEvent) => boolean
  onSoltar: (e: React.DragEvent, alvo: AlvoEncaixe) => void
}

/** Retângulo em % a partir da área em quadrantes. */
function caixa(onde: Area, x: number, y: number): React.CSSProperties {
  if (!onde) return { display: 'none' }
  const ate = (corte: number, lado: number): number => (lado === 0 ? 0 : corte)
  const fim = (corte: number, lado: number): number => (lado === 0 ? corte : 100)
  const left = ate(x, onde.coluna[0])
  const top = ate(y, onde.linha[0])
  return {
    left: `${left}%`,
    top: `${top}%`,
    width: `${fim(x, onde.coluna[1]) - left}%`,
    height: `${fim(y, onde.linha[1]) - top}%`
  }
}

const igual = (a: AlvoEncaixe | null, b: AlvoEncaixe): boolean => JSON.stringify(a) === JSON.stringify(b)

/**
 * O encaixe de janelas do Windows, dentro do painel: com uma aba no ar, bordas e
 * cantos mostram onde ela vai ficar, e a barra de cima oferece divisões prontas.
 *
 * Cobre os terminais só durante o arraste; sem isso o xterm engoliria os eventos.
 */
export default function EncaixeTerminal({ corte, dica, simular, aceita, onSoltar }: Props): React.JSX.Element {
  const [alvo, setAlvo] = useState<AlvoEncaixe | null>(null)
  const alvoAtual = useRef<AlvoEncaixe | null>(null)

  const mirar = (novo: AlvoEncaixe | null): void => {
    alvoAtual.current = novo
    setAlvo((antes) => (novo && igual(antes, novo) ? antes : novo))
  }
  const passar = (e: React.DragEvent, novo: AlvoEncaixe): void => {
    if (!aceita(e)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    mirar(novo)
  }

  const modelo = alvo && 'modelo' in alvo
  return (
    <div
      className="encaixe"
      onDragOver={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        passar(e, { zona: zonaDoPonto((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height) })
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) mirar(null)
      }}
      onDrop={(e) => {
        if (!aceita(e) || !alvoAtual.current) return
        e.preventDefault()
        e.stopPropagation()
        onSoltar(e, alvoAtual.current)
      }}
    >
      {alvo && (
        <div className="encaixe-previa" style={caixa(simular(alvo), modelo ? 50 : corte.x, modelo ? 50 : corte.y)} />
      )}
      <div className="encaixe-barra">
        <div className="encaixe-modelos">
          {(Object.keys(MODELOS) as Modelo[]).map((nome) => (
            <div key={nome} className="encaixe-modelo">
              {[...new Set(MODELOS[nome])].map((lugar) => {
                const este: AlvoEncaixe = { modelo: nome, lugar }
                return (
                  <div
                    key={lugar}
                    className={igual(alvo, este) ? 'encaixe-lugar mirado' : 'encaixe-lugar'}
                    style={caixa(area(MODELOS[nome], lugar), 50, 50)}
                    onDragOver={(e) => passar(e, este)}
                  />
                )
              })}
            </div>
          ))}
        </div>
        {dica && <small>{dica}</small>}
      </div>
    </div>
  )
}
