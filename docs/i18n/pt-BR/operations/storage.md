# Armazenamento de projetos

[Documentação](../README.md) · [Administração do servidor](./operations.md)

## Armazenar arquivos de projetos no S3

Qualquer serviço compatível com S3 funciona, como AWS S3, Cloudflare R2, Backblaze B2, MinIO, Garage ou SeaweedFS. Defina os valores a seguir para o serviço `server` no arquivo `.env`, no mesmo diretório de `docker-compose.yml`.

```sh
STORAGE=s3
S3_BUCKET=coltex
S3_ACCESS_KEY_ID=…
S3_SECRET_ACCESS_KEY=…
S3_REGION=us-east-1          # R2: auto
S3_ENDPOINT=https://…        # leave unset for AWS
S3_PREFIX=                   # optional folder inside the bucket
S3_PATH_STYLE=               # defaults to true when S3_ENDPOINT is set
```

O servidor verifica o bucket ao iniciar e se recusa a iniciar se não conseguir acessá-lo. O bucket já deve existir.

O compilador não tem acesso à internet. Por isso, antes de cada compilação, o servidor copia os arquivos atuais do projeto do bucket para `DATA_DIR/projects`, apenas os que mudaram. No modo S3, esse diretório funciona como cache. O histórico e os resultados de compilação ficam no disco local. Se o inventário do espelho estiver danificado, o servidor move os arquivos antigos para `DATA_DIR/projects/.invalid-<project>-*` antes de reconstruir o espelho a partir do bucket. Consulte o caminho exato no log do servidor. Mantenha o diretório privado e confira o projeto reconstruído antes de liberar o espaço adicional.

### Migrar uma instância para o S3

1. Pare o servidor com `docker compose stop server`.
2. Adicione as configurações do S3 indicadas acima.
3. Copie os projetos com `docker compose run --rm server node src/cli.ts copy-storage`. Os projetos que já estão no bucket são ignorados e os arquivos locais são mantidos.
4. Inicie o servidor com `docker compose up -d server`.

## Salvamentos interrompidos

Na inicialização, o servidor repete os salvamentos pendentes de `DATA_DIR/pending-saves`. Se o documento já tiver sido excluído, o servidor preserva o registro em um subdiretório `orphan-*` e anota o local no log. Esses registros podem conter texto-fonte privado. Confira a exclusão e o backup antes de remover qualquer cópia preservada. Um registro que aponte para outro projeto interrompe a recuperação para que o problema seja investigado.

<!-- source-sha256: b78b689cef0f5bdba66aba08d596e3cb444b23b5006d69eb7a8955cd0342cb46 -->
