# Arquivos

## A árvore de arquivos

- **Novo arquivo** · **Nova pasta** · **Enviar arquivos** · **Adicionar um arquivo vinculado** · **Baixar o código-fonte** (.zip)
- Arraste a divisória acima de **Estrutura do arquivo**. Passe o ponteiro sobre o link para conferir a origem e a sincronização. O estado desconhecido não confirma que a cópia está atualizada.
- Arraste um arquivo para uma pasta para movê-lo; clique duas vezes em um nome para renomeá-lo. Arquivos soltos a partir do seu computador são enviados.
- Clique com o botão direito em um arquivo ou pasta para criar, enviar, renomear ou excluir.
- Um ponto colorido ao lado de um arquivo indica que outra pessoa está com ele aberto.

Arquivos excluídos podem ser recuperados pelo histórico.

## Arquivos vinculados

Um arquivo vinculado vem de outro lugar e pode ser atualizado a partir da origem a qualquer momento:

- **De outro projeto**: qualquer arquivo de outro projeto, ou o PDF compilado dele (compilado antes). Útil para figuras ou um `.bib` compartilhados, ou para usar o PDF de um projeto como figura em outro.
- **De uma URL**: baixado de um endereço público (até 50 MB). Endereços da rede local ou privada não podem ser usados.

> Os arquivos vinculados têm uma marca de link na árvore; passe o mouse para ver de onde vêm. Clique com o botão direito e **Atualizar arquivo vinculado** busca o arquivo de novo. Para adicionar ou atualizar, você precisa ter acesso ao projeto de origem.

Confira a origem e o estado. Se houver conflito, confirme a substituição apenas se puder descartar as alterações locais. Se o arquivo mudar novamente ou a sincronização estiver pendente, verifique mais tarde antes de tentar de novo.

## Git

Todo projeto pode ser clonado, puxado (pull) e enviado (push) com o git:

1. Crie um token para Git em **Configurações → Serviços de sincronização** (ele é mostrado uma única vez; guarde-o). Um token **Somente leitura** pode clonar e puxar, mas não enviar.
2. Copie o endereço de clone nas configurações do projeto e execute `git clone <address>`. Quando o git pedir, use qualquer nome de usuário e o token como senha.
3. Faça commits localmente e `git push`: as alterações entram no projeto na hora, e os colaboradores as veem.

Bom saber:

- Cada projeto tem um único branch, `main`.
- Se alguém alterou o projeto desde o seu último pull, o git recusa o push: faça `git pull` primeiro e depois envie de novo.
- Antes de um push ser aplicado, o estado do projeto é salvo como uma versão.
- Revisores e leitores não podem fazer push.
- Use o gerenciador de credenciais do sistema. Restrinja o token aos projetos necessários e escolha somente leitura se for apenas clonar e baixar alterações.
