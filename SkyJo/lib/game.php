<?php
declare(strict_types=1);

/*
 * Moteur de jeu Skyjo — toute la logique et les règles côté serveur.
 * Paquet de 150 cartes (de -2 à 12).
 * Une partie se joue en plusieurs manches jusqu'à ce qu'un joueur atteigne ou dépasse 100 points.
 */

const DATA_DIR = __DIR__ . '/../data/games';
const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS = 8;
const ROWS = 3;
const COLS = 4;
const GRID = ROWS * COLS;  // 12 cartes par joueur
const FIRST_FLIPS = 2;     // 2 cartes retournées au début
const TARGET_SCORE = 100;  // Limite de points pour mettre fin à la partie
const OFFLINE_KICK = 60;   // Secondes d'absence avant kick

/** Composition officielle du paquet Skyjo (150 cartes) */
const DECK = [
    -2 => 5,
    -1 => 10,
     0 => 15,
     1 => 10,
     2 => 10,
     3 => 10,
     4 => 10,
     5 => 10,
     6 => 10,
     7 => 10,
     8 => 10,
     9 => 10,
    10 => 10,
    11 => 10,
    12 => 10
];

class GameError extends RuntimeException {}

/* ---------- Cartes ---------- */

function card_value(array $c): int
{
    return $c['v'];
}

function new_deck(): array
{
    $deck = [];
    foreach (DECK as $v => $n) {
        for ($k = 1; $k <= $n; $k++) {
            $deck[] = ['id' => "n{$v}-{$k}", 'v' => $v];
        }
    }
    return shuffled($deck);
}

function shuffled(array $cards): array
{
    for ($i = count($cards) - 1; $i > 0; $i--) {
        $j = random_int(0, $i);
        [$cards[$i], $cards[$j]] = [$cards[$j], $cards[$i]];
    }
    return $cards;
}

function last(array $a): ?array { return $a ? $a[count($a) - 1] : null; }

function card_name(array $c): string
{
    return "Carte " . $c['v'];
}

/** Colonnes de la grille (3 cartes en vertical). */
function grid_columns(): array
{
    $cols = [];
    for ($c = 0; $c < COLS; $c++) {
        $cols[] = [$c, $c + COLS, $c + 2 * COLS];
    }
    return $cols;
}

/** Recherche les colonnes entièrement visibles et composées de cartes identiques. */
function matched_columns(array $grid): array
{
    $matches = [];
    foreach (grid_columns() as $col) {
        $c0 = $grid[$col[0]];
        $c1 = $grid[$col[1]];
        $c2 = $grid[$col[2]];
        if ($c0 && $c1 && $c2 && $c0['up'] && $c1['up'] && $c2['up']) {
            if ($c0['c']['v'] === $c1['c']['v'] && $c1['c']['v'] === $c2['c']['v']) {
                $matches[] = $col;
            }
        }
    }
    return $matches;
}

function matched(array $grid): array
{
    $m = array_fill(0, GRID, false);
    foreach (matched_columns($grid) as $col) {
        foreach ($col as $i) $m[$i] = true;
    }
    return $m;
}

/** Calcule le total des points d'une grille (hors colonnes annulées). */
function grid_value(array $grid): int
{
    $m = matched($grid);
    $sum = 0;
    foreach ($grid as $i => $cell) {
        if ($cell && $cell['up'] && !$m[$i]) {
            $sum += card_value($cell['c']);
        }
    }
    return $sum;
}

function face_down(array $grid): int
{
    return count(array_filter($grid, fn($cell) => $cell !== null && !$cell['up']));
}

/* ---------- Création / donne ---------- */

function new_player(string $name, string $token): array
{
    return ['name' => $name, 'token' => $token, 'grid' => [], 'score' => 0, 'last' => null, 'wins' => 0, 'out' => false];
}

function new_game(string $id, string $name, string $token): array
{
    return [
        'id' => $id, 'v' => 1, 'created' => time(), 'status' => 'waiting',
        'players' => [new_player($name, $token)],
        'deck' => [], 'discard' => [], 'held' => null, 'phase' => null,
        'turn' => 0, 'starter' => null, 'round' => 0, 'closer' => null, 'lastTurns' => null,
        'over' => false, 'lastResult' => null, 'winners' => [], 'lastMove' => null,
        'events' => [], 'eventSeq' => 0, 'chat' => [], 'chatSeq' => 0,
    ];
}

