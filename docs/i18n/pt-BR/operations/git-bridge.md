# Sincronizar projetos com o Git

[Documentação](../README.md) · [Administração do servidor](./operations.md)

Copie a URL de clonagem nas configurações do projeto (`<your ColTex address>/api/git/<project id>.git`). Use qualquer nome de usuário e, como senha, um token pessoal de **Configurações → Serviços de sincronização**. Selecione o acesso ao Git e limite-o aos projetos necessários. Um token exclusivo para MCP não autentica no Git. Use o gerenciador de credenciais do sistema operacional e evite incluir tokens em URLs.

- Para fazer clone e pull, é preciso ter acesso ao projeto. Basta um token de leitura.
- Para fazer push, é preciso ter um token com permissão de escrita e a função de proprietário ou editor. Tanto o escopo do token quanto suas permissões atuais no projeto precisam permitir a operação.
- Só são aceitos pushes para `main` com avanço rápido (fast-forward). Baixe e integre as alterações feitas no navegador antes de tentar outro push.
- Se a autenticação falhar, confira a finalidade, a validade e o escopo do token. Revogue tokens perdidos em **Serviços de sincronização**. Substitua os tokens expirados ou revogados e remova as credenciais antigas do gerenciador.

Se usar um proxy reverso, verifique se ele permite corpos de requisição grandes em `/api/git/` para enviar imagens e PDFs.

<!-- source-sha256: dce5b7e9262b3529db461c49a92b8a5a2fb160dc01e5cf4ab70ebaa4bdf46f55 -->
