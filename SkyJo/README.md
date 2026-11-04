# Golf en ligne

Jeu de cartes de la famille des jeux de « golf », de 2 à 6 joueurs, en PHP simple, sans base de données.
128 cartes numérotées : −3 à −1 (6 de chaque), 0 (12), 1 à 10 (9 de chaque), plus 4 Birdies (−5) et 4 Bunkers (15) ; la composition se règle dans `DECK` et `SPECIALS` (`lib/game.php`). Chacun reçoit une grille de 12 cartes face cachée (3 lignes × 4 colonnes) et en retourne 2 au début de chaque trou (manche). À son tour, on prend la carte de la défausse pour l'échanger avec une carte de sa grille, ou on pioche : on échange alors la carte piochée, ou on la défausse et on retourne une carte cachée. Trois cartes visibles identiques dans une colonne forment un brelan : elles ne comptent plus et restent en place ; quatre identiques sur une ligne forment un carré, qui ne compte plus et rapporte un bonus de −10 (les Birdies ne forment ni l'un ni l'autre). Dès qu'un joueur a retourné toutes ses cartes, les autres jouent un dernier tour, puis chacun marque la valeur de sa grille ; celui qui a fini prend 10 points de pénalité s'il n'a pas strictement le plus petit total du trou. Après 9 trous, le plus petit total gagne.

## Installation

- PHP 8.1 ou plus récent, sans extension particulière (`mbstring` conseillée).
- Copier le dossier sur l'hébergement. Le dossier `data/games/` doit être accessible en écriture par PHP.
- Test en local : `php -S localhost:8000` dans ce dossier puis ouvrir http://localhost:8000 (ou depuis le dossier parent, puis http://localhost:8000/Golf/). Ne pas passer `index.php` en argument : il servirait de routeur pour toutes les requêtes.

## Comment ça marche

- `index.php` : accueil et table de jeu.
- `api.php` : API JSON (créer, rejoindre, lancer, retourner, piocher, échanger, défausser, rejouer…).
- `lib/game.php` : moteur et règles, côté serveur, qui valide chaque coup. Les cartes cachées ne sont envoyées à personne, pas même à leur propriétaire.
- `assets/` : interface (CSS et JS, sans dépendance). On joue en touchant la pioche ou la défausse, puis la carte de sa grille à remplacer (ou à retourner).
- Les parties sont stockées dans `data/games/<CODE>.json`, avec verrouillage de fichier. Elles sont supprimées automatiquement (au plus toutes les 10 minutes) : 1 heure après la fin de la partie, 1 jour si personne ne l'a rejointe, 3 jours sans coup joué si elle est en cours. Une partie dont un joueur a encore la page ouverte n'est jamais supprimée. Les durées se règlent dans `GAME_TTL` (`lib/game.php`).
- Le créateur de la partie (l'hôte) la lance quand au moins 2 joueurs sont assis. Les visiteurs suivants regardent en spectateurs.
- Les joueurs se synchronisent en interrogeant le serveur environ toutes les secondes. Chaque joueur est identifié par un jeton stocké dans son navigateur.
- Un joueur absent depuis plus d'une minute peut être retiré de la partie par les autres (en touchant son nom), pour ne pas bloquer la table. Ses cartes retournent dans la pioche.

Les dossiers `data/` et `lib/` contiennent un `.htaccess` qui en interdit l'accès direct sous Apache. Sous Nginx, ajoutez une règle `deny all` équivalente.
