# La Roulette

Une roue à deux joueurs, en PHP simple, sans base de données, pour tirer au sort le prochain jeu. Les deux joueurs choisissent ensemble les jeux en lice, l'un d'eux fait tourner la roue, et la partie du jeu tiré est **créée et lancée toute seule** : chacun est emmené à la table, déjà assis.

## Installation

- PHP 8.1 ou plus récent, sans extension particulière (`mbstring` conseillée).
- La Roulette doit rester dans le même site que les autres jeux (dossiers voisins) : elle lit la liste des jeux dans `../games.php` et crée les parties dans leurs dossiers `data/games/`, qui doivent être accessibles en écriture par PHP.
- Test en local : `php -S localhost:8000` dans le dossier parent, puis ouvrir http://localhost:8000/Roulette/.

## Comment ça marche

- `index.php` : accueil et page de la roue.
- `api.php` : API JSON (ouvrir, rejoindre, cocher ou décocher un jeu, tout cocher ou tout décocher, option « pas deux fois de suite », lancer la roue, discussion).
- `lib/game.php` : moteur côté serveur, dans l'espace de noms `Roulette`. Le tirage est fait par le serveur ; les deux navigateurs animent la roue jusqu'à la même case (angle d'arrêt et nombre de tours envoyés par le serveur, horloges recalées).
- Lancement de la partie : au moment du tirage, le serveur charge le moteur du jeu tiré (`<Jeu>/lib/game.php`) et l'utilise directement pour créer la partie, asseoir le second joueur et la lancer, avec les réglages par défaut du jeu. Chaque joueur reçoit son propre jeton ; son navigateur le range sous la clé qu'utilise le jeu (`<préfixe>t.<CODE>`), puis ouvre `../<Jeu>/?g=<CODE>`.
- Les jeux que la roulette sait lancer sont listés dans `LAUNCHERS` (`lib/game.php`), avec leur préfixe de stockage et leur façon de démarrer. Pour ajouter un jeu, il suffit d'y ajouter une ligne (et le jeu doit figurer dans `games.php`).
- La sélection des jeux est commune aux deux joueurs et retenue dans le navigateur pour les prochaines roulettes. L'option « Ne pas retomber sur le dernier jeu tiré » exclut le jeu précédent (hachuré sur la roue) tant qu'il reste un autre choix.
- Les derniers tirages restent listés avec un bouton pour retourner à leur partie. L'accueil propose de reprendre la dernière roulette ouverte.
- Les roulettes sont stockées dans `data/games/<CODE>.json`, avec verrouillage de fichier, et supprimées automatiquement : 1 jour si personne ne l'a rejointe, 30 jours sans activité sinon (`GAME_TTL`).
- Synchronisation par interrogation du serveur environ toutes les secondes ; chaque joueur est identifié par un jeton stocké dans son navigateur. Les visiteurs suivants regardent en spectateurs.

Les dossiers `data/` et `lib/` contiennent un `.htaccess` qui en interdit l'accès direct sous Apache. Sous Nginx, ajoutez une règle `deny all` équivalente.
