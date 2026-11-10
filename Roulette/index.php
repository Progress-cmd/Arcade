<?php
declare(strict_types=1);
// Sans « / » final (…/Roulette), les chemins relatifs (assets/, api.php) pointeraient vers le dossier parent
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
if (!str_ends_with($path, '/') && !str_ends_with($path, '.php')) {
    $query = $_SERVER['QUERY_STRING'] ?? '';
    header('Location: ' . $path . '/' . ($query !== '' ? "?$query" : ''), true, 301);
    exit;
}
require __DIR__ . '/lib/game.php';
$gameId = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string)($_GET['g'] ?? '')));
$asset = fn(string $f) => "assets/$f?v=" . filemtime(__DIR__ . "/assets/$f");
$catalog = array_values(Roulette\catalog());
?><!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#5a3210">
<title>La Roulette — tirez au sort votre prochain jeu</title>
<meta name="description" content="Choisissez vos jeux, faites tourner la roue à deux, et la partie tirée au sort se lance toute seule.">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><circle cx='50' cy='54' r='42' fill='%236b3a12'/><circle cx='50' cy='54' r='36' fill='%23137076'/><path d='M50 54V18a36 36 0 0 1 31 18z' fill='%23c2302f'/><path d='M50 54l31-18a36 36 0 0 1 0 36z' fill='%233d3488'/><path d='M50 54l31 18a36 36 0 0 1-31 18z' fill='%231f7d4e'/><path d='M50 54v36a36 36 0 0 1-31-18z' fill='%23185a9d'/><circle cx='50' cy='54' r='8' fill='%23f4c430'/><path d='M40 4h20L50 22z' fill='%23f4c430'/></svg>">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=Playfair+Display:ital,wght@0,700;0,800;1,700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="<?= $asset('style.css') ?>">
</head>
<body data-game="<?= htmlspecialchars($gameId) ?>">
<script type="application/json" id="catalog"><?= json_encode($catalog, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP) ?></script>

<!-- ============ ACCUEIL ============ -->
<div id="lobby" class="lobby" hidden>
  <a class="site-link" href="../">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>Tous les jeux
  </a>
  <div class="lobby-card">
    <div class="lobby-deco" aria-hidden="true"><span class="mini-wheel"><i></i></span><span class="mini-ptr"></span></div>
    <h1 class="logo">La Roulette</h1>
    <p class="tagline">Vous ne savez pas à quoi jouer&nbsp;? Choisissez vos jeux, faites tourner la roue… et la partie tirée au sort se lance toute seule pour vous deux.</p>

    <button class="btn btn-gold btn-lg resume-btn" type="button" id="resumeBtn" hidden></button>

    <form id="createForm" class="lobby-form">
      <label for="nameInput">Votre pseudo</label>
      <input id="nameInput" name="name" maxlength="20" autocomplete="nickname" placeholder="Ex. : Camille" required>
      <button class="btn btn-gold btn-lg" type="submit" id="createBtn">Ouvrir une roulette</button>
    </form>

    <div class="sep"><span>ou rejoindre avec un code</span></div>

    <form id="joinCodeForm" class="join-row">
      <input id="codeInput" maxlength="6" placeholder="CODE" autocomplete="off" spellcheck="false" aria-label="Code de la roulette">
      <button class="btn btn-ghost" type="submit">Rejoindre</button>
    </form>

    <button class="link-btn" type="button" data-open="rulesModal">Comment ça marche ?</button>
  </div>
</div>

