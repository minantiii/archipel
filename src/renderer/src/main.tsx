import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import JanelaTerminal from './JanelaTerminal'
import './styles.css'
import { aplicarTema, temaSalvo } from './lib/tema'
import { useStore } from './state/store'

// Antes do primeiro quadro: assim o app já abre com o tema certo, sem piscar o padrão.
aplicarTema(temaSalvo())

// Tema ou tamanho de letra mudou em outra janela do app: esta acompanha.
window.addEventListener('storage', () => {
  if (temaSalvo() !== useStore.getState().tema) useStore.getState().definirTema(temaSalvo())
  window.dispatchEvent(new Event('archipel:terminal-fonte'))
})

const soTerminal = new URLSearchParams(window.location.search).has('terminal')

const raiz = document.getElementById('root')
if (!raiz) throw new Error('Elemento #root não encontrado no index.html')

createRoot(raiz).render(
  <StrictMode>
    {soTerminal ? <JanelaTerminal /> : <App />}
  </StrictMode>
)
