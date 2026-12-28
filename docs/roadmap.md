# Roadmap do Archipel

Plano vivo: marque `[x]` quando um item ficar pronto e testado. Ideia nova entra
em **Ideias soltas** até ganhar lugar numa fase.

Última revisão em 12/12/2026.

---

## Decisões em aberto

Respondê-las define a ordem das fases.

- [ ] **Para que o Archipel serve primeiro?** Mapa para organizar pastas, ou o
      lugar de onde se abrem e acompanham as sessões do Claude? As fases 2 e 3
      só fazem sentido no segundo caso.
- [ ] **O ai-memory (Fabio Akita) fica?** Depende do teste da fase 1. Se ficar,
      o item 3.3 só mostra a wiki dele em vez de criar uma memória própria.

---

## Feito

### Retomar conversas (28/12/2026, ainda sem versão publicada)

- [x] Conversas do Claude e do Codex em terminal comum também são retomáveis, não só as de agentes
- [x] Sair do motor ou fechar a aba mantém a conversa na lista do **↺**
- [x] O Codex volta direto para a conversa, sem passar pelo seletor
  - Código: `src/main/conversas/` e `components/ConversasTerminal.tsx`
  - O Codex roda as conversas de todas as abas num servidor só, em segundo plano: o PID não
    diz a aba. Por isso a ligação é pelo nome da conversa no título do terminal
- [x] Testado com conversas reais dos dois, matando o app à força
- [ ] Testar retomada de abas de agentes e com o PC desligado de verdade

### Atualização sem fechar o app na cara (23/12/2026, versão 0.1.8)

- [x] App reaberto durante a instalação silenciosa era encerrado e não voltava: agora volta sozinho (`build/instalador.nsh`)
- [x] Botão "Atualizar agora" no aviso: fecha, instala e reabre

### Terminais divididos e em outra janela (23/12/2026, versão 0.1.8)

- [x] Arrastar a aba para bordas e cantos divide a tela, até quatro terminais, com barra de divisões prontas
  - Código: `lib/divisao.ts` (a grade 2x2) e `components/EncaixeTerminal.tsx` (prévia e barra)
- [x] Aba sai para uma janela própria e volta, sem parar o processo (`src/main/janelas.ts`)
- [x] Aba com o nome da sessão em vez da pasta
- [x] Fio do topo não é mais cortado embaixo dos botões do Windows
- [ ] Testar à mão com dois monitores de escalas diferentes e com uma sessão real do Claude

### Terminal e painel de IA (12/12/2026, versão 0.1.7)

- [x] Divisão horizontal e vertical com ajuste de proporção, tela cheia e pesquisa no histórico.
- [x] Reordenação das abas por arraste e atalhos para abrir e alternar.
- [x] Controle de fluxo da saída.
- [x] Removidos em 23/12/2026: o medidor de FPS e o painel de IA do terminal (repetia o painel
      Agentes do topo). Saíram junto o "Abrir em dupla" e o Ctrl+Shift+D.
- [x] Validar a retomada com conversas reais de Claude e Codex após reiniciar o aplicativo.
- [x] Terminal usa o conpty.dll novo do `node-pty` (corrige letra que sobrava na caixa do Claude/Codex no Windows 10).
- [ ] Medir fluidez em primeiro plano com vários agentes, incluindo atividade e uso de GPU das abas ocultas.

### Terminal melhorado e Codex como motor (04/12/2026, versão 0.1.7)

- [x] Codex como terceiro motor dos agentes (`codex`): sessão numa aba, delegação por
      `codex exec --json` (tarefa pelo stdin) e retomada pelo id da conversa
- [x] Terminal: botão direito copia/cola, Ctrl+Shift+C/V e Shift+Insert, Shift+Enter
      (nova linha no Claude/Codex), zoom da letra (Ctrl+roda, Ctrl+=/-/0, lembrado),
      links clicáveis, WebGL, Unicode 11, 20 mil linhas de histórico, botão de aumentar
      o painel, confirmação ao fechar aba de agente
- [x] Arrastar para o terminal: arquivos e também texto solto; ilha arrastada da lista é ignorada
- [ ] Testar no app instalado: tudo acima, e o Codex com `codex login` feito
      (a leitura da saída do `codex exec --json` só foi coberta por testes com eventos de exemplo)

### Ilhas e nomes maiores (27/11/2026)

- [x] Ilhas cerca de 25% maiores e nomes maiores (13,5 px na tela, eram 11)

### Mapa reescrito sem React (27/11/2026)

- [x] Física num Web Worker (`src/renderer/src/mapa/simulacao.worker.ts`)
- [x] Desenho em WebGL com PixiJS (`src/renderer/src/mapa/motor.ts`)
- [x] `Palco.tsx` virou só a casca React; hover, arraste e zoom não re-renderizam nada
- [x] Removida a `react-force-graph-2d`
- [x] Zoom suave pela roda e inércia ao soltar o arraste do mapa
- [x] Física pausa com a janela escondida
- [x] Janela abre maximizada
- [x] Mão fechada ao arrastar o mapa (o sistema de eventos do PixiJS sobrescrevia o cursor)
- [x] Ilhas boiam devagar em volta do próprio lugar (só desenho; param no hover e no arraste)
- [x] Instalado no lugar do `.exe` antigo

