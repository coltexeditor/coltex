# Synchroniser un projet avec Git

[Documentation](../README.md) · [Administration du serveur](./operations.md)

Copiez l’URL de clonage depuis les paramètres du projet (`<your ColTex address>/api/git/<project id>.git`). Utilisez le nom d’utilisateur de votre choix et, comme mot de passe, un jeton personnel créé dans **Paramètres → Services de synchronisation**. Sélectionnez l’accès Git et limitez-le aux projets nécessaires. Un jeton réservé à MCP ne permet pas l’authentification Git. Utilisez le gestionnaire d’identifiants du système d’exploitation et évitez d’insérer des jetons dans les URL.

- Les opérations clone et pull nécessitent un accès au projet. Un jeton en lecture seule suffit.
- Un push exige un jeton autorisant l’écriture et le rôle de propriétaire ou d’éditeur. Le périmètre du jeton et vos droits actuels dans le projet doivent tous deux autoriser l’opération.
- Seuls les push en avance rapide (fast-forward) vers `main` sont acceptés. Récupérez et intégrez les modifications faites dans le navigateur avant de relancer le push.
- En cas d’échec de l’authentification, vérifiez l’usage prévu, la date d’expiration et le périmètre du jeton. Révoquez les jetons perdus dans **Services de synchronisation**. Remplacez les jetons expirés ou révoqués et retirez les anciens identifiants de votre gestionnaire.

Si vous utilisez un proxy inverse, vérifiez qu’il autorise les corps de requête volumineux pour `/api/git/` (envoi d’images et de PDF).

<!-- source-sha256: dce5b7e9262b3529db461c49a92b8a5a2fb160dc01e5cf4ab70ebaa4bdf46f55 -->
