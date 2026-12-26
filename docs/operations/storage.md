# Project storage

[All docs](../README.md) · [Server operations](./operations.md)

## Storing project files in S3

Any S3-compatible service works: AWS S3, Cloudflare R2, Backblaze B2,
MinIO, Garage, SeaweedFS. Set these for the `server` service (in `.env` next
to `docker-compose.yml`):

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

The server checks the bucket when it starts and refuses to start if it
can't reach it. The bucket must already exist.

The compiler has no internet access, so before each build the server copies
the project's current files from the bucket into `DATA_DIR/projects` (only
what changed). That directory is a cache in S3 mode; history and build
output stay on local disk. If the mirror inventory is damaged, the server
moves the old files to `DATA_DIR/projects/.invalid-<project>-*` before
rebuilding from the bucket. Check the server log for the exact path. Keep
this directory private and verify the rebuilt project before reclaiming
the extra space.

### Moving an existing instance to S3

1. Stop the server: `docker compose stop server`.
2. Add the S3 settings above.
3. Copy the projects: `docker compose run --rm server node src/cli.ts copy-storage`.
   Projects already in the bucket are skipped; local files are not deleted.
4. Start the server: `docker compose up -d server`.

## Interrupted saves

The server replays outstanding saves from `DATA_DIR/pending-saves` on startup.
When the document has already been deleted, it preserves the record in an
`orphan-*` subdirectory and logs its location. These records can contain
private source text. Check the deletion and your backup before removing
any retained copy. A record pointing to a different project stops recovery
for investigation.
