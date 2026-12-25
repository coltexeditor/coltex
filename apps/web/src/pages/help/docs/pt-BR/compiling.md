# Compilação e PDF

Clique em **Recompilar** ou pressione `Mod+S` / `Mod+Enter`. A compilação automática vem ativada e compila quando você para de digitar.

## Compilador e documento principal

As configurações do projeto têm o **Compilador** e o **Documento principal**:

- **Automático** (o padrão para novos projetos): escolhido a cada compilação a partir do documento. XeLaTeX quando o preâmbulo (com os arquivos que ele carrega via `\input` e os `.sty`/`.cls` do próprio projeto) carrega `ctex`, `xeCJK`, `fontspec`, `unicode-math` e semelhantes, ou a classe é `ctexart`/`ctexbook` etc.; LuaLaTeX quando carrega `luacode` ou `luatexja`; pdfLaTeX nos demais casos. Uma primeira linha `% !TEX program = xelatex`, ou um `latexmkrc` no projeto, decide no lugar disso.
- **pdfLaTeX**: a escolha habitual para documentos em inglês.
- **XeLaTeX**: necessário para chinês (ctex) e fontes do sistema.
- **LuaLaTeX**: também aceita fontes do sistema.

Ao escolher um motor, ele é usado sempre, sem detecção.

> Para chinês, carregue `\usepackage[UTF8]{ctex}` (ou use a classe `ctexart`) e o Automático passa para XeLaTeX. Texto em chinês sem ctex falha no pdfLaTeX com “Unicode character … not set up for use with LaTeX”.

Em **Documento principal**, o modo automático prioriza uma diretiva `% !TeX root` válida e depois o documento independente ativo. Se vários documentos incluem um capítulo, prefere o padrão do projeto entre eles, depois `main.tex`, o caminho menos profundo e a ordem alfabética. Uma seleção fixa vale para todo o projeto.

As compilações usam o TeX Live completo com latexmk, que executa o LaTeX, o BibTeX/Biber e os índices quantas vezes for preciso. Elas rodam isoladas, sem acesso à rede, e o shell escape é restrito.

## Opções de compilação

A seta ao lado de **Recompilar** tem:

- **Compilação automática**: compila quando você para de digitar (uma compilação por vez por projeto, não importa quantas pessoas estejam digitando).
- **Modo de compilação**: Normal ou Rápido [rascunho]. O modo rascunho deixa as imagens de fora e é mais rápido.
- **Tratamento de erros de compilação**: parar no primeiro erro ou tentar compilar apesar dos erros.
- **Limpar e recompilar**: quando uma compilação parece errada, remove os arquivos auxiliares e compila do zero.

Essas opções ficam guardadas por projeto neste navegador.

## Logs

Clique no estado da compilação abaixo do PDF para ver erros, avisos e problemas de diagramação. Os contadores mostram os erros e avisos.

- cada um com a mensagem do LaTeX e, para problemas comuns, uma explicação (um pacote faltando, por exemplo, indica o pacote a adicionar);
- clique em um para ir até o arquivo e a linha;
- o log bruto também está lá, e a IA pode explicar ou corrigir os erros.

Pesquise por mensagem, comando ou `file.tex:42`. Use Enter para ir ao próximo resultado com localização no código ou Shift+Enter para voltar ao anterior.

Em **Arquivos de compilação**, você pode visualizar, copiar ou baixar arquivos desta compilação, como `output.aux` e `output.bbl`.

Os links no registro para arquivos de compilação disponíveis abrem a linha correspondente em uma prévia somente para leitura.

Baixe um arquivo ou use **ZIP** para baixar todos os arquivos disponíveis desta compilação. A prévia carrega os primeiros 2 MiB. Você pode carregar mais um trecho ou o arquivo completo. **Copiar tudo** carrega o arquivo inteiro antes de copiá-lo. Na prévia, `Mod+F` busca no texto carregado.

Para enviar um artigo a uma revista, se o BibTeX gerou um ambiente `thebibliography` em `output.bbl`, você pode substituir `\bibliography{…}` por esse ambiente em uma cópia do manuscrito. Isso não funciona com o formato `.bbl` do Biber.

> Quando uma compilação falha, o PDF da última compilação bem-sucedida continua na tela.

## Entre o código e o PDF