<!-- ============ ROULETTE ============ -->
<div id="app" class="app" hidden>
  <header class="topbar">
    <a class="brand" href="./" title="Accueil">La Roulette</a>
    <div class="status-pill" id="statusPill"></div>
    <div class="top-actions">
      <button class="icon-btn" id="shareBtn" title="Inviter votre partenaire" aria-label="Inviter votre partenaire">
        <svg viewBox="0 0 24 24"><path d="M10 14a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5M14 10a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5"/></svg>
      </button>
      <button class="icon-btn" id="chatBtn" title="Discussion" aria-label="Discussion">
        <svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>
        <span class="badge" id="chatBadge" hidden></span>
      </button>
      <button class="icon-btn" id="soundBtn" title="Son" aria-label="Activer/couper le son">
        <svg viewBox="0 0 24 24"><path d="M11 5 6 9H3v6h3l5 4V5z"/><path class="wave" d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/><path class="mute" d="m16 9 6 6m0-6-6 6"/></svg>
      </button>
      <button class="icon-btn" data-open="rulesModal" title="Comment ça marche ?" aria-label="Comment ça marche ?">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01"/></svg>
      </button>
      <button class="icon-btn" id="menuBtn" title="Menu" aria-label="Menu">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/></svg>
      </button>
      <div class="menu" id="menu" hidden>
        <a href="./">Accueil de la Roulette</a>
        <a href="../">Tous les jeux</a>
      </div>
    </div>
  </header>

  <main id="table" class="table">
    <section class="stage">
      <div class="wheel-wrap" id="wheelWrap">
        <svg class="wheel" id="wheel" viewBox="-110 -110 220 220" aria-hidden="true">
          <defs>
            <radialGradient id="shade" r="0.5">
              <stop offset="0" stop-color="#000" stop-opacity=".35"/>
              <stop offset=".35" stop-color="#000" stop-opacity="0"/>
              <stop offset=".86" stop-color="#fff" stop-opacity=".1"/>
              <stop offset="1" stop-color="#000" stop-opacity=".25"/>
            </radialGradient>
            <radialGradient id="rim" r="0.5">
              <stop offset=".9" stop-color="#8a4f19"/>
              <stop offset=".96" stop-color="#5a3210"/>
              <stop offset="1" stop-color="#2b1405"/>
            </radialGradient>
            <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="rgba(20,10,4,.55)"/><rect width="2.2" height="6" fill="rgba(255,255,255,.12)"/>
            </pattern>
          </defs>
          <circle r="108" fill="url(#rim)"/>
          <circle r="99.5" fill="none" stroke="#f4c430" stroke-width="2"/>
          <g id="wheelRot"></g>
        </svg>
        <span class="pointer" id="pointer" aria-hidden="true"></span>
        <button class="hub" id="hubBtn" type="button" aria-label="Lancer la roulette"><span>?</span></button>
      </div>
      <button class="btn btn-gold btn-lg spin-btn" id="spinBtn" type="button">Lancer la roulette&nbsp;!</button>
      <p class="spin-hint" id="spinHint"></p>
    </section>

    <section class="panel">
      <div class="box" id="playersBox">
        <ul class="duo" id="duo"></ul>
        <div class="invite" id="invite" hidden>
          <p>Envoyez ce lien à votre partenaire&nbsp;:</p>
          <div class="share-box">
            <input id="shareLink" readonly aria-label="Lien de la roulette">
            <button class="btn btn-gold" id="copyLink" type="button">Copier</button>
          </div>
          <p class="small">Code&nbsp;: <strong class="code" id="shareCode"></strong> · vous pouvez déjà choisir les jeux en attendant.</p>
        </div>
      </div>

      <div class="box">
        <div class="box-head">
          <h2>Jeux sur la roue <span class="count" id="selCount"></span></h2>
          <div class="box-tools">
            <button class="chip-btn" type="button" id="allBtn">Tous</button>
            <button class="chip-btn" type="button" id="noneBtn">Aucun</button>
          </div>
        </div>
        <ul class="pick-list" id="pickList"></ul>
        <label class="opt">
          <input type="checkbox" id="noRepeat">
          <span class="sw-toggle" aria-hidden="true"></span>
          <span>Ne pas retomber sur le dernier jeu tiré</span>
        </label>
      </div>

      <div class="box" id="historyBox" hidden>
        <div class="box-head"><h2>Derniers tirages</h2></div>
        <ul class="history" id="history"></ul>
      </div>
    </section>
  </main>

  <div id="toasts" class="toasts" aria-live="polite"></div>

  <aside id="chat" class="chat" hidden>
    <div class="chat-head"><strong>Discussion</strong><button class="icon-btn sm" id="chatClose" aria-label="Fermer">✕</button></div>
    <div class="chat-log" id="chatLog"></div>
    <form class="chat-form" id="chatForm">
      <input id="chatInput" maxlength="200" placeholder="Votre message…" autocomplete="off">
      <button class="btn btn-gold" type="submit">Envoyer</button>
    </form>
  </aside>