### Temas (27/11/2026)

- [x] Engrenagem no topo abre Configurações, com a escolha de tema (salva na máquina)
- [x] Tema Kanagawa (gravura de Hokusai): papel creme, ondas seigaiha, nanquim, pontes em pincelada
- [x] Tema Kanagawa noite: a mesma gravura num mar azul-noite
- [x] Botões de janela do Windows mudam de cor com o tema
- [x] Tirada a dica de rodapé do mapa

### Terminal embutido e exclusão de ilha — v0.1.4 (27/11/2026)

- [x] Terminal embutido no rodapé do mapa (xterm.js + `node-pty`, PowerShell 7 quando houver)
  - Código: `src/main/terminal.ts` (shell) e `src/renderer/src/components/PainelTerminal.tsx` (painel)
  - `Ctrl+'` ou botão no topo mostra/esconde; abas com `+`; arrastar a borda muda a altura
  - Nasce na pasta da ilha selecionada (ou na raiz); menu da ilha tem "Abrir no terminal do Archipel"
  - Ocupa só o espaço entre a lista e o painel da ilha; cores seguem o tema
  - `node-pty` vai fora do `.asar` (`asarUnpack` no `electron-builder.yml`)
- [x] Mapa não pisca nem some mais ao redimensionar a lista ou o terminal
- [x] "Excluir ilha…" (menu e painel): pasta para a Lixeira e nenhum rastro: apaga o `.md`
      e as `[[pontes]]` que chegavam nela; também exclui ilha fantasma
- [x] Dica: `claude -r` na lista tem a opção de mostrar as sessões de todas as pastas
      (não copiar sessões entre pastas: a retomada roda na pasta errada)

### Mapa de pastas (27/11/2026)

- [x] Pastas da área de trabalho trazidas para o `mapa-trabalho`
- [x] Tags, descrição de uma linha e pontes em todas as ilhas
- [x] Pontes só dentro do mesmo grupo; posições destravadas para o mapa se acomodar

---

## Fase 0: pendências

- [ ] Testar no app instalado o que não foi testado automaticamente: arrastar
      para fixar, Alt+clique, duplo clique, menu do botão direito, soltar da lista
- [x] Publicar a versão 0.1.4 (terminal embutido, excluir ilha, sem piscar)
- [x] Commit das mudanças (sem coautoria; PR só com título)
- [x] Publicar a versão 0.1.3 no GitHub, para a atualização automática levar o mapa novo
- [x] Copiar as memórias do Claude presas nos caminhos antigos `Desktop\...`
      para os caminhos novos em `Documents\mapa-trabalho\...` (11 pastas, 87
      arquivos; caminhos internos atualizados; originais mantidos)

## Fase 1: teste do ai-memory

Memória automática entre sessões. Repositório: <https://github.com/akitaonrails/ai-memory>.

- [ ] Instalar e ligar só no Claude Code
- [ ] Usar por uma semana nos chamados
- [ ] Conferir se os ganchos funcionam no Windows nativo (o suporte é experimental)
- [ ] Manter só local: nada de servidor compartilhado sem aval da empresa
- [ ] Decidir: fica, vai para o WSL2, ou sai

## Fase 2: o Archipel abre as sessões

- [x] **2.1 Abrir terminal**: opções no menu da ilha
  - [x] "Abrir terminal aqui": Windows Terminal na pasta da ilha (já existia)
  - [x] "Abrir no terminal do Archipel": aba do terminal embutido na pasta da ilha
  - [x] Plano B quando o Windows Terminal não estiver instalado (cai no PowerShell)
- [ ] **2.2 Editor de `CLAUDE.md` na ilha**
  - [ ] Aba no painel de detalhes mostrando o `CLAUDE.md` da pasta
  - [ ] Criar o arquivo quando ele não existir
  - [ ] Salvar com a mesma proteção do diário (não perder o que foi digitado)
  - [ ] Marca na ilha indicando que ela tem `CLAUDE.md`

## Fase 3: o Archipel acompanha as sessões

- [ ] **3.1 Status do Claude na ilha**
  - [ ] Gancho do Claude Code (início, Stop, Notification) grava o status por pasta
  - [ ] O Archipel observa e mostra na ilha: trabalhando / terminou / esperando você
  - [ ] "Não lido" até você abrir a ilha
  - [ ] Conviver com o gancho de som que já existe (ver hooks via Git Bash na memória)
- [ ] **3.2 Sessões da ilha e busca**
  - [ ] Listar as conversas da pasta (lidas de `~/.claude/projects/`), com data e primeira mensagem
  - [ ] Botão "retomar" (`claude -r <id>` na pasta certa)
  - [ ] Busca por palavra em todas as conversas, levando à ilha e à sessão
- [ ] **3.3 Memória da ilha**: mostrar e editar o que o Claude lembra do projeto
      (ou a wiki do ai-memory, conforme a fase 1)

## Fase 4: trabalho do dia a dia

