<h1 align="center">ColTex</h1>
<p align="center">
  <strong>Un editor LaTeX collaborativo self-hosted con un agente IA integrato</strong><br>
  Scrivi con i tuoi coautori in tempo reale, discuti le modifiche nel testo e controlla l’impaginazione nel PDF a fianco.
</p>

<p align="center">
  <a href="../README.md"><kbd>English</kbd></a>
  <a href="./zh-CN.md"><kbd>简体中文</kbd></a>
  <a href="./zh-TW.md"><kbd>繁體中文</kbd></a>
  <a href="./ja.md"><kbd>日本語</kbd></a>
  <a href="./ko.md"><kbd>한국어</kbd></a>
  <a href="./es.md"><kbd>Español</kbd></a>
  <a href="./fr.md"><kbd>Français</kbd></a><br>
  <a href="./de.md"><kbd>Deutsch</kbd></a>
  <a href="./pt-BR.md"><kbd>Português (Brasil)</kbd></a>
  <a href="./it.md"><kbd><b>Italiano</b></kbd></a>
  <a href="./ru.md"><kbd>Русский</kbd></a>
  <a href="./tr.md"><kbd>Türkçe</kbd></a>
  <a href="./vi.md"><kbd>Tiếng Việt</kbd></a>
  <a href="./id.md"><kbd>Bahasa Indonesia</kbd></a>
</p>
<p align="center">
  <a href="https://coltexeditor.github.io/it/">Sito e demo</a> · <a href="#quick-start">Avvio rapido</a> · <a href="#configure">Collaborazione</a> · <a href="https://coltexeditor.github.io/it/docs/">Guide</a> · <a href="../CHANGELOG.md">Novità</a> · <a href="https://github.com/coltexeditor/coltex/issues">Issue</a>
</p>
<p align="center">
  <a href="https://github.com/coltexeditor/coltex/releases/latest"><img src="https://img.shields.io/github/v/release/coltexeditor/coltex?style=flat-square&amp;color=2563eb" alt="Ultima versione"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2563eb?style=flat-square" alt="AGPL-3.0"></a>
  <a href="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml"><img src="https://github.com/coltexeditor/coltex/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<a id="install"></a>
<a id="quick-start"></a>
## Avvio rapido

Hai già un invito? Apri il link nel browser. Solo chi ospita ColTex deve installarlo.

Per l’edizione standard riserva 20 GB di spazio libero su Linux o macOS con Docker, 2 core CPU e 4 GB di memoria.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash
```

Scegli la lingua e l’edizione di TeX Live. Al termine dell’installazione, apri l’indirizzo mostrato nel terminale per creare l’account amministratore. Per l’accesso remoto usa HTTPS, Tailscale o Cloudflare Tunnel.

Sul computer host apri `http://localhost:3690`. La porta può essere raggiungibile anche dalla LAN. Per limitare l’accesso al computer imposta `COLTEX_BIND=127.0.0.1` in `.env` ed esegui `coltex start`. Disattiva anche tunnel e proxy inversi.

<a id="why"></a>
<a id="features"></a>
## Scrittura e bibliografia

Importa un file ZIP da Overleaf o scegli fra 60 modelli, tra cui IEEE, ACM, Springer LNCS, Elsevier e REVTeX. Se cambi rivista, puoi convertire il manoscritto nel nuovo formato. Esporta l’articolo in PDF, come ZIP con i sorgenti o in Word.

- **Editor** — Editor del codice (CodeMirror) ed editor visuale con l’editor di tabelle e la finestra delle figure di Overleaf, barra degli strumenti, tavolozza dei simboli, struttura e percorso di navigazione.
- **Strumenti di scrittura** — Completamenti LaTeX, controllo del codice, anteprima delle equazioni, controllo ortografico in molte lingue, conteggio parole, ricerca e sostituzione in tutto il progetto, e tasti Vim o Emacs.
- **Navigazione** — Trascina le schede per riordinarle. Premi `Ctrl+P` (`⌘P` sul Mac) e digita `main.tex:42` per andare alla riga 42 o `>` per cercare un comando.
- **Bibliografia** — Cita dai file `.bib`, incolla un DOI o un ID arXiv o cerca su Crossref e arXiv. Sincronizza una raccolta Zotero per tenere aggiornata la bibliografia.

## Compilazione e anteprima PDF

- **Impostazioni del progetto** — Quando apri un capitolo, ColTex individua il documento principale che lo include. Puoi anche fissarlo nelle impostazioni del progetto.
- **Compilatore** — Compila con latexmk su un TeX Live completo. Il motore (pdfLaTeX, XeLaTeX o LuaLaTeX) viene scelto in base al documento, cinese compreso (ctex, xeCJK).
- **Sorgente e PDF** — Anteprima PDF con SyncTeX in entrambe le direzioni, anche in una finestra separata. Gli errori di compilazione sono sottolineati nel sorgente, con suggerimenti in linguaggio semplice.
- **PDF** — Cerca nel PDF, regola lo zoom o leggi due pagine affiancate. Fai clic sullo stato della compilazione per vedere errori, avvisi e registro completo o scaricare file come `output.bbl`.

<a id="configure"></a>
## Collaborazione

Segui i cursori dei collaboratori, commenta un passaggio o discutine nella chat del progetto. Accetta o rifiuta le proposte e confronta le versioni nella cronologia.

