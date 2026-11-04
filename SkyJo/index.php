<?php
declare(strict_types=1);
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
if (!str_ends_with($path, '/') && !str_ends_with($path, '.php')) {
    $query = $_SERVER['QUERY_STRING'] ?? '';
    header('Location: ' . $path . '/' . ($query !== '' ? "?$query" : ''), true, 301);
    exit;
}
$gameId = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string)($_GET['g'] ?? '')));
$asset = fn(string $f) => "assets/$f?v=" . filemtime(__DIR__ . "/assets/$f");
?><!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#1b3a86">
<title>Skyjo — jeu de cartes en ligne de 2 à 8 joueurs</title>
<meta name="description" content="Jouez au Skyjo en ligne avec vos amis : échangez vos cartes, annulez vos colonnes et visez le plus petit score.">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect x='2' y='12' width='96' height='76' rx='14' fill='%231b3a86'/><g fill='%23fbf7ec'><rect x='10' y='20' width='16' height='17' rx='3'/><rect x='31' y='20' width='16' height='17' rx='3'/><rect x='52' y='20' width='16' height='17' rx='3'/><rect x='73' y='20' width='16' height='17' rx='3'/><rect x='10' y='42' width='16' height='17' rx='3'/><rect x='52' y='42' width='16' height='17' rx='3'/><rect x='73' y='42' width='16' height='17' rx='3'/><rect x='10' y='64' width='16' height='17' rx='3'/><rect x='31' y='64' width='16' height='17' rx='3'/><rect x='52' y='64' width='16' height='17' rx='3'/><rect x='73' y='64' width='16' height='17' rx='3'/></g><rect x='31' y='42' width='16' height='17' rx='3' fill='%232a9d55'/></svg>">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=Playfair+Display:ital,wght@0,700;0,800;1,700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="<?= $asset('style.css') ?>">
</head>
<body data-game="<?= htmlspecialchars($gameId) ?>">

<!-- ============ ACCUEIL ============ -->
<div id="lobby" class="lobby" hidden>
  <a class="site-link" href="../">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>Tous les jeux
  </a>
  <div class="lobby-card">
    <div class="lobby-deco" aria-hidden="true">
      <span class="mini-card t-neg">−2</span>
      <span class="mini-card t-zero">0</span>
      <span class="mini-card t-low">4</span>
      <span class="mini-card t-high">12</span>
    </div>
    <h1 class="logo">Skyjo</h1>
    <p class="tagline">12 cartes cachées, obtenez le plus petit score possible ! Échangez, retournez et éliminez des colonnes de 3 cartes identiques. De 2 à 8 joueurs.</p>

    <form id="createForm" class="lobby-form">
      <label for="nameInput">Votre pseudo</label>
      <input id="nameInput" name="name" maxlength="20" autocomplete="nickname" placeholder="Ex. : Lucas" required>
      <button class="btn btn-gold btn-lg" type="submit">Créer une partie</button>
    </form>

    <div class="sep"><span>ou rejoindre avec un code</span></div>

    <form id="joinCodeForm" class="join-row">
      <input id="codeInput" maxlength="6" placeholder="CODE" autocomplete="off" spellcheck="false" aria-label="Code de la partie">
      <button class="btn btn-ghost" type="submit">Rejoindre</button>
    </form>

    <button class="link-btn" type="button" data-open="rulesModal">Comment jouer ?</button>
  </div>
</div>

<!-- ============ PARTIE ============ -->
<div id="app" class="app" hidden>
  <header class="topbar">
    <a class="brand" href="./" title="Accueil">Skyjo</a>
    <div class="status-pill" id="statusPill"></div>
    <div class="top-actions">
      <button class="icon-btn" id="scoresBtn" title="Scores" aria-label="Scores">
        <svg viewBox="0 0 24 24"><path d="M5 20V10M12 20V4M19 20v-7"/></svg>
      </button>
      <button class="icon-btn" id="shareBtn" title="Inviter des amis" aria-label="Inviter des amis">
        <svg viewBox="0 0 24 24"><path d="M10 14a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5M14 10a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5"/></svg>
      </button>
      <button class="icon-btn" id="chatBtn" title="Discussion" aria-label="Discussion">
        <svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>
        <span class="badge" id="chatBadge" hidden></span>
      </button>
      <button class="icon-btn" id="soundBtn" title="Son" aria-label="Activer/couper le son">
        <svg viewBox="0 0 24 24"><path d="M11 5 6 9H3v6h3l5 4V5z"/><path class="wave" d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/><path class="mute" d="m16 9 6 6m0-6-6 6"/></svg>
      </button>
      <button class="icon-btn" data-open="rulesModal" title="Règles" aria-label="Règles">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01"/></svg>
      </button>
      <button class="icon-btn" id="menuBtn" title="Menu" aria-label="Menu">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/></svg>
      </button>
      <div class="menu" id="menu" hidden>
        <button id="leaveBtn">Quitter la partie</button>
        <a href="./">Accueil du Skyjo</a>
        <a href="../">Tous les jeux</a>
      </div>
    </div>
  </header>

  <main id="table" class="table">
    <section class="opps" id="opps"></section>
    <section class="center" id="center"></section>
    <section class="mine" id="mine"></section>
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
    <h2>Rejoindre la partie</h2>
    <p class="muted" id="joinInfo"></p>
    <label for="joinName">Votre pseudo</label>
    <input id="joinName" maxlength="20" autocomplete="nickname" required>
    <button class="btn btn-gold btn-lg" type="submit">S'asseoir à la table</button>
    <button class="link-btn" type="button" id="watchBtn">Regarder seulement</button>
  </form>