function add_event(array &$g, string $text, string $kind = 'info', ?int $seat = null): void
{
    $g['events'][] = ['id' => ++$g['eventSeq'], 'text' => $text, 'kind' => $kind, 'seat' => $seat];
    $g['events'] = array_slice($g['events'], -30);
}

function active_seats(array $g): array
{
    return array_keys(array_filter($g['players'], fn($pl) => !$pl['out']));
}

function next_active(array $g, int $from): int
{
    $n = count($g['players']);
    for ($k = 1; $k <= $n; $k++) {
        $s = ($from + $k) % $n;
        if (!$g['players'][$s]['out']) return $s;
    }
    return $from;
}

function deal(array &$g): void
{
    if ($g['over']) {
        foreach ($g['players'] as &$pl) { $pl['score'] = 0; $pl['last'] = null; unset($pl); }
        $g['round'] = 0;
        $g['over'] = false;
    }
    $deck = new_deck();
    foreach ($g['players'] as &$pl) {
        $pl['grid'] = $pl['out'] ? [] : array_map(fn($c) => ['c' => $c, 'up' => false], array_splice($deck, 0, GRID));
        unset($pl);
    }
    $g['discard'] = [array_pop($deck)];
    $g['deck'] = $deck;
    $g['held'] = null;
    $g['closer'] = null;
    $g['lastTurns'] = null;
    $g['winners'] = [];
    $g['status'] = 'playing';
    $g['phase'] = 'reveal';
    $g['round']++;
    $seats = active_seats($g);
    $g['starter'] = $g['starter'] === null ? $seats[random_int(0, count($seats) - 1)] : next_active($g, $g['starter']);
    $g['turn'] = $g['starter'];
    $g['lastMove'] = null;
    add_event($g, "Manche {$g['round']} : chacun retourne " . FIRST_FLIPS . ' cartes.', 'deal');
}

function draw_card(array &$g): ?array
{
    if (!$g['deck'] && count($g['discard']) > 1) {
        $top = array_pop($g['discard']);
        $g['deck'] = shuffled($g['discard']);
        $g['discard'] = [$top];
        add_event($g, 'La pioche est épuisée : la défausse est mélangée.', 'info');
    }
    return array_pop($g['deck']);
}

function start_turn(array &$g, int $p): void
{
    $g['turn'] = $p;
    $g['held'] = null;
    add_event($g, 'Au tour de ' . $g['players'][$p]['name'] . '.', 'turn', $p);
}

/* ---------- Vérifications ---------- */

function require_player(array $g, int $p): void
{
    if ($p < 0) throw new GameError('Vous êtes spectateur.');
    if ($g['status'] !== 'playing') throw new GameError("La manche n'est pas en cours.");
    if ($g['players'][$p]['out']) throw new GameError('Vous avez quitté la partie.');
}

function require_turn(array $g, int $p): void
{
    require_player($g, $p);
    if ($g['phase'] === 'reveal') throw new GameError("Chacun doit d'abord retourner " . FIRST_FLIPS . ' cartes.');
    if ($g['turn'] !== $p) throw new GameError("Ce n'est pas votre tour.");
}

function require_pos(int $pos): void
{
    if ($pos < 0 || $pos >= GRID) throw new GameError('Case invalide.');
}

/* ---------- Actions ---------- */

function act_start(array &$g, int $p): void
{
    if ($p !== 0) throw new GameError("Seul l'hôte peut lancer la partie.");
    if ($g['status'] !== 'waiting') throw new GameError('La partie a déjà commencé.');
    if (count($g['players']) < 2) throw new GameError('Il faut au moins 2 joueurs.');
    add_event($g, 'La partie de Skyjo commence avec ' . count($g['players']) . ' joueurs !', 'info');
    deal($g);
}

function act_flip(array &$g, int $p, int $pos): void
{
    require_player($g, $p);
    require_pos($pos);
    if ($g['phase'] !== 'reveal') throw new GameError('Piochez ou prenez la défausse.');
    $grid = &$g['players'][$p]['grid'];
    if (count(array_filter($grid)) - face_down($grid) >= FIRST_FLIPS) throw new GameError('Vous avez déjà retourné vos cartes : attendez les autres.');
    if (!$grid[$pos] || $grid[$pos]['up']) throw new GameError('Cette carte est déjà retournée.');
    $grid[$pos]['up'] = true;
    unset($grid);
    $g['lastMove'] = ['kind' => 'flip', 'p' => $p, 'pos' => $pos];
    foreach (active_seats($g) as $s) {
        if (GRID - face_down($g['players'][$s]['grid']) < FIRST_FLIPS) return;
    }
    $g['phase'] = 'turn';
    start_turn($g, $g['starter']);
}

