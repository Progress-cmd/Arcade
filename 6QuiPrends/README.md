# Six de trop en ligne

Jeu de cartes de 2 à 10 joueurs, en PHP simple, sans base de données.
104 cartes numérotées de 1 à 104, chacune valant de 1 à 7 points de pénalité (1 point en général, 2 pour celles qui finissent par 5, 3 pour les dizaines, 5 pour les doubles 11, 22…, 7 pour le 55). Chacun reçoit 10 cartes et quatre cartes ouvrent quatre rangées. À chaque tour, tous les joueurs choisissent une carte en même temps ; les cartes sont révélées puis chacun pose la sienne, de la plus petite à la plus grande, au bout de la rangée qui finit par la carte la plus proche en dessous d'elle. Poser la 6e carte d'une rangée oblige à ramasser les 5 premières ; une carte plus petite que toutes les fins de rangée oblige son joueur à choisir une rangée à ramasser. Après 10 tours, chacun ajoute les points ramassés à son total ; la partie s'arrête dès qu'un joueur atteint 66 points, et le plus petit total gagne. Les réglages sont dans les constantes en tête de `lib/game.php` (`HAND`, `ROW_MAX`, `TARGET_SCORE`…).

## Installation

- PHP 8.1 ou plus récent, sans extension particulière (`mbstring` conseillée).
- Copier le dossier sur l'hébergement. Le dossier `data/games/` doit être accessible en écriture par PHP.
- Test en local : `php -S localhost:8000` dans ce dossier puis ouvrir http://localhost:8000 (ou depuis le dossier parent, puis http://localhost:8000/6QuiPrends/). Ne pas passer `index.php` en argument : il servirait de routeur pour toutes les requêtes.

## Comment ça marche

- `index.php` : accueil et table de jeu.
- `api.php` : API JSON (créer, rejoindre, lancer, choisir une carte, la reprendre, la poser sur une rangée, rejouer…).
- `lib/game.php` : moteur et règles, côté serveur, qui valide chaque coup. Les mains et les cartes choisies des autres joueurs ne sont envoyées à personne avant la révélation.
- `assets/` : interface (CSS et JS, sans dépendance). On touche une carte de sa main, puis « Jouer » ou on la touche une seconde fois. Tant que tout le monde n'a pas choisi, on peut la reprendre. Une fois les cartes révélées, chaque joueur pose la sienne à son tour, dans l'ordre croissant, en touchant la rangée choisie (puis « Poser » ou une seconde touche). Le jeu ne montre pas où va une carte : le serveur refuse simplement une rangée qui ne respecte pas la règle.
- La mise en page s'adapte à l'écran : rangées et main empilées sur téléphone en portrait, rangées à gauche et main à droite en paysage, cartes posées à côté des rangées sur tablette et ordinateur.
- Les parties sont stockées dans `data/games/<CODE>.json`, avec verrouillage de fichier. Elles sont supprimées automatiquement (au plus toutes les 10 minutes) : 1 heure après la fin de la partie, 1 jour si personne ne l'a rejointe, 3 jours sans coup joué si elle est en cours. Une partie dont un joueur a encore la page ouverte n'est jamais supprimée. Les durées se règlent dans `GAME_TTL` (`lib/game.php`).
- Le créateur de la partie (l'hôte) la lance quand au moins 2 joueurs sont assis. Les visiteurs suivants regardent en spectateurs.
- Les joueurs se synchronisent en interrogeant le serveur environ toutes les secondes. Chaque joueur est identifié par un jeton stocké dans son navigateur.
- Un joueur absent depuis plus d'une minute peut être retiré de la partie par les autres (en touchant son nom), pour ne pas bloquer la table (y compris quand c'est son tour de poser sa carte) : les autres continuent sans sa carte.

Les dossiers `data/` et `lib/` contiennent un `.htaccess` qui en interdit l'accès direct sous Apache. Sous Nginx, ajoutez une règle `deny all` équivalente.
