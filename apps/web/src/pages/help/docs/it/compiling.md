# Compilazione e PDF

Fai clic su **Ricompila** o premi `Mod+S` / `Mod+Enter`. La compilazione automatica è attiva per impostazione predefinita e compila quando smetti di scrivere.

## Compilatore e documento principale

Le impostazioni del progetto contengono il **Compilatore** e il **Documento principale**:

- **Automatico** (il valore predefinito per i nuovi progetti): scelto a ogni compilazione in base al documento. XeLaTeX quando il preambolo (con i file che `\input` include e i `.sty`/`.cls` del progetto stesso) carica `ctex`, `xeCJK`, `fontspec`, `unicode-math` e simili, o la classe è `ctexart`/`ctexbook` ecc.; LuaLaTeX quando carica `luacode` o `luatexja`; altrimenti pdfLaTeX. Una prima riga `% !TEX program = xelatex`, o un `latexmkrc` nel progetto, decide al suo posto.
- **pdfLaTeX**: la scelta abituale per i documenti in inglese.
- **XeLaTeX**: necessario per il cinese (ctex) e per i font di sistema.
- **LuaLaTeX**: supporta anch’esso i font di sistema.

Se scegli un motore, viene usato sempre, senza rilevamento.

> Per il cinese, carica `\usepackage[UTF8]{ctex}` (o usa la classe `ctexart`) e Automatico passa a XeLaTeX. Un testo cinese senza ctex non si compila con pdfLaTeX e dà l’errore “Unicode character … not set up for use with LaTeX”.

In **Documento principale**, la modalità automatica segue prima una direttiva `% !TeX root` valida, poi il documento autonomo attivo. Per un capitolo condiviso preferisce il documento predefinito tra quelli che lo includono, poi `main.tex`, il percorso meno profondo e l’ordine alfabetico. Una scelta fissa vale per tutto il progetto.

Le compilazioni usano TeX Live completo con latexmk, che esegue LaTeX, BibTeX/Biber e gli indici tutte le volte necessarie. Vengono eseguite in isolamento, senza accesso alla rete, e lo shell escape è limitato.

## Opzioni di compilazione

La freccia accanto a **Ricompila** contiene:

- **Compilazione automatica**: compila quando smetti di scrivere (una compilazione alla volta per progetto, per quante persone stiano scrivendo).
- **Modalità di compilazione**: Normale o Veloce [bozza]. La modalità bozza tralascia le immagini ed è più rapida.
- **Gestione degli errori di compilazione**: fermarsi al primo errore o provare a compilare nonostante gli errori.
- **Pulisci e ricompila**: quando una compilazione sembra sbagliata, rimuove i file ausiliari e compila da zero.

Queste opzioni sono salvate per progetto in questo browser.

## Log

Fai clic sullo stato della compilazione sotto il PDF per vedere errori, avvisi e problemi di composizione. I contatori indicano gli errori e gli avvisi.

- ciascuno con il messaggio di LaTeX e, per i problemi comuni, una spiegazione (per un pacchetto mancante, per esempio, indica il pacchetto da aggiungere);
- fai clic su uno per saltare al suo file e alla sua riga;
- c’è anche il log completo, e l’IA può spiegare o correggere gli errori.

Cerca un messaggio, un comando o `file.tex:42`. Usa Invio per passare al risultato successivo con posizione nel sorgente o Maiusc+Invio per quello precedente.

In **File di compilazione** puoi visualizzare, copiare o scaricare i file di questa compilazione, come `output.aux` e `output.bbl`.

I link nel registro ai file di compilazione disponibili aprono la riga corrispondente in un’anteprima di sola lettura.

Scarica un singolo file o scegli **ZIP** per scaricare tutti i file disponibili di questa compilazione. L’anteprima carica i primi 2 MiB. Puoi caricare un’altra parte o tutto il file. **Copia tutto** carica il file intero prima di copiarlo. Nell’anteprima, `Mod+F` cerca nel testo caricato.

Per inviare un articolo a una rivista, se BibTeX ha generato un ambiente `thebibliography` in `output.bbl`, puoi sostituire `\bibliography{…}` con tale ambiente in una copia del manoscritto. Questo metodo non funziona con il formato `.bbl` di Biber.

> Quando una compilazione non riesce, resta sullo schermo il PDF dell’ultima compilazione riuscita.

## Tra il sorgente e il PDF

- **Sorgente → PDF**: con il cursore nel sorgente, fai clic su **Individua** nella barra del PDF (o su “Vai al PDF” nel menu del tasto destro); il PDF scorre fino a quel punto e lo evidenzia.
- **PDF → sorgente**: fai doppio clic sul PDF; l’editor apre il file a quella riga.
- **Link nel PDF**: citazioni, rimandi a figure, tabelle, equazioni e sezioni, e l’indice portano al punto giusto del PDF (con `hyperref`); gli indirizzi web si aprono in una nuova scheda.

