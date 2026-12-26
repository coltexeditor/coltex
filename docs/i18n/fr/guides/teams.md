# Créer une équipe de recherche

[Documentation](../README.md) · [Rédiger et relire un article](./writing.md)

Un laboratoire peut inviter ses chercheurs une seule fois, partager un article avec le groupe du laboratoire et donner à un relecteur accès à ce seul article. Commencez par ouvrir **Paramètres** dans le menu de votre avatar.

## Inviter des personnes sur le serveur

Le premier compte est celui de l’administrateur système. Dans **Gérer les utilisateurs → Invitations**, créez un lien à usage unique, définissez une date d’expiration et, si nécessaire, limitez-le à une adresse e-mail. Copiez le lien correspondant à une adresse accessible au destinataire. Révoquez les liens inutilisés sur la même page.

L’administrateur système gère toute l’instance et peut nommer des administrateurs pour gérer leurs propres équipes. Les administrateurs d’équipe peuvent inviter des membres et gérer leurs propres invités. Les personnes disposant déjà d’un compte peuvent passer directement à l’invitation au groupe.

## Partager un projet avec un groupe

1. Toute personne disposant d’un compte peut ouvrir **Paramètres → Groupes**, créer un groupe et inviter des titulaires de compte par nom ou adresse e-mail.
2. Les invités acceptent l’invitation dans **Groupes → Invitations**. Une invitation en attente ne donne aucun accès au groupe.
3. Dans le projet, le propriétaire ouvre **Partager**, sélectionne un groupe dont il fait partie, choisit un rôle et clique sur **+**. Il peut aussi inviter directement un seul compte.

| Rôle dans le projet | Actions possibles |
| --- | --- |
| Lecteur | Lire, commenter, compiler et télécharger |
| Relecteur | Proposer aussi des modifications du texte sous forme de suggestions suivies |
| Éditeur | Modifier directement les fichiers, les gérer et accepter ou refuser les suggestions |
| Propriétaire | Gérer les membres, transférer la propriété et supprimer le projet |

Les nouveaux membres héritent du rôle du groupe en le rejoignant. Le quitter supprime les accès accordés par son intermédiaire. Une autorisation individuelle peut attribuer un rôle différent et reste indépendante de l’appartenance au groupe. Pour retirer l’accès d’une personne, vérifiez à la fois le groupe et son entrée individuelle dans **Partager**.

Les administrateurs peuvent publier un projet dont ils sont propriétaires sous forme de modèle et le partager avec leurs groupes. Un laboratoire peut ainsi maintenir un seul modèle de thèse à partir duquel chaque membre crée un projet indépendant.

## Donner accès à l’IA à l’équipe

Les groupes d’IA contrôlent les modèles et les limites d’utilisation indépendamment du partage des projets.

1. L’administrateur système connecte un fournisseur dans **Paramètres → Gestion de l’IA → Services d’IA**. Les options comprennent les clés d’API, la connexion via les abonnements pris en charge et les points de terminaison auto-hébergés comme Ollama, vLLM et LM Studio.
2. Dans **Utilisation et accès IA**, créez un groupe d’IA, choisissez les modèles et affectez les membres. Suivez la consommation par personne et fixez des limites quotidiennes, hebdomadaires ou mensuelles. Seul l’administrateur système peut utiliser l’agent IA intégré sans appartenir à un groupe d’IA.
3. Pour le choix automatique du modèle, configurez les modèles arbitre, léger et puissant et définissez le niveau de raisonnement de chacun. L’arbitre dirige les demandes vers le modèle léger ou puissant. Le [guide de Pi](../operations/pi-runtime.md) explique comment choisir l’environnement d’exécution.

Les permissions du projet restent en vigueur. Un lecteur ou un relecteur ayant accès à l’IA peut poser des questions, mais l’agent IA intégré ne peut pas modifier le projet pour lui.

## Administrer l’instance

- La page **Compte** propose la vérification en deux étapes et l’historique de vos connexions. Dans **Connexions**, l’administrateur système peut consulter les connexions de toute l’instance et mettre fin à des sessions.
- La page **Vue d’ensemble** affiche la consommation cumulée de processeur et de mémoire du serveur ColTex, du compilateur, de PostgreSQL et de Valkey.
- La page **Réseau** permet de gérer Tailscale et Cloudflare Tunnel. Dans **Stockage et sauvegardes**, programmez des sauvegardes WebDAV avec chiffrement facultatif. Pour le stockage local ou compatible S3 et la restauration, consultez les rubriques [Stockage des projets](../operations/storage.md) et [Sauvegardes](../operations/backups.md).

<!-- source-sha256: b9a2db8c45a7cdd251c12fca48eacae923fae9dddec07b5d158699c1a902fcfa -->
