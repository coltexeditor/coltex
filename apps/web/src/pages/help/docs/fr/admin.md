# Administration

L’administrateur système voit les pages d’administration sous **Paramètres** dans le menu de l’avatar ; les administrateurs y voient **Gérer les utilisateurs** et **Invitations**, pour leur propre équipe.

## Utilisateurs et invitations

- Il n’y a pas d’inscription publique : les comptes ne viennent que de liens d’invitation, et les projets ne sont partagés qu’avec des personnes qui ont un compte.
- Chaque compte a l’un de trois rôles :
  - **Membre**.
  - **Administrateur** : dirige une **équipe**, par exemple un directeur de recherche et ses étudiants. Les membres qu’un administrateur invite rejoignent son équipe, et il ne gère qu’eux.
  - **Administrateur système** : il y en a exactement un, le compte créé lors de la configuration initiale. Il gère toute l’instance (services d’IA, sauvegardes, réseau) et voit tout le monde. Personne ne peut devenir un second administrateur système, si bien qu’un compte administrateur ne peut pas prendre le contrôle de l’instance.
- **Invitations** : des liens à usage unique, pour un e-mail ou (si l’e-mail est laissé vide) pour toute personne disposant du lien, avec une date d’expiration. Les liens d’une invitation en attente restent dans la liste (**Lien**), un pour chaque adresse à laquelle ColTex est joignable (réseau local, Tailscale, Cloudflare). L’administrateur système invite des membres ou des administrateurs et choisit le **Groupe IA** du nouveau compte. Les administrateurs n’invitent que des membres, dans leur propre équipe ; ces membres reçoivent le groupe IA de l’administrateur. Les administrateurs ne voient et ne révoquent que leurs propres invitations.
- **Gérer les utilisateurs** : l’administrateur système voit tous les comptes, rend des personnes membres ou administrateurs, déplace des membres d’une équipe à l’autre (**Équipe** dans le menu de la ligne), réinitialise les mots de passe, ouvre **Connexions et appareils**, et suspend ou supprime des comptes. La liste signale les comptes **Verrouillé** et ceux dont la validation en deux étapes est activée (**Deux étapes**). Un administrateur se voit lui-même et son équipe, et ne réinitialise les mots de passe, ne suspend ou ne supprime que les membres de son équipe. Supprimer un compte supprime les projets dont il est propriétaire.
- Pour transmettre le rôle d’administrateur système à quelqu’un d’autre (ou le récupérer quand ce compte est perdu), lancez `coltex cli system-admin <email>` sur le serveur ; l’ancien administrateur système devient administrateur.
- Mot de passe oublié, y compris celui de l’administrateur système ? Lancez `coltex cli reset-password <email>` sur le serveur : la commande demande deux fois le nouveau mot de passe et déconnecte ce compte partout. Le titulaire du compte reçoit une notification, et le journal du serveur (`coltex logs`) en garde la trace.
- Vous avez perdu le téléphone de la validation en deux étapes et les codes de récupération ? `coltex reset-2fa <email>` la désactive pour ce compte (avec une notification à son titulaire et une ligne dans le journal du serveur).

## Connexions

Seul l’administrateur système voit **Connexions** : toutes les connexions à l’instance (y compris les tentatives avec des e-mails sans compte), avec le résultat, le navigateur et le système, et l’adresse avec sa provenance. Cliquez sur une personne (ou utilisez **Connexions et appareils** dans Gérer les utilisateurs) pour voir ses connexions et les appareils sur lesquels elle est connectée ; **Se déconnecter** met fin à la session d’un appareil, **Déconnecter partout** à toutes. Les autres ne voient que les leurs, dans **Paramètres → Compte**.

ColTex protège la connexion par lui-même, sans service extérieur. Une adresse est considérée comme habituelle pour un compte quand ce compte s’y est connecté au cours des 90 derniers jours.