function act_draw(array &$g, int $p): void
{
    require_turn($g, $p);
    if ($g['held'] !== null) throw new GameError('Vous avez déjà pioché : échangez ou défaussez cette carte.');
    $card = draw_card($g);
    if (!$card) throw new GameError('Il ne reste rien à piocher : prenez la défausse.');
    $g['held'] = $card;
    $g['lastMove'] = ['kind' => 'draw', 'p' => $p];
}

function act_swap(array &$g, int $p, string $from, int $pos): void
{
    require_turn($g, $p);
    require_pos($pos);
    if ($from === 'held') {
        if ($g['held'] === null) throw new GameError("Vous n'avez pas pioché.");
        $card = $g['held'];
    } elseif ($from === 'discard') {
        if ($g['held'] !== null) throw new GameError('Échangez ou défaussez la carte piochée.');
        if (!$g['discard']) throw new GameError('La défausse est vide.');
        $card = array_pop($g['discard']);
    } else {
        throw new GameError('Coup invalide.');
    }
    $grid = &$g['players'][$p]['grid'];
    if (!$grid[$pos]) {
        if ($from === 'discard') $g['discard'][] = $card;
        throw new GameError('Cette colonne a déjà été éliminée.');
    }
    $old = $grid[$pos];
    $grid[$pos] = ['c' => $card, 'up' => true];
    unset($grid);
    $g['held'] = null;
    $g['discard'][] = $old['c'];
    $g['lastMove'] = ['kind' => 'swap', 'p' => $p, 'pos' => $pos, 'from' => $from, 'id' => $card['id'], 'out' => $old['c']['id']];
    $name = $g['players'][$p]['name'];
    add_event($g, "$name échange " . ($old['up'] ? card_name($old['c']) : 'une carte cachée') . ' contre ' . card_name($card) . '.', 'move', $p);
    announce_matches($g, $p);
    end_turn($g, $p);
}

function act_discard(array &$g, int $p, int $pos): void
{
    require_turn($g, $p);
    require_pos($pos);
    if ($g['held'] === null) throw new GameError('Seule une carte piochée peut être défaussée.');
    $grid = &$g['players'][$p]['grid'];
    if (!$grid[$pos] || $grid[$pos]['up']) throw new GameError('Choisissez une carte encore cachée à retourner.');
    $grid[$pos]['up'] = true;
    $flipped = $grid[$pos]['c'];
    unset($grid);
    $g['discard'][] = $g['held'];
    $g['lastMove'] = ['kind' => 'discard', 'p' => $p, 'pos' => $pos, 'id' => $g['held']['id']];
    $g['held'] = null;
    add_event($g, $g['players'][$p]['name'] . ' défausse ' . card_name(last($g['discard'])) . ' et retourne ' . card_name($flipped) . '.', 'move', $p);
    announce_matches($g, $p);
    end_turn($g, $p);
}

/** Vérifie et défausse les colonnes de 3 cartes identiques. */
function announce_matches(array &$g, int $p): void
{
    $grid = &$g['players'][$p]['grid'];
    $cols = matched_columns($grid);
    if ($cols) {
        foreach ($cols as $col) {
            $val = $grid[$col[0]]['c']['v'];
            foreach ($col as $idx) {
                if ($grid[$idx]) {
                    $g['discard'][] = $grid[$idx]['c'];
                    $grid[$idx] = null; // Case défaussée et retirée du jeu
                }
            }
            add_event($g, $g['players'][$p]['name'] . " forme une colonne de $val ! La colonne est défaussée.", 'match', $p);
        }
    }
    unset($grid);
}

function end_turn(array &$g, int $p): void
{
    if ($g['closer'] === null && face_down($g['players'][$p]['grid']) === 0) {
        $g['closer'] = $p;
        $g['lastTurns'] = array_values(array_filter(active_seats($g), fn($s) => $s !== $p));
        add_event($g, $g['players'][$p]['name'] . ' a révélé toutes ses cartes : dernier tour pour les autres !', 'close', $p);
    } elseif ($g['lastTurns'] !== null) {
        $g['lastTurns'] = array_values(array_diff($g['lastTurns'], [$p]));
    }
    if ($g['lastTurns'] !== null && !$g['lastTurns']) { end_round($g); return; }
    $next = next_active($g, $p);
    if ($g['lastTurns'] !== null) {
        while (!in_array($next, $g['lastTurns'], true)) $next = next_active($g, $next);
    }
    start_turn($g, $next);
}

