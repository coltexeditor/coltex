# Criar uma equipe de pesquisa

[Documentação](../README.md) · [Escrever e revisar um artigo](./writing.md)

Um laboratório pode convidar seus pesquisadores uma única vez, compartilhar um artigo com o grupo do laboratório e conceder a um revisor acesso apenas àquele artigo. Comece abrindo **Configurações** no menu do avatar.

## Convidar pessoas para o servidor

A primeira conta é a do administrador do sistema. Em **Gerenciar usuários → Convites**, crie um link de uso único, defina a validade e, se quiser, restrinja o link a um endereço de e-mail. Copie o link correspondente a um endereço acessível ao destinatário. Revogue links não usados na mesma página.

O administrador do sistema gerencia toda a instância e pode nomear administradores para gerenciar as próprias equipes. Os administradores de equipe podem convidar membros e gerenciar seus próprios convidados. Quem já tem conta pode ir direto ao convite do grupo.

## Compartilhar um projeto com um grupo

1. Qualquer pessoa com uma conta pode abrir **Configurações → Grupos**, criar um grupo e convidar pelo nome ou e-mail outras pessoas que já tenham conta.
2. Os convidados aceitam o convite em **Grupos → Convites**. Um convite pendente não dá acesso ao grupo.
3. No projeto, o proprietário abre **Compartilhar**, seleciona um grupo do qual faz parte, escolhe uma função e clica em **+**. Ele também pode convidar uma única conta diretamente.

| Função no projeto | O que o membro pode fazer |
| --- | --- |
| Leitor | Ler, comentar, compilar e baixar |
| Revisor | Também propor alterações de texto como sugestões com controle de alterações |
| Editor | Editar arquivos diretamente, gerenciá-los e aceitar ou rejeitar sugestões |
| Proprietário | Gerenciar membros, transferir a propriedade e excluir o projeto |

Novos membros herdam a função do grupo ao entrar. Ao sair, perdem o acesso concedido por meio desse grupo. Uma permissão individual pode atribuir uma função diferente e independe da participação no grupo. Para remover o acesso de alguém, verifique o grupo e a entrada individual em **Compartilhar**.

Os administradores podem publicar um projeto de sua propriedade como modelo e compartilhá-lo com seus grupos. Assim, um laboratório pode manter um único modelo de tese e permitir que cada membro crie um projeto independente a partir dele.

## Dar acesso à IA para a equipe

Os grupos de IA controlam os modelos e os limites de uso de forma independente do compartilhamento de projetos.

1. O administrador do sistema conecta um provedor em **Configurações → Gestão de IA → Serviços de IA**. As opções incluem chaves de API, login com assinaturas compatíveis e endpoints hospedados na própria infraestrutura, como Ollama, vLLM e LM Studio.
2. Em **Uso e acesso à IA**, crie um grupo de IA, escolha os modelos e atribua os membros. Acompanhe o uso por pessoa e defina limites diários, semanais ou mensais. Só o administrador do sistema pode usar o agente de IA integrado sem fazer parte de um grupo de IA.
3. Para a escolha automática, configure os modelos avaliador, leve e forte e defina o nível de raciocínio de cada um. O avaliador encaminha as solicitações ao modelo leve ou ao forte. O [guia do Pi](../operations/pi-runtime.md) explica como escolher o ambiente de execução.

As permissões do projeto continuam valendo. Um leitor ou revisor com acesso à IA pode fazer perguntas, mas o agente de IA integrado não pode alterar o projeto em nome dele.

## Administrar a instância

- Em **Conta**, você encontra a verificação em duas etapas e seu histórico de logins. O administrador do sistema pode consultar os logins de toda a instância e encerrar sessões em **Logins**.
- Em **Visão geral**, você vê o uso agregado de CPU e memória do servidor do ColTex, do compilador, do PostgreSQL e do Valkey.
- Em **Rede**, você gerencia o Tailscale e o Cloudflare Tunnel. Em **Armazenamento e backups**, pode agendar backups no WebDAV com criptografia opcional. Para saber mais sobre armazenamento local ou compatível com S3 e restaurações, consulte [Armazenamento de projetos](../operations/storage.md) e [Backups](../operations/backups.md).

<!-- source-sha256: b9a2db8c45a7cdd251c12fca48eacae923fae9dddec07b5d158699c1a902fcfa -->