- Depuis des adresses inhabituelles, les échecs comptent pour le compte, quelle que soit l’adresse : à partir de la troisième tentative, le navigateur résout d’abord un petit calcul (preuve de travail, environ une seconde, automatique) ; après 5 échecs, 15 minutes d’attente ; après 10, le compte est **verrouillé** pour les adresses inhabituelles. L’administrateur système reçoit une notification et le déverrouille ici ou dans Gérer les utilisateurs (**Déverrouiller**).
- Depuis des adresses habituelles, chaque série de 5 échecs entraîne 15 minutes d’attente, et elles ne sont jamais verrouillées : le titulaire peut toujours se connecter depuis là où il travaille d’habitude pendant que son compte est verrouillé.
- Une adresse sur Internet qui échoue 20 fois en une heure, quels que soient les comptes, est bloquée pendant un jour ; les adresses bloquées sont listées en haut de **Connexions** avec **Débloquer**. Les adresses du réseau local ou du tailnet ne sont jamais bloquées : plusieurs personnes peuvent en partager une.

Vous êtes vous-même bloqué ? Lancez `coltex unlock <email>` (ou `coltex unlock <address>` pour une adresse bloquée) sur le serveur.

## Services d’IA

À l’ouverture, **Moteur Pi** lit uniquement l’état local du serveur. **Rechercher des mises à jour** actualise la liste signée sans rien installer. Au redémarrage, le serveur vérifie de nouveau la liste enregistrée. Les administrateurs peuvent choisir pour toute l’instance n’importe quelle version de la liste. ColTex télécharge les paquets manquants après confirmation du changement.

Dans **Gérer les versions**, recherchez le numéro de version et examinez les changements de modèles. Confirmez le changement pour suivre le téléchargement dans la même fenêtre. Si vous la fermez, sélectionnez **Voir la progression** pour la rouvrir.

Seule la version 1.2.0 de Pi est intégrée à l’image. Pi 1.11.0 et 1.12.0 sont téléchargeables à la demande dès leur publication dans l’index signé. Les requêtes en cours se terminent sur la version initiale. Les mises à niveau de ColTex conservent la version de Pi choisie. Seul son paquet reste en cache. Vous pouvez revenir hors ligne à la version intégrée. Les autres versions nécessitent un téléchargement. La recherche automatique a lieu toutes les 12 heures. Choisir une version plus ancienne ou la version intégrée la désactive. Les nouvelles versions apparaissent après les tests et la signature. Le changement de version de Pi conserve les conversations enregistrées avec Agent. Si un modèle n’est plus disponible, choisissez-en un autre pour poursuivre la conversation.

- **Services d’IA** : connectez des fournisseurs avec des clés API ou une connexion par abonnement (Claude Pro/Max, ChatGPT, Copilot…), ou vos propres serveurs compatibles OpenAI (Ollama, vLLM, LM Studio…). Les clés sont stockées chiffrées, les membres ne les voient jamais, et les requêtes passent par ce serveur.
  - **Liste des modèles accessible** confirme l’accès à la liste. **Clé API vérifiée** confirme l’authentification. La vérification ne génère aucun texte et ne lance aucune recherche. **Vérification indisponible** indique que cette méthode est indisponible.
  - **Points de terminaison auto-hébergés** — Choisissez un profil ou **Personnalisé**. Indiquez le nom, l’URL de base, le protocole et les identifiants des modèles. Ajoutez la clé si nécessaire. Identifiants des modèles tels que le serveur les nomme, séparés par des virgules. Changer l’URL efface la clé enregistrée.
  - **Réglages du raisonnement** — Réglez l’**Effort de raisonnement** pour chaque modèle. Par défaut, le serveur gère le raisonnement. **Personnalisé** JSON — Envoyés à chaque requête au modèle. Ne saisissez aucune clé ni donnée secrète.