</div>

<div class="modal" id="waitModal" hidden>
  <div class="modal-box center">
    <div class="spinner-cards" aria-hidden="true"><span></span><span></span><span></span></div>
    <h2>La table se remplit</h2>
    <ul class="seat-list" id="seatList"></ul>
    <p class="muted">Envoyez ce lien aux personnes avec qui vous voulez jouer (jusqu'à 8) :</p>
    <div class="share-box">
      <input id="shareLink" readonly>
      <button class="btn btn-gold" id="copyLink">Copier</button>
    </div>
    <p class="muted small">Code de la partie : <strong class="code" id="shareCode"></strong></p>
    <button class="btn btn-gold btn-lg" id="startBtn">Lancer la partie</button>
    <p class="muted small" id="waitHint"></p>
  </div>
</div>

<div class="modal" id="scoreModal" hidden data-dismiss>
  <div class="modal-box center score-box">
    <button class="icon-btn sm close" data-close aria-label="Fermer">✕</button>
    <div class="trophy" id="scoreIcon"></div>
    <h2 id="scoreTitle"></h2>
    <p class="muted" id="scoreText"></p>
    <div class="score-wrap"><table class="score-table" id="scoreTable"></table></div>
    <button class="btn btn-gold btn-lg" id="nextBtn">Manche suivante</button>
    <button class="link-btn" type="button" data-close>Voir la table</button>
  </div>
</div>

<div class="modal" id="rulesModal" hidden data-dismiss>
  <div class="modal-box rules">
    <button class="icon-btn sm close" data-close aria-label="Fermer">✕</button>
    <h2>Règles du Skyjo</h2>
    <p>Le but est d'avoir <strong>le moins de points possible</strong> au fil des manches. La partie prend fin dès qu'un joueur atteint <strong>100 points ou plus</strong>. Celui qui totalise le moins de points l'emporte !</p>
    <h3>Les cartes (150 au total)</h3>
    <ul class="values">
      <li><b class="dot t-neg"></b><b>−2 et −1</b> (5 de -2, 10 de -1)</li>
      <li><b class="dot t-zero"></b><b>0</b> (15 cartes)</li>
      <li><b class="dot t-low"></b><b>1 à 4</b> (10 de chaque)</li>
      <li><b class="dot t-mid"></b><b>5 à 8</b> (10 de chaque)</li>
      <li><b class="dot t-high"></b><b>9 à 12</b> (10 de chaque)</li>
    </ul>
    <h3>Mise en place & début</h3>
    <ul>
      <li>Chaque joueur dispose d'une grille de <strong>12 cartes cachées</strong> (3 lignes de 4 colonnes).</li>
      <li>Pour démarrer la manche, chacun <strong>retourne 2 cartes</strong> au choix.</li>
    </ul>
    <h3>Déroulement d'un tour</h3>
    <ul>
      <li>Soit vous prenez la carte visible de la <strong>défausse</strong> et l'échangez avec une carte de votre grille (visible ou cachée).</li>
      <li>Soit vous <strong>piochez</strong> une carte cachée : vous pouvez l'échanger avec une carte de votre grille, OU bien la jeter directement dans la défausse et <strong>retourner une carte cachée</strong> de votre grille.</li>
    </ul>
    <h3>Éliminer une colonne (3 cartes identiques)</h3>
    <ul>
      <li>Si vous alignez <strong>3 cartes identiques verticalement</strong> dans une même colonne (toutes les 3 retournées face visible), cette colonne entière est <strong>éliminée et défaussée</strong> ! Elle ne vous rapporte plus aucun point.</li>
    </ul>
    <h3>Fin d'une manche & Décompte</h3>
    <ul>
      <li>Dès qu'un joueur a <strong>retourné toutes ses cartes</strong> (ou éliminé ses cartes), chaque autre joueur joue un <strong>dernier tour</strong>.</li>
      <li>Toutes les cartes restantes sont alors révélées.</li>
      <li><strong>Doublement du score :</strong> Si le joueur ayant terminé la manche n'a pas <em>strictement</em> le score le plus bas de la manche, ses points positifs pour cette manche sont <strong>doublés</strong>.</li>
    </ul>
  </div>
</div>

<script src="<?= $asset('app.js') ?>"></script>
</body>
</html>