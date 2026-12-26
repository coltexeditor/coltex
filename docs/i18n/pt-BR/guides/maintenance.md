# Instalação e manutenção

[Documentação](../README.md) · [Administração do servidor](../operations/operations.md) · [Build from source (EN)](../../../develop/building.md)

Para instalar o ColTex, basta executar o comando da seção [Início rápido do README](../../../../readmes/pt-BR.md#quick-start). Ele pede que você escolha um idioma e uma edição do TeX Live, instala a versão estável mais recente em `~/coltex` e mostra os endereços para acessar. Esta cópia de trabalho pode conter recursos mais recentes que os da [versão publicada mais recente](https://github.com/coltexeditor/coltex/releases/latest). Este guia explica as opções do instalador e como administrar, atualizar e recuperar a instância. O guia [Administração do servidor](../operations/operations.md) aborda armazenamento, limites do compilador, backups e restaurações.

## Opções de instalação

Use Linux ou macOS com Docker, pelo menos dois núcleos de CPU e 4 GB de memória. As imagens pré-compiladas são compatíveis com x86-64 e ARM64. No Linux, o instalador também pode instalar o Docker. Ele pede que você escolha um idioma e uma edição do TeX Live.

| Edição | Download | Tamanho total após a instalação | Espaço livre recomendado |
| --- | --- | --- | --- |
| Standard (padrão) | Cerca de 3 GB | Cerca de 12 GB | 20 GB |
| Full | Cerca de 8 GB | Cerca de 23 GB | 35 GB |

As duas edições incluem os mesmos pacotes do TeX. A Standard traz as fontes comuns. A Full acrescenta mais pesos da família Noto CJK, o código-fonte dos pacotes e manuais que o agente de IA pode consultar. Para trocar de edição depois, use `coltex edition full` ou `coltex edition standard`.

Acrescente as opções após `bash -s --`. Por exemplo, para escolher a edição Standard e o inglês em um script, execute o comando a seguir.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash -s -- --edition standard --lang en
```

| Opção | Finalidade |
| --- | --- |
| `--edition standard` ou `--edition full` | Selecionar uma edição do TeX Live |
| `--lang LANG` | Escolher o idioma da instalação, da CLI e da configuração inicial. Os códigos aceitos são `en`, `zh-CN`, `zh-TW`, `ja`, `ko`, `es`, `fr`, `de`, `pt-BR`, `it`, `ru`, `tr`, `vi` e `id`. |
| `--dir PATH` | Escolher o diretório de instalação |
| `--port 3690` | Definir a porta do host |
| `--domain tex.example.org` | Ativar HTTPS pelo Caddy. Aponte o DNS para o servidor e libere as portas 80 e 443. |
| `--tailscale` | Entrar na sua tailnet pelo link de login ou código QR |
| `--cloudflare-token TOKEN` | Usar um túnel existente do Cloudflare. Para configurar de forma interativa após a instalação, `coltex cloudflare token` solicita o token. |
| `--cloudflare-quick` | Criar uma URL pública temporária para testes |
| `--version TAG` | Fixar uma tag de versão ou usar `main` para acompanhar a branch pública atual |
| `--images REGISTRY` | Escolher `ghcr`, `aliyun` ou um espelho de ghcr.io. Uma nova instalação normalmente testa os dois registros. |
| `--build` | Criar as imagens localmente |
| `--no-start` | Preparar a cópia de trabalho e a configuração sem baixar imagens nem iniciar serviços |
| `--repo URL` | Usar outro repositório, por exemplo um fork |

## Comandos do dia a dia

A instalação cria um link para `coltex` em `~/.local/bin`, permitindo executar o comando de qualquer diretório. O comando `coltex help` lista todos os comandos no idioma escolhido com `--lang` durante a instalação.

| Comando | Ação |
| --- | --- |
| `coltex check` | Verificar a configuração efetiva, o login no banco de dados, o Valkey, o servidor e o compilador sem alterar configurações nem iniciar os serviços |
| `coltex recover` | Retomar a recuperação de uma atualização interrompida |
| `coltex repair --dry-run` | Visualizar os reparos sem aplicá-los |
| `coltex status` | Mostrar os contêineres, o endereço do ColTex e se ele responde |
| `coltex version` | Mostrar a versão instalada (ou a branch e o commit) |
| `coltex logs [service]` | Acompanhar o log do servidor ou de `postgres`, `valkey` ou `compiler` |
| `coltex stop` / `coltex start` | Parar a instância / iniciá-la novamente aplicando as alterações de `.env` |
| `coltex restart` | Reiniciar apenas o contêiner do servidor sem aplicar as alterações de `.env` |
| `coltex set-port <PORT>` | Alterar a porta do host em `.env`, recriar o contêiner do servidor e mostrar o novo endereço |
| `coltex edition [standard \| full]` | Exibir ou trocar a edição do TeX Live |
| `coltex help` | Mostrar todos os comandos |

## Atualizações

`coltex update` muda para a versão publicada mais recente, baixa apenas as imagens que mudaram e mantém as configurações e os dados. `coltex update <VERSION>` seleciona uma versão específica e `coltex update main` acompanha a branch de desenvolvimento.

Mantenha a instância em execução durante a verificação preliminar. Faça um [backup verificado](../operations/backups.md) antes de atualizar. A nova cópia de trabalho verifica o banco existente antes de substituir os contêineres. Se a verificação falhar, corrija a configuração indicada e repita o mesmo comando de atualização. A cópia de trabalho já pode mostrar a nova versão nesse momento. Também é possível repetir um download interrompido.

A atualização termina quando o servidor responde, consegue consultar o PostgreSQL e acessar o Valkey e detecta um processo de trabalho na fila de compilação. Se a inicialização falhar após a troca dos contêineres, consulte `coltex logs [service]` e execute `coltex check`. Quando há uma migração pendente, a CLI a executa em uma cópia do banco. Antes da decisão de abrir o novo serviço, a recuperação tenta retomar a instalação original. A partir dessa decisão, ela conclui a atualização para preservar as novas gravações. Em caso de interrupção, mantenha a cópia de trabalho, os dados e as imagens intactos e execute `coltex recover`. Antes de atualizar manualmente, consulte [Recuperação de atualizações e instalações manuais antigas](../operations/operations.md#atualizar-uma-instalação-existente).

## Acesso remoto

Essas opções também estão disponíveis em **Configurações → Rede** no ColTex.

| Comando | Ação |
| --- | --- |
| `coltex tailscale up` | Entrar na sua tailnet (mostra um link de login e um código QR) |
| `coltex tailscale status` / `down` / `off` | Mostrar o estado, sair da tailnet ou desativar o Tailscale |
| `coltex cloudflare quick` | Criar um endereço público temporário em trycloudflare.com |
| `coltex cloudflare token [TOKEN]` | Usar um túnel do Cloudflare com seu próprio domínio (solicita o token) |
| `coltex cloudflare status` / `off` | Exibir ou parar o túnel |

## Contas e recuperação

| Comando | Ação |
| --- | --- |
| `coltex reset-password <email>` | Definir uma nova senha para uma conta |
| `coltex reset-2fa <email>` | Desativar a verificação em duas etapas de uma conta |
| `coltex unlock <email \| address>` | Desbloquear uma conta ou um endereço após falhas de login |
| `coltex system-admin <email>` | Tornar outra conta a administradora do sistema |
| `coltex cli <command…>` | Executar qualquer outro comando da CLI do servidor, por exemplo `coltex cli restore <file>` |

## Configuração, dados e redefinição

O arquivo `~/coltex/.env` contém as configurações (porta, `COLTEX_URL`, `TRUST_PROXY`, limites do compilador e outras opções descritas em [Administração do servidor](../operations/operations.md)). Os dados e os projetos ficam em `~/coltex/data`. Após editar `.env`, execute `coltex start` para recriar os contêineres com as novas configurações. Executar apenas `coltex restart` não as aplica. Para a porta, `coltex set-port <PORT>` faz isso por você.

Antes de uma operação destrutiva, confira seu [procedimento de backup e restauração](../operations/backups.md). O comando `coltex reset` exclui os dados da instância (contas, projetos e banco de dados) e volta à configuração inicial. O comando `coltex uninstall` remove a instância, os dados, as imagens e o diretório de instalação. O Docker continua instalado. A redefinição mantém `.env`. Nenhuma das operações exclui objetos externos do S3 ou backups no WebDAV. Ambas pedem que você digite primeiro o nome do comando.

## Solução de problemas

- Se o download do instalador falhar, execute o comando de instalação novamente. Se o download da atualização ou a verificação preliminar falhar antes de alterar os contêineres, corrija o problema informado e repita o mesmo comando `coltex update`.
- Se a implantação for interrompida depois que as alterações começarem, deixe a instalação original intacta. Aguarde o fim da recuperação em andamento ou execute `coltex recover` e depois `coltex check`.
- Em caso de falha na inicialização, execute `coltex check` e visualize os reparos com `coltex repair --dry-run`. Se a verificação confirmar um erro no AOF do Valkey, leia o [procedimento de recuperação](../operations/operations.md#recuperar-o-valkey-após-um-desligamento-inesperado) antes de executar `coltex repair valkey`.

Se a instalação falhar, consulte `~/coltex/install.log` ou o log no diretório de instalação personalizado. Para problemas no download das imagens, tente o outro registro com `--images ghcr` ou `--images aliyun`. Consulte [Imagens pré-compiladas](../../../develop/distribution.md#prebuilt-images) para saber mais sobre os espelhos. Em uma instância em execução, comece com `coltex status` e `coltex logs [service]` e consulte [Administração do servidor](../operations/operations.md).

<!-- source-sha256: ff53098a44c504474953ad722b8553e404a0bc851591c615411f94b73e89f814 -->
