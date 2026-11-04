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
<meta name="theme-color" content="#0a4448">
<title>Six de trop — jeu de cartes en ligne de 2 à 10 joueurs</title>
<meta name="description" content="Jouez en ligne avec vos amis : posez vos cartes sur les quatre rangées, et ne soyez pas celui qui pose la sixième !">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect x='2' y='14' width='96' height='72' rx='14' fill='%230f5c61'/><g fill='%23fbf7ec'><rect x='9' y='30' width='13' height='40' rx='3'/><rect x='24' y='30' width='13' height='40' rx='3'/><rect x='39' y='30' width='13' height='40' rx='3'/><rect x='54' y='30' width='13' height='40' rx='3'/><rect x='69' y='30' width='13' height='40' rx='3'/></g><rect x='82' y='24' width='13' height='40' rx='3' fill='%23e2572b' transform='rotate(12 88 44)'/></svg>">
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
      <span class="mini-card m-1"><b>8</b></span>
      <span class="mini-card m-2"><b>25</b></span>
      <span class="mini-card m-5"><b>44</b></span>
      <span class="mini-card m-7"><b>55</b></span>
    </div>
    <h1 class="logo">Six de trop</h1>
    <p class="tagline">Tout le monde pose une carte en même temps sur quatre rangées… et celui qui pose la sixième ramasse toute la rangée ! De 2 à 10 joueurs.</p>

    <form id="createForm" class="lobby-form">
      <label for="nameInput">Votre pseudo</label>
      <input id="nameInput" name="name" maxlength="20" autocomplete="nickname" placeholder="Ex. : Camille" required>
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
    <a class="brand" href="./" title="Accueil">Six de trop</a>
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
        <a href="./">Accueil de Six de trop</a>
        <a href="../">Tous les jeux</a>
      </div>
    </div>
  </header>

  <main id="table" class="table">
    <section class="opps" id="opps"></section>
    <section class="tapis" id="tapis"></section>
    <section class="board" id="board"></section>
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
    <p class="muted">Envoyez ce lien aux personnes avec qui vous voulez jouer (jusqu'à 10) :</p>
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
    <h2>Règles de Six de trop</h2>
    <p>Le but est de ramasser <strong>le moins de points de pénalité possible</strong>. La partie s'arrête à la fin de la manche où un joueur atteint <strong>66 points ou plus</strong> : celui qui en a le moins l'emporte.</p>
    <h3>Les cartes</h3>
    <p>104 cartes numérotées de 1 à 104. Chacune porte des losanges ◆ : ce sont ses points de pénalité.</p>
    <ul class="values">
      <li><b class="dot m-1"></b><b>1 point</b> la plupart des cartes</li>
      <li><b class="dot m-2"></b><b>2 points</b> 5, 15, 25…</li>
      <li><b class="dot m-3"></b><b>3 points</b> 10, 20, 30…</li>
      <li><b class="dot m-5"></b><b>5 points</b> 11, 22, 33…</li>
      <li><b class="dot m-7"></b><b>7 points</b> le 55</li>
    </ul>
    <h3>Mise en place</h3>
    <ul>
      <li>Chaque joueur reçoit <strong>10 cartes</strong>.</li>
      <li>Quatre cartes sont posées sur la table : chacune commence une <strong>rangée</strong>.</li>
    </ul>
    <h3>Un tour de jeu</h3>
    <ul>
      <li>Tout le monde choisit <strong>en secret et en même temps</strong> une carte de sa main. Touchez une carte, puis « Poser » (ou touchez-la une seconde fois). Tant que tout le monde n'a pas choisi, vous pouvez la reprendre.</li>
      <li>Les cartes sont ensuite révélées et posées <strong>de la plus petite à la plus grande</strong>.</li>
      <li>Chaque carte va au bout de la rangée dont la dernière carte est <strong>la plus proche en dessous</strong> d'elle. Exemple : avec des rangées finissant par 12, 37, 50 et 81, le 45 va après le 37.</li>
    </ul>
    <h3>La sixième carte</h3>
    <ul>
      <li>Une rangée compte au plus 5 cartes. Si votre carte devrait être la <strong>sixième</strong>, vous <strong>ramassez les 5 cartes</strong> de la rangée, et votre carte commence une nouvelle rangée.</li>
    </ul>
    <h3>Une carte trop petite</h3>
    <ul>
      <li>Si votre carte est plus petite que la dernière carte de chaque rangée, elle ne peut aller nulle part : vous <strong>choisissez une rangée</strong>, vous la ramassez, et votre carte la remplace. Choisissez bien celle qui vaut le moins de points !</li>
    </ul>
    <h3>Fin de manche</h3>
    <ul>
      <li>Après 10 tours, les mains sont vides. Chacun compte les points des cartes qu'il a ramassées et les ajoute à son total.</li>
      <li>Si personne n'a atteint 66 points, on redistribue pour une nouvelle manche.</li>
    </ul>
    <h3>Aide de jeu</h3>
    <ul>
      <li>Quand vous touchez une carte, la table vous montre où elle irait si personne ne posait de carte entre la fin de la rangée et la vôtre. Mais les autres jouent en même temps que vous…</li>
    </ul>
  </div>
</div>

<script src="<?= $asset('app.js') ?>"></script>
</body>
</html>
