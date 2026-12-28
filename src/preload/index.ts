import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { CANAIS } from '@shared/types'
import type {
  Agente,
  AgenteFora,
  Idioma,
  Mapa,
  MetaPatch,
  Movimentacao,
  OrganizadorApi,
  PastaCriada,
  Posicao,
  Resultado,
  Time,
  Versoes
} from '@shared/types'

/**
 * Ponte tipada entre o renderer e o main.
 *
 * Só o que está aqui é alcançável pelo renderer — nada de `ipcRenderer` solto
 * nem de `fs`. Roda com `sandbox: true`, então usa apenas o subconjunto do
 * módulo `electron` disponível em preloads sandboxed.
 */
const api: OrganizadorApi = {
  sistema: {
    versoes: (): Promise<Versoes> => ipcRenderer.invoke(CANAIS.sistemaVersoes),
    idioma: (): Promise<Idioma> => ipcRenderer.invoke(CANAIS.sistemaIdioma),
    corDoTopo: (cor: string, simbolos: string): void =>
      ipcRenderer.send(CANAIS.sistemaCorDoTopo, cor, simbolos),
    // A única coisa aqui que não é IPC. O `File` não atravessa o
    // `contextBridge`, então quem pergunta o caminho tem que ser este lado da
    // ponte — e `webUtils` existe justamente para isso, inclusive com sandbox.
    caminhoDoArquivo: (arquivo: File): string => webUtils.getPathForFile(arquivo)
  },

  mapa: {
    obterRaiz: (): Promise<string | null> => ipcRenderer.invoke(CANAIS.mapaObterRaiz),
    escolherRaiz: (): Promise<string | null> => ipcRenderer.invoke(CANAIS.mapaEscolherRaiz),
    carregar: (): Promise<Mapa | null> => ipcRenderer.invoke(CANAIS.mapaCarregar),
    aoMudar: (callback: () => void): (() => void) => {
      const ouvinte = (): void => callback()
      ipcRenderer.on(CANAIS.mapaMudou, ouvinte)
      return () => ipcRenderer.removeListener(CANAIS.mapaMudou, ouvinte)
    }
  },

  atualizacao: {
    instalar: (): void => ipcRenderer.send(CANAIS.atualizacaoInstalar),
    aoFicarPronta: (callback: (versao: string) => void): (() => void) => {
      const ouvinte = (_evento: unknown, versao: string): void => callback(versao)
      ipcRenderer.on(CANAIS.atualizacaoPronta, ouvinte)
      return () => ipcRenderer.removeListener(CANAIS.atualizacaoPronta, ouvinte)
    }
  },

  pasta: {
    salvarMeta: (id: string, patch: MetaPatch): Promise<Mapa> =>
      ipcRenderer.invoke(CANAIS.pastaSalvarMeta, id, patch),
    reordenar: (ids: string[]): Promise<Mapa> => ipcRenderer.invoke(CANAIS.pastaReordenar, ids),
    conectar: (origem: string, destino: string): Promise<Mapa> =>
      ipcRenderer.invoke(CANAIS.pastaConectar, origem, destino),
    desconectar: (origem: string, destino: string): Promise<Mapa> =>
      ipcRenderer.invoke(CANAIS.pastaDesconectar, origem, destino),
    renomear: (id: string, novoNome: string): Promise<Resultado<Mapa>> =>
      ipcRenderer.invoke(CANAIS.pastaRenomear, id, novoNome),
    adicionar: (): Promise<Resultado<Mapa>> => ipcRenderer.invoke(CANAIS.pastaAdicionar),
    adicionarCaminhos: (caminhos: string[]): Promise<Resultado<Mapa>> =>
      ipcRenderer.invoke(CANAIS.pastaAdicionarCaminhos, caminhos),
    criar: (pos: Posicao | null): Promise<Resultado<PastaCriada>> =>
      ipcRenderer.invoke(CANAIS.pastaCriar, pos),
    removerDoMapa: (id: string): Promise<Resultado<Mapa>> =>
      ipcRenderer.invoke(CANAIS.pastaRemoverDoMapa, id),
    apagar: (id: string): Promise<Resultado<Mapa>> => ipcRenderer.invoke(CANAIS.pastaApagar, id),
    ultimaMovimentacao: (): Promise<Movimentacao | null> =>
      ipcRenderer.invoke(CANAIS.pastaUltimaMovimentacao),
    desfazerUltimaMovimentacao: (): Promise<Resultado<Mapa>> =>
      ipcRenderer.invoke(CANAIS.pastaDesfazerMovimentacao)
  },

  abrir: {
    explorer: (id: string): Promise<Resultado<null>> => ipcRenderer.invoke(CANAIS.abrirExplorer, id),
    vscode: (id: string): Promise<Resultado<null>> => ipcRenderer.invoke(CANAIS.abrirVscode, id),
    terminal: (id: string): Promise<Resultado<null>> => ipcRenderer.invoke(CANAIS.abrirTerminal, id),
    terminalNoMapa: (): Promise<Resultado<null>> =>
      ipcRenderer.invoke(CANAIS.abrirTerminalNoMapa),
    copiarCaminho: (id: string): Promise<Resultado<null>> =>
      ipcRenderer.invoke(CANAIS.abrirCopiarCaminho, id)
  },

  terminal: {
    soltar: (id) => ipcRenderer.invoke(CANAIS.terminalSoltar, id),
    entregar: (id, pacote, destino) =>
      ipcRenderer.invoke(CANAIS.terminalEntregar, id, pacote, destino),
    chegadas: () => ipcRenderer.invoke(CANAIS.terminalChegadas),
    adotar: (id) => ipcRenderer.invoke(CANAIS.terminalAdotar, id),
    puxar: (janela, chave) => ipcRenderer.send(CANAIS.terminalPuxar, janela, chave),
    aoChegar: (callback) => {
      const ouvinte = (): void => callback()
      ipcRenderer.on(CANAIS.terminalChegou, ouvinte)
      return () => ipcRenderer.removeListener(CANAIS.terminalChegou, ouvinte)
    },
    aoPedirem: (callback) => {
      const ouvinte = (_evento: unknown, janela: string, chave: number, destino: number): void =>
        callback(janela, chave, destino)
      ipcRenderer.on(CANAIS.terminalPediram, ouvinte)
      return () => ipcRenderer.removeListener(CANAIS.terminalPediram, ouvinte)
    },
    aoDevolver: (callback) => {
      const ouvinte = (): void => callback()
      ipcRenderer.on(CANAIS.terminalDevolver, ouvinte)
      return () => ipcRenderer.removeListener(CANAIS.terminalDevolver, ouvinte)
    },
    aoMudarFora: (callback) => {
      const ouvinte = (_evento: unknown, fora: AgenteFora[]): void => callback(fora)
      ipcRenderer.on(CANAIS.terminalFora, ouvinte)
      return () => ipcRenderer.removeListener(CANAIS.terminalFora, ouvinte)
    },
    abrir: (
      ilha: string | null,
      colunas: number,
      linhas: number,
      agente?: string | null,
      sessao?: string | null
    ) => ipcRenderer.invoke(CANAIS.terminalAbrir, ilha, colunas, linhas, agente ?? null, sessao ?? null),
    conversas: () => ipcRenderer.invoke(CANAIS.terminalConversas),
    esquecerConversa: (id) => ipcRenderer.invoke(CANAIS.terminalEsquecerConversa, id),
    aoMudarConversas: (callback) => {
      const ouvinte = (): void => callback()
      ipcRenderer.on(CANAIS.terminalConversasMudaram, ouvinte)
      return () => ipcRenderer.removeListener(CANAIS.terminalConversasMudaram, ouvinte)
    },
    telaCheia: (ativa) => ipcRenderer.send(CANAIS.terminalTelaCheia, ativa),
    consumiu: (id, tamanho) => ipcRenderer.send(CANAIS.terminalConsumiu, id, tamanho),
    escrever: (id: number, dados: string): void =>
      ipcRenderer.send(CANAIS.terminalEscrever, id, dados),
    redimensionar: (id: number, colunas: number, linhas: number): void =>
      ipcRenderer.send(CANAIS.terminalRedimensionar, id, colunas, linhas),
    fechar: (id: number): void => ipcRenderer.send(CANAIS.terminalFechar, id),
    colarArquivo: (): Promise<string | null> => ipcRenderer.invoke(CANAIS.terminalColarArquivo),
    aoReceber: (callback: (id: number, dados: string) => void): (() => void) => {
      const ouvinte = (_evento: unknown, id: number, dados: string): void => callback(id, dados)
      ipcRenderer.on(CANAIS.terminalDados, ouvinte)
      return () => ipcRenderer.removeListener(CANAIS.terminalDados, ouvinte)
    },
    aoSair: (callback: (id: number, codigo: number) => void): (() => void) => {
      const ouvinte = (_evento: unknown, id: number, codigo: number): void => callback(id, codigo)
      ipcRenderer.on(CANAIS.terminalSaiu, ouvinte)
      return () => ipcRenderer.removeListener(CANAIS.terminalSaiu, ouvinte)
    }
  },

  agentes: {
    delegar: (raiz, nome, tarefa) => ipcRenderer.invoke(CANAIS.agentesDelegar, raiz, nome, tarefa),
    carregar: (): Promise<Time> => ipcRenderer.invoke(CANAIS.agentesCarregar),
    salvar: (agente: Agente, nomeAntigo: string | null): Promise<Resultado<Time>> =>
      ipcRenderer.invoke(CANAIS.agentesSalvar, agente, nomeAntigo),
    apagar: (nome: string): Promise<Resultado<Time>> =>
      ipcRenderer.invoke(CANAIS.agentesApagar, nome),
    parar: (conversa: string): Promise<Resultado<Time>> =>
      ipcRenderer.invoke(CANAIS.agentesParar, conversa),
    aoMudar: (callback: () => void): (() => void) => {
      const ouvinte = (): void => callback()
      ipcRenderer.on(CANAIS.agentesMudou, ouvinte)
      return () => ipcRenderer.removeListener(CANAIS.agentesMudou, ouvinte)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
