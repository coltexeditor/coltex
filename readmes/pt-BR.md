<h1 align="center">ColTex</h1>
<p align="center">
  <strong>Um editor de LaTeX colaborativo e auto-hospedado, com agente de IA integrado</strong><br>
  Escreva em equipe em tempo real, discuta as alterações no próprio texto e confira a diagramação no PDF ao lado.
</p>

<p align="center">
  <a href="../README.md"><kbd>English</kbd></a>
  <a href="./zh-CN.md"><kbd>简体中文</kbd></a>
  <a href="./zh-TW.md"><kbd>繁體中文</kbd></a>
  <a href="./ja.md"><kbd>日本語</kbd></a>
  <a href="./ko.md"><kbd>한국어</kbd></a>
  <a href="./es.md"><kbd>Español</kbd></a>
  <a href="./fr.md"><kbd>Français</kbd></a><br>
  <a href="./de.md"><kbd>Deutsch</kbd></a>
  <a href="./pt-BR.md"><kbd><b>Português (Brasil)</b></kbd></a>
  <a href="./it.md"><kbd>Italiano</kbd></a>
  <a href="./ru.md"><kbd>Русский</kbd></a>
  <a href="./tr.md"><kbd>Türkçe</kbd></a>
  <a href="./vi.md"><kbd>Tiếng Việt</kbd></a>
  <a href="./id.md"><kbd>Bahasa Indonesia</kbd></a>
</p>
<p align="center">
  <a href="https://coltexeditor.github.io/pt-br/">Site e demonstração</a> · <a href="#quick-start">Início rápido</a> · <a href="#configure">Colaboração</a> · <a href="https://coltexeditor.github.io/pt-br/docs/">Guias</a> · <a href="../CHANGELOG.md">Histórico de versões</a> · <a href="https://github.com/coltexeditor/coltex/issues">Issues</a>
</p>
<p align="center">
  <a href="https://github.com/coltexeditor/coltex/releases/latest"><img src="https://img.shields.io/github/v/release/coltexeditor/coltex?style=flat-square&amp;color=2563eb" alt="Versão mais recente"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2563eb?style=flat-square" alt="AGPL-3.0"></a>
  <a href="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml"><img src="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<a id="install"></a>
<a id="quick-start"></a>
## Início rápido

Já recebeu um convite? Abra o link no navegador. Só quem hospeda o ColTex precisa instalá-lo.

Para a edição padrão, reserve 20 GB de espaço livre no Linux ou macOS com Docker, 2 núcleos de CPU e 4 GB de memória.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash
```

Selecione o idioma e a edição do TeX Live. Quando a instalação terminar, abra o endereço exibido no terminal para criar a conta de administrador. Para acesso remoto, use HTTPS, Tailscale ou Cloudflare Tunnel.

No servidor, abra `http://localhost:3690`. A porta também pode estar acessível na rede local. Para restringir o acesso ao computador, defina `COLTEX_BIND=127.0.0.1` em `.env` e execute `coltex start`. Desative também túneis e proxies reversos.

<a id="why"></a>
<a id="features"></a>
## Redação e referências

Importe um ZIP do Overleaf ou escolha entre 60 modelos, incluindo IEEE, ACM, Springer LNCS, Elsevier e REVTeX. Se mudar de revista, converta o manuscrito para o novo modelo. Exporte o artigo em PDF, em um ZIP com os arquivos-fonte ou em Word.

- **Edição** — Editor de código (CodeMirror) e editor visual com o editor de tabelas e a janela de figuras do Overleaf, barra de ferramentas, paleta de símbolos, estrutura do documento e trilha de navegação.
- **Ferramentas de escrita** — Preenchimento automático de LaTeX, verificação de código, pré-visualização de equações, verificação ortográfica em muitos idiomas, contagem de palavras, busca e substituição em todo o projeto e atalhos de Vim ou Emacs.
- **Navegação** — Arraste as abas para reordená-las. Pressione `Ctrl+P` (`⌘P` no Mac) e digite `main.tex:42` para ir à linha 42 ou `>` para buscar um comando.
- **Referências** — Cite a partir de arquivos `.bib`, cole um DOI ou ID do arXiv ou pesquise no Crossref e no arXiv. Sincronize uma coleção do Zotero para manter a bibliografia atualizada.

## Compilação e prévia do PDF

- **Configurações do projeto** — Ao abrir um capítulo, o ColTex identifica o documento principal que o inclui. Você também pode fixá-lo nas configurações do projeto.
- **Compilador** — Compila com latexmk em um TeX Live completo. O motor (pdfLaTeX, XeLaTeX ou LuaLaTeX) é escolhido a partir do documento, inclusive para chinês (ctex, xeCJK).
- **Código e PDF** — Pré-visualização do PDF com SyncTeX nos dois sentidos, também em uma janela separada. Os erros de compilação ficam sublinhados no código, com dicas em linguagem simples.
- **PDF** — Pesquise no PDF, ajuste o zoom ou leia duas páginas lado a lado. Clique no estado da compilação para ver erros, avisos e o log completo ou baixar arquivos como `output.bbl`.

<a id="configure"></a>
## Colaboração

Acompanhe os cursores dos colegas, discuta trechos em comentários ou no chat do projeto e aceite ou rejeite sugestões. Compare versões no histórico.