- [ ] **4.1 Git na ilha**
  - [ ] Branch atual
  - [ ] Marca de mudanças sem commit e de atraso em relação ao remoto
  - [ ] Botão "atualizar todos" (pull nos repositórios do mapa)
- [ ] **4.2 Portas na ilha**: servidor rodando naquela pasta (`:5173`), com clique para abrir
- [ ] **4.3 Tarefa do TaskHub na ilha**: ligar a ilha a uma issue (BERLIM-xxx) e abrir com um clique

## Fase 5: o mapa

- [ ] **5.1 Ctrl+K**: digitar o nome e pular para a ilha, ou abrir a pasta
- [ ] **5.2 Mar por tag**: mancha de cor suave atrás de cada grupo

## Temas: próximos passos

- [ ] **T.1 Escolher o tema ao instalar**
  - [ ] Decidir onde: numa tela do instalador, ou na primeira vez que o app abre
  - [ ] Dá para trocar depois em Configurações
- [ ] **T.2 Criar o próprio tema**
  - [ ] Editor em Configurações: cores do fundo, painéis, texto, destaque e pontes
  - [ ] Ver o mapa mudando enquanto edita
  - [ ] Salvar com nome e trocar entre os temas criados
  - [ ] Exportar/importar o tema como arquivo, para passar para outra pessoa
- [ ] **T.3 Imagem de fundo (wallpaper)**
  - [ ] Escolher uma imagem do computador para o fundo do mapa
  - [ ] Ajustar escurecer/clarear e desfoque, para as ilhas continuarem legíveis
  - [ ] Funciona com qualquer tema (por cima do papel ou do cinza)
  - [ ] A imagem é copiada para a pasta do app (não quebra se o original sumir)

## Fase 6: time de agentes (inspirado no OpenBot)

Agentes separados das ilhas (não é "cada ilha um agente"). Referência:
<https://openbot.run/>. Licença PolyForm Noncommercial: copiar ideias, nunca código.

Decisões antes de começar:
- [x] Como o agente aparece no mapa: barcos que navegam até a ilha onde trabalham (27/11/2026)
- [x] O agente roda dentro do Archipel, numa aba do terminal embutido (27/11/2026)
- [ ] Como o celular alcança o PC: só no Wi-Fi local, ou de fora (precisa de túnel e aval da empresa)

- [ ] **6.1 Time de agentes conversando entre si** (primeira parte em 27/11/2026)
  - [x] Criar agente com nome, função, motor e pasta de trabalho
    - Arquivos em `.organizador/agentes/<nome>.md`; código em `src/main/agentes/`
    - Motores: Claude (`claude`) e Gemini (`agy`), com modelo opcional
    - Painel "Agentes" (botão do barco no topo) e "Novo agente nesta ilha" no menu da ilha
  - [x] "Abrir sessão": aba do terminal embutido rodando o motor na pasta do agente,
        já sabendo quem é, quem são os colegas e como passar tarefa
  - [x] Um agente passa tarefa para outro e espera a resposta (`delegar.cmd`)
    - Claude ↔ Gemini nos dois sentidos; pedidos seguidos continuam a mesma conversa
    - Cada pedido vira `.organizador/agentes/conversas/<data>-<de>-<para>.md`
    - Limite de 3 delegações em cadeia
  - [x] Barcos no mapa: cor da vela pelo estado (parado, em sessão, trabalhando,
        terminou, falhou); rota tracejada entre quem pediu e quem está fazendo
  - [x] Ver as conversas no painel (tarefa e resposta), filtrando pelo agente
  - [x] Parar uma tarefa em andamento pelo painel (mata o `delegar` e o motor; confere
        que o processo é mesmo do Archipel antes)
  - [x] Tarefa cujo processo morreu sozinho é encerrada como falha (o barco não fica
        âmbar para sempre)
  - [x] Continuar uma conversa delegada numa aba (`claude --resume` / `agy --conversation`)
  - [x] Notificação do Windows quando uma tarefa termina com a janela fora de foco
  - [ ] Testar no app instalado: criar agente, abrir sessão, delegar, parar, continuar
- [ ] **6.2 Rotinas automáticas**
  - [ ] Agendar uma tarefa para um agente (diária, semanal, horário)
  - [ ] Rodar mesmo com a janela fechada (Archipel na bandeja)
  - [ ] Histórico do que cada rotina fez
- [ ] **6.3 App no celular**
  - [ ] Ver o status dos agentes e o mapa
  - [ ] Mandar tarefa e responder quando um agente pedir você
  - [ ] Notificação quando terminar

## Ideias soltas

- [ ] Terminal: com uma ilha selecionada, abrir o terminal ir sempre para a aba dela
      (por ora o Gabriel preferiu deixar como está)

## Fora do plano (de propósito)

- Plugins/marketplace e troca automática de provedor de IA (usamos Claude e Gemini, cada
  agente com o motor escolhido à mão).
- Cada ilha ser um agente (descartado: as ilhas continuam sendo só pastas).
- "Abrir Claude aqui" (aba já rodando `claude`): descartado pelo Gabriel.
