<?php
declare(strict_types=1);

/*
 * Moteur de la Roulette : deux joueurs choisissent ensemble les jeux en lice,
 * la roue en tire un au hasard (côté serveur), puis la partie du jeu tiré est
 * créée directement, déjà lancée, avec les deux joueurs assis. Chaque joueur
 * reçoit son propre jeton pour cette partie ; son navigateur le range là où
 * le jeu l'attend et ouvre la table.
 *
 * Tout est dans l'espace de noms Roulette : pour créer la partie, on charge le
 * moteur du jeu tiré (lib/game.php de son dossier), dont les fonctions portent
 * les mêmes noms que les nôtres (new_game, game_update…) dans l'espace global.
 */

namespace Roulette;

const DATA_DIR = __DIR__ . '/../data/games';
const SITE_DIR = __DIR__ . '/../..';
const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SPIN_MS = 7000;      // durée de la rotation de la roue
const HISTORY = 8;         // tirages gardés en mémoire

/*
 * Jeux que la roulette sait lancer. Pour en ajouter un :
 *  - key  : préfixe de stockage du jeu dans le navigateur (son jeton est rangé sous key . 't.' . CODE) ;
 *  - mode : 'pair' si la partie démarre dès que le 2e joueur s'assoit (Crapette),
 *           sinon 'start' : on ajoute le joueur puis l'hôte lance la partie (act_start) ;
 *  - args : arguments supplémentaires de act_start (réglages par défaut).
 * Le jeu doit aussi figurer dans games.php, à la racine du site.
 */
const LAUNCHERS = [
    'Crapette'   => ['key' => 'crap.',      'mode' => 'pair'],
    'Phase10'    => ['key' => 'p10.',       'mode' => 'start'],
    'SkipBo'     => ['key' => 'sb.',        'mode' => 'start', 'args' => [0]],   // 0 = taille de pile officielle
    'Uno'        => ['key' => 'ch.',        'mode' => 'start'],
    'SkyJo'      => ['key' => 'skyjo.',     'mode' => 'start'],
    '6QuiPrends' => ['key' => 'sixdetrop.', 'mode' => 'start'],
];

class GameError extends \RuntimeException {}

function now_ms(): int { return (int)floor(microtime(true) * 1000); }

/* ---------- Catalogue des jeux ---------- */

/** Jeux disponibles pour la roue, dans l'ordre de games.php : dir => infos affichables. */
function catalog(): array
{
    static $cat = null;
    if ($cat !== null) return $cat;
    $cat = [];
    $games = require SITE_DIR . '/games.php';
    foreach ($games as $g) {
        $dir = $g['dir'];
        if (!isset(LAUNCHERS[$dir]) || !is_file(SITE_DIR . "/$dir/lib/game.php")) continue;
        $cat[$dir] = [
            'dir' => $dir, 'name' => $g['name'], 'kind' => $g['kind'], 'time' => $g['time'],
            'players' => $g['players'], 'theme' => $g['theme'], 'key' => LAUNCHERS[$dir]['key'],
        ];
    }
    return $cat;
}

/** Garde les jeux connus, sans doublon, dans l'ordre du catalogue. */
function clean_selection(mixed $dirs): array
{
    $dirs = is_array($dirs) ? array_map('strval', $dirs) : [];
    return array_values(array_filter(array_keys(catalog()), fn($d) => in_array($d, $dirs, true)));
}

/* ---------- Salle ---------- */

function new_player(string $name, string $token): array
{
    return ['name' => $name, 'token' => $token];
}

function new_room(string $id, string $name, string $token, array $selected): array
{
    return [
        'id' => $id, 'v' => 1, 'created' => time(), 'status' => 'waiting',
        'players' => [new_player($name, $token), null],
        'selected' => $selected ?: array_keys(catalog()),
        'noRepeat' => true,
        'spin' => null, 'spinSeq' => 0, 'history' => [],
        'events' => [], 'eventSeq' => 0, 'chat' => [], 'chatSeq' => 0,
    ];
}

function add_event(array &$g, string $text, string $kind = 'info', ?int $seat = null): void
{
    $g['events'][] = ['id' => ++$g['eventSeq'], 'text' => $text, 'kind' => $kind, 'seat' => $seat];
    $g['events'] = array_slice($g['events'], -30);
}

function spinning(array $g): bool
{
    return $g['spin'] !== null && now_ms() < $g['spin']['at'] + $g['spin']['dur'];
}

/** Jeu exclu du prochain tirage (le dernier tiré), s'il reste un autre choix. */
function excluded(array $g): ?string
{
    $last = $g['history'][0]['dir'] ?? null;
    if (!$g['noRepeat'] || $last === null || count($g['selected']) < 2) return null;
    return in_array($last, $g['selected'], true) ? $last : null;
}