- **Inviti** — Un amministratore crea un link monouso per ogni persona. Gli amministratori di un team gestiscono le persone che invitano.
- **Gruppi** — Il laboratorio può condividere un modello di tesi con il gruppo. Ogni studente crea un progetto indipendente a partire dal modello. Quando si condivide un articolo con il gruppo, i nuovi membri ereditano il ruolo del gruppo in quel progetto.
- **Condividi** — Dai ai coautori i permessi di modifica e invita un collega come revisore. Può commentare e proporre modifiche. Chi ha i permessi di modifica decide quali accettare.
- **Cronologia** — Salva una versione con una nota prima dell’invio. Dalla cronologia puoi annullare le modifiche di una versione mantenendo quelle successive che non sono in conflitto.
- **Git** — Clona il progetto con un token personale e lavora in locale. Se qualcuno ha modificato il progetto nel browser, fai prima un pull e poi invia le modifiche a `main`.
- **Salvataggio e recupero** — Controlla che il server abbia salvato le modifiche. Se la connessione cade, il browser può conservare una copia locale.
- **Archiviazione e backup** — backup giornalieri o settimanali in una cartella WebDAV (Nextcloud, un NAS…).
- **Manutenzione** — Con la CLI di ColTex puoi controllare i servizi, riprendere aggiornamenti interrotti e diagnosticare problemi di avvio.

## Agente IA

Seleziona un passaggio nel sorgente o nel PDF e chiedi all’agente IA di rivederlo. In modalità manuale, l’agente compila una bozza privata per prova prima della tua revisione. Può anche diagnosticare gli errori dal registro di compilazione.

- **Conversazioni** — Cita più brani insieme o seleziona parte di una risposta per approfondirla. Cerca nelle chat, passa a una domanda, apri la chat a schermo intero, controlla il contesto usato e riassumi la conversazione con `/compact`.
- **Permessi** — In modalità manuale puoi vedere le ultime modifiche o tutte quelle in sospeso e applicare solo quelle selezionate. La modalità automatica applica la bozza a fine risposta. L’accesso completo permette anche di eliminare, spostare e rinominare subito i file.
- **Verifica della compilazione** — L’applicazione salva prima una versione e ricompila. Se la compilazione peggiora, la modifica viene annullata automaticamente.
- **Skill** — Salva le regole di scrittura del gruppo come skill e richiamala con `/lab-style` in qualsiasi progetto.
- **Servizi IA** — L’amministratore può collegare i modelli tramite chiave API, abbonamento supportato o server proprio come Ollama o vLLM.
- **Scelta del modello** — Nella selezione automatica, Judge indirizza le richieste a Light o Strong. L’amministratore imposta il livello di ragionamento per ruolo e sceglie tra le versioni verificate del [runtime Pi](../docs/i18n/it/operations/pi-runtime.md).
- **Gruppi IA** — Gestisci l’accesso ai modelli per gruppo e i consumi individuali con limiti giornalieri, settimanali o mensili.
- **MCP** — Collega Codex, Claude Code o Cursor con un token ad accesso limitato. In modalità manuale le modifiche ai file esistenti appaiono come proposte di revisione.

La ricerca web è disattivata per impostazione predefinita. Attivarla nella chat richiede la revisione manuale. Se la chat ha usato contenuti web, la revisione resta obbligatoria anche dopo la disattivazione.

Il server conserva progetti e cronologia. TeX gira in un contenitore senza accesso alla rete. I fornitori esterni di IA possono ricevere istruzioni e contenuti pertinenti del progetto. I servizi di ricerca ricevono le query.

<a id="guides"></a>
## Guide

[Consulta la documentazione online sul nostro sito](https://coltexeditor.github.io/it/docs/). Per la tua versione apri **Documentazione** nel menu del profilo.

[Scrittura e revisione](../docs/i18n/it/guides/writing.md) · [Configurazione del team](../docs/i18n/it/guides/teams.md) · [Esecuzione e manutenzione](../docs/i18n/it/guides/maintenance.md) · [Documentazione](../docs/i18n/it/README.md) · [Compilazione dai sorgenti (EN)](../docs/develop/building.md)

<a id="acknowledgements"></a>
## Ringraziamenti

- [Overleaf](https://github.com/overleaf/overleaf) (AGPL-3.0) — ColTex ne riprende il parser dei log e i suggerimenti, il supporto al linguaggio LaTeX, l’editor visuale, l’editor di tabelle, il controllo ortografico e il conteggio parole. Ogni file ripreso è elencato in [NOTICE](../NOTICE).
- [Pi](https://github.com/earendil-works/pi) (`pi-ai`, `pi-agent-core`) — i fornitori di modelli e il ciclo dell’agente dietro l’agente IA.
- [PilotDeck](https://github.com/OpenBMB/PilotDeck) (AGPL-3.0) — il monitoraggio dello stato dei fornitori e la scelta automatica del modello sono adattati da qui.
- [Yjs](https://github.com/yjs/yjs) e [Hocuspocus](https://github.com/ueberdosis/hocuspocus), [CodeMirror](https://codemirror.net), [PDF.js](https://mozilla.github.io/pdf.js/), [better-auth](https://www.better-auth.com), [shadcn/ui](https://ui.shadcn.com), [TeX Live](https://tug.org/texlive/).
- [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT) — i loghi dei fornitori. I marchi appartengono ai rispettivi proprietari e servono solo a identificare il servizio.

<a id="license"></a>
## Licenza

[AGPL-3.0](../LICENSE). Se offri ad altre persone, tramite una rete, una versione modificata di ColTex, devi mettere a loro disposizione il codice sorgente. Il codice di terze parti mantiene la propria licenza; vedi [NOTICE](../NOTICE).
