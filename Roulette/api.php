<?php
declare(strict_types=1);

namespace Roulette;

require __DIR__ . '/lib/game.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function reply(array $data): never
{
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function clean_name(mixed $name): string
{
    $name = trim(preg_replace('/\s+/u', ' ', (string)$name) ?? '');
    $name = mb_substr($name, 0, 20);
    if ($name === '') throw new GameError('Choisissez un pseudo.');
    return $name;
}

try {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') throw new GameError('Méthode non autorisée.');
    $in = json_decode(file_get_contents('php://input') ?: '', true);
    if (!is_array($in)) throw new GameError('Requête invalide.');

    ensure_data_dir();
    cleanup_games();
    $action = (string)($in['action'] ?? '');
    $id = strtoupper((string)($in['game'] ?? ''));
    $token = (string)($in['token'] ?? '');

    switch ($action) {
        case 'create':
            $name = clean_name($in['name'] ?? '');
            $id = new_game_id();
            $token = bin2hex(random_bytes(16));
            $g = new_room($id, $name, $token, clean_selection($in['selected'] ?? null));
            add_event($g, "$name a ouvert la roulette.", 'info', 0);
            game_save_new($g);
            touch_presence($g, 0);
            reply(['game' => $id, 'token' => $token, 'seat' => 0]);

        case 'join':
            $g = game_read($id);
            $seat = seat_of($g, $token);
            if ($seat < 0 && $g['players'][1] === null) {
                $name = clean_name($in['name'] ?? '');
                $token = bin2hex(random_bytes(16));
                $g = game_update($id, function (array &$g) use ($name, $token) {
                    if ($g['players'][1] !== null) throw new GameError('La roulette vient d\'être complétée.');
                    $g['players'][1] = new_player($name, $token);
                    $g['status'] = 'ready';
                    add_event($g, "$name a rejoint la roulette.", 'join', 1);
                });
                $seat = 1;
            }
            touch_presence($g, $seat);
            reply(['game' => $id, 'token' => $seat >= 0 ? $token : '', 'seat' => $seat, 'state' => public_view($g, $seat)]);

        case 'state':
            $g = game_read($id);
            $seat = seat_of($g, $token);
            touch_presence($g, $seat);
            if ((int)($in['v'] ?? 0) === $g['v']) {
                reply(['same' => true, 'v' => $g['v'], 'online' => presence($g), 'now' => now_ms()]);
            }
            reply(['state' => public_view($g, $seat)]);

        case 'toggle':
        case 'select':
        case 'option':
        case 'spin':
        case 'chat':
            $seat = -1;
            $g = game_update($id, function (array &$g) use ($action, $token, $in, &$seat) {
                $seat = seat_of($g, $token);
                if ($seat < 0) throw new GameError('Vous ne participez pas à cette roulette.');
                match ($action) {
                    'toggle' => act_toggle($g, $seat, (string)($in['dir'] ?? ''), (bool)($in['on'] ?? false)),
                    'select' => act_select($g, $seat, $in['games'] ?? []),
                    'option' => act_option($g, $seat, (bool)($in['noRepeat'] ?? true)),
                    'spin' => act_spin($g, $seat),
                    'chat' => act_chat($g, $seat, (string)($in['text'] ?? '')),
                };
            });
            touch_presence($g, $seat);
            reply(['state' => public_view($g, $seat)]);

        default:
            throw new GameError('Action inconnue.');
    }
} catch (GameError $e) {
    reply(['error' => $e->getMessage()]);
} catch (\Throwable $e) {
    http_response_code(500);
    error_log('[roulette] ' . $e);
    reply(['error' => 'Erreur interne du serveur.']);
}
