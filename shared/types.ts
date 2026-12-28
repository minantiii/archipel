/**
 * Contrato compartilhado entre main, preload e renderer.
 *
 * Regra do projeto: o renderer NUNCA toca no filesystem. Tudo que mexe em disco
 * passa por aqui, atravessa o preload via contextBridge e é executado no main.
 */

export interface Posicao {
  x: number
  y: number
}

/** Uma ilha do mapa: uma pasta de projeto. */
export interface Ilha {
  /** Nome da pasta no disco, idêntico ao nome do arquivo `.md`. É a identidade da ilha. */
  id: string
  /** Caminho absoluto da pasta no disco. */
  caminho: string
  tags: string[]
  /** Sobrescreve a cor da tag principal. `null` = usa a cor da tag. */
  cor: string | null
  /** Posição fixada pelo usuário. `null` = o layout automático decide. */
  pos: Posicao | null
  /** Corpo do markdown em texto livre — é onde vivem as `[[ligações]]`. */
  diario: string
  /** Ids citados via `[[ligação]]` no corpo do diário. */
  links: string[]
  /**
   * `true` na ilha fantasma: a que só existe porque uma `[[ligação]]` cita esse
   * nome, sem pasta nem `.md` por trás. Pasta que some do disco não vira ilha
   * ausente — ela sai do mapa na varredura seguinte.
   */
  ausente: boolean
  criadoEm: string | null
  ultimoAcessoEm: string | null
}

export interface Ponte {
  origem: string
  destino: string
}

export interface TagDef {
  nome: string
  cor: string
}

export interface Mapa {
  /** Raiz do mapa no disco. */
  raiz: string
  ilhas: Ilha[]
  pontes: Ponte[]
  tags: TagDef[]
  /**
   * Ordem manual da lista lateral, por id.
   *
   * Ids que não estiverem aqui entram depois, em ordem alfabética — assim uma
   * pasta nova aparece no fim em vez de sumir da lista.
   */
  ordem: string[]
}

/** Campos de uma ilha que a UI pode alterar. */
export type MetaPatch = Partial<Pick<Ilha, 'tags' | 'cor' | 'pos' | 'diario'>>

/**
 * Resultado de operações que podem falhar de forma esperada (mover, renomear...).
 *
 * `aviso` cobre o meio-termo que faltava: a operação deu certo, mas deixou algo
 * para o usuário conferir — sobra na origem depois de uma cópia entre discos,
 * por exemplo. Reportar isso como erro faria procurar a pasta no lugar errado.
 */
export type Resultado<T> =
  | { ok: true; dados: T; aviso?: string }
  | { ok: false; erro: string }

export interface Movimentacao {
  em: string
  de: string
  para: string
}

/** Retorno de "criar pasta": o mapa já recarregado e o id da ilha recém-nascida. */
export interface PastaCriada {
  mapa: Mapa
  /** Quem chamou usa isto para selecionar a pasta e abrir o campo de renomear. */
  id: string
}

export interface Versoes {
  app: string
  electron: string
  node: string
  chrome: string
}

/**
 * Idiomas da interface.
 *
 * Só a interface: as chaves dos arquivos (`criadoEm`, `pasta`, `ordem`) e os
 * nomes de `.organizador` seguem em português nos dois. São o formato dos dados,
 * não texto de tela — traduzi-los quebraria todo mapa já existente e criaria
 * dois dialetos do mesmo formato, com um mapa impossível de abrir no outro idioma.
 */
export type Idioma = 'pt' | 'en'

/** Qual programa de linha de comando dá vida ao agente. `gemini` roda pelo `agy`. */
export type MotorAgente = 'claude' | 'gemini' | 'codex'

export const MOTORES: MotorAgente[] = ['claude', 'gemini', 'codex']

/**
 * Um agente do time: separado das ilhas (não é "cada ilha um agente"), mas
 * trabalhando na pasta de uma delas. Mora em `.organizador/agentes/<nome>.md`.
 */
export interface Agente {
  /** Nome do arquivo, sem `.md`. É a identidade do agente e o alvo do `--para`. */
  nome: string
  motor: MotorAgente
  /** Modelo pedido ao motor. `null` = o padrão dele. */
  modelo: string | null
  /** Ilha onde o agente trabalha. `null` = a raiz do mapa. */
  ilha: string | null
  /** Corpo do `.md`: a função do agente, em texto livre. */
  funcao: string
}

