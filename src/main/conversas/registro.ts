import type { ConversaSalva, MotorAgente } from '@shared/types'

/**
 * As conversas de Claude, Codex e Gemini que já passaram pelos terminais do
 * Archipel, da mais recente para a mais antiga. Puro: quem lê e grava é o `index.ts`.
 */

/** Teto da lista: o arquivo é de uso diário e não pode crescer para sempre. */
export const LIMITE = 80

const MOTORES: readonly MotorAgente[] = ['claude', 'codex', 'gemini']

/** O id vira argumento de linha de comando: nada que pareça opção ou aspas passa. */
export const ID_VALIDO = /^\w[\w-]{0,99}$/

const textoOuNulo = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

/** Nunca lança: arquivo estragado vira lista vazia, e um item estranho sai sozinho. */
export function interpretar(bruto: string): ConversaSalva[] {
  let dados: unknown
  try {
    dados = JSON.parse(bruto)
  } catch {
    return []
  }
  if (!Array.isArray(dados)) return []
  return dados.flatMap((item): ConversaSalva[] => {
    if (!item || typeof item !== 'object') return []
    const c = item as Record<string, unknown>
    const motor = MOTORES.find((m) => m === c.motor)
    if (!motor || typeof c.id !== 'string' || !ID_VALIDO.test(c.id)) return []
    if (typeof c.pasta !== 'string' || !c.pasta) return []
    return [
      {
        motor,
        id: c.id,
        pasta: c.pasta,
        agente: textoOuNulo(c.agente),
        mapa: textoOuNulo(c.mapa),
        titulo: textoOuNulo(c.titulo),
        vistaEm: textoOuNulo(c.vistaEm) ?? new Date(0).toISOString(),
        aberta: c.aberta === true
      }
    ]
  })
}

/** Põe a conversa no topo, sem repetir. Título que ainda não se sabe não apaga o antigo. */
export function anotar(lista: readonly ConversaSalva[], nova: ConversaSalva): ConversaSalva[] {
  const antiga = lista.find((c) => c.id === nova.id)
  return [
    { ...nova, titulo: nova.titulo ?? antiga?.titulo ?? null },
    ...lista.filter((c) => c.id !== nova.id)
  ].slice(0, LIMITE)
}

/** A conversa terminou por vontade de alguém: continua na lista, mas não volta sozinha. */
export function encerrar(lista: readonly ConversaSalva[], id: string, quando: string): ConversaSalva[] {
  return lista.map((c) => (c.id === id ? { ...c, aberta: false, vistaEm: quando } : c))
}