/* ---------- Actions ---------- */

function require_player(array $g, int $p): void
{
    if ($p < 0) throw new GameError('Vous êtes spectateur.');
}

function require_idle(array $g): void
{
    if (spinning($g)) throw new GameError('La roue tourne encore !');
}

function act_toggle(array &$g, int $p, string $dir, bool $on): void
{
    require_player($g, $p);
    require_idle($g);
    $cat = catalog();
    if (!isset($cat[$dir])) throw new GameError('Jeu inconnu.');
    $sel = array_values(array_diff($g['selected'], [$dir]));
    if ($on) $sel[] = $dir;
    $sel = clean_selection($sel);
    if ($sel === $g['selected']) return;
    $g['selected'] = $sel;
    $name = $g['players'][$p]['name'];
    add_event($g, $on ? "$name ajoute {$cat[$dir]['name']} à la roue." : "$name retire {$cat[$dir]['name']} de la roue.", 'sel', $p);
}

function act_select(array &$g, int $p, mixed $dirs): void
{
    require_player($g, $p);
    require_idle($g);
    $sel = clean_selection($dirs);
    if ($sel === $g['selected']) return;
    $g['selected'] = $sel;
    $name = $g['players'][$p]['name'];
    add_event($g, match (true) {
        !$sel => "$name vide la roue.",
        count($sel) === count(catalog()) => "$name met tous les jeux sur la roue.",
        default => "$name change les jeux de la roue.",
    }, 'sel', $p);
}

function act_option(array &$g, int $p, bool $noRepeat): void
{
    require_player($g, $p);
    require_idle($g);
    if ($g['noRepeat'] === $noRepeat) return;
    $g['noRepeat'] = $noRepeat;
    $name = $g['players'][$p]['name'];
    add_event($g, $noRepeat ? "$name évite de retomber sur le même jeu." : "$name autorise le même jeu deux fois de suite.", 'sel', $p);
}

function act_spin(array &$g, int $p): void
{
    require_player($g, $p);
    require_idle($g);
    if ($g['players'][1] === null) throw new GameError('Attendez que votre partenaire arrive.');
    $wheel = $g['selected'];
    if (!$wheel) throw new GameError('Ajoutez au moins un jeu sur la roue.');
    $skip = excluded($g);
    $candidates = array_keys(array_filter($wheel, fn($d) => $d !== $skip));
    $pick = $candidates[random_int(0, count($candidates) - 1)];
    $dir = $wheel[$pick];

    $names = array_column($g['players'], 'name');
    $tokens = [bin2hex(random_bytes(16)), bin2hex(random_bytes(16))];
    $code = launch_game($dir, $names, $tokens);

    $n = ++$g['spinSeq'];
    $g['spin'] = [
        'n' => $n, 'wheel' => $wheel, 'skip' => $skip, 'pick' => $pick,
        'offset' => random_int(-30, 30) / 100,   // point d'arrêt dans la case, identique chez les deux joueurs
        'turns' => random_int(5, 7),
        'at' => now_ms(), 'dur' => SPIN_MS, 'by' => $p,
    ];
    array_unshift($g['history'], ['n' => $n, 'dir' => $dir, 'code' => $code, 'at' => time(), 'tokens' => $tokens]);
    $g['history'] = array_slice($g['history'], 0, HISTORY);
    add_event($g, $names[$p] . ' lance la roulette…', 'spin', $p);
}

function act_chat(array &$g, int $p, string $text): void
{
    if ($p < 0) throw new GameError('Les spectateurs ne peuvent pas écrire.');
    $text = trim(preg_replace('/\s+/u', ' ', $text) ?? '');
    if ($text === '') return;
    $g['chat'][] = ['id' => ++$g['chatSeq'], 'p' => $p, 'text' => mb_substr($text, 0, 200)];
    $g['chat'] = array_slice($g['chat'], -60);
}

/* ---------- Lancement de la partie tirée ---------- */

/**
 * Crée la partie du jeu $dir avec ses propres règles et son propre stockage :
 * le joueur 0 est l'hôte, le joueur 1 s'assoit, et la partie est lancée.
 * Renvoie le code de la partie.
 */