- **Código → PDF**: com o cursor no código, clique em **Localizar no PDF** na barra do PDF (ou "Ir para o PDF" no menu do botão direito); o PDF rola até lá e destaca o trecho.
- **PDF → código**: clique duas vezes no PDF; o editor abre o arquivo naquela linha.
- **Links no PDF**: citações, referências a figuras, tabelas, equações e seções, e o sumário levam ao lugar certo no PDF (com `hyperref`); endereços da web abrem em uma nova aba.

## Layout

Use `Mod+P` para abrir arquivos recentes ou pesquisar pelo caminho. Arraste as abas para reordenar. Ao voltar, o cursor e a rolagem são restaurados.

Digite `chapter.tex:42` para abrir o arquivo na linha 42 ou `:42` para ir a essa linha no arquivo atual. Digite `>` para buscar comandos ou abra a paleta com `Mod+K`. `Mod+Alt+J` mostra a posição do cursor no PDF. Cada aba do editor controla sua própria janela de PDF.

Confirme a página com Enter. Ajuste o zoom com − e + ou escolha uma escala na porcentagem (**Ajustar à largura** / **Ajustar à página**). Arraste as barras inferior e direita. A lupa pesquisa no PDF (`Enter` avança e `Shift+Enter` volta). Os registros e arquivos de compilação abrem abaixo do PDF.

Selecione **Duas páginas lado a lado** no menu de zoom. Cada janela mantém sua visualização ao recompilar.

O menu de visualização à direita da barra do PDF mostra **Só o editor**, **Editor e PDF** lado a lado ou **Só o PDF**; este navegador lembra a escolha. Arrastar o divisor até um dos lados também oculta aquele painel.

Escolha **Visualização** → **Somente agente**. Use **Revisão** para conferir alterações pendentes e **Voltar ao editor** para voltar à disposição anterior.

- Com só o editor, **Recompilar** e o mesmo seletor ficam no fim da barra de ferramentas do editor.
- **Ir para o PDF** a partir do editor mostra o PDF quando ele está oculto.
- Em uma janela estreita (tablet ou celular) há espaço para um de cada vez, e os painéis laterais (arquivos, busca…) cobrem o editor enquanto estão abertos.

## O PDF em uma janela própria

**Abrir o PDF em uma nova janela** (no menu de visualização) abre o PDF em uma janela separada, que você pode mover para outra tela:

- A janela do editor deixa de ter o painel do PDF e o editor a ocupa inteira; **Recompilar** vai para o fim da barra de ferramentas do editor.
- A janela do PDF tem Recompilar, estado da compilação, ir para o PDF e baixar. Clicar duas vezes no PDF dela leva ao código na janela do editor.
- **Mostrar o PDF aqui**, na barra de ferramentas do editor, ou fechar a janela traz o painel do PDF de volta.

## Downloads

- A barra do PDF baixa o PDF atual.
- O botão de download no topo da árvore de arquivos baixa os arquivos-fonte do projeto como .zip.
- Na lista de projetos, o menu de um projeto (⋯) tem **Baixar PDF**, que compila antes, e **Baixar .zip** com todos os arquivos-fonte.

## Exportar para o Word

Alguns periódicos só aceitam arquivos do Word. **Exportar para o Word…** no menu de um projeto (⋯) na lista de projetos, ou em **Ações** nas configurações do projeto, transforma o projeto em um .docx.

- A página de rosto vem do documento: título, autores, afiliações, autor correspondente, resumo e palavras-chave, para as classes que a conversão de modelo lê (Springer Nature `sn-jnl`, Elsevier, Elsevier CAS, OUP, BMC, IEEE, ACM, LNCS, REVTeX, `article`).
- As fórmulas viram equações do Word. O Word numera as figuras e tabelas, figuras em PDF e EPS viram imagens e as equações numeradas mantêm seus números, então `\eqref` continua apontando para elas.
- As tabelas viram tabelas do Word editáveis, com as células mescladas. A lista de referências fica onde estava a bibliografia, sob o seu título (References, ou o do próprio documento), e as citações levam às suas entradas.
- **Estilo de citação**: **Igual ao documento** segue o estilo bibliográfico do documento. Você também pode escolher APA, Vancouver, AMA, IEEE, Nature ou Chicago, ou um arquivo `.csl` enviado ao projeto.
- **Modelo do Word**: envie ao projeto o modelo do Word (`.docx`) de um periódico e escolha-o aqui; o documento passa a usar os estilos dele. O campo aparece quando o projeto tem um arquivo `.docx`.
- Confira o resultado antes de enviar: suas próprias macros e tabelas complexas podem precisar de ajustes no Word. Desenhos TikZ não são convertidos: compile-os como imagens e inclua essas imagens no lugar.
