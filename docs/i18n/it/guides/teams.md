# Creare un gruppo di ricerca

[Documentazione](../README.md) · [Scrivere e revisionare un articolo](./writing.md)

Un laboratorio può invitare i ricercatori una sola volta, condividere un articolo con il gruppo del laboratorio e consentire a un revisore di accedere solo a quell’articolo. Per iniziare, apri **Impostazioni** dal menu dell’avatar.

## Invitare persone sul server

Il primo account è quello dell’amministratore di sistema. In **Gestisci utenti → Inviti**, crea un link monouso, imposta una scadenza e, se vuoi, limitalo a un indirizzo email. Copia il link corrispondente a un indirizzo raggiungibile dal destinatario. Revoca i link inutilizzati dalla stessa pagina.

L’amministratore di sistema gestisce tutta l’istanza e può nominare amministratori per gestire i rispettivi team. Gli amministratori di team possono invitare membri e gestire i propri invitati. Chi ha già un account può passare direttamente all’invito al gruppo.

## Condividere un progetto con un gruppo

1. Chiunque abbia un account può aprire **Impostazioni → Gruppi**, creare un gruppo e invitare altri utenti già registrati tramite nome o email.
2. Gli invitati accettano in **Gruppi → Inviti**. Un invito in sospeso non dà accesso al gruppo.
3. Nel progetto, il proprietario apre **Condividi**, seleziona un gruppo di cui fa parte, sceglie un ruolo e fa clic su **+**. Può anche invitare direttamente un singolo account.

| Ruolo nel progetto | Cosa può fare il membro |
| --- | --- |
| Visualizzatore | Leggere, commentare, compilare e scaricare |
| Revisore | Proporre anche modifiche al testo sotto forma di suggerimenti tracciati |
| Editor | Modificare direttamente i file, gestirli e accettare o rifiutare i suggerimenti |
| Proprietario | Gestire i membri, trasferire la proprietà ed eliminare il progetto |

I nuovi membri ereditano il ruolo del gruppo quando vi entrano. Uscendo, perdono l’accesso concesso tramite quel gruppo. Un’autorizzazione individuale può assegnare un ruolo diverso e resta indipendente dall’appartenenza al gruppo. Per revocare l’accesso a una persona, controlla sia il gruppo sia la voce individuale in **Condividi**.

Gli amministratori possono pubblicare come modello un progetto di loro proprietà e condividerlo con i propri gruppi. Un laboratorio può così mantenere un unico modello di tesi da cui ogni membro può avviare un progetto indipendente.

## Consentire al gruppo di usare l’IA

I gruppi IA controllano i modelli e i limiti di utilizzo indipendentemente dalla condivisione dei progetti.

1. L’amministratore di sistema collega un fornitore in **Impostazioni → Gestione IA → Servizi IA**. Le opzioni includono chiavi API, accesso tramite gli abbonamenti supportati ed endpoint ospitati sulla propria infrastruttura, come Ollama, vLLM e LM Studio.
2. In **Utilizzo e accesso IA**, crea un gruppo IA, scegli i modelli e assegna i membri. Monitora l’utilizzo per persona e imposta limiti giornalieri, settimanali o mensili. Solo l’amministratore di sistema può usare l’agente IA integrato senza appartenere a un gruppo IA.
3. Per la scelta automatica configura i modelli giudice, leggero e potente e imposta il livello di ragionamento di ciascuno. Il giudice indirizza le richieste al modello leggero o a quello potente. La [guida a Pi](../operations/pi-runtime.md) spiega come scegliere l’ambiente di esecuzione.

Le autorizzazioni del progetto restano valide. Un visualizzatore o un revisore con accesso all’IA può fare domande, ma l’agente IA integrato non può modificare il progetto per suo conto.

## Gestire l’istanza

- In **Account** trovi la verifica in due passaggi e la cronologia dei tuoi accessi. L’amministratore di sistema può esaminare gli accessi di tutta l’istanza e terminare le sessioni in **Accessi**.
- La pagina **Panoramica** mostra l’utilizzo complessivo di CPU e memoria del server ColTex, del compilatore, di PostgreSQL e di Valkey.
- In **Rete** puoi gestire Tailscale e Cloudflare Tunnel. In **Archiviazione e backup** puoi pianificare backup WebDAV con cifratura facoltativa. Per l’archiviazione locale o compatibile con S3 e il ripristino, consulta [Archiviazione dei progetti](../operations/storage.md) e [Backup](../operations/backups.md).

<!-- source-sha256: b9a2db8c45a7cdd251c12fca48eacae923fae9dddec07b5d158699c1a902fcfa -->
