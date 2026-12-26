# Backup e ripristino

[Documentazione](../README.md) · [Gestione del server](./operations.md)

## Backup

In **Impostazioni → Archiviazione e backup**, gli amministratori possono configurare una cartella WebDAV su Nextcloud, ownCloud, un NAS (Synology, QNAP), Apache o nginx con WebDAV, oppure tramite `rclone serve webdav`. Per Nextcloud usa un URL come `https://cloud.example.org/remote.php/dav/files/<user>/ColTex/` e una password per app. Il pulsante **Prova connessione** verifica che ColTex possa creare ed eliminare un file nella cartella.

Ogni backup è un unico file, `coltex-backup-<date>-<time>.zip` (ora UTC), che contiene il dump del database e, per ogni progetto, i file, la cronologia e il repository del ponte Git. Così i cloni esistenti possono continuare a eseguire pull anche dopo un ripristino. Esegui il backup subito o pianificalo a un’ora fissa ogni giorno o ogni settimana. Dopo un backup riuscito, quelli più vecchi che superano il numero da conservare vengono eliminati dalla cartella. Gli altri file restano intatti.

### Crittografia

Gli archivi protetti da password usano AES-256 e terminano con `.zip.enc`. Conserva la password separatamente. Senza di essa non puoi aprire l’archivio.

| Segreto dell’istanza | Cosa conservare |
| --- | --- |
| Generato da ColTex, backup cifrato | L’archivio include il segreto generato. Conserva l’archivio e la password. |
| Generato da ColTex, backup non cifrato | L’archivio non include il segreto. Se ti serve, conserva al sicuro il file `DATA_DIR/.secret` originale. |
| Fornito tramite `COLTEX_SECRET` | Nessuno dei due tipi di archivio include questo valore. Fornisci il segreto originale sia al processo di ripristino sia al server in esecuzione. Il file di Compose predefinito non lo inoltra da `.env`. |

Se il server ripristinato ha un segreto diverso, gli utenti devono accedere di nuovo e occorre ricollegare i servizi di IA. Verifica l’identità degli utenti bloccati dalla verifica in due passaggi ed esegui `coltex reset-2fa <email>` per ogni account interessato. Questo rimuove il vecchio autenticatore e i codici di recupero. Chiedi agli utenti di configurare nuovamente la verifica in due passaggi in **Impostazioni → Account** e di salvare i nuovi codici di recupero.

Puoi aprire un backup cifrato con i seguenti strumenti standard.

```sh
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -in coltex-backup-….zip.enc -out backup.zip
```

### Spazio temporaneo

Riserva spazio locale per il dump del database, un’istantanea dei file dei progetti (incluse le sorgenti su S3), la cronologia Git, i bundle e l’archivio. Git può condividere gli oggetti immutabili sullo stesso file system. I salvataggi possono restare in attesa durante la creazione dell’istantanea. Il raggruppamento degli oggetti Git, la compressione ZIP, la cifratura e il caricamento avvengono dopo il rilascio dei blocchi di scrittura.

### Ripristino

Esegui il ripristino in una nuova installazione con database e directory dei dati vuoti. Il server può essere già stato avviato una volta, purché nessuno si sia registrato. Usa una destinazione vuota anche per l’archiviazione a oggetti. Riserva spazio per la copia decifrata di un archivio cifrato, i file estratti, la cronologia e il database PostgreSQL. Dopo la decifratura, la CLI verifica il file system dei dati tenendo conto del dump SQL, delle voci decompresse, dei bundle Git e dell’allocazione dei file. La stima per PostgreSQL è indicativa. Verifica separatamente lo spazio sul relativo volume per tabelle, indici e WAL. Anche i download dei progetti usano un’istantanea temporanea privata fino alla chiusura del flusso.

Se il ripristino si interrompe dopo aver iniziato a modificare la destinazione, il marcatore `.restore-in-progress` blocca l’avvio e gli aggiornamenti. Conserva il backup e la destinazione del ripristino non riuscito per esaminarli. Riprova con un nuovo database, una nuova directory dei dati e una nuova destinazione di archiviazione. Rimuovere il marcatore a mano può esporre dati incompleti.

1. Installa ColTex sulla nuova macchina (stessa versione o una successiva) con le impostazioni di archiviazione che intendi usare. Non creare account.
2. Arresta il server con `docker compose stop server`.
3. Copia il file di backup in `./data/`.
4. Per un archivio cifrato, leggi la password in Bash senza mostrarla né inserirla nella cronologia della shell. La subshell elimina la variabile all’uscita.

   ```bash
   (
     read -r -s -p 'Backup password: ' COLTEX_BACKUP_PASSWORD || exit 1
     printf '\n'
     export COLTEX_BACKUP_PASSWORD
     docker compose run --rm -e COLTEX_BACKUP_PASSWORD server \
       node src/cli.ts restore /data/coltex-backup-….zip.enc
   )
   ```

   Per un archivio non cifrato, ometti `-e COLTEX_BACKUP_PASSWORD` e usa il nome del file `.zip`. La CLI ripristina il database, i file dei progetti, la cronologia e il segreto dell’istanza, se incluso. Rifiuta di sovrascrivere i dati di progetti esistenti.
5. Prima di avviare il server, verifica il segreto in base alla tabella precedente. Avvia il server con `docker compose up -d server`. Una versione più recente di ColTex applica le migrazioni all’avvio. Esegui `coltex check`, verifica l’accesso all’account e ai progetti ripristinati ed esegui una compilazione di prova.

<!-- source-sha256: f1dd22b7ae90356b6663346636fea5fc1d080f4c96fdd1815ae1a545c43eaa6f -->
