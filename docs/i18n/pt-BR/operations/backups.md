# Backup e restauração

[Documentação](../README.md) · [Administração do servidor](./operations.md)

## Backups

Em **Configurações → Armazenamento e backups**, os administradores podem configurar uma pasta WebDAV no Nextcloud, ownCloud, em um NAS (Synology, QNAP), no Apache ou nginx com WebDAV ou com `rclone serve webdav`. No Nextcloud, use uma URL como `https://cloud.example.org/remote.php/dav/files/<user>/ColTex/` e uma senha de aplicativo. A opção **Testar conexão** verifica se o ColTex consegue criar e excluir um arquivo nessa pasta.

Cada backup é um único arquivo, `coltex-backup-<date>-<time>.zip` (horário UTC). Ele contém o dump do banco de dados e, para cada projeto, os arquivos, o histórico e o repositório da ponte Git. Assim, os clones existentes podem continuar recebendo alterações com pull após a restauração. Faça o backup agora ou agende-o para um horário fixo todos os dias ou semanas. Após um backup bem-sucedido, os mais antigos que excederem a quantidade a manter são excluídos da pasta. Os demais arquivos permanecem intactos.

### Criptografia

Os arquivos protegidos por senha usam AES-256 e terminam em `.zip.enc`. Guarde a senha separadamente. Sem ela, não será possível abrir o arquivo.

| Segredo da instância | O que preservar |
| --- | --- |
| Gerado pelo ColTex, backup criptografado | O arquivo inclui o segredo gerado. Guarde o arquivo e a senha. |
| Gerado pelo ColTex, backup sem criptografia | O arquivo não inclui o segredo. Se precisar mantê-lo, guarde o arquivo `DATA_DIR/.secret` original em um local seguro. |
| Fornecido por `COLTEX_SECRET` | Nenhum dos dois tipos de backup inclui esse valor. Forneça o segredo original ao processo de restauração e ao servidor em execução. O arquivo padrão do Compose não repassa esse valor de `.env`. |

Se o servidor restaurado tiver um segredo diferente, os usuários precisarão entrar novamente e será preciso reconectar os serviços de IA. Verifique a identidade dos usuários bloqueados pela verificação em duas etapas e execute `coltex reset-2fa <email>` para cada conta afetada. Isso remove o autenticador antigo e os códigos de recuperação. Peça aos usuários que configurem novamente a verificação em duas etapas em **Configurações → Conta** e guardem os novos códigos de recuperação.

Você pode abrir um backup criptografado com as ferramentas padrão a seguir.

```sh
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -in coltex-backup-….zip.enc -out backup.zip
```

### Espaço temporário

Reserve espaço local para o dump do banco, um instantâneo dos arquivos dos projetos (inclusive os do S3), o histórico do Git, os pacotes do Git e o arquivo de backup. O Git pode compartilhar objetos imutáveis no mesmo sistema de arquivos. Os salvamentos podem ficar em espera enquanto o servidor cria o instantâneo. O empacotamento do Git, a compactação ZIP, a criptografia e o envio ocorrem após a liberação dos bloqueios de gravação.

### Restauração

Restaure em uma instalação nova com o banco e o diretório de dados vazios. O servidor pode ter sido iniciado uma vez, desde que ninguém tenha se cadastrado. Use um destino vazio também para o armazenamento de objetos. Reserve espaço para a cópia descriptografada do backup criptografado, os arquivos extraídos, o histórico e o banco do PostgreSQL. Após a descriptografia, a CLI verifica o sistema de arquivos de dados, considerando o dump SQL, as entradas descompactadas, os pacotes do Git e a alocação de arquivos. A estimativa informada para o PostgreSQL é apenas uma referência. Verifique separadamente se o volume dele tem espaço para tabelas, índices e WAL. Os downloads de projetos também usam um instantâneo temporário privado até o encerramento do fluxo.

Se a restauração parar após começar a alterar o destino, o marcador `.restore-in-progress` bloqueia a inicialização e as atualizações. Preserve o backup e o destino da restauração que falhou para inspeção. Tente novamente com um banco de dados, um diretório de dados e um destino de armazenamento novos. Remover o marcador manualmente pode expor dados incompletos.

1. Instale o ColTex na nova máquina (mesma versão ou uma mais recente) com as configurações de armazenamento que pretende usar nela. Não crie nenhuma conta.
2. Pare o servidor com `docker compose stop server`.
3. Coloque o arquivo de backup em `./data/`.
4. Para um arquivo criptografado, leia a senha no Bash sem exibi-la nem registrá-la no histórico do shell. O subshell descarta a variável ao sair.

   ```bash
   (
     read -r -s -p 'Backup password: ' COLTEX_BACKUP_PASSWORD || exit 1
     printf '\n'
     export COLTEX_BACKUP_PASSWORD
     docker compose run --rm -e COLTEX_BACKUP_PASSWORD server \
       node src/cli.ts restore /data/coltex-backup-….zip.enc
   )
   ```

   Para um arquivo sem criptografia, omita `-e COLTEX_BACKUP_PASSWORD` e use o nome do arquivo `.zip`. A CLI restaura o banco, os arquivos dos projetos, o histórico e o segredo da instância, se incluído. Ela se recusa a sobrescrever dados de projetos existentes.
5. Antes de iniciar o servidor, confira o segredo conforme a tabela acima. Inicie o servidor com `docker compose up -d server`. Uma versão mais recente do ColTex aplica as migrações na inicialização. Execute `coltex check`, verifique o login e o acesso aos projetos restaurados e faça uma compilação de teste.

<!-- source-sha256: f1dd22b7ae90356b6663346636fea5fc1d080f4c96fdd1815ae1a545c43eaa6f -->