function end_round(array &$g): void
{
    $scores = [];
    foreach (active_seats($g) as $s) {
        foreach ($g['players'][$s]['grid'] as &$cell) {
            if ($cell !== null) $cell['up'] = true;
        }
        unset($cell);
        announce_matches($g, $s);
        $scores[$s] = grid_value($g['players'][$s]['grid']);
    }

    $c = $g['closer'];
    $doubled = false;
    $rawScores = $scores;

    // Règle Skyjo : si le joueur ayant terminé n'a pas strictement le plus bas score, son score positif est doublé
    if ($c !== null && isset($scores[$c])) {
        foreach ($scores as $s => $v) {
            if ($s !== $c && $v <= $scores[$c]) {
                if ($scores[$c] > 0) {
                    $scores[$c] *= 2;
                    $doubled = true;
                }
                break;
            }
        }
    }

    foreach ($scores as $s => $pts) {
        $g['players'][$s]['score'] += $pts;
        $g['players'][$s]['last'] = $pts;
    }

    $best = min($rawScores);
    $roundWinners = array_keys(array_filter($rawScores, fn($v) => $v === $best));
    foreach ($roundWinners as $s) $g['players'][$s]['wins']++;

    $g['held'] = null;
    
    // Fin de la partie si un joueur atteint ou dépasse 100 points
    $maxScore = max(array_map(fn($s) => $g['players'][$s]['score'], active_seats($g)));
    $g['over'] = $maxScore >= TARGET_SCORE;

    $g['lastResult'] = [
        'round' => $g['round'],
        'scores' => $scores,
        'closer' => $c,
        'doubled' => $doubled,
        'over' => $g['over']
    ];

    if ($doubled) {
        add_event($g, $g['players'][$c]['name'] . " n'a pas le plus petit score : ses points pour cette manche sont doublés !", 'penalty', $c);
    }

    if ($g['over']) {
        $minScore = min(array_map(fn($s) => $g['players'][$s]['score'], active_seats($g)));
        finish($g, array_values(array_filter(active_seats($g), fn($s) => $g['players'][$s]['score'] === $minScore)));
    } else {
        finish($g, $roundWinners);
    }
}

function finish(array &$g, array $winners): void
{
    $g['status'] = 'finished';
    $g['winners'] = $winners;
    if (!$winners) return;
    $names = implode(' et ', array_map(fn($s) => $g['players'][$s]['name'], $winners));
    if ($g['over']) add_event($g, "$names " . (count($winners) > 1 ? 'gagnent' : 'gagne') . ' la partie !', 'win', $winners[0]);
    else add_event($g, "$names " . (count($winners) > 1 ? 'remportent' : 'remporte') . " la manche {$g['round']} !", 'win', $winners[0]);
}

function act_rematch(array &$g, int $p): void
{
    if ($p < 0 || $g['players'][$p]['out']) throw new GameError('Vous ne participez pas à cette partie.');
    if ($g['status'] !== 'finished') throw new GameError("La manche n'est pas terminée.");
    if (count(active_seats($g)) < 2) throw new GameError('Il faut au moins 2 joueurs pour rejouer.');
    add_event($g, $g['players'][$p]['name'] . ($g['over'] ? ' relance une partie !' : ' lance la manche suivante !'), 'info', $p);
    deal($g);
}

