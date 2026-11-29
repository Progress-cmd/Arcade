/* Skyjo — client : rendu de la table, interactions, synchronisation. */
(() => {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const COLS = 4;
  const num = (v) => String(v).replace('-', '−');
  const value = (c) => c.v;
  const cardName = (c) => `Carte ${num(c.v)}`;
  
  // Couleurs Skyjo officielles :
  // Négatives (-2, -1) : Bleu / Violet
  // 0 : Cyan / Bleu clair
  // 1 à 4 : Vert
  // 5 à 8 : Jaune / Orange
  // 9 à 12 : Rouge
  const tier = (c) => (c.v < 0 ? 'neg' : c.v === 0 ? 'zero' : c.v <= 4 ? 'low' : c.v <= 8 ? 'mid' : 'high');
  const plural = (n, w) => `${n} ${w}${Math.abs(n) > 1 ? 's' : ''}`;
  const pts = (n) => plural(n, 'point');

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { } },
    del(k) { try { localStorage.removeItem(k); } catch { } },
  };

  const S = {
    game: document.body.dataset.game || '',
    token: '',
    seat: -1,
    st: null,
    v: 0,
    busy: false,
    pick: null,
    lastEvent: null, lastChat: null, unread: 0,
    scoreSeen: -1, autoScore: false,
    pollTimer: null,
    wide: false,
    sound: store.get('skyjo.sound') !== 'off',
  };

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  /* ====================================================================
     Réseau
     ==================================================================== */

  async function api(action, data = {}) {
    const res = await fetch('api.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, game: S.game, token: S.token, ...data }),
    });
    let j;
    try { j = await res.json(); } catch { throw new Error('Réponse invalide du serveur.'); }
    if (j.error) throw new Error(j.error);
    return j;
  }

  async function poll() {
    clearTimeout(S.pollTimer);
    if (!S.busy) {
      try {
        const j = await api('state', { v: S.v });
        if (j.same) updateOnline(j.online);
        else applyState(j.state);
      } catch (e) { }
    }
    S.pollTimer = setTimeout(poll, document.hidden ? 4000 : 900);
  }

  async function action(name, data = {}) {
    if (S.busy) return false;
    S.busy = true;
    try {
      const j = await api(name, data);
      S.busy = false;
      applyState(j.state, true);
      return true;
    } catch (e) {
      S.busy = false;
      toast(e.message, 'error');
      sound('error');
      return false;
    }
  }

  /* ====================================================================
     Démarrage
     ==================================================================== */

  function showLobby(error) {
    $('#lobby').hidden = false;
    $('#app').hidden = true;
    $('#nameInput').value = store.get('skyjo.name') || '';
    if (error) toast(error, 'error');
  }

  $('#createForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#nameInput').value.trim();
    if (!name) return;
    store.set('skyjo.name', name);
    const btn = e.submitter || $('#createForm button');
    btn.disabled = true;
    try {
      const j = await api('create', { name });
      store.set('skyjo.t.' + j.game, j.token);
      location.href = '?g=' + j.game;
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });

  $('#joinCodeForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const code = $('#codeInput').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length === 6) location.href = '?g=' + code;
    else toast('Le code fait 6 caractères.', 'error');
  });

  async function enterGame() {
    S.token = store.get('skyjo.t.' + S.game) || '';
    $('#app').hidden = false;
    let j;
    try {
      j = await api('state', { v: 0 });
    } catch (e) {
      showLobby(e.message);
      return;
    }
    const st = j.state;
    applyState(st);
    if (st.seat < 0 && st.status === 'waiting' && st.players.length < 8) {
      $('#joinInfo').textContent = `${st.players[0].name} vous invite à une partie de Skyjo.`;
      $('#joinName').value = store.get('skyjo.name') || '';
      $('#joinModal').hidden = false;
      $('#joinName').focus();
      return;
    }
    poll();
  }

  $('#joinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#joinName').value.trim();
    if (!name) return;
    store.set('skyjo.name', name);
    try {
      const j = await api('join', { name });
      if (j.seat >= 0) {
        S.token = j.token;
        store.set('skyjo.t.' + S.game, j.token);
      } else {
        toast('La partie a déjà commencé : vous la regardez en spectateur.', 'info');
      }
      $('#joinModal').hidden = true;
      applyState(j.state);
      poll();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('#watchBtn').addEventListener('click', () => {
    $('#joinModal').hidden = true;
    poll();
  });

  /* ====================================================================
     Application d'un nouvel état
     ==================================================================== */

  function applyState(st, fromAction = false) {
    if (S.st && st.v < S.v) return;
    if (S.busy && !fromAction) return;
    const prev = S.st;
    S.st = st;
    S.v = st.v;
    S.seat = st.seat;
    if (!myTurn() || (S.pick === 'discard' && st.held) || (S.pick === 'drop' && !st.held)) S.pick = null;

    layout(false);
    render();
    handleEvents(st.events, !prev);
    handleChat(st.chat, !prev);
    handleModals(!prev);
    if (prev && st.lastMove && JSON.stringify(st.lastMove) !== JSON.stringify(prev.lastMove) && st.lastMove.p !== S.seat) {
      sound(st.lastMove.kind === 'draw' ? 'draw' : st.lastMove.kind === 'flip' ? 'flip' : 'card');
    }
  }

  function updateOnline(online) {
    if (!S.st) return;
    S.st.online = online;
    document.querySelectorAll('.opp').forEach((c) => c.classList.toggle('offline', !online[+c.dataset.p]));
  }

  /* ====================================================================
     Règles
     ==================================================================== */

  const V = () => S.st;
  const me = () => (V() && S.seat >= 0 ? V().players[S.seat] : null);
  const playing = () => V() && V().status === 'playing' && me() && !me().out;
  const revealing = () => playing() && V().phase === 'reveal';
  const myTurn = () => playing() && V().phase === 'turn' && V().turn === S.seat;
  const flippedCount = (pl) => pl.grid.filter((cell) => cell && cell.c).length;
  const mustFlip = () => revealing() && flippedCount(me()) < 2;

  function targets() {
    const grid = me() ? me().grid : [];
    if (mustFlip() || (myTurn() && S.pick === 'drop')) return grid.map((cell) => cell && !cell.c);
    if (myTurn() && (V().held || S.pick === 'discard')) return grid.map((cell) => cell !== null);
    return grid.map(() => false);
  }

  /* ====================================================================
     Rendu
     ==================================================================== */

  const table = $('#table');

  function cardEl(c) {
    const n = el('div', 'card t-' + tier(c));
    n.dataset.id = c.id;
    const V = num(c.v);
    n.innerHTML = `<span class="ci tl">${V}</span><span class="pip"><b>${V}</b></span><span class="ci br">${V}</span>`
      + `<span class="face">${V}</span>`;
    n.title = `${cardName(c)} (${pts(value(c))})`;
    return n;
  }

  const backEl = () => el('div', 'card back');
  const AVATAR = ['#3b74c4', '#cf3b4d', '#2a9d55', '#d59a12', '#8b4fd1', '#1aa3a3', '#e06d1b', '#3b92c4'];

  function avatarEl(pl, p) {
    const av = el('div', 'avatar', pl.name.charAt(0).toUpperCase());
    av.style.setProperty('--av', AVATAR[p % AVATAR.length]);
    av.append(el('span', 'dot'));
    return av;
  }

  function gridEl(pl, p, tg) {
    const g = el('div', 'grid');
    pl.grid.forEach((cell, i) => {
      const box = el('div', 'cell');
      box.dataset.loc = `cell:${p}:${i}`;
      if (cell === null) {
        box.classList.add('removed');
      } else if (cell.c) {
        const c = cardEl(cell.c);
        box.append(c);
      } else {
        box.append(backEl());
      }
      if (tg && tg[i]) box.classList.add('target');
      g.append(box);
    });
    return g;
  }

  function renderOpps() {
    const v = V();
    const box = $('#opps');
    box.innerHTML = '';
    v.players.forEach((pl, p) => {
      if (p === S.seat) return;
      const o = el('div', 'opp');
      o.dataset.p = p;
      o.classList.toggle('active', v.status === 'playing' && v.phase === 'turn' && v.turn === p);
      o.classList.toggle('out', pl.out);
      o.classList.toggle('offline', !(v.online && v.online[p]));
      o.classList.toggle('winner', v.status === 'finished' && v.winners.includes(p));
      const top = el('div', 'opp-top');
      top.dataset.loc = 'seat:' + p;
      top.append(avatarEl(pl, p), el('div', 'name', pl.name));
      if (v.closer === p) top.append(el('span', 'flag', '⛳'));
      if (!pl.out && v.status !== 'waiting') top.append(el('span', 'nb', String(pl.shown)));
      o.append(top);
      if (pl.out) o.append(el('div', 'opp-meta', 'a quitté'));
      else if (v.status !== 'waiting') {
        o.append(gridEl(pl, p));
        o.append(el('div', 'opp-meta', `total ${pl.score}`));
      }
      o.title = pl.out ? pl.name : `${pl.name} : ${pts(pl.shown)} visibles, ${pts(pl.score)} au total`;
      box.append(o);
    });
    box.hidden = !box.children.length;
  }

  function renderCenter() {
    const v = V();
    const box = $('#center');
    box.innerHTML = '';
    if (v.status === 'waiting') return;
    const turn = myTurn();

    const deck = el('div', 'slot deck');
    deck.dataset.loc = 'deck';
    deck.dataset.label = 'Vide';
    if (v.deck) {
      if (v.deck > 1) deck.append(el('div', 'card back under'));
      deck.append(backEl(), el('span', 'count', String(v.deck)));
    } else deck.classList.add('empty');
    if (turn && !v.held) deck.classList.add('movable');
    deck.title = `Pioche : ${plural(v.deck, 'carte')}`;
    const dw = el('div', 'bwrap');
    dw.append(deck, el('span', 'need', 'Pioche'));

    const pile = el('div', 'slot discard');
    pile.dataset.loc = 'discard';
    pile.dataset.label = 'Défausse';
    if (v.under) {
      const u = cardEl(v.under);
      u.classList.add('under');
      pile.append(u);
    }
    if (v.top) {
      const t = cardEl(v.top);
      if (S.pick === 'discard') t.classList.add('selected');
      pile.append(t);
    } else pile.classList.add('empty');
    if (turn && (v.held ? S.pick !== 'drop' : v.top)) pile.classList.add('movable');
    if (S.pick === 'drop') pile.classList.add('drop');
    const pw = el('div', 'bwrap');
    pw.append(pile, el('span', 'need', S.pick === 'drop' ? 'Jetée ici' : 'Défausse'));

    const held = el('div', 'slot held');
    held.dataset.loc = 'held';
    held.dataset.label = 'Main';
    if (v.held) {
      const h = cardEl(v.held);
      if (S.pick === 'drop') h.classList.add('dropping');
      held.append(h);
    } else held.classList.add('empty');
    const hw = el('div', 'bwrap');
    const who = v.held && v.status === 'playing' ? (v.turn === S.seat ? 'Votre carte' : v.players[v.turn].name) : 'Piochée';
    hw.append(held, el('span', 'need', who));

    box.append(dw, pw, hw);
  }

  function renderMine() {
    const v = V();
    const box = $('#mine');
    box.innerHTML = '';
    const pl = me();
    if (!pl || pl.out || v.status === 'waiting') { box.hidden = true; return; }
    box.hidden = false;

    const bar = el('div', 'actions');
    let hint = '', wait = false;
    if (v.status === 'finished') { hint = `Cette manche : ${pts(pl.last ?? pl.shown)}`; wait = true; }
    else if (v.phase === 'reveal') {
      const left = 2 - flippedCount(pl);
      if (left > 0) hint = left === 2 ? 'Retournez 2 cartes de votre grille' : 'Retournez encore une carte';
      else { hint = 'En attente des autres joueurs…'; wait = true; }
    } else if (myTurn()) {
      if (S.pick === 'drop') hint = 'Touchez une carte cachée à retourner';
      else if (S.pick === 'discard') hint = 'Touchez la carte de votre grille à remplacer';
      else if (v.held) hint = 'Échangez la carte piochée, ou jetez-la sur la défausse';
      else hint = 'Piochez, ou prenez la carte de la défausse';
    } else {
      const who = v.players[v.turn].name;
      hint = v.held ? `${who} a pioché…` : `Tour de ${who}…`;
      wait = true;
    }
    if (v.status === 'playing' && v.closer !== null) bar.append(el('span', 'last-turn', v.closer === S.seat ? 'Vous avez fini' : 'Dernier tour'));
    bar.append(el('span', 'hint' + (wait ? ' wait' : ''), hint));
    if (S.pick && myTurn()) {
      const b = el('button', 'btn btn-ghost-light btn-small', 'Annuler');
      b.onclick = () => { S.pick = null; render(); };
      bar.append(b);
    }

    const grid = gridEl(pl, S.seat, v.status === 'playing' ? targets() : null);
    grid.classList.add('me');
    const sum = el('div', 'my-sum');
    sum.append(el('span', 'nb', String(pl.shown)), el('span', '', v.status === 'finished' ? 'manche' : 'visibles'));
    sum.append(el('span', 'tot', `total ${pl.score}`));
    if (v.closer === S.seat) sum.append(el('span', 'flag', '⛳'));
    const zone = el('div', 'my-zone');
    zone.append(grid, sum);
    box.append(bar, zone);
  }

  function renderTopbar() {
    const v = V();
    let text = '', mine = false;
    if (v.status === 'waiting') text = 'En attente des joueurs…';
    else if (v.status === 'finished') text = winnersText(v);
    else if (mustFlip()) { mine = true; text = `Manche ${v.round} · Retournez 2 cartes`; }
    else if (v.phase === 'reveal') text = `Manche ${v.round} · Chacun retourne 2 cartes`;
    else if (myTurn()) { mine = true; text = `Manche ${v.round} · À vous de jouer`; }
    else text = `Manche ${v.round} · Tour de ${v.players[v.turn].name}`;
    const pill = $('#statusPill');
    pill.innerHTML = '';
    pill.append(el('span', mine ? 'mine' : '', text));
  }

  function winnersText(v) {
    if (!v.winners.length) return 'Partie terminée';
    const names = v.winners.map((p) => (p === S.seat ? 'Vous' : v.players[p].name));
    if (!v.lastResult) return v.winners[0] === S.seat ? 'Vous avez gagné !' : names[0] + ' gagne !';
    const what = v.over ? 'la partie' : `la manche ${v.round}`;
    if (names.length === 1) return v.winners[0] === S.seat ? `Vous gagnez ${what} !` : `${names[0]} gagne ${what} !`;
    return `${names.join(' et ')} : égalité pour ${what}`;
  }

  function render() {
    if (!S.st) return;
    const snap = snapshot();
    renderTopbar();
    renderOpps();
    renderCenter();
    renderMine();
    animateFrom(snap);
  }

  function snapshot() {
    const m = new Map();
    table.querySelectorAll('.card[data-id]').forEach((n) => m.set(n.dataset.id, n.getBoundingClientRect()));
    return m;
  }

  function animateFrom(snap) {
    if (!snap.size) return;
    const lm = V().lastMove;
    table.querySelectorAll('.card[data-id]').forEach((n) => {
      let r0 = snap.get(n.dataset.id);
      const fresh = !r0;
      if (!r0) {
        let src = null;
        if (n.closest('[data-loc="held"]')) src = 'deck';
        else if (lm && lm.out === n.dataset.id) src = `cell:${lm.p}:${lm.pos}`;
        const s = src && table.querySelector(`[data-loc="${src}"]`);
        if (s) r0 = s.getBoundingClientRect();
        else if (n.closest('.cell')) { n.classList.add('flip'); return; }
      }
      if (!r0) return;
      const r1 = n.getBoundingClientRect();
      const dx = r0.left + r0.width / 2 - (r1.left + r1.width / 2);
      const dy = r0.top + r0.height / 2 - (r1.top + r1.height / 2);
      const k = r0.width / r1.width;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(k - 1) < 0.02) return;
      n.animate(
        [{ translate: `${dx}px ${dy}px`, scale: String(k), zIndex: 500 }, { translate: '0 0', scale: '1', zIndex: 500 }],
        { duration: 360, easing: 'cubic-bezier(.2, .8, .25, 1)' },
      );
      if (fresh) n.classList.add('flash');
    });
  }

  /* ====================================================================
     Coups
     ==================================================================== */

  table.addEventListener('click', (e) => {
    const v = V();
    if (!v) return;
    unlockAudio();
    const spot = e.target.closest('#table [data-loc]');
    const loc = spot ? spot.dataset.loc : '';

    const opp = /^seat:(\d+)/.exec(loc);
    if (opp) {
      const p = +opp[1];
      const pl = v.players[p];
      if (S.seat >= 0 && !me().out && !pl.out && v.status !== 'waiting' && !(v.online && v.online[p])
          && confirm(`${pl.name} semble absent. Le retirer de la partie pour continuer sans lui ?`)) {
        action('kick', { target: p });
      }
      return;
    }
    if (!playing() || S.busy || !loc) return;

    const cell = /^cell:(\d+):(\d+)/.exec(loc);
    if (cell && +cell[1] !== S.seat) return;
    const pos = cell ? +cell[2] : -1;
    const here = cell ? me().grid[pos] : null;

    if (v.phase === 'reveal') {
      if (!cell) return;
      if (!mustFlip()) toast('Attendez que les autres aient retourné leurs cartes.', 'info', 1800);
      else if (here && here.c) toast('Choisissez une carte encore cachée.', 'error', 1600);
      else { sound('flip'); action('flip', { pos }); }
      return;
    }
    if (!myTurn()) { toast("Ce n'est pas votre tour.", 'error', 1600); return; }

    if (loc === 'deck') {
      if (v.held) toast('Vous avez déjà pioché : échangez ou jetez cette carte.', 'error', 2000);
      else { S.pick = null; sound('draw'); action('draw'); }
      return;
    }
    if (loc === 'discard') {
      if (v.held) S.pick = S.pick === 'drop' ? null : 'drop';
      else if (v.top) S.pick = S.pick === 'discard' ? null : 'discard';
      sound('tick');
      render();
      return;
    }
    if (loc === 'held') {
      if (S.pick === 'drop') { S.pick = null; render(); }
      return;
    }
    if (!cell) return;
    if (here === null) return; // case défaussée
    if (S.pick === 'drop') {
      if (here.c) { sound('error'); toast('Choisissez une carte encore cachée à retourner.', 'error', 2000); return; }
      sound('flip');
      action('discard', { pos });
    } else if (v.held || S.pick === 'discard') {
      sound('card');
      action('swap', { from: v.held ? 'held' : 'discard', pos });
    } else {
      sound('error');
      toast('Piochez, ou touchez d\'abord la défausse pour prendre sa carte.', 'error', 2200);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal[data-dismiss]').forEach((m) => (m.hidden = true));
      $('#menu').hidden = true;
      if (S.pick) { S.pick = null; render(); }
    }
  });

  /* ====================================================================
     Événements, discussion, fenêtres
     ==================================================================== */

  function handleEvents(evs, initial) {
    const maxId = evs.length ? evs[evs.length - 1].id : 0;
    if (initial || S.lastEvent === null) { S.lastEvent = maxId; return; }
    for (const ev of evs) {
      if (ev.id <= S.lastEvent) continue;
      switch (ev.kind) {
        case 'turn':
          if (ev.seat === S.seat) { toast('À vous de jouer !', 'turn', 2200); sound('turn'); }
          break;
        case 'move': if (ev.seat !== S.seat) toast(ev.text, 'info', 2600); break;
        case 'match': toast(ev.seat === S.seat ? ev.text.replace(/^.+? forme/, 'Vous formez') : ev.text, 'call', 3000); sound('match'); break;
        case 'close':
          toast(ev.seat === S.seat ? 'Toutes vos cartes sont retournées : dernier tour pour les autres !' : ev.text, 'warn', 4000);
          sound('buzz');
          break;
        case 'penalty': toast(ev.seat === S.seat ? `Score non minimal : vos points sont doublés !` : ev.text, 'warn', 4000); break;
        case 'join': toast(ev.text, 'info', 3000); sound('turn'); break;
        case 'win': break;
        default: toast(ev.text, 'info', 3000);
      }
    }
    S.lastEvent = maxId;
  }

  function handleChat(chat, initial) {
    const maxId = chat.length ? chat[chat.length - 1].id : 0;
    const isNew = (m) => S.lastChat !== null && m.id > S.lastChat;
    const fresh = initial ? [] : chat.filter((m) => isNew(m) && m.p !== S.seat);
    S.lastChat = maxId;
    renderChat();
    if (!fresh.length) return;
    if ($('#chat').hidden) {
      S.unread += fresh.length;
      updateBadge();
      for (const m of fresh) toast(`💬 ${S.st.players[m.p]?.name ?? ''} : ${m.text}`, 'info', 4000);
    }
    sound('msg');
  }

  function renderChat() {
    const log = $('#chatLog');
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.innerHTML = '';
    const chat = S.st ? S.st.chat : [];
    if (!chat.length) log.append(el('div', 'empty', 'Aucun message pour le moment.'));
    for (const m of chat) {
      const d = el('div', 'msg' + (m.p === S.seat ? ' mine' : ''));
      d.append(el('b', '', S.st.players[m.p]?.name ?? ''), document.createTextNode(m.text));
      log.append(d);
    }
    if (atBottom) log.scrollTop = log.scrollHeight;
  }

  function updateBadge() {
    const b = $('#chatBadge');
    b.hidden = !S.unread;
    b.textContent = S.unread > 9 ? '9+' : String(S.unread);
  }

  function handleModals(initial) {
    const v = S.st;
    const wait = v.status === 'waiting' && S.seat >= 0;
    $('#waitModal').hidden = !wait;
    if (wait) {
      $('#shareLink').value = shareUrl();
      $('#shareCode').textContent = v.id;
      const list = $('#seatList');
      list.innerHTML = '';
      v.players.forEach((pl, p) => {
        const li = el('li', '', pl.name + (p === S.seat ? ' (vous)' : '') + (p === 0 ? ' — hôte' : ''));
        li.style.setProperty('--av', AVATAR[p % AVATAR.length]);
        list.append(li);
      });
      const host = S.seat === 0;
      $('#startBtn').hidden = !host;
      $('#startBtn').disabled = v.players.length < 2;
      $('#waitHint').textContent = host
        ? (v.players.length < 2 ? 'Il faut au moins 2 joueurs pour commencer.' : `${plural(v.players.length, 'joueur')} à table : vous pouvez lancer !`)
        : `En attente que ${v.players[0].name} lance la partie…`;
    }
    $('#waitModal').querySelector('.spinner-cards').hidden = S.seat === 0 && v.players.length > 1;

    const modal = $('#scoreModal');
    if (v.status === 'finished' && S.scoreSeen !== v.round) {
      S.scoreSeen = v.round;
      S.autoScore = true;
      const round = v.round;
      setTimeout(() => {
        if (S.st.status !== 'finished' || S.st.round !== round || !S.autoScore) return;
        fillScores();
        modal.hidden = false;
      }, initial ? 0 : 1600);
      if (!initial) sound(v.winners.includes(S.seat) ? 'win' : 'buzz');
    } else if (v.status === 'playing' && S.autoScore) {
      S.autoScore = false;
      modal.hidden = true;
    } else if (!modal.hidden) {
      fillScores();
    }
  }

  function fillScores() {
    const v = S.st;
    const lr = v.lastResult;
    const ended = v.status === 'finished';
    const icon = $('#scoreIcon'), title = $('#scoreTitle'), text = $('#scoreText');
    if (ended) {
      const won = v.winners.includes(S.seat);
      icon.textContent = won ? '🏆' : v.over ? '🃏' : '⭐';
      title.textContent = won ? (v.over ? 'Victoire !' : 'Manche gagnée !') : winnersText(v);
      if (lr && lr.round === v.round) {
        let t = '';
        if (lr.closer !== null && v.players[lr.closer]) {
          const who = lr.closer === S.seat ? 'Vous avez' : v.players[lr.closer].name + ' a';
          t = `${who} révélé toutes ses cartes en premier`
            + (lr.doubled ? ` sans avoir le plus petit total : points doublés ! ` : ' avec le plus petit total. ');
        }
        t += v.over ? `Un joueur a atteint ${v.targetScore} points : fin de la partie !` : `Manche ${v.round}. Objectif : moins de ${v.targetScore} pts.`;
        text.textContent = t;
      } else text.textContent = 'Il ne reste plus assez de joueurs pour continuer.';
    } else {
      icon.textContent = '📋';
      title.textContent = 'Scores';
      text.textContent = v.status === 'waiting' ? 'La partie n\'a pas encore commencé.'
        : `Manche ${v.round} en cours. La partie s'arrête à ${v.targetScore} pts.`;
    }

    const tbl = $('#scoreTable');
    tbl.innerHTML = '<thead><tr><th>Joueur</th><th title="Points de cette manche">Manche</th><th title="Manches gagnées">Gagnées</th><th>Total</th></tr></thead>';
    const body = el('tbody');
    const rows = v.players.map((pl, p) => [pl, p]).sort(([a], [b]) => a.out - b.out || a.score - b.score);
    for (const [pl, p] of rows) {
      const tr = el('tr', (p === S.seat ? 'me' : '') + (ended && v.winners.includes(p) ? ' winner' : '') + (pl.out ? ' out' : ''));
      tr.append(el('td', 'nm', pl.name + (lr && lr.round === v.round && lr.closer === p ? ' ⛳' : '')));
      const now = ended ? pl.last : v.status === 'playing' ? pl.shown : null;
      tr.append(el('td', '', pl.out || now == null ? '—' : String(now)));
      tr.append(el('td', '', String(pl.wins)));
      tr.append(el('td', 'tot', String(pl.score)));
      body.append(tr);
    }
    tbl.append(body);

    const nb = $('#nextBtn');
    nb.textContent = v.over ? 'Nouvelle partie' : 'Manche suivante';
    nb.hidden = !ended || S.seat < 0 || v.players[S.seat].out || v.players.filter((pl) => !pl.out).length < 2;
  }

  $('#nextBtn').addEventListener('click', async () => {
    const ok = await action('rematch');
    if (ok) $('#scoreModal').hidden = true;
  });
  $('#scoresBtn').addEventListener('click', () => {
    if (!S.st) return;
    S.autoScore = false;
    fillScores();
    $('#scoreModal').hidden = false;
  });
  $('#startBtn').addEventListener('click', () => action('start'));

  /* ---------- Barre du haut ---------- */

  const shareUrl = () => location.origin + location.pathname + '?g=' + S.game;

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch {
      const i = $('#shareLink'); i.value = text; i.select();
      try { return document.execCommand('copy'); } catch { return false; }
    }
  }

  $('#copyLink').addEventListener('click', async () => {
    if (await copy(shareUrl())) { $('#copyLink').textContent = 'Copié !'; setTimeout(() => ($('#copyLink').textContent = 'Copier'), 1600); }
  });

  $('#shareBtn').addEventListener('click', async () => {
    const url = shareUrl();
    if (navigator.share) {
      try { await navigator.share({ title: 'Une partie de Skyjo ?', text: 'Viens jouer au Skyjo avec moi !', url }); return; }
      catch { }
    }
    if (await copy(url)) toast('Lien de la partie copié !', 'info', 2000);
  });

  $('#chatBtn').addEventListener('click', () => {
    const c = $('#chat');
    c.hidden = !c.hidden;
    if (!c.hidden) {
      S.unread = 0; updateBadge();
      const log = $('#chatLog'); log.scrollTop = log.scrollHeight;
      if (S.seat >= 0 && matchMedia('(pointer: fine)').matches) $('#chatInput').focus();
    }
  });
  $('#chatClose').addEventListener('click', () => ($('#chat').hidden = true));

  /* Clavier du téléphone : la discussion se cale au-dessus de la zone visible (--kb, --vvh). */
  if (window.visualViewport) {
    const vv = window.visualViewport;
    const fitChat = () => {
      const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      const root = document.documentElement.style;
      root.setProperty('--kb', kb + 'px');
      root.setProperty('--vvh', Math.round(vv.height) + 'px');
      if (kb > 0 && !$('#chat').hidden) { const log = $('#chatLog'); log.scrollTop = log.scrollHeight; }
    };
    vv.addEventListener('resize', fitChat);
    vv.addEventListener('scroll', fitChat);
    fitChat();
  }
  $('#chatForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const i = $('#chatInput');
    const text = i.value.trim();
    if (!text || S.seat < 0) return;
    i.value = '';
    try { const j = await api('chat', { text }); applyState(j.state, true); }
    catch (err) { toast(err.message, 'error'); i.value = text; }
  });

  $('#menuBtn').addEventListener('click', (e) => { e.stopPropagation(); $('#menu').hidden = !$('#menu').hidden; });
  document.addEventListener('click', (e) => { if (!e.target.closest('#menu')) $('#menu').hidden = true; });
  $('#leaveBtn').addEventListener('click', async () => {
    $('#menu').hidden = true;
    if (!S.st || S.seat < 0 || me().out) return;
    if (!confirm('Quitter la partie ? Les autres joueurs continueront sans vous.')) return;
    if (await action('leave') && S.st.status === 'waiting') {
      store.del('skyjo.t.' + S.game);
      location.href = './';
    }
  });

  const soundBtn = $('#soundBtn');
  soundBtn.classList.toggle('off', !S.sound);
  soundBtn.addEventListener('click', () => {
    S.sound = !S.sound;
    store.set('skyjo.sound', S.sound ? 'on' : 'off');
    soundBtn.classList.toggle('off', !S.sound);
    if (S.sound) { unlockAudio(); sound('card'); }
  });

  document.querySelectorAll('[data-open]').forEach((b) =>
    b.addEventListener('click', () => ($('#' + b.dataset.open).hidden = false)));
  document.querySelectorAll('.modal[data-dismiss]').forEach((m) => {
    m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-close]')) m.hidden = true; });
  });

  /* ---------- Toasts ---------- */

  function toast(text, kind = 'info', ms = 3200) {
    const box = $('#toasts');
    const t = el('div', 'toast t-' + kind, text);
    box.append(t);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, ms);
  }

  /* ====================================================================
     Sons
     ==================================================================== */

  let actx = null;
  function unlockAudio() {
    if (!S.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
    } catch { actx = null; }
  }
  document.addEventListener('pointerdown', unlockAudio, { once: true });

  function tone(freq, start, dur, type = 'sine', vol = 0.15) {
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, actx.currentTime + start);
    g.gain.setValueAtTime(0.0001, actx.currentTime + start);
    g.gain.exponentialRampToValueAtTime(vol, actx.currentTime + start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + start + dur);
    o.connect(g).connect(actx.destination);
    o.start(actx.currentTime + start);
    o.stop(actx.currentTime + start + dur + 0.05);
  }

  function swish(freq, vol, dur) {
    const len = actx.sampleRate * dur;
    const buf = actx.createBuffer(1, len, actx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
    g.gain.value = vol;
    src.buffer = buf;
    src.connect(f).connect(g).connect(actx.destination);
    src.start();
  }

  function sound(kind) {
    if (!S.sound || !actx || actx.state !== 'running') return;
    try {
      if (kind === 'card') swish(2400, 0.5, 0.07);
      else if (kind === 'draw') swish(1300, 0.35, 0.12);
      else if (kind === 'flip') { swish(3200, 0.35, 0.05); swish(1800, 0.3, 0.06); }
      else if (kind === 'tick') tone(1200, 0, 0.05, 'sine', 0.06);
      else if (kind === 'match') [784, 988, 1175].forEach((f, i) => tone(f, i * 0.07, 0.2, 'triangle', 0.12));
      else if (kind === 'turn') { tone(660, 0, 0.18); tone(990, 0.12, 0.3); }
      else if (kind === 'msg') tone(880, 0, 0.12, 'sine', 0.08);
      else if (kind === 'error') tone(180, 0, 0.18, 'square', 0.05);
      else if (kind === 'buzz') { tone(220, 0, 0.25, 'sawtooth', 0.08); tone(165, 0.2, 0.4, 'sawtooth', 0.08); }
      else if (kind === 'win') [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.35, 'triangle', 0.14));
    } catch { }
  }

  /* ====================================================================
     Mise en page responsive
     ==================================================================== */

  const GW = COLS + (COLS - 1) * 0.08, GH = 3 * 1.4 + 2 * 0.08;
  const ROOMY = 28;
  const oppW = (ow) => Math.max(ow * GW + 16, 92) + 8;
  const oppH = (ow) => ow * GH + (ow >= ROOMY ? 72 : 50);

  function fitOpps(n, w, h, max) {
    if (!n) return { ow: max, h: 0, w: 0 };
    const per = (ow) => Math.max(1, Math.floor((w - 12 + 8) / oppW(ow)));
    const height = (ow) => Math.ceil(n / per(ow)) * oppH(ow) + 8;
    let ow = max;
    while (ow > 12 && height(ow) > h) ow--;
    return { ow, h: height(ow), w: Math.min(n, per(ow)) * oppW(ow) };
  }

  function layout(rerender = true) {
    const W = Math.min(window.innerWidth, 1200) - 24, H = window.innerHeight - $('.topbar').offsetHeight - 16;
    const v = S.st;
    const seated = v && S.seat >= 0 && v.status !== 'waiting' && !v.players[S.seat].out;
    const opps = v ? v.players.filter((_, p) => p !== S.seat).length : 1;
    const wide = seated && H < 560 && window.innerWidth > H * 1.3;
    let mw = 0, kw, ow;
    if (!seated) {
      kw = Math.min(90, W / 4, H * 0.18);
      ({ ow } = fitOpps(opps, W, H - kw * 1.4 - 40, 56));
    } else if (wide) {
      mw = Math.min(100, (H - 50) / GH);
      for (; ; mw -= 2) {
        kw = mw * 0.75;
        const rest = W - mw * GW - 70 - kw * 2.6 - 48;
        ({ ow } = fitOpps(opps, rest, H, 40));
        if (ow >= 18 || mw <= 44) break;
      }
    } else {
      const o = fitOpps(opps, W, H * (opps > 3 ? 0.42 : 0.36), 34);
      mw = Math.min(110, W / GW, (H - o.h - 110) / (GH + 0.8 * 1.4));
      kw = Math.min(mw * 0.8, W / 3.6);
      ({ ow } = fitOpps(opps, W, H - 110 - mw * GH - kw * 1.4, 46));
    }
    const px = (n) => Math.floor(Math.max(n, 12)) + 'px';
    document.documentElement.style.setProperty('--mw', px(Math.max(mw, 40)));
    document.documentElement.style.setProperty('--kw', px(kw));
    document.documentElement.style.setProperty('--ow', px(ow));
    S.wide = wide;
    table.classList.toggle('wide', wide);
    table.classList.toggle('watch', !seated);
    table.classList.toggle('roomy', ow >= ROOMY);
    if (rerender && S.st) render();
  }

  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(layout, 80); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.st) poll(); });

  if (S.game) enterGame(); else showLobby();
})();