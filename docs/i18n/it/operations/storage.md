# Archiviazione dei progetti

[Documentazione](../README.md) · [Gestione del server](./operations.md)

## Salvare i file dei progetti in S3

Puoi usare qualsiasi servizio compatibile con S3, tra cui AWS S3, Cloudflare R2, Backblaze B2, MinIO, Garage e SeaweedFS. Imposta i valori seguenti per il servizio `server` nel file `.env` che si trova nella stessa directory di `docker-compose.yml`.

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

All’avvio il server controlla il bucket e rifiuta di avviarsi se non riesce a raggiungerlo. Il bucket deve già esistere.

Il compilatore non ha accesso a Internet. Prima di ogni compilazione il server copia quindi i file aggiornati del progetto dal bucket in `DATA_DIR/projects`, limitandosi a quelli modificati. In modalità S3 la directory funge da cache. La cronologia e i risultati di compilazione restano sul disco locale. Se l’inventario della replica è danneggiato, il server sposta i vecchi file in `DATA_DIR/projects/.invalid-<project>-*` prima di ricostruirla dal bucket. Consulta il log del server per il percorso esatto. Mantieni privata questa directory e verifica il progetto ricostruito prima di recuperare lo spazio aggiuntivo.

### Migrare un’istanza esistente a S3

1. Arresta il server con `docker compose stop server`.
2. Aggiungi le impostazioni S3 indicate sopra.
3. Copia i progetti con `docker compose run --rm server node src/cli.ts copy-storage`. I progetti già nel bucket vengono ignorati e i file locali non vengono eliminati.
4. Avvia il server con `docker compose up -d server`.

## Salvataggi interrotti

All’avvio il server ripete i salvataggi in sospeso da `DATA_DIR/pending-saves`. Se il documento è già stato eliminato, conserva la registrazione in una sottodirectory `orphan-*` e ne annota il percorso nel log. Queste registrazioni possono contenere testo sorgente privato. Verifica l’eliminazione e il backup prima di rimuovere qualsiasi copia conservata. Una registrazione che rimanda a un progetto diverso interrompe il recupero per consentire le verifiche del caso.

<!-- source-sha256: b78b689cef0f5bdba66aba08d596e3cb444b23b5006d69eb7a8955cd0342cb46 -->