export type StatusConversa = 'trabalhando' | 'terminou' | 'falhou'

/**
 * Uma tarefa passada de um agente a outro, com a resposta.
 * Mora em `.organizador/agentes/conversas/<id>.md`.
 */
export interface Conversa {
  id: string
  /** Quem pediu: um agente, ou `voce` quando veio de um terminal comum. */
  de: string
  para: string
  status: StatusConversa
  inicio: string
  fim: string | null
  /** Id da sessão no motor (`claude -r` / `agy --conversation`), para continuar a conversa. */
  sessao: string | null
  /** Processo do `delegar` enquanto a tarefa roda: é por ele que o painel para a tarefa. */
  pid: number | null
  tarefa: string
  resposta: string
}

/** Os agentes do mapa e as conversas mais recentes entre eles. */
export interface Time {
  agentes: Agente[]
  /** Da mais nova para a mais velha. */
  conversas: Conversa[]
}

/** API exposta em `window.api` pelo preload. */
export interface OrganizadorApi {
  sistema: {
    versoes(): Promise<Versoes>
    /** Idioma da sessão: o escolhido no instalador, ou o do sistema. Só leitura. */
    idioma(): Promise<Idioma>
    /** Pinta os botões de janela do Windows nas cores do tema escolhido. */
    corDoTopo(cor: string, simbolos: string): void
    /**
     * Caminho no disco de algo solto na janela pelo Explorer.
     *
     * Síncrona e sem IPC: quem responde é o `webUtils` do preload. O `File` que
     * o navegador entrega não diz onde o arquivo mora, e o renderer não tem
     * como olhar o disco para descobrir. Devolve `''` para o que não veio do
     * disco (um arquivo arrastado de dentro de uma página, por exemplo).
     */
    caminhoDoArquivo(arquivo: File): string
  }

  mapa: {
    /** Raiz configurada, ou `null` se o usuário ainda não escolheu uma. */
    obterRaiz(): Promise<string | null>
    /** Abre o diálogo do SO para escolher a raiz. `null` se cancelado. */
    escolherRaiz(): Promise<string | null>
    /** Varre o disco, reconcilia com os `.md` e devolve o mapa. */
    carregar(): Promise<Mapa | null>
    /** Notifica quando o disco muda por fora (Explorer, editor de texto...). Devolve o unsubscribe. */
    aoMudar(callback: () => void): () => void
  }

  atualizacao: {
    /**
     * Avisa quando uma versão nova já foi baixada e está esperando o app fechar.
     * Devolve o unsubscribe.
     */
    aoFicarPronta(callback: (versao: string) => void): () => void
    /** Fecha, instala a versão baixada e reabre o app. */
    instalar(): void
  }

  pasta: {
    salvarMeta(id: string, patch: MetaPatch): Promise<Mapa>
    /** Grava a ordem manual da lista lateral. */
    reordenar(ids: string[]): Promise<Mapa>
    conectar(origem: string, destino: string): Promise<Mapa>
    desconectar(origem: string, destino: string): Promise<Mapa>
    renomear(id: string, novoNome: string): Promise<Resultado<Mapa>>
    /** Escolhe uma pasta fora do mapa e a MOVE para dentro. */
    adicionar(): Promise<Resultado<Mapa>>
    /**
     * MOVE para dentro do mapa pastas soltas na janela pelo Explorer.
     *
     * Sem diálogo nenhum: o arraste já disse quais pastas e para onde, e o
     * `Ctrl` + `Z` desfaz. O que não for pasta volta na lista de quem ficou de
     * fora, e quem já mora na raiz é ignorado — foi arrastado de volta para
     * onde já estava.
     */
    adicionarCaminhos(caminhos: string[]): Promise<Resultado<Mapa>>
    /** Cria uma pasta vazia no mapa, opcionalmente já fixada numa posição. */
    criar(pos: Posicao | null): Promise<Resultado<PastaCriada>>
    /** Move a pasta de volta para fora do mapa, num destino escolhido. */
    removerDoMapa(id: string): Promise<Resultado<Mapa>>
    /** Manda a pasta e todo o conteúdo dela para a Lixeira do sistema. */
    apagar(id: string): Promise<Resultado<Mapa>>
    ultimaMovimentacao(): Promise<Movimentacao | null>
    desfazerUltimaMovimentacao(): Promise<Resultado<Mapa>>
  }

