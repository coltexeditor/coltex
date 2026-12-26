# Gestire il runtime dell’agente IA

L’amministratore di sistema di ColTex gestisce il motore di IA in **Servizi IA → Motore Pi**. L’immagine del server include solo Pi 1.2.0, utilizzabile offline senza chiave di verifica. Le altre versioni richiedono una chiave pubblica attendibile e un canale di distribuzione firmato. Gli aggiornamenti automatici sono disattivati per impostazione predefinita. La pagina web non consente di modificare la chiave, il registro o l’URL del pacchetto.

## Cambiare versione

Cerca per numero di versione. Pi 1.11.0 e 1.12.0 si possono scaricare su richiesta dopo la pubblicazione nell’indice firmato. La selezione carica solo il catalogo pubblico dei modelli. Controlla le modifiche per fornitore prima di confermare. Il confronto esclude gli endpoint personalizzati e non contatta i fornitori né verifica le autorizzazioni dell’account. Se manca un modello configurato per Auto, il cambio viene bloccato.

Dopo la conferma il server scarica il pacchetto firmato se necessario. La scelta viene mantenuta al riavvio. Puoi tornare offline alla versione integrata o a quella precedente in cache. Senza una chiave attendibile funziona solo la versione integrata.

Le chat salvate di Agent restano disponibili quando cambi versione di Pi. Se un modello non è più disponibile, scegline un altro per continuare la conversazione.

## Disponibilità degli aggiornamenti

La versione mostrata su npm può essere più recente dell’aggiornamento disponibile per il server. ColTex cerca nuove versioni ogni settimana. Entrambi i pacchetti Pi devono avere almeno 24 ore e superare i test di compatibilità prima della pubblicazione sul canale. L’istanza verifica il canale firmato in modo indipendente. Per gli aggiornamenti esterni il server deve poter accedere a GHCR e ai relativi server di download. Le immagini ufficiali del server includono la chiave di verifica. Non occorrono né un gestore di pacchetti né il socket Docker. La procedura di pubblicazione è descritta in [Distribuzione dell’ambiente di esecuzione di Pi](../../../develop/pi-distribution.md).

## Aggiornamenti automatici e ripristino

L’attivazione degli aggiornamenti automatici programma un primo controllo dopo cinque secondi. Al riavvio di un’istanza che li aveva già attivi, il controllo avviene dopo un minuto. I controlli successivi vengono eseguiti 12 ore dopo il completamento del precedente. Vengono installate solo versioni compatibili strettamente successive a quella attiva. Le installazioni esterne, manuali o automatiche, verificano firma, dimensioni e hash dell’archivio, quindi avviano un processo di lavoro isolato e ne verificano il funzionamento offline con una risposta simulata prima del passaggio. Il processo esistente completa le richieste in corso. Se la versione candidata non supera i controlli, il motore attuale resta in uso. La scelta di una versione meno recente, della precedente o di quella integrata disattiva gli aggiornamenti automatici.

Lo stato della distribuzione e gli archivi delle versioni attiva e precedente risiedono in `DATA_DIR/cache/pi`, fuori dai backup dei progetti. Il server si mette in ascolto prima di ripristinare l’ambiente di esecuzione salvato. Al riavvio elimina i file temporanei e verifica nuovamente l’archivio. Se il ripristino non riesce o il processo di lavoro attivo termina inaspettatamente, ColTex usa la versione inclusa e sospende gli aggiornamenti automatici. Per forzare il ritorno alla versione predefinita, arresta il server, sposta `DATA_DIR/cache/pi/state.json` altrove e riavvia. Non eliminare i dati dei progetti.

<!-- source-sha256: e02848eade62e8c639e449c799578f43171ed15ca0064554c215af035374436f -->
