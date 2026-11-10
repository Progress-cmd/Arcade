# Arcade

Jeux de cartes en PHP (Uno, Crapette, Phase 10, Skip-Bo, Skyjo, Six qui prends), plus une Roulette qui tire au sort le jeu suivant et le lance toute seule. Pas de base de données : l'état de chaque partie est stocké dans de petits fichiers.

## Structure

- `games.php` : liste des jeux, utilisée par l'accueil et par la Roulette
- `assets/` : ressources communes de l'accueil
- `<Jeu>/api.php` : point d'entrée de l'API du jeu
- `<Jeu>/lib/` : règles du jeu (PHP), jamais servies au navigateur
- `<Jeu>/assets/` : interface (JS/CSS)
- `<Jeu>/data/games/` : parties en cours, **non versionnées**

## Développer en local

    php -S localhost:8000

Les parties de test créées en local restent dans `data/games/` et sont ignorées par Git.

## Déploiement

Sur le serveur : `git pull --ff-only`. En production, les dossiers `data/` sont remplacés par un volume séparé : un `git pull` ne touche jamais aux parties en cours.

## Sécurité

`lib/` et `data/` ne doivent jamais être servis directement : les `.htaccess` le font sous Apache, et le serveur nginx de production applique la même règle. Aucun secret n'est stocké dans le dépôt.