  abrir: {
    explorer(id: string): Promise<Resultado<null>>
    vscode(id: string): Promise<Resultado<null>>
    terminal(id: string): Promise<Resultado<null>>
    /** Terminal em `.organizador`, de onde se enxerga o mapa inteiro. */
    terminalNoMapa(): Promise<Resultado<null>>
    copiarCaminho(id: string): Promise<Resultado<null>>
  }

  /** Terminal embutido: shells de verdade no painel embaixo do mapa. */
  terminal: {
    /**
     * Mudar uma aba de janela, sem parar o que roda nela: `soltar` segura a saída,
     * `entregar` passa o terminal desenhado ao destino, que o recebe por
     * `chegadas` e assume com `adotar`.
     */
    soltar(id: number): Promise<boolean>
    entregar(id: number, pacote: PacoteTerminal, destino: DestinoTerminal): Promise<void>
    chegadas(): Promise<ChegadaTerminal[]>
    adotar(id: number): Promise<{ conteudo: string; colunas: number; linhas: number; resto: string }>
    /** Pede à janela dona da aba arrastada que a entregue a esta. */
    puxar(janela: string, chave: number): void
    aoChegar(callback: () => void): () => void
    aoPedirem(callback: (janela: string, chave: number, destino: number) => void): () => void
    /** A janela de terminal vai fechar: devolver as abas ao Archipel. */
    aoDevolver(callback: () => void): () => void
    /** Sessões de agentes que estão em janelas separadas. Só a principal recebe. */
    aoMudarFora(callback: (fora: AgenteFora[]) => void): () => void
    /**
     * Abre um shell na pasta da ilha (ou na raiz, com `null`). Com `agente`, em
     * vez do shell roda o motor daquele agente, na ilha dele.
     */
    abrir(
      ilha: string | null,
      colunas: number,
      linhas: number,
      agente?: string | null,
      /**
       * Retoma esta conversa em vez de começar uma nova. Sem `agente`, ela precisa
       * estar entre as `conversas`: a pasta e o motor vêm de lá.
       */
      sessao?: string | null
    ): Promise<{ id: number; pasta: string }>
    /** Conversas deste mapa que não estão abertas, da mais recente para a mais antiga. */
    conversas(): Promise<ConversaSalva[]>
    /** Tira da lista. A conversa em si continua guardada pelo motor. */
    esquecerConversa(id: string): Promise<void>
    aoMudarConversas(callback: () => void): () => void
    telaCheia(ativa: boolean): void
    consumiu(id: number, tamanho: number): void
    escrever(id: number, dados: string): void
    redimensionar(id: number, colunas: number, linhas: number): void
    fechar(id: number): void
    /**
     * Imagem ou arquivo na área de transferência, como caminho no disco (a imagem
     * é salva num PNG temporário). `null` quando ali só há texto, ou nada.
     */
    colarArquivo(): Promise<string | null>
    /** Saída de todos os shells; quem ouve filtra pelo id. Devolve o unsubscribe. */
    aoReceber(callback: (id: number, dados: string) => void): () => void
    aoSair(callback: (id: number, codigo: number) => void): () => void
  }

  /** Time de agentes: `.organizador/agentes/`. */
  agentes: {
    delegar(raiz: string, nome: string, tarefa: string): Promise<string>
    carregar(): Promise<Time>
    /** Cria ou atualiza. Com `nomeAntigo` diferente do nome, renomeia. */
    salvar(agente: Agente, nomeAntigo: string | null): Promise<Resultado<Time>>
    apagar(nome: string): Promise<Resultado<Time>>
    /** Interrompe uma tarefa em andamento (mata o `delegar` e o motor que ele abriu). */
    parar(conversa: string): Promise<Resultado<Time>>
    /** Algo mudou em `.organizador/agentes/` (agente editado, tarefa começou ou terminou). */
    aoMudar(callback: () => void): () => void
  }
}

