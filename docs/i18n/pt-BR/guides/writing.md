# Escrever e revisar um artigo

[Documentação](../README.md) · [Criar uma equipe de pesquisa](./teams.md)

## Iniciar um manuscrito

Escolha **Novo projeto** para começar com um artigo em branco ou um dos 60 modelos integrados de 12 áreas. Para trazer um artigo do Overleaf, baixe o ZIP com os arquivos-fonte e importe-o no ColTex. Você pode vincular arquivos de outros projetos ou de URLs e organizar os projetos com etiquetas.

Alterne entre a edição do código-fonte e a edição visual. Use a estrutura do documento para navegar pelas seções, arraste as abas para reordenar os arquivos e abra **Buscar** para substituir texto no projeto inteiro. O editor também oferece prévia de equações, verificação ortográfica, contagem de palavras e atalhos de teclado do Vim ou do Emacs.

| Tarefa | Atalho |
| --- | --- |
| Abrir um arquivo em uma linha específica | `Ctrl+P` ou `⌘P` e depois `main.tex:42` |
| Ir para uma linha do arquivo atual | No mesmo seletor, digite `:42` |
| Localizar um comando | Digite `>` no seletor ou pressione `Ctrl+K` ou `⌘K` |
| Localizar o cursor no PDF | `Ctrl+Alt+J` ou `⌘⌥J` |
| Voltar ao código-fonte | Clique duas vezes no PDF |

## Verificar a compilação

O valor padrão de **Configurações do projeto → Documento principal** é Automático. O ColTex segue uma diretiva `% !TeX root` válida, usa o documento independente aberto ou escolhe um documento principal que inclua o capítulo. Se vários documentos incluírem o capítulo, o ColTex dá preferência entre eles ao padrão do projeto, depois a `main.tex`, ao caminho com menos níveis e, por fim, à ordem alfabética. Selecione um documento principal fixo para usá-lo em todo o projeto.

O compilador escolhe pdfLaTeX, XeLaTeX ou LuaLaTeX com base no documento. Você também pode escolher nas configurações do projeto. As compilações usam o latexmk em um contêiner sem acesso à rede. O visualizador de PDF oferece busca, zoom, páginas lado a lado, uma janela separada e navegação bidirecional com SyncTeX.

Clique no status da compilação abaixo do PDF para examinar erros e avisos. Se a compilação falhar, o último PDF gerado com sucesso continuará visível. Consulte o log bruto para ver detalhes. Em **Arquivos de compilação**, visualize, copie ou baixe arquivos como `output.bbl`, ou baixe todos os arquivos disponíveis em um ZIP.

## Citar e compartilhar

- Adicione citações a partir dos arquivos `.bib` do projeto. Em **Referências**, pesquise no Crossref e no arXiv ou cole um DOI ou ID do arXiv. Conecte o Zotero em **Configurações → Serviços de sincronização** para importar e sincronizar uma biblioteca ou coleção.
- Use **Compartilhar** para atribuir as [funções do projeto](./teams.md#compartilhar-um-projeto-com-um-grupo). Discuta uma linha em um comentário, mencione um colaborador ou use o chat do projeto. Em **Revisão**, aceite ou rejeite as alterações controladas. Use **Histórico** para comparar versões, salvar um marco com uma mensagem ou desfazer as alterações de uma versão.
- Para trabalhar localmente, crie um token do Git em **Serviços de sincronização** e clone o projeto com o endereço em **Configurações do projeto**. Editores e proprietários podem fazer push para `main`. Se o projeto compartilhado tiver mudado desde o último pull, o Git rejeitará o push. Baixe as alterações mais recentes, resolva os conflitos e faça o push novamente. Consulte [Ponte Git](../operations/git-bridge.md).
- Adapte um manuscrito ao modelo de outro periódico ou exporte-o como PDF, ZIP com os arquivos-fonte ou documento do Word.

## Revisar um rascunho da IA

Selecione um trecho do código-fonte ou do PDF e escolha **Perguntar ao Agent**. Adicione vários trechos, anexe um erro do log de compilação ou cite parte de uma resposta para continuar a conversa. O chat do projeto é compartilhado com os colaboradores. As conversas com o Agent são privadas e acessíveis apenas pela sua conta. Pesquise por título, vá direto a uma interação, abra **Somente agente** para ter mais espaço ou use `/compact` para resumir uma conversa longa.

| Permissão | Efeito no rascunho |
| --- | --- |
| Manual (Padrão) | O agente faz uma compilação de teste de um rascunho privado. Em **Revisão**, compare **Últimas alterações** e **Todas as alterações**, selecione as alterações e clique em **Aplicar selecionadas**. |
| Automático | O agente aplica o rascunho após responder. Se houver alterações conflitantes ou a execução for interrompida, o rascunho fica para revisão. |
| Acesso total | Também permite excluir, mover e renomear arquivos imediatamente fora do rascunho. |

O ColTex salva uma versão antes de aplicar um rascunho, recompila e reverte as alterações se o resultado piorar. A opção **Desfazer** fica disponível após a aplicação.

Os provedores externos podem receber suas instruções e o conteúdo relevante do projeto. A busca na web vem desativada por padrão. Ao ativá-la no menu do modelo, as consultas são enviadas ao serviço de busca configurado ou à ferramenta de busca do modelo. Trocar de conversa ou recarregar a página desativa a busca. A revisão manual é obrigatória enquanto a busca está ativa e continua obrigatória em toda conversa que usou conteúdo da web.

Use **Configurações → Skills de IA** para criar ou importar instruções reutilizáveis no formato Agent Skills. Invoque uma skill com `/name`. Para usar um agente externo via MCP, crie um token com escopo limitado em **Serviços de sincronização** e siga as instruções de **Configurações → Agent**. No modo Manual, as alterações feitas via MCP em arquivos existentes viram sugestões com controle de alterações. Os arquivos novos são criados diretamente.

<!-- source-sha256: c77b14612e35454992dd508e52cf10126c254fe2753313ec383287a2bd3691ef -->
