<?php
declare(strict_types=1);

/*
 * Moteur de jeu « Six de trop » — toute la logique et les règles côté serveur.
 * 104 cartes numérotées de 1 à 104, chacune valant de 1 à 7 points de pénalité.
 * À chaque tour, tous les joueurs choisissent une carte en même temps ; les cartes
 * révélées sont ensuite posées dans l'ordre croissant sur 4 rangées, chaque joueur
 * posant lui-même la sienne (le serveur vérifie la rangée). Poser la 6e carte
 * d'une rangée oblige à la ramasser. Une partie se joue en plusieurs manches,
 * jusqu'à ce qu'un joueur atteigne TARGET_SCORE points.
 */

const DATA_DIR = __DIR__ . '/../data/games';
const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS = 10;
const CARDS = 104;
const HAND = 10;           // cartes par joueur et par manche (= nombre de tours)
const ROWS_N = 4;          // rangées sur la table
const ROW_MAX = 5;         // la carte suivante (la 6e) ramasse la rangée
const TARGET_SCORE = 66;   // la partie s'arrête quand un joueur atteint ce total
const OFFLINE_KICK = 60;   // secondes d'absence avant de pouvoir retirer un joueur

class GameError extends RuntimeException {}

/* ---------- Cartes ---------- */

/** Points de pénalité d'une carte. */
function malus(int $c): int
{
    if ($c === 55) return 7;
    if ($c % 11 === 0) return 5;
    if ($c % 10 === 0) return 3;
    if ($c % 5 === 0) return 2;
    return 1;
}

function malus_sum(array $cards): int
{
    return array_sum(array_map('malus', $cards));
}

function shuffled(array $cards): array
{
    for ($i = count($cards) - 1; $i > 0; $i--) {
        $j = random_int(0, $i);
        [$cards[$i], $cards[$j]] = [$cards[$j], $cards[$i]];
    }
    return $cards;
}

function row_end(array $row): int { return $row[count($row) - 1]; }

/** Rangée où va une carte : celle dont la dernière carte est la plus grande tout en restant inférieure. -1 si aucune. */
function target_row(array $rows, int $c): int
{
    $best = -1;
    foreach ($rows as $r => $row) {
        $end = row_end($row);
        if ($end < $c && ($best < 0 || $end > row_end($rows[$best]))) $best = $r;
    }
    return $best;
}

/* ---------- Création / donne ---------- */

function new_player(string $name, string $token): array
{
    return ['name' => $name, 'token' => $token, 'hand' => [], 'pick' => null, 'pile' => [], 'score' => 0, 'last' => null, 'out' => false];
}

