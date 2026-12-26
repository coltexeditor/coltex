# Sincronizzare i progetti con Git

[Documentazione](../README.md) · [Gestione del server](./operations.md)

Copia l’URL di clonazione dalle impostazioni del progetto (`<your ColTex address>/api/git/<project id>.git`). Usa un nome utente qualsiasi e, come password, un token personale di **Impostazioni → Servizi di sincronizzazione**. Seleziona l’accesso Git e limitalo ai progetti necessari. Un token riservato a MCP non consente l’autenticazione Git. Usa il gestore delle credenziali del sistema operativo ed evita di inserire token negli URL.

- Per eseguire clone e pull occorre l’accesso al progetto. Basta un token di sola lettura.
- Per eseguire un push servono un token abilitato alla scrittura e il ruolo di proprietario o editor. Sia l’ambito del token sia le tue autorizzazioni attuali nel progetto devono consentire l’operazione.
- Sono accettati solo push fast-forward verso `main`. Recupera e integra le modifiche apportate nel browser prima di riprovare il push.
- Se l’autenticazione non riesce, verifica lo scopo, la scadenza e l’ambito del token. Revoca i token smarriti in **Servizi di sincronizzazione**. Sostituisci quelli scaduti o revocati ed elimina le vecchie credenziali dal gestore.

Se usi un proxy inverso, assicurati che ammetta richieste con un corpo di grandi dimensioni per `/api/git/` (push di immagini e PDF).

<!-- source-sha256: dce5b7e9262b3529db461c49a92b8a5a2fb160dc01e5cf4ab70ebaa4bdf46f55 -->
