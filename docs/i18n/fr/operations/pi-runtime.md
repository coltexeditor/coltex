# Gérer le moteur de l’agent IA

L’administrateur système de ColTex gère le moteur d’IA dans **Services d’IA → Moteur Pi**. L’image du serveur contient uniquement Pi 1.2.0, utilisable hors ligne sans clé de vérification. Les autres versions nécessitent une clé publique de confiance et un canal de diffusion signé. Les mises à jour automatiques sont désactivées par défaut. La page web ne permet pas de modifier la clé, le registre ou l’URL du paquet.

## Changer de version

À l’ouverture, **Moteur Pi** lit uniquement l’état local du serveur. **Rechercher des mises à jour** actualise la liste signée sans rien installer. Au redémarrage, le serveur vérifie de nouveau la liste enregistrée. Les administrateurs peuvent choisir pour toute l’instance n’importe quelle version de la liste. ColTex télécharge les paquets manquants après confirmation du changement.

Dans **Gérer les versions**, recherchez le numéro de version et examinez les changements de modèles. Confirmez le changement pour suivre le téléchargement dans la même fenêtre. Si vous la fermez, sélectionnez **Voir la progression** pour la rouvrir.

Pi 1.11.0 et 1.12.0 sont téléchargeables à la demande dès leur publication dans l’index signé. La sélection charge uniquement le catalogue public des modèles. Consultez les changements par fournisseur avant de confirmer. La comparaison exclut les points de terminaison personnalisés, sans contacter les fournisseurs ni vérifier les droits du compte. Si un modèle configuré pour Auto manque, le changement est bloqué.

La version choisie est conservée lors des redémarrages et des mises à niveau de ColTex. Une fois le changement réussi, le serveur supprime l’ancien paquet. Vous pouvez toujours revenir à Pi 1.2.0 hors ligne. Pour revenir à une autre version, il faut la télécharger à nouveau.

Si une future mise à niveau de ColTex remplace la version intégrée que vous aviez choisie explicitement, elle peut nécessiter le téléchargement de cette même version signée. Si elle est indisponible, ColTex utilise la version par défaut de la nouvelle image et suspend les mises à jour automatiques de Pi.

Le changement de version de Pi conserve les conversations enregistrées avec Agent. Si un modèle n’est plus disponible, choisissez-en un autre pour poursuivre la conversation.

## Disponibilité des mises à jour

La version affichée sur npm peut être plus récente que celle proposée à votre serveur. ColTex recherche de nouvelles versions chaque semaine. Les deux paquets Pi doivent avoir au moins 24 heures et réussir les tests de compatibilité avant publication. Votre instance vérifie indépendamment le canal signé. Pour les mises à jour externes, le serveur doit accéder à GHCR et à ses serveurs de téléchargement. Les images officielles du serveur contiennent la clé de vérification. Aucun gestionnaire de paquets ni socket Docker n’est nécessaire. Le processus de publication est décrit dans [Distribution de l’environnement d’exécution de Pi](../../../develop/pi-distribution.md).

## Mises à jour automatiques et reprise

L’activation des mises à jour automatiques programme une première vérification cinq secondes plus tard. Au redémarrage, si elles étaient déjà activées, l’instance attend une minute. Chaque vérification suivante a lieu 12 heures après la fin de la précédente. Seules les versions compatibles strictement plus récentes sont installées. Toute installation externe, manuelle ou automatique, vérifie la signature, la taille et l’empreinte de l’archive, puis lance un processus de travail isolé et vérifie son fonctionnement hors ligne avec une réponse simulée avant la bascule. Le processus existant termine les requêtes en cours. En cas d’échec, le moteur existant reste en place. Choisir une version plus ancienne ou la version intégrée désactive les mises à jour automatiques.

L’état du déploiement, la liste signée et l’archive de la version externe active résident dans `DATA_DIR/cache/pi`, hors des sauvegardes de projets. Le serveur se met à l’écoute avant de restaurer l’environnement d’exécution enregistré. Au redémarrage, il supprime les fichiers temporaires et revérifie l’archive. Si la restauration échoue ou que le processus de travail actif s’arrête inopinément, ColTex utilise la version fournie et suspend les mises à jour automatiques. Pour forcer le retour à la version par défaut, arrêtez le serveur, déplacez `DATA_DIR/cache/pi/state.json` ailleurs et redémarrez. Ne supprimez pas les données des projets.

<!-- source-sha256: 174079f9500ac4d11da55763e0248a4da530a2afea2020aafa575512a2bc02e0 -->