function new_game(string $id, string $name, string $token): array
{
    return [
        'id' => $id, 'v' => 1, 'created' => time(), 'status' => 'waiting',
        'players' => [new_player($name, $token)],
        'rows' => [], 'phase' => null, 'round' => 0, 'turnNo' => 0,
        'revealed' => [], 'placeIdx' => 0, 'lastStep' => null, 'stepSeq' => 0,
        'over' => false, 'lastResult' => null, 'winners' => [],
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

function deal(array &$g): void
{
    if ($g['over']) {
        foreach ($g['players'] as &$pl) { $pl['score'] = 0; $pl['last'] = null; unset($pl); }
        $g['round'] = 0;
        $g['over'] = false;
    }
    $deck = shuffled(range(1, CARDS));
    foreach ($g['players'] as &$pl) {
        $pl['hand'] = $pl['out'] ? [] : array_splice($deck, 0, HAND);
        sort($pl['hand']);
        $pl['pick'] = null;
        $pl['pile'] = [];
        unset($pl);
    }
    $g['rows'] = [];
    for ($r = 0; $r < ROWS_N; $r++) $g['rows'][] = [array_pop($deck)];
    $g['status'] = 'playing';
    $g['phase'] = 'pick';
    $g['round']++;
    $g['turnNo'] = 1;
    $g['revealed'] = [];
    $g['placeIdx'] = 0;
    $g['lastStep'] = null;
    $g['winners'] = [];
    add_event($g, "Manche {$g['round']} : " . HAND . ' cartes chacun, choisissez votre première carte.', 'deal');
}

/* ---------- Vérifications ---------- */

function require_player(array $g, int $p): void
{
    if ($p < 0) throw new GameError('Vous êtes spectateur.');
    if ($g['status'] !== 'playing') throw new GameError("La manche n'est pas en cours.");
    if ($g['players'][$p]['out']) throw new GameError('Vous avez quitté la partie.');
}

/* ---------- Actions ---------- */

function act_start(array &$g, int $p): void
{
    if ($p !== 0) throw new GameError("Seul l'hôte peut lancer la partie.");
    if ($g['status'] !== 'waiting') throw new GameError('La partie a déjà commencé.');
    if (count($g['players']) < 2) throw new GameError('Il faut au moins 2 joueurs.');
    add_event($g, 'La partie commence avec ' . count($g['players']) . ' joueurs !', 'info');
    deal($g);
}

function act_pick(array &$g, int $p, int $card): void
{
    require_player($g, $p);
    if ($g['phase'] !== 'pick') throw new GameError('Les cartes sont déjà révélées : patientez.');
    if (!in_array($card, $g['players'][$p]['hand'], true)) throw new GameError("Cette carte n'est pas dans votre main.");
    $g['players'][$p]['pick'] = $card;
    try_resolve($g);
}

function act_unpick(array &$g, int $p): void
{
    require_player($g, $p);
    if ($g['phase'] !== 'pick') throw new GameError('Trop tard : les cartes sont révélées.');
    if ($g['players'][$p]['pick'] === null) throw new GameError("Vous n'avez pas encore choisi de carte.");
    $g['players'][$p]['pick'] = null;
}

/**
 * Pose de la carte du joueur dont c'est le tour (les cartes révélées se posent de la plus
 * petite à la plus grande, chaque joueur posant la sienne). La rangée doit respecter la
 * règle : celle dont la dernière carte est la plus proche en dessous. Une carte plus petite
 * que toutes les fins de rangée ramasse la rangée choisie ; une 6e carte ramasse la rangée.
 */
function act_place(array &$g, int $p, int $row): void
{
    require_player($g, $p);
    if ($g['phase'] !== 'place') throw new GameError("Il n'y a pas de carte à poser pour le moment.");
    $cur = $g['revealed'][$g['placeIdx']];
    if ($cur['p'] !== $p) throw new GameError("C'est à " . $g['players'][$cur['p']]['name'] . ' de poser sa carte.');
    if ($row < 0 || $row >= ROWS_N) throw new GameError('Rangée invalide.');
    $c = $cur['c'];
    $target = target_row($g['rows'], $c);
    if ($target >= 0 && $row !== $target) throw new GameError("Le $c ne peut pas aller sur cette rangée.");

    $took = [];
    if ($target < 0 || count($g['rows'][$row]) >= ROW_MAX) {
        $took = $g['rows'][$row];
        $g['rows'][$row] = [$c];
    } else {
        $g['rows'][$row][] = $c;
    }
    $pl = &$g['players'][$p];
    $pl['hand'] = array_values(array_filter($pl['hand'], fn($x) => $x !== $c));
    $pl['pick'] = null;
    if ($took) array_push($pl['pile'], ...$took);
    $name = $pl['name'];
    unset($pl);

    $g['revealed'][$g['placeIdx']]['placed'] = true;
    $g['placeIdx']++;
    $g['lastStep'] = ['id' => ++$g['stepSeq'], 'p' => $p, 'c' => $c, 'row' => $row, 'took' => $took, 'low' => $target < 0];
    if ($took) {
        $pts = malus_sum($took) . ' ' . (malus_sum($took) > 1 ? 'points' : 'point');
        add_event($g, $target < 0
            ? "$name pose le $c, plus petit que toutes les rangées, et ramasse la rangée " . ($row + 1) . " ($pts)."
            : "$name pose la 6e carte de la rangée " . ($row + 1) . " et la ramasse ($pts).", 'take', $p);
    }
    next_placement($g);
}

/** Quand tous les joueurs actifs ont choisi une carte : révèle les cartes, puis chacun pose la sienne. */
function try_resolve(array &$g): void
{
    if ($g['status'] !== 'playing' || $g['phase'] !== 'pick') return;
    $plays = [];
    foreach (active_seats($g) as $s) {
        $c = $g['players'][$s]['pick'];
        if ($c === null) return;
        $plays[] = ['p' => $s, 'c' => $c, 'placed' => false];
    }
    if (!$plays) return;
    usort($plays, fn($a, $b) => $a['c'] <=> $b['c']);
    $g['phase'] = 'place';
    $g['revealed'] = $plays;
    $g['placeIdx'] = 0;
    add_event($g, 'Cartes révélées : ' . implode(', ', array_column($plays, 'c')) . '.', 'reveal');
    next_placement($g);
}

/** Passe à la carte suivante à poser, ou termine le tour quand toutes sont posées. */
function next_placement(array &$g): void
{
    if ($g['placeIdx'] < count($g['revealed'])) {
        $cur = $g['revealed'][$g['placeIdx']];
        add_event($g, 'À ' . $g['players'][$cur['p']]['name'] . " de poser le {$cur['c']}.", 'place', $cur['p']);
        return;
    }
    $g['phase'] = 'pick';
    $g['revealed'] = [];
    $g['placeIdx'] = 0;
    $active = active_seats($g);
    if (!$g['players'][$active[0]]['hand']) { end_round($g); return; }
    $g['turnNo']++;
    add_event($g, "Tour {$g['turnNo']} sur " . HAND . '.', 'turn');
}

function end_round(array &$g): void
{
    $scores = [];
    foreach (active_seats($g) as $s) {
        $pts = malus_sum($g['players'][$s]['pile']);
        $scores[$s] = $pts;
        $g['players'][$s]['score'] += $pts;
        $g['players'][$s]['last'] = $pts;
    }
    $totals = array_map(fn($s) => $g['players'][$s]['score'], active_seats($g));
    $g['over'] = max($totals) >= TARGET_SCORE;
    $g['lastResult'] = ['round' => $g['round'], 'scores' => $scores, 'over' => $g['over']];
    $g['phase'] = null;

    if ($g['over']) {
        $min = min($totals);
        finish($g, array_values(array_filter(active_seats($g), fn($s) => $g['players'][$s]['score'] === $min)));
    } else {
        $min = min($scores);
        finish($g, array_keys(array_filter($scores, fn($v) => $v === $min)));
    }
}

function finish(array &$g, array $winners): void
{
    $g['status'] = 'finished';
    $g['winners'] = $winners;
    if (!$winners) return;
    $names = implode(' et ', array_map(fn($s) => $g['players'][$s]['name'], $winners));
    $many = count($winners) > 1;
    if ($g['over'] || !$g['lastResult']) add_event($g, "$names " . ($many ? 'gagnent' : 'gagne') . ' la partie !', 'win', $winners[0]);
    else add_event($g, "$names " . ($many ? 'remportent' : 'remporte') . " la manche {$g['round']} !", 'win', $winners[0]);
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
    $pl['hand'] = [];
    $pl['pick'] = null;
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
    if ($g['phase'] === 'place') {
        // Sa carte révélée, pas encore posée, est retirée ; si c'était son tour de poser, on passe au suivant.
        $current = $g['revealed'][$g['placeIdx']]['p'] === $s;
        $g['revealed'] = array_values(array_filter($g['revealed'], fn($e) => $e['placed'] || $e['p'] !== $s));
        if ($current) next_placement($g);
        return;
    }
    try_resolve($g);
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
        throw new GameError($g['players'][$target]['name'] . ' est toujours là : patientez un peu.');
    }
    remove_player($g, $target, $g['players'][$target]['name'] . ' ne répondait plus et quitte la partie.');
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

/** Les mains et les cartes choisies des autres joueurs ne sont jamais envoyées. */
function public_view(array $g, int $seat): array
{
    $players = [];
    foreach ($g['players'] as $i => $pl) {
        $view = [
            'name' => $pl['name'], 'n' => count($pl['hand']), 'ready' => $pl['pick'] !== null,
            'taken' => count($pl['pile']), 'pts' => malus_sum($pl['pile']),
            'score' => $pl['score'], 'last' => $pl['last'], 'out' => $pl['out'],
        ];
        if ($i === $seat) {
            $view['hand'] = $pl['hand'];
            $view['pick'] = $pl['pick'];
        }
        $players[] = $view;
    }
    return [
        'id' => $g['id'], 'v' => $g['v'], 'seat' => $seat, 'status' => $g['status'], 'phase' => $g['phase'],
        'players' => $players, 'rows' => $g['rows'], 'round' => $g['round'], 'turnNo' => $g['turnNo'],
        'hand' => HAND, 'rowMax' => ROW_MAX, 'targetScore' => TARGET_SCORE, 'over' => $g['over'],
        'revealed' => $g['revealed'], 'placeIdx' => $g['placeIdx'],
        'placer' => $g['phase'] === 'place' ? $g['revealed'][$g['placeIdx']]['p'] : null,
        'lastStep' => $g['lastStep'],
        'lastResult' => $g['lastResult'], 'winners' => $g['winners'],
        'events' => $g['events'], 'chat' => $g['chat'],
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

/* ---------- Nettoyage automatique ---------- */

const GAME_TTL = [
    'waiting'  => 86400,      // personne n'a rejoint : 1 jour
    'playing'  => 3 * 86400,  // aucun coup joué : 3 jours
    'finished' => 3600,       // partie terminée : 1 heure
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