- **Convites** — Um administrador cria um link de uso único por pessoa. Cada administrador de equipe gerencia quem convidou.
- **Grupos** — O laboratório pode compartilhar um modelo de tese com o grupo. Cada estudante cria um projeto independente a partir dele. Ao compartilhar um artigo com o mesmo grupo, os novos membros herdam a função do grupo nesse projeto.
- **Compartilhar** — Dê permissão de edição aos coautores e convide uma colega para revisar o artigo. Ela pode comentar e sugerir mudanças. Os editores decidem quais aceitar.
- **Histórico** — Antes da submissão, salve uma versão com uma nota. No histórico, desfaça as alterações de uma versão e preserve as edições posteriores sem conflito.
- **Git** — Clone o projeto com um token pessoal para editar localmente. Se alguém fez alterações pelo navegador, faça um pull antes de enviar suas alterações para `main`.
- **Salvamento e recuperação** — Confira se o servidor salvou as alterações. Se a conexão cair, o navegador poderá manter uma cópia local.
- **Armazenamento e backups** — backups diários ou semanais para uma pasta WebDAV (Nextcloud, um NAS…).
- **Manutenção** — Use a CLI do ColTex para verificar serviços, retomar atualizações interrompidas e diagnosticar falhas de inicialização.

## Agente de IA

Selecione trechos no código ou no PDF e peça uma revisão ao agente de IA. No modo manual, ele testa a compilação em um rascunho privado antes de você aprovar as mudanças. Ele também pode diagnosticar erros usando o log de compilação.

- **Conversas** — Cite vários trechos ou selecione parte da resposta para fazer outra pergunta. Pesquise conversas, pule para uma pergunta, abra o chat em tela cheia, veja o uso do contexto e resuma a conversa com `/compact`.
- **Permissões** — No modo manual, alterne entre as mudanças mais recentes e todas as pendentes e aplique sua seleção. O modo automático aplica o rascunho ao fim da resposta. O acesso total também permite excluir, mover e renomear arquivos imediatamente.
- **Verificação da compilação** — Aplicar salva uma versão antes e recompila. Se a compilação piorar, a alteração é revertida automaticamente.
- **Skills** — Salve as orientações de escrita da equipe como uma skill e use `/lab-style` para chamá-la em qualquer projeto.
- **Serviços de IA** — O administrador pode conectar modelos com uma chave de API, uma assinatura compatível ou um servidor próprio como Ollama ou vLLM.
- **Escolha do modelo** — Na seleção automática, Judge encaminha cada solicitação a Light ou Strong. O administrador define o nível de raciocínio por função e escolhe entre versões testadas do [ambiente de execução Pi](../docs/i18n/pt-BR/operations/pi-runtime.md).
- **Grupos de IA** — Gerencie o acesso aos modelos por grupo, acompanhe o uso por pessoa e defina limites diários, semanais ou mensais.
- **MCP** — Conecte o Codex, o Claude Code ou o Cursor com um token de acesso restrito. No modo manual, as edições em arquivos existentes aparecem como sugestões de alteração.

A busca na web começa desativada. Ativá-la na conversa exige revisão manual. Se a conversa já usou conteúdo da web, essa exigência continua após desativar a busca.

Os projetos e o histórico ficam no servidor, e o TeX roda em um contêiner sem rede. Provedores externos de IA podem receber instruções e conteúdo relevante do projeto. Serviços de busca recebem as consultas.

<a id="guides"></a>
## Guias

[Consulte a documentação online em nosso site](https://coltexeditor.github.io/pt-br/docs/). Para ver a ajuda da sua versão, abra **Documentação de ajuda** no menu do perfil.

[Escrita e revisão](../docs/i18n/pt-BR/guides/writing.md) · [Configuração da equipe](../docs/i18n/pt-BR/guides/teams.md) · [Operação e manutenção](../docs/i18n/pt-BR/guides/maintenance.md) · [Documentação](../docs/i18n/pt-BR/README.md) · [Compilação a partir do código-fonte (EN)](../docs/develop/building.md)

<a id="acknowledgements"></a>
## Agradecimentos

- [Overleaf](https://github.com/overleaf/overleaf) (AGPL-3.0) — o ColTex porta dele o analisador de logs e as dicas, o suporte à linguagem LaTeX, o editor visual, o editor de tabelas, a verificação ortográfica e a contagem de palavras. Todo arquivo portado está listado em [NOTICE](../NOTICE).
- [Pi](https://github.com/earendil-works/pi) (`pi-ai`, `pi-agent-core`) — os provedores de modelos e o loop do agente por trás do agente de IA.
- [PilotDeck](https://github.com/OpenBMB/PilotDeck) (AGPL-3.0) — o monitoramento da saúde dos provedores e a escolha automática de modelo foram adaptados dele.
- [Yjs](https://github.com/yjs/yjs) e [Hocuspocus](https://github.com/ueberdosis/hocuspocus), [CodeMirror](https://codemirror.net), [PDF.js](https://mozilla.github.io/pdf.js/), [better-auth](https://www.better-auth.com), [shadcn/ui](https://ui.shadcn.com), [TeX Live](https://tug.org/texlive/).
- [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT) — logotipos dos provedores. As marcas pertencem aos seus donos e servem só para identificar o serviço.

<a id="license"></a>
## Licença

[AGPL-3.0](../LICENSE). Se você disponibilizar um ColTex modificado para outras pessoas por uma rede, precisa oferecer a elas o código-fonte dele. O código de terceiros mantém a própria licença; veja [NOTICE](../NOTICE).