function remove_player(array &$g, int $s, string $why): void
{
    if ($g['status'] === 'waiting') {
        array_splice($g['players'], $s, 1);
        add_event($g, $why, 'info');
        return;
    }
    $pl = &$g['players'][$s];
    $pl['out'] = true;
    if ($pl['grid']) {
        foreach ($pl['grid'] as $cell) {
            if ($cell) $g['deck'][] = $cell['c'];
        }
        $g['deck'] = shuffled($g['deck']);
    }
    $pl['grid'] = [];
    unset($pl);
    add_event($g, $why, 'info');
    $left = active_seats($g);
    if (count($left) < 2) {
        if ($g['status'] !== 'finished') {
            $g['lastResult'] = null;
            finish($g, $left);
        }
        return;
    }
    if ($g['status'] !== 'playing') return;
    if ($g['phase'] === 'reveal') {
        if ($g['starter'] === $s) $g['starter'] = next_active($g, $s);
        foreach ($left as $t) {
            if (GRID - face_down($g['players'][$t]['grid']) < FIRST_FLIPS) return;
        }
        $g['phase'] = 'turn';
        start_turn($g, $g['starter']);
        return;
    }
    if ($g['held'] !== null && $g['turn'] === $s) { $g['discard'][] = $g['held']; $g['held'] = null; }
    if ($g['closer'] === $s) $g['closer'] = null;
    if ($g['lastTurns'] !== null) {
        $g['lastTurns'] = array_values(array_diff($g['lastTurns'], [$s]));
        if (!$g['lastTurns']) { end_round($g); return; }
    }
    if ($g['turn'] === $s) {
        $next = next_active($g, $s);
        if ($g['lastTurns'] !== null) {
            while (!in_array($next, $g['lastTurns'], true)) $next = next_active($g, $next);
        }
        start_turn($g, $next);
    }
}

function act_leave(array &$g, int $p): void
{
    if ($p < 0 || $g['players'][$p]['out']) throw new GameError('Vous ne participez pas à cette partie.');
    if ($g['status'] === 'waiting' && $p === 0 && count($g['players']) > 1) {
        throw new GameError("L'hôte ne peut pas quitter une partie qui n'a pas commencé.");
    }
    remove_player($g, $p, $g['players'][$p]['name'] . ' quitte la partie.');
}

function act_kick(array &$g, int $p, int $target): void
{
    if ($p < 0 || $g['players'][$p]['out']) throw new GameError('Vous ne participez pas à cette partie.');
    if ($target === $p || !isset($g['players'][$target]) || $g['players'][$target]['out']) throw new GameError('Joueur introuvable.');
    if ($g['status'] === 'waiting') throw new GameError("La partie n'a pas commencé.");
    if (seconds_offline($g, $target) < OFFLINE_KICK) {
        throw new GameError($g['players'][$target]['name'] . " est toujours là : patientez un peu.");
    }
    remove_player($g, $target, $g['players'][$target]['name'] . ' est absent et a été retiré de la partie.');
}

function act_chat(array &$g, int $p, string $text): void
{
    if ($p < 0) throw new GameError('Les spectateurs ne peuvent pas écrire.');
    $text = trim(preg_replace('/\s+/u', ' ', $text) ?? '');
    if ($text === '') return;
    $g['chat'][] = ['id' => ++$g['chatSeq'], 'p' => $p, 'text' => mb_substr($text, 0, 200)];
    $g['chat'] = array_slice($g['chat'], -60);
}

/* ---------- Vue envoyée au client ---------- */

function public_view(array $g, int $seat): array
{
    $players = [];
    foreach ($g['players'] as $pl) {
        $m = $pl['grid'] ? matched($pl['grid']) : [];
        $grid = [];
        foreach ($pl['grid'] as $i => $cell) {
            if ($cell === null) {
                $grid[] = null; // Case défaussée
            } else {
                $grid[] = $cell['up'] ? ['c' => $cell['c'], 'm' => $m[$i]] : ['up' => false];
            }
        }
        $players[] = [
            'name' => $pl['name'], 'grid' => $grid, 'shown' => $pl['grid'] ? grid_value($pl['grid']) : 0,
            'score' => $pl['score'], 'last' => $pl['last'], 'wins' => $pl['wins'], 'out' => $pl['out']
        ];
    }
    $n = count($g['discard']);
    return [
        'id' => $g['id'], 'v' => $g['v'], 'seat' => $seat, 'status' => $g['status'], 'phase' => $g['phase'],
        'players' => $players, 'turn' => $g['turn'], 'round' => $g['round'], 'targetScore' => TARGET_SCORE, 'over' => $g['over'], 'cols' => COLS,
        'deck' => count($g['deck']),
        'top' => $n ? $g['discard'][$n - 1] : null, 'under' => $n > 1 ? $g['discard'][$n - 2] : null, 'discard' => $n,
        'held' => $g['held'], 'closer' => $g['closer'], 'lastTurns' => $g['lastTurns'],
        'lastResult' => $g['lastResult'], 'winners' => $g['winners'],
        'lastMove' => $g['lastMove'], 'events' => $g['events'], 'chat' => $g['chat'],
        'online' => presence($g),
    ];
}

