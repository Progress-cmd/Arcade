<?php
declare(strict_types=1);

/*
 * Liste des jeux. Pour en ajouter un, ajoutez une entrée :
 *  - dir     : dossier du jeu (lien vers dir/)
 *  - name    : nom affiché
 *  - pitch   : une phrase de présentation
 *  - players : nombre de joueurs (ex. « 2 joueurs »)
 *  - time    : durée indicative d'une partie
 *  - kind    : catégorie (Cartes, Plateau, Lettres…)
 *  - theme   : couleurs de la vignette [clair, foncé]
 *  - cover   : HTML de l'illustration (facultatif, sinon la première lettre du nom)
 *
 * Cette liste sert aussi à la Roulette (Roulette/lib/game.php), qui tire au sort parmi ces jeux.
 */
return [
    [
        'dir'     => 'Roulette',
        'name'    => 'La Roulette',
        'pitch'   => 'Vous ne savez pas à quoi jouer ? Cochez vos jeux préférés, faites tourner la roue… et la partie choisie se lance toute seule pour vous deux.',
        'players' => '2 joueurs',
        'time'    => '1 min',
        'kind'    => 'Hasard',
        'theme'   => ['#a5621f', '#2b1405'],
        'cover'   => '<span class="rl"><i class="rl-wheel"></i><i class="rl-hub"></i><i class="rl-ptr"></i></span>',
    ],
    [
        'dir'     => 'Crapette',
        'name'    => 'Crapette',
        'pitch'   => 'Le grand classique des jeux de patience, à deux et en ligne. Avec un jeu de tarot et, surtout, le droit de crier « Crapette ! ».',
        'players' => '2 joueurs',
        'time'    => '20–40 min',
        'kind'    => 'Cartes',
        'theme'   => ['#1f7d4e', '#072a1b'],
        'cover'   => '<span class="pc red">A<i>♥</i></span><span class="pc">R<i>♠</i></span><span class="pc red">D<i>♦</i></span><span class="pc">V<i>♣</i></span>',
    ],
    [
        'dir'     => 'Phase10',
        'name'    => 'Phase 10',
        'pitch'   => 'Groupes, suites et couleurs : réussissez les dix phases avant les autres. Gare aux cartes Passe !',
        'players' => '2 à 6 joueurs',
        'time'    => '45–90 min',
        'kind'    => 'Cartes',
        'theme'   => ['#3d3488', '#120d31'],
        'cover'   => '<span class="p10" style="--cc:#d8343f">7</span><span class="p10" style="--cc:#2e5cc7">8</span><span class="p10" style="--cc:#23965a">9</span><span class="p10" style="--cc:#eaa912">10</span>',
    ],
    [
        'dir'     => 'SkipBo',
        'name'    => 'Skip-Bo',
        'pitch'   => 'Montez les piles de 1 à 12 et videz votre pile de départ avant tout le monde. Les cartes Skip-Bo remplacent tout !',
        'players' => '2 à 6 joueurs',
        'time'    => '20–45 min',
        'kind'    => 'Cartes',
        'theme'   => ['#a3304a', '#2a0910'],
        'cover'   => '<span class="sb" style="--cc:#2a5bc4">1</span><span class="sb" style="--cc:#1f8f50">5</span><span class="sb" style="--cc:#d23440">9</span><span class="sb wild">SB</span>',
    ],
    [
        'dir'     => 'Uno',
        'name'    => 'Uno',
        'pitch'   => 'Même couleur ou même nombre : videz votre main avant les autres, à coups de Passe, d\'Inversions, de +2 et de Jokers. Et n\'oubliez pas de crier « Uno ! »',
        'players' => '2 à 6 joueurs',
        'time'    => '10–30 min',
        'kind'    => 'Cartes',
        'theme'   => ['#b3202a', '#2a0407'],
        'cover'   => '<span class="ch" style="--cc:#d9353c">3<i>●</i></span><span class="ch" style="--cc:#2f6fd6">3<i>■</i></span><span class="ch" style="--cc:#23955a">8<i>▲</i></span><span class="ch wild">+4<b><em>+4</em></b></span>',
    ],
    [
        'dir'     => 'SkyJo',
        'name'    => 'Skyjo',
        'pitch'   => 'Douze cartes cachées et le plus petit score possible : échangez, retournez, éliminez des colonnes complètes… et évitez les 100 points !',
        'players' => '2 à 8 joueurs',
        'time'    => '20–45 min',
        'kind'    => 'Cartes',
        'theme'   => ['#185a9d', '#051629'],
        'cover'   => '<span class="gf"><i class="bk"></i><i style="--cc:#1793a6">0</i><i style="--cc:#2d55b4">−2</i><i class="bk"></i><i style="--cc:#d8433b">12</i><i class="m" style="--cc:#2a9d55">4</i><i class="bk"></i><i style="--cc:#e09f19">7</i><i style="--cc:#2d55b4">−1</i><i class="m" style="--cc:#2a9d55">4</i><i style="--cc:#2a9d55">1</i><i class="bk"></i></span>',
    ],
    [
        'dir'     => '6QuiPrends',
        'name'    => 'Six qui prends',
        'pitch'   => 'Tout le monde pose une carte en même temps sur quatre rangées… et celui qui pose la sixième ramasse toute la rangée ! Le moins de points de pénalité l\'emporte.',
        'players' => '2 à 10 joueurs',
        'time'    => '20–45 min',
        'kind'    => 'Cartes',
        'theme'   => ['#137076', '#03201f'],
        'cover'   => '<span class="sx"><i style="--cc:#5f7486">12</i><i style="--cc:#2f7fd0">25</i><i style="--cc:#5f7486">31</i><i style="--cc:#e3a312">40</i><i style="--cc:#5f7486">47</i><i class="six" style="--cc:#e2572b">66</i></span>',
    ],
];
