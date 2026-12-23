import { useEffect } from 'react'
import PainelTerminal from './components/PainelTerminal'
import { useStore } from './state/store'

/** Janela só de terminal: uma aba que saiu do Archipel, com o mesmo visual. */
export default function JanelaTerminal(): React.JSX.Element {
  useEffect(() => {
    void useStore.getState().carregarIdioma()
    void window.api.mapa.obterRaiz().then((raiz) => useStore.setState({ raiz }))

    // Arquivo solto fora do terminal faria a janela navegar para ele.
    const segurar = (e: DragEvent): void => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    window.addEventListener('dragover', segurar)
    window.addEventListener('drop', segurar)
    return () => {
      window.removeEventListener('dragover', segurar)
      window.removeEventListener('drop', segurar)
    }
  }, [])

  return <PainelTerminal visivel destacada />
}