/* ---------- Stockage fichier ---------- */

function valid_id(string $id): bool { return (bool)preg_match('/^[A-Z2-9]{6}$/', $id); }
function game_path(string $id): string { return DATA_DIR . "/$id.json"; }

function ensure_data_dir(): void
{
    if (!is_dir(DATA_DIR) && !mkdir(DATA_DIR, 0775, true) && !is_dir(DATA_DIR)) {
        throw new GameError('Impossible de créer le dossier de données.');
    }
}

function new_game_id(): string
{
    do {
        $id = '';
        for ($i = 0; $i < 6; $i++) $id .= ID_CHARS[random_int(0, strlen(ID_CHARS) - 1)];
    } while (file_exists(game_path($id)));
    return $id;
}

function game_save_new(array $g): void
{
    $fh = fopen(game_path($g['id']), 'x');
    if (!$fh) throw new GameError('Impossible de créer la partie.');
    fwrite($fh, json_encode($g, JSON_UNESCAPED_UNICODE));
    fclose($fh);
}

function game_read(string $id): array
{
    if (!valid_id($id) || !is_file(game_path($id))) throw new GameError('Partie introuvable.');
    $fh = fopen(game_path($id), 'r');
    flock($fh, LOCK_SH);
    $g = json_decode(stream_get_contents($fh), true);
    flock($fh, LOCK_UN);
    fclose($fh);
    if (!is_array($g)) throw new GameError('Partie illisible.');
    return $g;
}

function game_update(string $id, callable $fn): array
{
    if (!valid_id($id) || !is_file(game_path($id))) throw new GameError('Partie introuvable.');
    $fh = fopen(game_path($id), 'r+');
    flock($fh, LOCK_EX);
    try {
        $g = json_decode(stream_get_contents($fh), true);
        if (!is_array($g)) throw new GameError('Partie illisible.');
        $fn($g);
        $g['v']++;
        ftruncate($fh, 0);
        rewind($fh);
        fwrite($fh, json_encode($g, JSON_UNESCAPED_UNICODE));
        fflush($fh);
        return $g;
    } finally {
        flock($fh, LOCK_UN);
        fclose($fh);
    }
}

function seat_of(array $g, string $token): int
{
    if ($token === '') return -1;
    foreach ($g['players'] as $i => $pl) {
        if (hash_equals($pl['token'], $token)) return $i;
    }
    return -1;
}

function presence_file(string $id, string $token): string { return DATA_DIR . "/$id." . substr(hash('sha256', $token), 0, 12) . '.p'; }

function touch_presence(array $g, int $seat): void
{
    if ($seat >= 0) @touch(presence_file($g['id'], $g['players'][$seat]['token']));
}

function seconds_offline(array $g, int $seat): int
{
    $f = presence_file($g['id'], $g['players'][$seat]['token']);
    clearstatcache();
    return is_file($f) ? time() - filemtime($f) : PHP_INT_MAX;
}

function presence(array $g): array
{
    clearstatcache();
    return array_map(function ($pl) use ($g) {
        $f = presence_file($g['id'], $pl['token']);
        return is_file($f) && filemtime($f) > time() - 8;
    }, $g['players']);
}

const GAME_TTL = [
    'waiting'  => 86400,
    'playing'  => 3 * 86400,
    'finished' => 3600,
];
const CLEANUP_EVERY = 600;

function cleanup_games(): void
{
    $stamp = DATA_DIR . '/.last-cleanup';
    clearstatcache();
    if (is_file($stamp) && filemtime($stamp) > time() - CLEANUP_EVERY) return;
    @touch($stamp);

    $now = time();
    foreach (glob(DATA_DIR . '/*.json') ?: [] as $f) {
        $id = basename($f, '.json');
        $g = json_decode((string)@file_get_contents($f), true);
        $ttl = GAME_TTL[$g['status'] ?? ''] ?? GAME_TTL['playing'];
        if (filemtime($f) > $now - $ttl) continue;
        $presence = glob(DATA_DIR . "/$id.*.p") ?: [];
        foreach ($presence as $p) {
            if (filemtime($p) > $now - 60) continue 2;
        }
        @unlink($f);
        foreach ($presence as $p) @unlink($p);
    }
    foreach (glob(DATA_DIR . '/*.p') ?: [] as $f) {
        if (!is_file(DATA_DIR . '/' . strstr(basename($f), '.', true) . '.json')) @unlink($f);
    }
}