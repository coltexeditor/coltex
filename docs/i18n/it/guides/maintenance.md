# Installazione e manutenzione

[Documentazione](../README.md) · [Gestione del server](../operations/operations.md) · [Build from source (EN)](../../../develop/building.md)

Per installare ColTex basta il comando nella sezione [Avvio rapido del README](../../../../readmes/it.md#quick-start). Chiede di scegliere una lingua e un’edizione di TeX Live, installa la versione stabile più recente in `~/coltex` e mostra gli indirizzi da aprire. Questa copia di lavoro può includere funzionalità successive all’[ultima versione pubblicata](https://github.com/coltexeditor/coltex/releases/latest). La guida spiega le scelte proposte dal programma di installazione e come gestire, aggiornare e recuperare l’istanza. La guida [Gestione del server](../operations/operations.md) tratta l’archiviazione, i limiti del compilatore, i backup e il ripristino.

## Opzioni di installazione

Usa Linux o macOS con Docker, almeno due core di CPU e 4 GB di memoria. Le immagini precompilate supportano x86-64 e ARM64. Su Linux il programma di installazione può anche installare Docker. Ti chiederà di scegliere una lingua e un’edizione di TeX Live.

| Edizione | Download | Dimensioni totali dopo l’installazione | Spazio libero consigliato |
| --- | --- | --- | --- |
| Standard (predefinita) | Circa 3 GB | Circa 12 GB | 20 GB |
| Full | Circa 8 GB | Circa 23 GB | 35 GB |

Entrambe le edizioni includono gli stessi pacchetti TeX. Standard offre i caratteri di uso comune. Full aggiunge altri pesi di Noto CJK, i sorgenti dei pacchetti e i manuali consultabili dall’agente IA. Puoi cambiare edizione in seguito con `coltex edition full` o `coltex edition standard`.

Aggiungi le opzioni dopo `bash -s --`. Ad esempio, per scegliere l’edizione Standard e l’inglese in uno script, esegui il comando seguente.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash -s -- --edition standard --lang en
```

| Opzione | Funzione |
| --- | --- |
| `--edition standard` o `--edition full` | Selezionare un’edizione di TeX Live |
| `--lang LANG` | Scegliere la lingua per l’installazione, la CLI e la configurazione iniziale. I codici supportati sono `en`, `zh-CN`, `zh-TW`, `ja`, `ko`, `es`, `fr`, `de`, `pt-BR`, `it`, `ru`, `tr`, `vi` e `id`. |
| `--dir PATH` | Scegliere la directory di installazione |
| `--port 3690` | Impostare la porta dell’host |
| `--domain tex.example.org` | Abilitare HTTPS tramite Caddy. Fai puntare il DNS al server e apri le porte 80 e 443. |
| `--tailscale` | Entrare nella tua tailnet tramite il link di accesso o il codice QR |
| `--cloudflare-token TOKEN` | Usare un tunnel Cloudflare esistente. Per la configurazione interattiva dopo l’installazione, `coltex cloudflare token` richiede il token. |
| `--cloudflare-quick` | Creare un URL pubblico temporaneo per le prove |
| `--version TAG` | Fissare un tag di rilascio o usare `main` per seguire il ramo pubblico corrente |
| `--images REGISTRY` | Scegliere `ghcr`, `aliyun` o un mirror di ghcr.io. Una nuova installazione di norma verifica entrambi i registri. |
| `--build` | Creare le immagini in locale |
| `--no-start` | Preparare la copia di lavoro e la configurazione senza scaricare immagini né avviare servizi |
| `--repo URL` | Usare un altro repository, ad esempio un fork |

## Comandi di uso comune

L’installazione crea un collegamento a `coltex` in `~/.local/bin` per rendere il comando disponibile da qualsiasi directory. Il comando `coltex help` elenca tutti i comandi nella lingua scelta con `--lang` durante l’installazione.

| Comando | Azione |
| --- | --- |
| `coltex check` | Verificare la configurazione effettiva, l’accesso al database, Valkey, il server e il compilatore senza modificare le impostazioni né avviare i servizi |
| `coltex recover` | Riprendere il recupero di un aggiornamento interrotto |
| `coltex repair --dry-run` | Visualizzare le riparazioni previste senza applicarle |
| `coltex status` | Mostrare i container, l’indirizzo di ColTex e se risponde |
| `coltex version` | Mostrare la versione installata (o il ramo e il commit) |
| `coltex logs [service]` | Seguire il log del server o quello di `postgres`, `valkey` o `compiler` |
| `coltex stop` / `coltex start` | Arrestare l’istanza / avviarla di nuovo applicando le modifiche di `.env` |
| `coltex restart` | Riavviare solo il container del server senza applicare le modifiche di `.env` |
| `coltex set-port <PORT>` | Cambiare la porta dell’host in `.env`, ricreare il container del server e mostrare il nuovo indirizzo |
| `coltex edition [standard \| full]` | Visualizzare o cambiare l’edizione di TeX Live |
| `coltex help` | Mostrare tutti i comandi |

## Aggiornamenti

`coltex update` passa alla versione pubblicata più recente, scarica solo le immagini cambiate e conserva configurazione e dati. `coltex update <VERSION>` seleziona una versione specifica e `coltex update main` segue il ramo di sviluppo.

Mantieni l’istanza in esecuzione durante il controllo preliminare. Esegui un [backup verificato](../operations/backups.md) prima di aggiornare. La nuova copia di lavoro controlla il database esistente prima di sostituire i container. Se il controllo non riesce, correggi l’impostazione segnalata e ripeti lo stesso comando di aggiornamento. A questo punto la copia di lavoro può già mostrare la nuova versione. Puoi riprovare anche dopo un download interrotto.

L’aggiornamento termina quando il server risponde, riesce a interrogare PostgreSQL e a raggiungere Valkey e rileva un processo di lavoro sulla coda di compilazione. Se l’avvio non riesce dopo la modifica dei container, consulta `coltex logs [service]` ed esegui `coltex check`. Se c’è una migrazione in sospeso, la CLI la esegue su una copia del database. Prima della decisione di aprire il nuovo servizio, il recupero tenta di riattivare l’installazione originale. Da quel momento in poi completa l’aggiornamento per preservare le nuove scritture. In caso di interruzione, mantieni intatti la copia di lavoro, i dati e le immagini ed esegui `coltex recover`. Prima di aggiornare manualmente, consulta [Recupero degli aggiornamenti e vecchie installazioni manuali](../operations/operations.md#aggiornare-una-installazione-esistente).

## Accesso remoto

Queste funzioni sono disponibili anche in **Impostazioni → Rete** in ColTex.

| Comando | Azione |
| --- | --- |
| `coltex tailscale up` | Entrare nella tua tailnet (mostra un link di accesso e un codice QR) |
| `coltex tailscale status` / `down` / `off` | Mostrarne lo stato, uscire dalla tailnet o disattivare Tailscale |
| `coltex cloudflare quick` | Creare un indirizzo pubblico temporaneo su trycloudflare.com |
| `coltex cloudflare token [TOKEN]` | Usare un tunnel Cloudflare con il tuo dominio (richiede il token) |
| `coltex cloudflare status` / `off` | Mostrare o arrestare il tunnel |

## Account e recupero

| Comando | Azione |
| --- | --- |
| `coltex reset-password <email>` | Impostare una nuova password per un account |
| `coltex reset-2fa <email>` | Disattivare la verifica in due passaggi per un account |
| `coltex unlock <email \| address>` | Sbloccare un account o un indirizzo dopo tentativi di accesso non riusciti |
| `coltex system-admin <email>` | Assegnare il ruolo di amministratore di sistema a un altro account |
| `coltex cli <command…>` | Eseguire qualsiasi altro comando della CLI del server, ad esempio `coltex cli restore <file>` |

## Configurazione, dati e reimpostazione

Il file `~/coltex/.env` contiene le impostazioni (porta, `COLTEX_URL`, `TRUST_PROXY`, limiti del compilatore e altre opzioni descritte in [Gestione del server](../operations/operations.md)). Dati e progetti risiedono in `~/coltex/data`. Dopo aver modificato `.env`, esegui `coltex start` per ricreare i container con le nuove impostazioni. Il solo comando `coltex restart` non le applica. Per la porta, `coltex set-port <PORT>` lo fa per te.

Prima di un’operazione distruttiva, verifica la tua [procedura di backup e ripristino](../operations/backups.md). Il comando `coltex reset` elimina i dati dell’istanza (account, progetti e database) e torna alla configurazione iniziale. Il comando `coltex uninstall` rimuove l’istanza, i dati, le immagini e la directory di installazione. Docker resta installato. La reimpostazione conserva `.env`. Nessuna delle due operazioni elimina oggetti S3 esterni o backup WebDAV. Entrambe richiedono di digitare prima il nome del comando.

## Risoluzione dei problemi

- Se il download del programma di installazione non riesce, esegui di nuovo il comando di installazione. Se il download dell’aggiornamento o il controllo preliminare non riesce prima che i container vengano modificati, correggi il problema segnalato e ripeti lo stesso comando `coltex update`.
- Se la distribuzione si è interrotta dopo l’inizio delle modifiche, lascia intatta l’installazione originale. Attendi la fine del recupero in corso oppure esegui `coltex recover`, quindi `coltex check`.
- Se l’avvio non riesce, esegui `coltex check` e visualizza le riparazioni previste con `coltex repair --dry-run`. Se la verifica conferma un errore AOF di Valkey, leggi la [procedura di recupero](../operations/operations.md#ripristinare-valkey-dopo-un-arresto-anomalo) prima di eseguire `coltex repair valkey`.

Se l’installazione non riesce, consulta `~/coltex/install.log` o il log nella directory di installazione personalizzata. In caso di problemi con il download delle immagini, prova l’altro registro con `--images ghcr` o `--images aliyun`. Per i dettagli sui mirror consulta [Immagini precompilate](../../../develop/distribution.md#prebuilt-images). Se l’istanza è in esecuzione, inizia con `coltex status` e `coltex logs [service]` e consulta [Gestione del server](../operations/operations.md).

<!-- source-sha256: ff53098a44c504474953ad722b8553e404a0bc851591c615411f94b73e89f814 -->
