# Gestire il runtime dell’agente IA

L’amministratore di sistema di ColTex gestisce il motore di IA in **Servizi IA → Motore Pi**. L’immagine del server include solo Pi 1.2.0, utilizzabile offline senza chiave di verifica. Le altre versioni richiedono una chiave pubblica attendibile e un canale di distribuzione firmato. Gli aggiornamenti automatici sono disattivati per impostazione predefinita. La pagina web non consente di modificare la chiave, il registro o l’URL del pacchetto.

## Cambiare versione

Quando apri **Motore Pi**, viene letto solo lo stato locale del server. **Cerca aggiornamenti** aggiorna l’elenco firmato senza installare nulla. Al riavvio il server verifica di nuovo l’elenco salvato. Gli amministratori possono scegliere per l’intera istanza qualsiasi versione in elenco. ColTex scarica i pacchetti mancanti solo dopo la conferma del cambio.

In **Gestisci versioni** cerca il numero di versione e verifica le modifiche ai modelli. Conferma il cambio per seguire il download nella stessa finestra. Se la chiudi, seleziona **Vedi avanzamento** per riaprirla.

Pi 1.11.0 e 1.12.0 si possono scaricare su richiesta dopo la pubblicazione nell’indice firmato. La selezione carica solo il catalogo pubblico dei modelli. Controlla le modifiche per fornitore prima di confermare. Il confronto esclude gli endpoint personalizzati e non contatta i fornitori né verifica le autorizzazioni dell’account. Se manca un modello configurato per Auto, il cambio viene bloccato.

La versione scelta viene mantenuta ai riavvii e durante gli aggiornamenti di ColTex. Dopo il passaggio riuscito, il server elimina il vecchio pacchetto. Puoi sempre tornare a Pi 1.2.0 senza connessione. Per tornare a un’altra versione occorre scaricarla di nuovo.

Se un futuro aggiornamento di ColTex sostituisce una versione integrata scelta esplicitamente, potrebbe essere necessario scaricare la stessa versione firmata. Se non è disponibile, ColTex usa la versione predefinita della nuova immagine e sospende gli aggiornamenti automatici di Pi.

Le chat salvate di Agent restano disponibili quando cambi versione di Pi. Se un modello non è più disponibile, scegline un altro per continuare la conversazione.

## Disponibilità degli aggiornamenti

La versione mostrata su npm può essere più recente dell’aggiornamento disponibile per il server. ColTex cerca nuove versioni ogni settimana. Entrambi i pacchetti Pi devono avere almeno 24 ore e superare i test di compatibilità prima della pubblicazione sul canale. L’istanza verifica il canale firmato in modo indipendente. Per gli aggiornamenti esterni il server deve poter accedere a GHCR e ai relativi server di download. Le immagini ufficiali del server includono la chiave di verifica. Non occorrono né un gestore di pacchetti né il socket Docker. La procedura di pubblicazione è descritta in [Distribuzione dell’ambiente di esecuzione di Pi](../../../develop/pi-distribution.md).

## Aggiornamenti automatici e ripristino

L’attivazione degli aggiornamenti automatici programma un primo controllo dopo cinque secondi. Al riavvio di un’istanza che li aveva già attivi, il controllo avviene dopo un minuto. I controlli successivi vengono eseguiti 12 ore dopo il completamento del precedente. Vengono installate solo versioni compatibili strettamente successive a quella attiva. Le installazioni esterne, manuali o automatiche, verificano firma, dimensioni e hash dell’archivio, quindi avviano un processo di lavoro isolato e ne verificano il funzionamento offline con una risposta simulata prima del passaggio. Il processo esistente completa le richieste in corso. Se la versione candidata non supera i controlli, il motore attuale resta in uso. La scelta di una versione meno recente o di quella integrata disattiva gli aggiornamenti automatici.

Lo stato della distribuzione, l’elenco firmato e l’archivio della versione esterna attiva risiedono in `DATA_DIR/cache/pi`, fuori dai backup dei progetti. Il server si mette in ascolto prima di ripristinare l’ambiente di esecuzione salvato. Al riavvio elimina i file temporanei e verifica nuovamente l’archivio. Se il ripristino non riesce o il processo di lavoro attivo termina inaspettatamente, ColTex usa la versione inclusa e sospende gli aggiornamenti automatici. Per forzare il ritorno alla versione predefinita, arresta il server, sposta `DATA_DIR/cache/pi/state.json` altrove e riavvia. Non eliminare i dati dei progetti.

<!-- source-sha256: 174079f9500ac4d11da55763e0248a4da530a2afea2020aafa575512a2bc02e0 -->