function launch_game(string $dir, array $names, array $tokens): string
{
    $cfg = LAUNCHERS[$dir] ?? null;
    $lib = SITE_DIR . "/$dir/lib/game.php";
    if (!$cfg || !is_file($lib)) throw new GameError('Ce jeu ne peut pas être lancé.');
    $label = catalog()[$dir]['name'] ?? $dir;
    try {
        require_once $lib;
        \ensure_data_dir();
        $id = \new_game_id();
        $g = \new_game($id, $names[0], $tokens[0]);
        \add_event($g, "La roulette a choisi $label !", 'info');
        \game_save_new($g);
        \game_update($id, function (array &$g) use ($cfg, $names, $tokens) {
            if ($cfg['mode'] === 'pair') {
                $g['players'][1] = \new_player($names[1], $tokens[1]);
                \add_event($g, "{$names[1]} a rejoint la partie.", 'info', 1);
                \deal($g);
            } else {
                $g['players'][] = \new_player($names[1], $tokens[1]);
                \add_event($g, "{$names[1]} rejoint la table.", 'join', 1);
                \act_start($g, 0, ...($cfg['args'] ?? []));
            }
        });
        return $id;
    } catch (\Throwable $e) {
        error_log("[roulette] lancement de $dir : " . $e);
        throw new GameError("Impossible de lancer $label pour le moment.");
    }
}

/* ---------- Vue envoyée au client ---------- */

/** Les jetons ne sont jamais envoyés : chacun ne reçoit que les siens. */
function public_view(array $g, int $seat): array
{
    $players = array_map(fn($pl) => $pl === null ? null : ['name' => $pl['name']], $g['players']);
    $history = array_map(fn($h) => [
        'n' => $h['n'], 'dir' => $h['dir'], 'code' => $h['code'], 'at' => $h['at'],
        'token' => $seat >= 0 ? $h['tokens'][$seat] : null,
    ], $g['history']);
    $spin = $g['spin'];
    if ($spin) {
        $h = null;
        foreach ($history as $item) if ($item['n'] === $spin['n']) $h = $item;
        $spin += ['dir' => $h['dir'] ?? null, 'code' => $h['code'] ?? null, 'token' => $h['token'] ?? null];
    }
    return [
        'id' => $g['id'], 'v' => $g['v'], 'seat' => $seat, 'status' => $g['status'],
        'players' => $players, 'selected' => $g['selected'], 'noRepeat' => $g['noRepeat'],
        'skip' => excluded($g), 'spin' => $spin, 'history' => $history,
        'events' => $g['events'], 'chat' => $g['chat'],
        'online' => presence($g), 'now' => now_ms(),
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
    if (!$fh) throw new GameError('Impossible de créer la roulette.');
    fwrite($fh, json_encode($g, JSON_UNESCAPED_UNICODE));
    fclose($fh);
}

function game_read(string $id): array
{
    if (!valid_id($id) || !is_file(game_path($id))) throw new GameError('Roulette introuvable.');
    $fh = fopen(game_path($id), 'r');
    flock($fh, LOCK_SH);
    $g = json_decode(stream_get_contents($fh), true);
    flock($fh, LOCK_UN);
    fclose($fh);
    if (!is_array($g)) throw new GameError('Roulette illisible.');
    return $g;
}

function game_update(string $id, callable $fn): array
{
    if (!valid_id($id) || !is_file(game_path($id))) throw new GameError('Roulette introuvable.');
    $fh = fopen(game_path($id), 'r+');
    flock($fh, LOCK_EX);
    try {
        $g = json_decode(stream_get_contents($fh), true);
        if (!is_array($g)) throw new GameError('Roulette illisible.');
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
        if ($pl !== null && hash_equals($pl['token'], $token)) return $i;
    }
    return -1;
}

function presence_file(string $id, string $token): string { return DATA_DIR . "/$id." . substr(hash('sha256', $token), 0, 12) . '.p'; }

function touch_presence(array $g, int $seat): void
{
    if ($seat >= 0) @touch(presence_file($g['id'], $g['players'][$seat]['token']));
}

function presence(array $g): array
{
    clearstatcache();
    return array_map(function ($pl) use ($g) {
        if ($pl === null) return false;
        $f = presence_file($g['id'], $pl['token']);
        return is_file($f) && filemtime($f) > time() - 8;
    }, $g['players']);
}

/* ---------- Nettoyage automatique ---------- */

const GAME_TTL = [
    'waiting' => 86400,       // personne n'a rejoint : 1 jour
    'ready'   => 30 * 86400,  // roulette à deux : 30 jours sans activité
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
        $ttl = GAME_TTL[$g['status'] ?? ''] ?? GAME_TTL['waiting'];
        $presence = glob(DATA_DIR . "/$id.*.p") ?: [];
        $last = max([filemtime($f), ...array_map('filemtime', $presence)]);
        if ($last > $now - $ttl) continue;
        @unlink($f);
        foreach ($presence as $p) @unlink($p);
    }
    foreach (glob(DATA_DIR . '/*.p') ?: [] as $f) {
        if (!is_file(DATA_DIR . '/' . strstr(basename($f), '.', true) . '.json')) @unlink($f);
    }
}
