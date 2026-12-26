# Scrivere e revisionare un articolo

[Documentazione](../README.md) · [Creare un gruppo di ricerca](./teams.md)

## Iniziare un manoscritto

Scegli **Nuovo progetto** per iniziare con un articolo vuoto o uno dei 60 modelli integrati di 12 discipline. Per trasferire un articolo da Overleaf, scarica lo ZIP dei sorgenti e importalo in ColTex. Puoi collegare file di altri progetti o disponibili tramite URL e organizzare i progetti con i tag.

Alterna la modifica del sorgente e quella visuale. Usa la struttura del documento per spostarti fra le sezioni, trascina le schede per riordinare i file e apri **Cerca** per sostituire testo nell’intero progetto. L’editor offre anche anteprime delle equazioni, controllo ortografico, conteggio delle parole e scorciatoie da tastiera di Vim o Emacs.

| Operazione | Scorciatoia |
| --- | --- |
| Aprire un file a una riga specifica | `Ctrl+P` o `⌘P`, poi `main.tex:42` |
| Passare a una riga del file corrente | Nello stesso selettore digita `:42` |
| Trovare un comando | Digita `>` nel selettore oppure premi `Ctrl+K` o `⌘K` |
| Trovare la posizione del cursore nel PDF | `Ctrl+Alt+J` o `⌘⌥J` |
| Tornare al sorgente | Fai doppio clic sul PDF |

## Verificare la compilazione

Il valore predefinito di **Impostazioni del progetto → Documento principale** è Automatico. ColTex segue una direttiva `% !TeX root` valida, usa il documento autonomo aperto o sceglie un documento principale che includa il capitolo. Se più documenti includono lo stesso capitolo, ColTex dà la precedenza tra questi al documento predefinito del progetto, poi a `main.tex`, quindi al percorso con meno livelli e infine all’ordine alfabetico. Seleziona un documento principale fisso per usarlo in tutto il progetto.

Il compilatore sceglie pdfLaTeX, XeLaTeX o LuaLaTeX in base al documento. Puoi anche sceglierlo nelle impostazioni del progetto. Le compilazioni usano latexmk in un container senza accesso alla rete. Il visualizzatore PDF offre ricerca, zoom, pagine affiancate, una finestra separata e navigazione bidirezionale con SyncTeX.

Fai clic sullo stato della compilazione sotto il PDF per esaminare errori e avvisi. Se la compilazione non riesce, resta visibile l’ultimo PDF generato correttamente. Consulta il log grezzo per i dettagli. In **File di compilazione** puoi visualizzare in anteprima, copiare o scaricare file come `output.bbl`, oppure scaricare tutti i file disponibili in uno ZIP.

## Citare e condividere

- Aggiungi citazioni dai file `.bib` del progetto. In **Bibliografia**, cerca in Crossref e arXiv oppure incolla un DOI o un ID arXiv. Collega Zotero in **Impostazioni → Servizi di sincronizzazione** per importare e sincronizzare una libreria o una raccolta.
- Usa **Condividi** per assegnare i [ruoli del progetto](./teams.md#condividere-un-progetto-con-un-gruppo). Discuti una riga in un commento, menziona un collaboratore o usa la chat del progetto. In **Revisione**, accetta o rifiuta le modifiche tracciate. Usa **Cronologia** per confrontare versioni, salvare una tappa importante con un messaggio o annullare le modifiche di una versione.
- Per lavorare in locale, crea un token Git in **Servizi di sincronizzazione** e clona il progetto con l’indirizzo riportato in **Impostazioni del progetto**. Gli editor e i proprietari possono eseguire push su `main`. Se il progetto condiviso è cambiato dall’ultimo pull, Git rifiuta il push. Recupera le ultime modifiche, risolvi eventuali conflitti e ripeti il push. Consulta [Ponte Git](../operations/git-bridge.md).
- Adatta un manoscritto al modello di un’altra rivista oppure esportalo come PDF, ZIP dei sorgenti o documento Word.

## Rivedere una bozza dell’IA

Seleziona del testo nel sorgente o nel PDF e scegli **Chiedi ad Agent**. Aggiungi più estratti, allega un errore dal log di compilazione o cita parte di una risposta per porre un’altra domanda. La chat del progetto è condivisa con i collaboratori. Le conversazioni con Agent sono private e riservate al tuo account. Cercale per titolo, passa a uno scambio specifico, apri **Solo agente** per avere più spazio oppure usa `/compact` per riassumere una conversazione lunga.

| Autorizzazione | Effetto sulla bozza |
| --- | --- |
| Manuale (Predefinito) | L’agente esegue una compilazione di prova su una bozza privata. In **Revisione**, confronta **Ultime modifiche** e **Tutte le modifiche**, seleziona le modifiche e fai clic su **Applica selezionate**. |
| Automatico | L’agente applica la bozza dopo aver risposto. In caso di modifiche in conflitto o di interruzione dell’esecuzione, la bozza resta in attesa di revisione. |
| Accesso completo | Consente anche di eliminare, spostare e rinominare subito i file al di fuori della bozza. |

ColTex salva una versione prima di applicare una bozza, ricompila e annulla le modifiche se il risultato peggiora. Dopo l’applicazione è disponibile il comando **Annulla**.

I fornitori esterni possono ricevere le tue istruzioni e i contenuti pertinenti del progetto. La ricerca web è disattivata per impostazione predefinita. Se la attivi nel menu del modello, le richieste vengono inviate al servizio di ricerca configurato o allo strumento di ricerca del modello. Cambiare conversazione o ricaricare la pagina disattiva la ricerca. La revisione manuale è obbligatoria finché la ricerca è attiva e rimane obbligatoria in ogni conversazione che abbia usato contenuti web.

In **Impostazioni → Skill IA** puoi creare o importare istruzioni riutilizzabili nel formato Agent Skills. Richiama una skill con `/name`. Per usare un agente esterno tramite MCP, crea un token con ambito limitato in **Servizi di sincronizzazione** e segui le istruzioni in **Impostazioni → Agent**. In modalità Manuale, le modifiche ai file esistenti tramite MCP diventano suggerimenti tracciati. I nuovi file vengono creati direttamente.

<!-- source-sha256: c77b14612e35454992dd508e52cf10126c254fe2753313ec383287a2bd3691ef -->