- Si une connexion par abonnement se termine sur une adresse localhost qui ne se charge pas, copiez l’adresse complète depuis la barre d’adresse et collez-la dans ColTex.
- Définissez les trois modèles d’**Auto** et tout le monde démarre avec le choix automatique : le modèle **arbitre** (un modèle bon marché et rapide) lit chaque message et le confie au modèle **léger** (questions rapides, petites corrections) ou au modèle **puissant** (plusieurs erreurs, modifications sur plusieurs fichiers, rédaction soignée). Tant que les trois ne sont pas définis, chacun démarre sur le premier modèle auquel il a accès. Pour chaque rôle du mode Auto, choisissez le modèle puis un niveau de raisonnement compatible.
- **Recherche web** : les modèles d’Anthropic, d’OpenAI et de ChatGPT cherchent avec leur propre recherche intégrée, sans rien à configurer. Pour les autres modèles, **connectez** un service de recherche (DeepSeek, Tavily, Exa ou Brave Search) et collez sa clé API ; DeepSeek peut aussi utiliser la clé d’un fournisseur DeepSeek connecté. Certains comptes doivent d’abord autoriser la recherche intégrée chez le fournisseur : si les requêtes échouent, désactivez-la dans le menu de ce fournisseur, et ses modèles utiliseront le service de recherche. La recherche web est désactivée par défaut. Activez-la pour la conversation en cours dans le menu des modèles de l’agent.
- **Plusieurs services de recherche** : connectez-en autant que vous voulez ; celui qui sert est marqué **Utilisé**, et **Utiliser pour la recherche** dans le menu d'un autre bascule sur celui-ci. Retirer celui qui sert bascule sur le suivant connecté.
- **Utilisation et accès IA** : requêtes et jetons pour le groupe et par personne. Qui peut utiliser quels modèles se règle avec les **Groupes IA** : chaque groupe autorise des fournisseurs (y compris les modèles ajoutés plus tard) ou des modèles précis, p. ex. « Doctorants » avec le modèle puissant et « Étudiants de licence » avec le léger. Chacun appartient à au plus un groupe, choisi dans l’invitation ou plus tard en ouvrant la personne dans la liste. Les droits individuels priment et fonctionnent sans groupe. Sans ces deux types de droits, seul l’administrateur système a accès aux modèles.

  Un groupe peut aussi limiter ce que chacun de ses membres utilise par jour, par semaine ou par mois : jetons, coût (au prix catalogue), ou les deux. Un message est refusé dès qu’un membre a atteint la limite, jusqu’au début de la période suivante (jours calendaires, semaines commençant le lundi, mois, dans le fuseau horaire du serveur) ; le message qui franchit la limite se termine malgré tout. L’administrateur système n’a pas de limite.

  Pour ajuster une seule personne, ouvrez-la dans la liste : sous **Personnaliser**, **Accès aux modèles propre** et **Limite d’utilisation propre** remplacent ceux de son groupe tant qu’ils sont activés (l’accès propre fonctionne aussi sans groupe). La liste la marque **Personnalisé**.

## Stockage et sauvegardes

- Les fichiers des projets sont conservés sur le disque local ou dans un stockage compatible S3, défini au démarrage du serveur (`STORAGE` et `S3_*`). L’historique, les résultats de compilation et les copies de travail du compilateur restent dans le répertoire de données.
- Les **sauvegardes WebDAV** vont dans un dossier sur Nextcloud, ownCloud, un NAS ou n’importe quel serveur WebDAV. Chaque sauvegarde est un seul fichier contenant la base de données, les fichiers de chaque projet et leur historique. Planifiez-les chaque jour ou chaque semaine et choisissez combien en conserver. Utilisez un mot de passe d’application quand le serveur en propose un.
> **Chiffrement** — Conservez séparément le mot de passe de la sauvegarde AES-256. Sans lui, elle reste inaccessible. Seules les sauvegardes chiffrées incluent le secret généré automatiquement. Sauvegardez et restaurez `COLTEX_SECRET` séparément, même avec chiffrement. Si le secret change, reconnectez les services IA et exécutez `coltex reset-2fa <email>` pour chaque compte bloqué par la validation en deux étapes.
- La restauration se fait sur le serveur avec la commande `restore`, serveur arrêté ; voir le guide d’exploitation.

## Surveillance

**Vue d’ensemble** — Sous Docker, le processeur et la mémoire cumulent le serveur ColTex, le compilateur, PostgreSQL et Valkey. L’horloge suit le navigateur à la seconde près. Les mesures sont prises toutes les 10 secondes et conservées 30 jours.

## Réseau

**Réseau** liste les adresses auxquelles ColTex est joignable (les invitations et les adresses Git les utilisent), active le Tailscale et le Cloudflare Tunnel intégrés, et montre comment les requêtes arrivent au serveur. Voir [Déploiement et réseau](#/help/deployment).