## Layout

Con `Mod+P` apri i file recenti o cerca per percorso. Trascina le schede per riordinarle. Al ritorno ritrovi il cursore e la posizione di scorrimento.

Digita `chapter.tex:42` per aprire il file alla riga 42 o `:42` per passare a quella riga nel file corrente. Digita `>` per cercare i comandi o apri la tavolozza con `Mod+K`. `Mod+Alt+J` mostra la posizione del cursore nel PDF. Ogni scheda dell’editor controlla la propria finestra PDF.

Conferma la pagina con Invio. Regola lo zoom con − e + oppure scegli una scala dalla percentuale (**Adatta alla larghezza** / **Adatta alla pagina**). Trascina le barre in basso e a destra. La lente cerca nel PDF (`Invio` avanti, `Maiusc+Invio` indietro). Log e file di compilazione si aprono sotto il PDF.

Scegli **Due pagine affiancate** nel menu dello zoom. Ogni finestra mantiene la propria visualizzazione dopo la ricompilazione.

Il menu della vista a destra nella barra del PDF mostra **Solo editor**, **Editor e PDF** affiancati o **Solo PDF**; questo browser ricorda la scelta. Anche trascinando il divisore fino in fondo da un lato si nasconde quel riquadro.

Scegli **Vista** → **Solo agente**. Usa **Revisione** per esaminare le modifiche in sospeso e **Torna all’editor** per ripristinare la vista precedente.

- Con il solo editor, **Ricompila** e lo stesso selettore si trovano alla fine della barra degli strumenti dell’editor.
- **Vai al PDF** dall’editor mostra il PDF quando è nascosto.
- In una finestra stretta (un tablet o un telefono) c’è spazio per un riquadro alla volta, e i pannelli laterali (file, ricerca…) coprono l’editor mentre sono aperti.

## Il PDF in una finestra a parte

**Apri il PDF in una nuova finestra** (nel menu della vista) apre il PDF in una finestra separata che puoi spostare su un altro schermo:

- La finestra dell’editor rinuncia al riquadro del PDF e l’editor la occupa tutta; **Ricompila** si sposta alla fine della barra degli strumenti dell’editor.
- La finestra del PDF ha Ricompila, vai al PDF e download. Un doppio clic sul suo PDF salta al sorgente nella finestra dell’editor.
- **Mostra il PDF qui** nella barra degli strumenti dell’editor, o la chiusura della finestra, riporta il riquadro del PDF.

## Download

- La barra del PDF scarica il PDF attuale.
- Il pulsante di download in cima all’albero dei file scarica i file sorgente del progetto come .zip.
- Nell’elenco dei progetti, il menu di un progetto (⋯) ha **Scarica PDF**, che prima lo compila, e **Scarica .zip** per tutti i suoi file sorgente.

## Esportare in Word

Alcune riviste accettano solo file Word. **Esporta in Word…** nel menu di un progetto (⋯) nell’elenco dei progetti, oppure in **Azioni** nelle impostazioni del progetto, trasforma il progetto in un .docx.

- La pagina del titolo viene dal documento: titolo, autori, affiliazioni, autore corrispondente, abstract e parole chiave, per le classi che la conversione di modello sa leggere (Springer Nature `sn-jnl`, Elsevier, Elsevier CAS, OUP, BMC, IEEE, ACM, LNCS, REVTeX, `article`).
- Le formule diventano equazioni di Word. Word numera figure e tabelle, le figure PDF ed EPS diventano immagini e le equazioni numerate mantengono il loro numero, quindi `\eqref` continua a puntare a esse.
- Le tabelle diventano tabelle di Word modificabili, celle unite comprese. L'elenco dei riferimenti resta dove si trovava la bibliografia, sotto il suo titolo (References o quello del documento), e le citazioni rimandano alle loro voci.
- **Stile delle citazioni**: **Come nel documento** segue lo stile bibliografico del documento. Puoi anche scegliere APA, Vancouver, AMA, IEEE, Nature o Chicago, oppure un file `.csl` caricato nel progetto.
- **Modello Word**: carica nel progetto il modello Word (`.docx`) di una rivista e sceglilo qui; il documento ne prende gli stili. Il campo compare quando il progetto contiene un file `.docx`.
- Controlla il risultato prima di inviarlo: le tue macro e le tabelle complesse potrebbero richiedere ritocchi in Word. I disegni TikZ non vengono convertiti: compilali come immagini e includi quelle.
