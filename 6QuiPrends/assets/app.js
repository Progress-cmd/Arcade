/* Six de trop — client : rendu de la table, interactions, synchronisation. */
(() => {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const KEY = 'sixdetrop.';
  const malus = (c) => (c === 55 ? 7 : c % 11 === 0 ? 5 : c % 10 === 0 ? 3 : c % 5 === 0 ? 2 : 1);
  const malusSum = (cards) => cards.reduce((s, c) => s + malus(c), 0);
  const plural = (n, w) => `${n} ${w}${Math.abs(n) > 1 ? 's' : ''}`;
  const pts = (n) => plural(n, 'point');
  const last = (a) => a[a.length - 1];

  const store = {
    get(k) { try { return localStorage.getItem(KEY + k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(KEY + k, v); } catch { } },
    del(k) { try { localStorage.removeItem(KEY + k); } catch { } },
  };

  const S = {
    game: document.body.dataset.game || '',
    token: '',
    seat: -1,
    st: null,
    v: 0,
    busy: false,
    sel: null,        // carte de la main sélectionnée (pas encore posée)
    selRow: null,     // rangée sélectionnée pour poser sa carte
    seenStep: null,
    nudged: null,
    lastEvent: null, lastChat: null, unread: 0,
    scoreSeen: null, autoScore: false,
    pollTimer: null,
    mode: 'stack', hw: 70, handAvail: 400,
    sound: store.get('sound') !== 'off',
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
    $('#nameInput').value = store.get('name') || '';
    if (error) toast(error, 'error');
  }

  $('#createForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#nameInput').value.trim();
    if (!name) return;
    store.set('name', name);
    const btn = e.submitter || $('#createForm button');
    btn.disabled = true;
    try {
      const j = await api('create', { name });
      store.set('t.' + j.game, j.token);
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
    S.token = store.get('t.' + S.game) || '';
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
    if (st.seat < 0 && st.status === 'waiting' && st.players.length < 10) {
      $('#joinInfo').textContent = `${st.players[0].name} vous invite à une partie de Six de trop.`;
      $('#joinName').value = store.get('name') || '';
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
    store.set('name', name);
    try {
      const j = await api('join', { name });
      if (j.seat >= 0) {
        S.token = j.token;
        store.set('t.' + S.game, j.token);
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

    // Une carte vient d'être posée : on garde une copie des cartes ramassées avant de redessiner.
    const ls = st.lastStep;
    let step = null, ghosts = [];
    if (!prev) S.seenStep = ls ? ls.id : null;
    else if (ls && ls.id !== S.seenStep) {
      S.seenStep = ls.id;
      step = ls;
      ghosts = ls.took.map((c) => {
        const n = table.querySelector(`.board .card[data-id="${c}"]`);
        return n ? [n.cloneNode(true), n.getBoundingClientRect()] : null;
      }).filter(Boolean);
    }
    const revealed = prev && prev.phase !== 'place' && st.phase === 'place';

    if (!canPick() || (S.sel !== null && !me().hand.includes(S.sel))) S.sel = null;
    if (!myPlace()) S.selRow = null;

    layout(false);
    render(prev && prev.round === st.round);
    if (step && prev.round === st.round) afterStep(step, ghosts);
    if (revealed) sound('flip');
    handleEvents(st.events, !prev);
    handleChat(st.chat, !prev);
    handleModals(!prev);
    nudge();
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
  const seated = () => V() && me() && !me().out;
  const playing = () => seated() && V().status === 'playing';
  const canPick = () => playing() && V().phase === 'pick';
  const myPlace = () => playing() && V().phase === 'place' && V().placer === S.seat;
  const current = () => (V().phase === 'place' ? V().revealed[V().placeIdx] : null);
  const active = () => V().players.map((pl, p) => [pl, p]).filter(([pl]) => !pl.out);

  const ptsOf = (p) => V().players[p].pts;
  const nameOf = (p) => (p === S.seat ? 'Vous' : V().players[p].name);

  /* ====================================================================
     Rendu
     ==================================================================== */

  const table = $('#table');

  function cardEl(c) {
    const m = malus(c);
    const n = el('div', `card m-${m}` + (c >= 100 ? ' big3' : ''));
    n.dataset.id = c;
    n.innerHTML = `<span class="band">${'<i></i>'.repeat(m)}</span><span class="ci">${c}</span><span class="num">${c}</span>`;
    n.title = `${c} : ${pts(m)} de pénalité`;
    return n;
  }

  const backEl = () => el('div', 'card back');
  const AVATAR = ['#3b74c4', '#cf3b4d', '#2a9d55', '#d59a12', '#8b4fd1', '#1aa3a3', '#e06d1b', '#3b92c4', '#b3135a', '#6d8a1f'];

  function avatarEl(pl, p) {
    const av = el('div', 'avatar', pl.name.charAt(0).toUpperCase());
    av.style.setProperty('--av', AVATAR[p % AVATAR.length]);
    av.append(el('span', 'dot'));
    return av;
  }

  function ptsBadge(n) {
    const b = el('span', 'nb' + (n ? '' : ' zero'));
    b.append(document.createTextNode(String(n)), el('i'));
    return b;
  }

  function renderOpps() {
    const v = V();
    const box = $('#opps');
    box.innerHTML = '';
    if (v.status === 'waiting') return;
    v.players.forEach((pl, p) => {
      if (p === S.seat) return;
      const o = el('div', 'opp');
      o.dataset.p = p;
      o.dataset.loc = 'seat:' + p;
      const pick = v.status === 'playing' && v.phase === 'pick' && !pl.out;
      o.classList.toggle('ready', pick && pl.ready);
      o.classList.toggle('active', v.status === 'playing' && v.placer === p);
      o.classList.toggle('out', pl.out);
      o.classList.toggle('offline', !(v.online && v.online[p]));
      o.classList.toggle('winner', v.status === 'finished' && v.winners.includes(p));
      o.classList.toggle('thinking', pick && !pl.ready);
      const av = avatarEl(pl, p);
      if (pick && pl.ready) av.firstChild.textContent = '✓';
      o.append(av, el('span', 'name', pl.name));
      if (!pl.out) o.append(ptsBadge(ptsOf(p)));
      o.title = pl.out ? `${pl.name} a quitté la partie`
        : `${pl.name} : ${pts(ptsOf(p))} ramassés cette manche, ${pts(pl.score)} au total`
          + (pick ? (pl.ready ? ' — a choisi sa carte' : ' — réfléchit') : '');
      box.append(o);
    });
  }

  function tapisEntries() {
    const v = V();
    if (v.status !== 'playing') return [];
    if (v.phase === 'place') return v.revealed.map((r, i) => ({ p: r.p, c: r.c, up: true, placed: r.placed, current: i === v.placeIdx }));
    const list = active().map(([pl, p]) => ({ p, ready: pl.ready, c: p === S.seat ? me().pick : null, up: p === S.seat }));
    const mine = list.findIndex((e) => e.p === S.seat);
    if (mine > 0) list.unshift(...list.splice(mine, 1));
    return list;
  }

  function renderTapis() {
    const box = $('#tapis');
    box.innerHTML = '';
    for (const e of tapisEntries()) {
      const t = el('div', 'tslot');
      if (e.p === S.seat) t.classList.add('me');
      if (e.current) t.classList.add('chooser');
      const slot = el('div', 'slot');
      if (e.placed) slot.classList.add('ph');
      else if (e.up && e.c != null) slot.append(cardEl(e.c));
      else if (e.ready) slot.append(backEl());
      else slot.classList.add('empty-pick');
      if (e.p === S.seat && canPick() && me().pick !== null) {
        t.classList.add('mine-pick');
        t.dataset.loc = 'mypick';
        t.title = 'Reprendre cette carte';
      }
      t.append(slot, el('span', 'lbl', e.current && e.p === S.seat ? 'À vous !' : nameOf(e.p)));
      box.append(t);
    }
  }

  function renderBoard() {
    const v = V();
    const box = $('#board');
    box.innerHTML = '';
    if (v.status === 'waiting') return;
    const rows = v.rows;
    const choosing = myPlace();

    rows.forEach((row, r) => {
      const line = el('div', 'row');
      line.dataset.loc = 'row:' + r;
      const tag = el('div', 'row-tag');
      const sum = malusSum(row);
      const tp = el('span', 'tag-pts' + (sum >= 5 ? ' hot' : ''));
      tp.append(document.createTextNode(String(sum)), el('i'));
      tag.append(el('span', 'rn', 'R' + (r + 1)), tp);
      tag.title = `Rangée ${r + 1} : ${plural(row.length, 'carte')}, ${pts(sum)}`;
      line.append(tag);
      for (let i = 0; i < 6; i++) {
        const s = el('div', 'slot' + (i === 5 ? ' sixth' : ' ph'));
        if (row[i] !== undefined) { s.className = 'slot'; s.append(cardEl(row[i])); }
        line.append(s);
      }
      if (choosing) line.classList.add('pickable');
      if (choosing && S.selRow === r) line.classList.add('chosen');
      box.append(line);
    });
  }

  function renderMine() {
    const v = V();
    const box = $('#mine');
    box.innerHTML = '';
    const pl = me();
    if (!pl || pl.out || v.status === 'waiting') { box.hidden = true; return; }
    box.hidden = false;

    const bar = el('div', 'actions');
    const sum = el('div', 'my-sum');
    sum.id = 'mySum';
    sum.dataset.loc = 'seat:' + S.seat;
    sum.append(ptsBadge(ptsOf(S.seat)), el('span', 'tot', `total ${pl.score}`));
    sum.title = `Vous avez ramassé ${pts(ptsOf(S.seat))} cette manche (${pts(pl.score)} au total).`;
    bar.append(sum);

    let hint = '', cls = '';
    const buttons = [];
    const cur = current();
    if (v.status === 'finished') { hint = `Cette manche : ${pts(pl.last ?? pl.pts)}`; cls = 'wait'; }
    else if (cur) {
      if (myPlace()) {
        if (S.selRow !== null) {
          const r = S.selRow;
          buttons.push([`Poser le ${cur.c} sur R${r + 1}`, 'btn-gold', () => placeRow(r)]);
          buttons.push(['Annuler', 'btn-ghost-light', () => { S.selRow = null; render(); }]);
        } else hint = `À vous : touchez la rangée où poser le ${cur.c}`;
      } else { hint = `${v.players[cur.p].name} pose le ${cur.c}…`; cls = 'wait'; }
    } else if (S.sel !== null) {
      const c = S.sel;
      buttons.push([`Jouer le ${c}`, 'btn-gold', () => pickCard(c)]);
      buttons.push(['Annuler', 'btn-ghost-light', () => { S.sel = null; render(); }]);
    } else if (pl.pick !== null) {
      const waiting = active().filter(([o]) => !o.ready).map(([o]) => o.name);
      hint = waiting.length ? `Carte choisie. On attend ${waiting.length > 2 ? plural(waiting.length, 'joueur') : waiting.join(' et ')}…` : 'Carte choisie.';
      cls = 'wait';
      buttons.push(['Reprendre', 'btn-ghost-light', () => action('unpick')]);
    } else hint = `Tour ${v.turnNo}/${v.hand} · Choisissez une carte`;
    bar.append(el('span', 'hint ' + cls, hint));
    for (const [label, kind, fn] of buttons) {
      const b = el('button', 'btn btn-small ' + kind, label);
      b.onclick = fn;
      bar.append(b);
    }

    const cards = (pl.hand || []).filter((c) => c !== pl.pick || v.status !== 'playing');
    const hand = el('div', 'hand' + (canPick() ? ' live' : ''));
    const k = cards.length;
    const hw = S.hw;
    const step = k > 1 ? Math.min(hw * 1.08, (S.handAvail - hw) / (k - 1)) : 0;
    if (k) hand.style.width = (hw + step * (k - 1)) + 'px';
    hand.classList.add(k > 1 && step < hw * 1.02 ? 'fan' : 'spread');
    cards.forEach((c, i) => {
      const hc = el('div', 'hc' + (S.sel === c ? ' sel' : ''));
      hc.style.left = (i * step) + 'px';
      hc.style.zIndex = String(i + 1);
      hc.dataset.loc = 'hand:' + c;
      hc.append(cardEl(c));
      hand.append(hc);
    });
    if (!k) { hand.classList.add('empty-hand'); hand.textContent = v.status === 'finished' ? '' : 'Main vide'; }
    box.append(bar, hand);
  }

  function renderTopbar() {
    const v = V();
    let text = '', mine = false;
    const head = (innerWidth > 720 ? `Manche ${v.round} · ` : '') + `Tour ${v.turnNo}/${v.hand}`;
    if (v.status === 'waiting') text = 'En attente des joueurs…';
    else if (v.status === 'finished') text = winnersText(v);
    else if (v.phase === 'place') {
      const cur = current();
      if (myPlace()) { mine = true; text = `À vous de poser le ${cur.c}`; }
      else text = `${head} · ${v.players[cur.p].name} pose le ${cur.c}`;
    } else if (playing() && me().pick === null) { mine = true; text = `${head} · À vous de choisir`; }
    else {
      const n = active().filter(([pl]) => !pl.ready).length;
      text = n ? `${head} · on attend ${plural(n, 'joueur')}` : head;
    }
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

  function render(animate = true) {
    if (!S.st) return;
    const snap = animate ? snapshot() : new Map();
    renderTopbar();
    renderOpps();
    renderTapis();
    renderBoard();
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
    table.querySelectorAll('.card[data-id]').forEach((n) => {
      const r0 = snap.get(n.dataset.id);
      if (!r0) {
        if (n.closest('.tapis')) n.classList.add('flip');
        return;
      }
      const r1 = n.getBoundingClientRect();
      const dx = r0.left + r0.width / 2 - (r1.left + r1.width / 2);
      const dy = r0.top + r0.height / 2 - (r1.top + r1.height / 2);
      const k = r0.width / r1.width;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(k - 1) < 0.02) return;
      n.animate(
        [{ translate: `${dx}px ${dy}px`, scale: String(k), zIndex: 500 }, { translate: '0 0', scale: '1', zIndex: 500 }],
        { duration: 420, easing: 'cubic-bezier(.2, .8, .25, 1)' },
      );
    });
  }

  /* ====================================================================
     Carte posée par un joueur : cartes ramassées, son, message
     ==================================================================== */

  function afterStep(step, ghosts) {
    if (step.took.length) {
      flyAway(ghosts, step.p);
      const n = malusSum(step.took);
      const who = step.p === S.seat ? 'Vous ramassez' : V().players[step.p].name + ' ramasse';
      toast(`${who} la rangée ${step.row + 1} : ${pts(n)}`, step.p === S.seat ? 'warn' : 'info', 2600);
      sound(step.p === S.seat ? 'buzz' : 'take');
      const badge = table.querySelector(`[data-loc="seat:${step.p}"] .nb`);
      if (badge) badge.classList.add('bump');
      const line = table.querySelector(`[data-loc="row:${step.row}"]`);
      if (line) line.classList.add('flash-take');
    } else if (step.p !== S.seat) sound('card');
  }

  function flyAway(ghosts, p) {
    const target = table.querySelector(`[data-loc="seat:${p}"]`);
    const t = target ? target.getBoundingClientRect() : null;
    ghosts.forEach(([g, r], i) => {
      g.classList.add('ghost');
      Object.assign(g.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
      g.style.setProperty('--cw', r.width + 'px');
      document.body.append(g);
      const dx = t ? t.left + t.width / 2 - (r.left + r.width / 2) : 0;
      const dy = t ? t.top + t.height / 2 - (r.top + r.height / 2) : -30;
      g.animate(
        [{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) scale(.3) rotate(${i * 9 - 18}deg)`, opacity: 0.2 }],
        { duration: 650, delay: i * 50, easing: 'cubic-bezier(.5, 0, .7, 1)', fill: 'forwards' },
      ).onfinish = () => g.remove();
    });
  }

  /* ====================================================================
     Coups
     ==================================================================== */

  function pickCard(c) {
    S.sel = null;
    sound('card');
    action('pick', { card: c });
  }

  function placeRow(r) {
    S.selRow = null;
    sound('card');
    action('place', { row: r });
  }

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
      if (p !== S.seat && seated() && !pl.out && v.status === 'playing' && !(v.online && v.online[p])
          && confirm(`Pas de nouvelles de ${pl.name} depuis un moment. Retirer ${pl.name} de la partie pour que le jeu continue ?`)) {
        action('kick', { target: p });
      }
      return;
    }
    if (!playing() || S.busy || !loc) return;

    const hand = /^hand:(\d+)/.exec(loc);
    if (hand) {
      if (!canPick()) {
        if (v.phase === 'place') toast(myPlace() ? "Posez d'abord votre carte sur une rangée." : 'Patientez : les cartes sont en train d\'être posées.', 'info', 1800);
        return;
      }
      const c = +hand[1];
      if (S.sel === c) pickCard(c);
      else { S.sel = c; sound('tick'); render(); }
      return;
    }
    if (loc === 'mypick') { action('unpick'); return; }

    const row = /^row:(\d+)/.exec(loc);
    if (row && myPlace()) {
      const r = +row[1];
      if (S.selRow === r) placeRow(r);
      else { S.selRow = r; sound('tick'); render(); }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal[data-dismiss]').forEach((m) => (m.hidden = true));
      $('#menu').hidden = true;
      if (S.sel !== null || S.selRow !== null) { S.sel = null; S.selRow = null; render(); }
    }
  });

  /** Prévient le joueur quand toute la table attend sa carte. */
  function nudge() {
    if (!canPick() || me().pick !== null) return;
    const others = active().filter(([, p]) => p !== S.seat);
    if (!others.length || others.some(([pl]) => !pl.ready)) return;
    const key = V().round + ':' + V().turnNo;
    if (S.nudged === key) return;
    S.nudged = key;
    toast('Tout le monde attend votre carte !', 'turn', 2400);
    sound('turn');
  }

  /* ====================================================================
     Événements, discussion, fenêtres
     ==================================================================== */

  function handleEvents(evs, initial) {
    const maxId = evs.length ? evs[evs.length - 1].id : 0;
    if (initial || S.lastEvent === null) { S.lastEvent = maxId; return; }
    for (const ev of evs) {
      if (ev.id <= S.lastEvent) continue;
      switch (ev.kind) {
        case 'place':
          if (ev.seat === S.seat) { toast(`${ev.text.replace(/^À .+? de poser/, 'À vous de poser')} Touchez sa rangée.`, 'turn', 2600); sound('turn'); }
          break;
        case 'deal': toast(ev.text, 'call', 3000); sound('deal'); break;
        case 'join': toast(ev.text, 'info', 3000); sound('turn'); break;
        case 'take': case 'reveal': case 'turn': case 'win': break;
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
    const key = v.round + ':' + (v.lastResult ? v.lastResult.round : '-');
    if (v.status === 'finished' && S.scoreSeen !== key) {
      S.scoreSeen = key;
      S.autoScore = true;
      const round = v.round;
      setTimeout(() => {
        if (S.st.status !== 'finished' || S.st.round !== round || !S.autoScore) return;
        fillScores();
        modal.hidden = false;
      }, initial ? 0 : 1600);
      if (!initial) sound(v.winners.includes(S.seat) ? 'win' : 'end');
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
        text.textContent = v.over
          ? `Un joueur a atteint ${v.targetScore} points : fin de la partie. Le plus petit total l'emporte !`
          : `Fin de la manche ${v.round}. La partie s'arrête dès qu'un joueur atteint ${v.targetScore} points.`;
      } else text.textContent = 'Il ne reste plus assez de joueurs pour continuer.';
    } else {
      icon.textContent = '📋';
      title.textContent = 'Scores';
      text.textContent = v.status === 'waiting' ? 'La partie n\'a pas encore commencé.'
        : `Manche ${v.round}, tour ${v.turnNo}/${v.hand}. La partie s'arrête à ${v.targetScore} points.`;
    }

    const tbl = $('#scoreTable');
    tbl.innerHTML = `<thead><tr><th>Joueur</th><th title="Points ramassés pendant cette manche">Manche</th><th title="Cartes ramassées pendant cette manche">Cartes</th><th>Total</th></tr></thead>`;
    const body = el('tbody');
    const rows = v.players.map((pl, p) => [pl, p]).sort(([a], [b]) => a.out - b.out || a.score - b.score);
    for (const [pl, p] of rows) {
      const tr = el('tr', (p === S.seat ? 'me' : '') + (ended && v.winners.includes(p) ? ' winner' : '') + (pl.out ? ' out' : ''));
      tr.append(el('td', 'nm', pl.name));
      const now = ended ? pl.last : v.status === 'playing' ? pl.pts : null;
      tr.append(el('td', now >= 10 ? 'hot' : '', pl.out || now == null ? '—' : String(now)));
      tr.append(el('td', '', pl.out || v.status === 'waiting' ? '—' : String(pl.taken)));
      const tot = el('td', 'tot', String(pl.score));
      const bar = el('span', 'score-bar');
      const fill = el('i');
      const ratio = Math.min(1, pl.score / v.targetScore);
      fill.style.width = (ratio * 100) + '%';
      fill.style.setProperty('--full', ratio > 0 ? (100 / ratio) + '%' : '100%');
      bar.append(fill);
      tot.append(bar);
      tr.append(tot);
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
      try { await navigator.share({ title: 'Une partie de Six de trop ?', text: 'Viens jouer à Six de trop avec moi !', url }); return; }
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
      store.del('t.' + S.game);
      location.href = './';
    }
  });

  const soundBtn = $('#soundBtn');
  soundBtn.classList.toggle('off', !S.sound);
  soundBtn.addEventListener('click', () => {
    S.sound = !S.sound;
    store.set('sound', S.sound ? 'on' : 'off');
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

  function swish(freq, vol, dur, start = 0) {
    const len = actx.sampleRate * dur;
    const buf = actx.createBuffer(1, len, actx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
    g.gain.value = vol;
    src.buffer = buf;
    src.connect(f).connect(g).connect(actx.destination);
    src.start(actx.currentTime + start);
  }

  function sound(kind) {
    if (!S.sound || !actx || actx.state !== 'running') return;
    try {
      if (kind === 'card') swish(2400, 0.5, 0.07);
      else if (kind === 'flip') { swish(3200, 0.35, 0.05); swish(1800, 0.3, 0.06, 0.08); swish(2600, 0.3, 0.05, 0.16); }
      else if (kind === 'deal') [0, 0.07, 0.14, 0.21, 0.28].forEach((t) => swish(2200, 0.35, 0.06, t));
      else if (kind === 'tick') tone(1200, 0, 0.05, 'sine', 0.06);
      else if (kind === 'take') { swish(1300, 0.4, 0.15); tone(330, 0.05, 0.25, 'triangle', 0.1); tone(247, 0.2, 0.3, 'triangle', 0.1); }
      else if (kind === 'turn') { tone(660, 0, 0.18); tone(990, 0.12, 0.3); }
      else if (kind === 'msg') tone(880, 0, 0.12, 'sine', 0.08);
      else if (kind === 'error') tone(180, 0, 0.18, 'square', 0.05);
      else if (kind === 'buzz') { swish(1300, 0.4, 0.15); tone(220, 0, 0.25, 'sawtooth', 0.08); tone(165, 0.2, 0.4, 'sawtooth', 0.08); }
      else if (kind === 'end') [523, 440, 392].forEach((f, i) => tone(f, i * 0.12, 0.3, 'triangle', 0.12));
      else if (kind === 'win') [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.35, 'triangle', 0.14));
    } catch { }
  }

  /* ====================================================================
     Mise en page responsive : on essaie trois dispositions et on garde
     celle qui donne les plus grandes cartes.
       - stack : adversaires / cartes posées / rangées / main (téléphone portrait)
       - side  : cartes posées à droite des rangées (ordinateur, tablette)
       - wide  : rangées à gauche, tout le reste à droite (téléphone paysage)
     ==================================================================== */

  const R = 1.4, GAP = 10;
  const boardW = (rw) => rw * 7.22;
  const boardH = (rw) => rw * (4 * R + 3 * 0.14);
  const tapisH = (tw) => tw * R + 21;
  const handH = (hw) => (hw ? hw * 1.56 + 40 : 0);
  const fanMax = (w, k) => (k <= 1 ? w : w / (1 + 0.5 * (k - 1)));

  function chips(n, w) {
    if (!n) return { h: 0, cw: 128 };
    const per = Math.max(1, Math.min(n, Math.floor((w + 6) / 110)));
    const lines = Math.ceil(n / per);
    const even = Math.ceil(n / lines); // répartit les pastilles de façon égale sur les lignes
    return { h: lines * 36 - 6, cw: Math.floor(Math.min(150, (w + 6) / even - 6)) };
  }

  function fit(W, H, np, no, k) {
    const out = [];
    const areas = (...hs) => hs.filter((h) => h > 0);
    const total = (hs) => hs.reduce((a, b) => a + b, 0) + GAP * Math.max(0, hs.length - 1);
    const grow = (res, spare, wHand, wTapis) => {
      if (k && spare > 0) {
        const hw = Math.min(118, fanMax(wHand, k), res.rw * 1.45, res.hw + spare / 1.56);
        spare -= (hw - res.hw) * 1.56; res.hw = hw;
      }
      if (spare > 0 && res.mode !== 'side') res.tw = Math.min(res.rw * 0.95, (wTapis + 8) / (np * 1.18), res.tw + spare / R);
      return res;
    };

    for (let rw = 104; rw >= 22; rw--) {               // stack
      if (boardW(rw) > W) continue;
      const tw = Math.min(rw * 0.78, 76, (W + 8) / (np * 1.18));
      const hw = k ? Math.min(rw * 1.12, 112, fanMax(W, k)) : 0;
      const c = chips(no, W);
      const h = total(areas(c.h, tapisH(tw), boardH(rw), handH(hw)));
      if (h <= H) { out.push(grow({ mode: 'stack', rw, tw, hw, cw: c.cw, handAvail: W }, H - h, W, W)); break; }
    }
    const tc = np > 5 ? 2 : 1, tr = Math.ceil(np / tc);
    for (let rw = 104; rw >= 22; rw--) {               // side
      const bh = boardH(rw);
      const tw = Math.min(rw * 0.8, 80, ((bh - (tr - 1) * 4) / tr - 21) / R);
      if (tw < 26) continue;
      if (boardW(rw) + 20 + tc * tw * 1.18 > W) continue;
      const hw = k ? Math.min(rw * 1.12, 112, fanMax(W, k)) : 0;
      const c = chips(no, W);
      const h = total(areas(c.h, bh, handH(hw)));
      if (h <= H) { out.push(grow({ mode: 'side', rw, tw, hw, cw: c.cw, tc, handAvail: W }, H - h, W, W)); break; }
    }
    for (let rw = 104; rw >= 22; rw--) {               // wide
      if (boardH(rw) > H) continue;
      const Ws = W - boardW(rw) - 20;
      if (Ws < 160) continue;
      const tw = Math.min(rw * 0.78, 70, (Ws + 8) / (np * 1.18));
      const hw = k ? Math.min(rw * 1.12, 104, fanMax(Ws, k)) : 0;
      const c = chips(no, Ws);
      const h = total(areas(c.h, tapisH(tw), handH(hw)));
      if (h <= H) { out.push(grow({ mode: 'wide', rw, tw, hw, cw: c.cw, handAvail: Ws }, H - h, Ws, Ws)); break; }
    }
    const score = (r) => (k ? Math.min(r.rw * 1.1, r.hw) + r.rw * 0.2 : r.rw);
    out.sort((a, b) => score(b) - score(a));
    return out[0] || { mode: 'stack', rw: 22, tw: 22, hw: k ? 30 : 0, cw: 104, handAvail: W };
  }

  function layout(rerender = true) {
    const cs = getComputedStyle(table);
    const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const W = Math.min(window.innerWidth, 1280) - padX;
    const H = window.innerHeight - $('.topbar').offsetHeight - padY;
    const v = S.st;
    const sitting = v && seated() && v.status !== 'waiting';
    const np = v ? Math.max(2, active().length) : 2;
    const no = v ? v.players.filter((_, p) => p !== S.seat).length : 1;
    const f = fit(W, H, np, no, sitting ? v.hand : 0);
    const px = (n) => Math.floor(n) + 'px';
    const root = document.documentElement.style;
    root.setProperty('--rw', px(f.rw));
    root.setProperty('--tw', px(f.tw));
    root.setProperty('--hw', px(f.hw || 40));
    root.setProperty('--chipw', px(f.cw));
    root.setProperty('--tc', String(f.tc || 1));
    S.mode = f.mode;
    S.hw = Math.floor(f.hw || 40);
    S.handAvail = Math.floor(f.handAvail);
    table.classList.toggle('stack', f.mode === 'stack');
    table.classList.toggle('side', f.mode === 'side');
    table.classList.toggle('wide', f.mode === 'wide');
    if (rerender && S.st) render(false);
  }

  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(layout, 80); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.st) poll(); });

  if (S.game) enterGame(); else showLobby();
})();