</div>

<!-- ============ FENÊTRES ============ -->
<div class="modal" id="joinModal" hidden>
  <form class="modal-box" id="joinForm">
    <h2>Rejoindre la roulette</h2>
    <p class="muted" id="joinInfo"></p>
    <label for="joinName">Votre pseudo</label>
    <input id="joinName" maxlength="20" autocomplete="nickname" required>
    <button class="btn btn-gold btn-lg" type="submit">Je joue&nbsp;!</button>
    <button class="link-btn" type="button" id="watchBtn">Regarder seulement</button>
  </form>
</div>

<div class="modal" id="resultModal" hidden>
  <div class="modal-box center result-box">
    <div class="result-badge" id="resultBadge"></div>
    <h2 id="resultTitle"></h2>
    <p class="muted" id="resultText"></p>
    <div class="countdown" id="countdown" hidden><i id="countBar"></i></div>
    <button class="btn btn-gold btn-lg" type="button" id="goBtn"></button>
    <button class="link-btn" type="button" id="stayBtn">Rester sur la roulette</button>
  </div>
</div>

<div class="modal" id="rulesModal" hidden data-dismiss>
  <div class="modal-box rules">
    <button class="icon-btn sm close" data-close aria-label="Fermer">✕</button>
    <h2>Comment ça marche&nbsp;?</h2>
    <p>La Roulette tire au sort, à votre place, le jeu de votre prochaine partie à deux… et la lance toute seule.</p>
    <h3>Pour commencer</h3>
    <ul>
      <li>Ouvrez une roulette avec votre pseudo, puis envoyez le lien (ou le code) à votre partenaire.</li>
      <li>La roulette se joue à <strong>deux</strong>. Les visiteurs suivants peuvent regarder la roue tourner.</li>
    </ul>
    <h3>Choisir les jeux en lice</h3>
    <ul>
      <li>Touchez un jeu de la liste pour l'ajouter à la roue ou l'en retirer. Les boutons <strong>Tous</strong> et <strong>Aucun</strong> cochent ou décochent tout d'un coup.</li>
      <li>La sélection est commune&nbsp;: votre partenaire voit vos changements, et inversement. Elle est retenue pour vos prochaines roulettes.</li>
      <li>Avec l'option <strong>«&nbsp;Ne pas retomber sur le dernier jeu tiré&nbsp;»</strong>, la roue ne peut pas s'arrêter deux fois de suite sur le même jeu (sa case apparaît hachurée).</li>
    </ul>
    <h3>Tourner la roue</h3>
    <ul>
      <li>Quand vous êtes deux, l'un ou l'autre touche <strong>«&nbsp;Lancer la roulette&nbsp;!&nbsp;»</strong> (ou le centre de la roue). Le tirage est fait par le serveur&nbsp;: chacun voit la roue s'arrêter sur la même case.</li>
      <li>La partie du jeu tiré est aussitôt créée et lancée, avec vous deux à la table. Quelques secondes après l'arrêt de la roue, chacun est emmené directement à la partie. Touchez <strong>«&nbsp;Rester sur la roulette&nbsp;»</strong> pour attendre un peu.</li>
      <li>Les derniers tirages restent dans la liste <strong>Derniers tirages</strong>&nbsp;: touchez-en un pour retourner à sa partie.</li>
    </ul>
    <h3>Et après&nbsp;?</h3>
    <ul>
      <li>Une fois la partie finie, revenez sur votre roulette (avec le lien, ou «&nbsp;Reprendre ma roulette&nbsp;» sur l'accueil de la Roulette) pour tirer le jeu suivant.</li>
    </ul>
  </div>
</div>

<script src="<?= $asset('app.js') ?>"></script>
</body>
</html>