/** Uma aba de terminal em viagem de uma janela para outra. */
export interface ChegadaTerminal {
  id: number
  titulo: string
  nome: string | null
  ilha: string | null
  agente: string | null
  mapa: string | null
}

export interface PacoteTerminal extends Omit<ChegadaTerminal, 'id'> {
  /** O que estava na tela e no histórico, em sequências de terminal. */
  conteudo: string
  colunas: number
  linhas: number
}

/** Janela nova, a do mapa, ou o número de uma janela já aberta. */
export type DestinoTerminal = 'nova' | 'principal' | number

export interface AgenteFora {
  agente: string
}

/** Conversa de um motor que passou por um terminal do Archipel e pode ser retomada. */
export interface ConversaSalva {
  motor: MotorAgente
  /** O id que o próprio motor deu à conversa. */
  id: string
  /** Onde ela roda. O Claude só acha a conversa a partir da mesma pasta. */
  pasta: string
  agente: string | null
  mapa: string | null
  titulo: string | null
  vistaEm: string
  /** Estava na tela quando o app fechou, ou ainda está. */
  aberta: boolean
}

/** Nomes dos canais de IPC. Usados pelo preload e pelo main — nunca pelo renderer. */
export const CANAIS = {
  sistemaVersoes: 'sistema:versoes',
  sistemaIdioma: 'sistema:idioma',
  sistemaCorDoTopo: 'sistema:cor-do-topo',

  terminalAbrir: 'terminal:abrir',
  terminalEscrever: 'terminal:escrever',
  terminalRedimensionar: 'terminal:redimensionar',
  terminalFechar: 'terminal:fechar',
  terminalColarArquivo: 'terminal:colar-arquivo',
  terminalTelaCheia: 'terminal:tela-cheia',
  terminalConsumiu: 'terminal:consumiu',
  terminalDados: 'terminal:dados',
  terminalSaiu: 'terminal:saiu',
  terminalSoltar: 'terminal:soltar',
  terminalEntregar: 'terminal:entregar',
  terminalChegadas: 'terminal:chegadas',
  terminalAdotar: 'terminal:adotar',
  terminalPuxar: 'terminal:puxar',
  terminalChegou: 'terminal:chegou',
  terminalPediram: 'terminal:pediram',
  terminalDevolver: 'terminal:devolver',
  terminalFora: 'terminal:fora',
  terminalConversas: 'terminal:conversas',
  terminalEsquecerConversa: 'terminal:esquecer-conversa',
  terminalConversasMudaram: 'terminal:conversas-mudaram',

  mapaObterRaiz: 'mapa:obter-raiz',
  mapaEscolherRaiz: 'mapa:escolher-raiz',
  mapaCarregar: 'mapa:carregar',
  mapaMudou: 'mapa:mudou',

  atualizacaoPronta: 'atualizacao:pronta',
  atualizacaoInstalar: 'atualizacao:instalar',

  pastaSalvarMeta: 'pasta:salvar-meta',
  pastaReordenar: 'pasta:reordenar',
  pastaConectar: 'pasta:conectar',
  pastaDesconectar: 'pasta:desconectar',
  pastaRenomear: 'pasta:renomear',
  pastaAdicionar: 'pasta:adicionar',
  pastaAdicionarCaminhos: 'pasta:adicionar-caminhos',
  pastaCriar: 'pasta:criar',
  pastaRemoverDoMapa: 'pasta:remover-do-mapa',
  pastaApagar: 'pasta:apagar',
  pastaUltimaMovimentacao: 'pasta:ultima-movimentacao',
  pastaDesfazerMovimentacao: 'pasta:desfazer-movimentacao',

  abrirExplorer: 'abrir:explorer',
  abrirVscode: 'abrir:vscode',
  abrirTerminal: 'abrir:terminal',
  abrirTerminalNoMapa: 'abrir:terminal-mapa',
  abrirCopiarCaminho: 'abrir:copiar-caminho',

  agentesDelegar: 'agentes:delegar',
  agentesCarregar: 'agentes:carregar',
  agentesSalvar: 'agentes:salvar',
  agentesApagar: 'agentes:apagar',
  agentesParar: 'agentes:parar',
  agentesMudou: 'agentes:mudou'
} as const
