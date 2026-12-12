/** Entrega o primeiro trecho imediatamente. Agrupa rajadas até o próximo ciclo
 * e limita a fila por aba conforme o xterm confirma a leitura. */
export function fluxoTerminal(
  pty: { pause(): void; resume(): void },
  enviar: (texto: string) => void
) {
  let fila = ''
  let pendentes = 0
  let pausado = false
  let ciclo: NodeJS.Immediate | undefined

  function emitir(texto: string): void {
    pendentes += texto.length
    if (!pausado && pendentes >= 256 * 1024) {
      pausado = true
      pty.pause()
    }
    enviar(texto)
  }

  function descarregar(): void {
    ciclo = undefined
    const texto = fila
    fila = ''
    if (texto) emitir(texto)
  }

  return {
    receber(texto: string): void {
      if (!ciclo) {
        ciclo = setImmediate(descarregar)
        emitir(texto)
      } else {
        fila += texto
        if (fila.length >= 32 * 1024) {
          clearImmediate(ciclo)
          descarregar()
        }
      }
    },
    consumiu(tamanho: number): void {
      if (!Number.isSafeInteger(tamanho) || tamanho <= 0 || tamanho > pendentes) return
      pendentes -= tamanho
      if (pausado && pendentes <= 64 * 1024) {
        pausado = false
        pty.resume()
      }
    },
    finalizar(): void {
      if (ciclo) clearImmediate(ciclo)
      descarregar()
    }
  }
}
