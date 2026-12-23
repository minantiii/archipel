/**
 * Como os terminais dividem o painel.
 *
 * O painel é uma grade 2x2 e cada quadrante guarda a aba que o ocupa. Um terminal
 * que aparece em dois quadrantes vizinhos ocupa metade; nos quatro, o painel
 * inteiro. Assim toda divisão, de um a quatro terminais, é o mesmo dado, e só
 * existe uma regra: a área de cada aba tem que ser um retângulo.
 *
 *   0 | 1
 *   --+--
 *   2 | 3
 */
export type Quadros = [number, number, number, number]

export type Zona =
  | 'cheio'
  | 'esquerda'
  | 'direita'
  | 'cima'
  | 'baixo'
  | 'cima-esquerda'
  | 'cima-direita'
  | 'baixo-esquerda'
  | 'baixo-direita'

const CELULAS: Record<Zona, number[]> = {
  cheio: [0, 1, 2, 3],
  esquerda: [0, 2],
  direita: [1, 3],
  cima: [0, 1],
  baixo: [2, 3],
  'cima-esquerda': [0],
  'cima-direita': [1],
  'baixo-esquerda': [2],
  'baixo-direita': [3]
}

/** Divisões prontas. O número é o lugar: 0 é o primeiro terminal, 1 o segundo... */
export const MODELOS = {
  colunas: [0, 1, 0, 1],
  linhas: [0, 0, 1, 1],
  esquerdaMaior: [0, 1, 0, 2],
  direitaMaior: [0, 1, 2, 1],
  cimaMaior: [0, 0, 1, 2],
  quatro: [0, 1, 2, 3]
} satisfies Record<string, Quadros>

export type Modelo = keyof typeof MODELOS

const RETANGULOS = new Set(['0', '1', '2', '3', '01', '23', '02', '13', '0123'])

const unicos = (lista: readonly (number | null)[]): number[] => [
  ...new Set(lista.filter((c): c is number => c !== null))
]

const ehValido = (q: readonly number[]): boolean =>
  unicos(q).every((c) => RETANGULOS.has(q.flatMap((v, i) => (v === c ? [i] : [])).join('')))

/**
 * A divisão válida mais parecida com o desejo: vizinhos crescem sobre os
 * quadrantes vazios (`null`) e nenhuma aba pedida some. São no máximo 4 abas em
 * 4 quadrantes, então dá para testar todas as combinações.
 */
function acomodar(desejo: readonly (number | null)[]): Quadros | null {
  const abas = unicos(desejo)
  let melhor: Quadros | null = null
  let nota = -Infinity
  for (const a of abas)
    for (const b of abas)
      for (const c of abas)
        for (const d of abas) {
          const q: Quadros = [a, b, c, d]
          if (!ehValido(q)) continue
          const iguais = q.filter((v, i) => v === desejo[i]).length
          const perdidas = abas.length - unicos(q).length
          // No empate, lado a lado: linha de terminal é larga e lê melhor em coluna alta.
          const pontos = iguais - perdidas * 10 + (a === c && b === d ? 0.5 : 0)
          if (pontos > nota) {
            nota = pontos
            melhor = q
          }
        }
  return melhor
}

/**
 * Coloca a aba numa zona. Quem estava lá troca de lugar com ela, quando ela já
 * aparecia; senão sai da vista (a aba continua aberta). `reserva` ocupa o resto
 * quando não sobra mais ninguém.
 */
export function encaixar(q: Quadros | null, aba: number, zona: Zona, reserva: number | null): Quadros {
  const celulas = CELULAS[zona]
  const desejo: (number | null)[] = q ? q.map((c) => (c === aba ? null : c)) : [null, null, null, null]
  const fora = desejo.filter((_, i) => !celulas.includes(i))
  const deslocada = unicos(celulas.map((i) => desejo[i])).find((c) => !fora.includes(c)) ?? null
  for (const i of celulas) desejo[i] = aba
  const resto = deslocada ?? (unicos(desejo).length === 1 ? reserva : null)
  return acomodar(desejo.map((c) => c ?? resto)) ?? [aba, aba, aba, aba]
}

/** Aplica uma divisão pronta com a aba no `lugar`; as outras entram na ordem dada. */
export function montar(modelo: Modelo, lugar: number, aba: number, outras: readonly number[]): Quadros {
  const fila = outras.filter((c) => c !== aba)
  const ocupantes: number[] = []
  const lugares = unicos(MODELOS[modelo]).length
  for (let i = 0; i < lugares; i++) ocupantes.push(i === lugar ? aba : (fila.shift() ?? -1 - i))
  return MODELOS[modelo].map((l) => ocupantes[l]) as Quadros
}

/** Tira a aba; os vizinhos ocupam o espaço dela. `null` se não sobrou ninguém. */
export function retirar(q: Quadros | null, aba: number): Quadros | null {
  return q && acomodar(q.map((c) => (c === aba ? null : c)))
}

/** A aba `entra` no lugar de `sai`. Se `sai` não aparecia, `entra` ocupa tudo. */
export function trocar(q: Quadros | null, sai: number | null, entra: number): Quadros {
  if (q?.includes(entra)) return q
  if (!q || sai === null || !q.includes(sai)) return [entra, entra, entra, entra]
  return q.map((c) => (c === sai ? entra : c)) as Quadros
}

export const contar = (q: Quadros | null): number => (q ? unicos(q).length : 0)

export function segueModelo(q: Quadros | null, modelo: Modelo): boolean {
  const forma = (l: readonly number[]): string => l.map((c) => l.indexOf(c)).join('')
  return !!q && forma(q) === forma(MODELOS[modelo])
}

/** Colunas e linhas (0 ou 1, inclusive) que a aba ocupa. `null` se não aparece. */
export function area(
  q: readonly number[] | null,
  aba: number
): { coluna: [number, number]; linha: [number, number] } | null {
  const celulas = q?.flatMap((c, i) => (c === aba ? [i] : [])) ?? []
  if (celulas.length === 0) return null
  const colunas = celulas.map((i) => i % 2)
  const linhas = celulas.map((i) => i >> 1)
  return {
    coluna: [Math.min(...colunas), Math.max(...colunas)],
    linha: [Math.min(...linhas), Math.max(...linhas)]
  }
}

/** Zona sob o ponteiro (0 a 1 em cada eixo): cantos, bordas ou o meio (inteiro). */
export function zonaDoPonto(x: number, y: number): Zona {
  const h = x < 0.28 ? 'esquerda' : x > 0.72 ? 'direita' : null
  const v = y < 0.28 ? 'cima' : y > 0.72 ? 'baixo' : null
  if (h && v) return `${v}-${h}`
  return h ?? v ?? 'cheio'
}
