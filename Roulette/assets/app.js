/* La Roulette — client : roue, sélection des jeux, synchronisation, lancement de la partie tirée. */
(() => {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const KEY = 'roulette.';
  const AUTO_GO = 4000;        // délai avant d'ouvrir la partie tirée
  const RESULT_HOLD = 12000;   // la roue garde le tirage affiché ce temps-là après l'arrêt

  const store = {
    get(k) { try { return localStorage.getItem(KEY + k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(KEY + k, v); } catch { } },
    del(k) { try { localStorage.removeItem(KEY + k); } catch { } },
  };

  let CATALOG = [];
  try { CATALOG = JSON.parse($('#catalog').textContent) || []; } catch { }
  const GAMES = Object.fromEntries(CATALOG.map((g) => [g.dir, g]));
  const ALL = CATALOG.map((g) => g.dir);

  const S = {
    game: document.body.dataset.game || '',
    token: '',
    seat: -1,
    st: null,
    v: 0,
    busy: false,
    clock: 0,            // décalage entre l'horloge du serveur et la nôtre (ms)
    rot: 0,              // angle actuel de la roue (degrés)
    wheelKey: '',
    anim: null,          // rotation en cours
    seenSpin: null,
    shown: null,         // tirage affiché dans la fenêtre de résultat
    go: null,            // compte à rebours avant l'ouverture de la partie
    holdTimer: null,
    lastEvent: null, lastChat: null, unread: 0,
    pollTimer: null,
    sound: store.get('sound') !== 'off',
  };

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const svg = (tag, attrs = {}) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const serverNow = () => Date.now() + S.clock;
  const mod = (a, m) => ((a % m) + m) % m;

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
    const now = j.now ?? j.state?.now;
    if (now) S.clock = now - Date.now();
    return j;
  }

  async function poll() {
    clearTimeout(S.pollTimer);
    if (!S.busy) {
      try {
        const j = await api('state', { v: S.v });
        if (j.same) updateOnline(j.online);
        else applyState(j.state);
      } catch { }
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

  function savedSelection() {
    try {
      const sel = JSON.parse(store.get('sel') || 'null');
      return Array.isArray(sel) ? sel.filter((d) => GAMES[d]) : null;
    } catch { return null; }
  }

  function showLobby(error) {
    $('#lobby').hidden = false;
    $('#app').hidden = true;
    $('#nameInput').value = store.get('name') || '';
    const last = store.get('last');
    const resume = $('#resumeBtn');
    if (last && store.get('t.' + last)) {
      resume.hidden = false;
      resume.textContent = `Reprendre ma roulette (${last})`;
      resume.onclick = () => (location.href = '?g=' + last);
      $('#createBtn').className = 'btn btn-ghost btn-lg';
    }
    if (error) toast(error, 'error');
  }

  $('#createForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#nameInput').value.trim();
    if (!name) return;
    store.set('name', name);
    const btn = $('#createBtn');
    btn.disabled = true;
    try {
      const j = await api('create', { name, selected: savedSelection() || ALL });
      store.set('t.' + j.game, j.token);
      store.set('last', j.game);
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

  async function enterRoom() {
    S.token = store.get('t.' + S.game) || '';
    $('#app').hidden = false;
    let j;
    try {
      j = await api('state', { v: 0 });
    } catch (e) {
      if (store.get('last') === S.game) store.del('last');
      showLobby(e.message);
      return;
    }
    const st = j.state;
    applyState(st);
    if (st.seat >= 0) store.set('last', S.game);
    if (st.seat < 0 && !st.players[1]) {
      $('#joinInfo').textContent = `${st.players[0].name} vous invite à tirer au sort votre prochain jeu.`;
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
        store.set('last', S.game);
      } else {
        toast('La roulette est déjà complète : vous la regardez en spectateur.', 'info');
      }
      $('#joinModal').hidden = true;
      applyState(j.state, true);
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
    const initial = !S.st;
    S.st = st;
    S.v = st.v;
    S.seat = st.seat;
    if (st.seat >= 0) store.set('sel', JSON.stringify(st.selected));

    handleSpin(initial);
    render();
    handleEvents(st.events, initial);
    handleChat(st.chat, initial);
  }

  function updateOnline(online) {
    if (!S.st) return;
    S.st.online = online;
    renderDuo();
  }

  const V = () => S.st;
  const seated = () => V() && S.seat >= 0;
  const full = () => V() && !!V().players[1];
  const spinning = () => !!S.anim || (V() && V().spin && serverNow() < V().spin.at + V().spin.dur);
  const myName = () => (seated() ? V().players[S.seat].name : '');
  const partner = () => (seated() ? V().players[1 - S.seat] : null);

  /* ====================================================================
     Rendu
     ==================================================================== */

  const AVATAR = ['#3b74c4', '#cf3b4d'];

  function render() {
    renderStatus();
    renderDuo();
    renderPicks();
    renderHistory();
    renderSpinButton();
    renderWheelIfIdle();
  }

  function renderStatus() {
    const v = V();
    let text, mine = false;
    if (spinning()) text = 'La roue tourne…';
    else if (!seated()) text = 'Vous regardez la roulette';
    else if (!full()) text = 'En attente de votre partenaire';
    else if (!v.selected.length) text = 'Choisissez au moins un jeu';
    else { text = 'Prêts ? Lancez la roue !'; mine = true; }
    const pill = $('#statusPill');
    pill.innerHTML = '';
    pill.append(el('span', mine ? 'mine' : '', text));
  }

  function renderDuo() {
    const v = V();
    if (!v) return;
    const list = $('#duo');
    list.innerHTML = '';
    v.players.forEach((pl, p) => {
      const li = el('li', 'pl' + (pl ? '' : ' empty') + (p === S.seat ? ' me' : ''));
      const av = el('span', 'avatar', pl ? pl.name.charAt(0).toUpperCase() : '?');
      av.style.setProperty('--av', pl ? AVATAR[p] : 'rgba(0,0,0,.15)');
      if (pl) {
        const on = p === S.seat || v.online?.[p];
        av.append(el('i', 'dot' + (on ? '' : ' off')));
        li.title = on ? 'En ligne' : 'Absent pour le moment';
      }
      const txt = el('span', 'pl-name', pl ? pl.name : 'En attente…');
      if (p === S.seat) txt.append(el('small', '', ' (vous)'));
      li.append(av, txt);
      list.append(li);
      if (p === 0) list.append(el('li', 'amp', '&'));
    });
    const inv = $('#invite');
    inv.hidden = full() || !seated();
    if (!inv.hidden) {
      $('#shareLink').value = shareUrl();
      $('#shareCode').textContent = v.id;
    }
  }

  function swatch(g) {
    const sw = el('span', 'sw', g.name.replace(/^La /, '').charAt(0));
    sw.style.setProperty('--c1', g.theme[0]);
    sw.style.setProperty('--c2', g.theme[1]);
    return sw;
  }

  function renderPicks() {
    const v = V();
    const list = $('#pickList');
    list.innerHTML = '';
    const locked = !seated() || spinning();
    for (const g of CATALOG) {
      const on = v.selected.includes(g.dir);
      const li = el('li');
      const b = el('button', 'pick' + (on ? ' on' : '') + (v.skip === g.dir ? ' skip' : ''));
      b.type = 'button';
      b.disabled = locked;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      const t = el('span', 'pk-t');
      t.append(el('b', '', g.name), el('small', '', v.skip === g.dir ? 'Tiré la dernière fois' : `${g.kind} · ${g.time}`));
      b.append(swatch(g), t, el('span', 'ck'));
      b.addEventListener('click', () => { sound('click'); action('toggle', { dir: g.dir, on: !on }); });
      li.append(b);
      list.append(li);
    }
    $('#selCount').textContent = `${v.selected.length}/${CATALOG.length}`;
    $('#allBtn').disabled = locked || v.selected.length === CATALOG.length;
    $('#noneBtn').disabled = locked || !v.selected.length;
    const nr = $('#noRepeat');
    nr.checked = v.noRepeat;
    nr.disabled = locked;
  }

  function renderHistory() {
    const v = V();
    const box = $('#historyBox');
    // Le tirage en cours n'apparaît qu'une fois la roue arrêtée.
    const items = v.history.filter((h) => !(spinning() && v.spin && h.n === v.spin.n));
    box.hidden = !items.length;
    const list = $('#history');
    list.innerHTML = '';
    items.forEach((h, i) => {
      const g = GAMES[h.dir] || { name: h.dir, theme: ['#777', '#333'] };
      const li = el('li', i === 0 ? 'latest' : '');
      const t = el('span', 'pk-t');
      t.append(el('b', '', g.name), el('small', '', timeLabel(h.at) + ' · partie ' + h.code));
      const go = el('button', 'btn btn-small ' + (i === 0 ? 'btn-gold' : 'btn-ghost'), h.token ? 'Rejoindre' : 'Regarder');
      go.type = 'button';
      go.addEventListener('click', () => openGame(h));
      li.append(swatch(g), t, go);
      list.append(li);
    });
  }

  function timeLabel(at) {
    const d = new Date(at * 1000);
    const today = new Date().toDateString() === d.toDateString();
    const hm = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    return today ? `Aujourd'hui à ${hm}` : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ` à ${hm}`;
  }

  function renderSpinButton() {
    const v = V();
    const b = $('#spinBtn'), hint = $('#spinHint');
    const ok = seated() && full() && v.selected.length > 0 && !spinning();
    b.disabled = !ok;
    $('#hubBtn').disabled = !ok;
    $('#wheelWrap').classList.toggle('ready', ok);
    let h = '';
    if (!seated()) h = 'Seuls les deux joueurs peuvent lancer la roue.';
    else if (!full()) h = 'La roue se lance quand votre partenaire est là.';
    else if (!v.selected.length) h = 'Ajoutez des jeux sur la roue.';
    else if (spinning()) h = '';
    else if (v.selected.length === 1) h = 'Un seul jeu en lice : le suspense est limité !';
    else h = `${v.selected.length} jeux en lice` + (v.skip ? ` (${GAMES[v.skip]?.name} exclu cette fois)` : '') + '.';
    hint.textContent = h;
  }

  /* ====================================================================
     La roue
     ==================================================================== */

  const P = (r, deg) => {
    const a = (deg * Math.PI) / 180;
    return [+(r * Math.sin(a)).toFixed(3), +(-r * Math.cos(a)).toFixed(3)];
  };

  /** Dessine les cases de la roue (sans la faire tourner). */
  function drawWheel(dirs, skip, win = null) {
    const key = dirs.join(',') + '|' + (skip || '') + '|' + (win ?? '');
    if (key === S.wheelKey) return;
    S.wheelKey = key;
    const g = $('#wheelRot');
    g.innerHTML = '';
    const R = 98;
    const n = dirs.length;
    if (!n) {
      g.append(svg('circle', { r: R, fill: 'rgba(0,0,0,.35)' }));
      const t = svg('text', { class: 'wl empty', y: 46, 'text-anchor': 'middle' });
      t.textContent = 'Aucun jeu';
      g.append(t);
      paintRotation();
      return;
    }
    const a = 360 / n;
    dirs.forEach((dir, i) => {
      const info = GAMES[dir] || { name: dir, theme: ['#777', '#333'] };
      const slice = svg('g', { class: 'slice' + (dir === skip ? ' skip' : '') + (i === win ? ' win' : '') });
      let shape;
      if (n === 1) shape = svg('circle', { r: R });
      else {
        const [x1, y1] = P(R, i * a), [x2, y2] = P(R, (i + 1) * a);
        shape = svg('path', { d: `M0 0L${x1} ${y1}A${R} ${R} 0 ${a > 180 ? 1 : 0} 1 ${x2} ${y2}Z` });
      }
      shape.setAttribute('fill', info.theme[0]);
      slice.append(shape);
      if (dir === skip) {
        const h = shape.cloneNode();
        h.setAttribute('fill', 'url(#hatch)');
        slice.append(h);
      }
      // Libellé le long du rayon, lisible depuis l'extérieur
      const label = info.name;
      const maxLen = 66, chord = 2 * 58 * Math.sin(Math.min(Math.PI / 2, (a * Math.PI) / 360));
      const fs = Math.max(6, Math.min(15, maxLen / (label.length * 0.56), chord * 0.42));
      const lg = svg('g', { transform: `rotate(${(i + 0.5) * a}) rotate(-90)` });
      const t = svg('text', { class: 'wl', x: 90, y: 0, 'text-anchor': 'end', 'dominant-baseline': 'central', 'font-size': fs.toFixed(1) });
      t.textContent = label;
      lg.append(t);
      slice.append(lg);
      g.append(slice);
    });
    g.append(svg('circle', { r: R, fill: 'url(#shade)', 'pointer-events': 'none' }));
    if (n > 1) {
      dirs.forEach((_, i) => {
        const [x, y] = P(R, i * a);
        g.append(svg('line', { x1: 0, y1: 0, x2: x, y2: y, class: 'sep' }));
      });
    }
    // Clous du pourtour
    const pegs = n > 1 ? n * Math.max(1, Math.ceil(12 / n)) : 12;
    for (let i = 0; i < pegs; i++) {
      const [x, y] = P(103.5, (i * 360) / pegs);
      g.append(svg('circle', { cx: x, cy: y, r: 2.1, class: 'peg' }));
    }
    paintRotation();
  }

  function paintRotation() {
    $('#wheelRot').setAttribute('transform', `rotate(${S.rot.toFixed(3)})`);
  }

  /** Angle final de la roue pour un tirage : le centre (décalé) de la case tirée sous le pointeur. */
  function targetAngle(sp, from) {
    const a = 360 / sp.wheel.length;
    const want = mod(-(sp.pick + 0.5 + sp.offset) * a, 360);
    return from + sp.turns * 360 + mod(want - from, 360);
  }

  /** Hors rotation, la roue montre le dernier tirage quelques secondes, puis la sélection actuelle. */
  function renderWheelIfIdle() {
    if (S.anim) return;
    const v = V();
    const sp = v.spin;
    clearTimeout(S.holdTimer);
    if (sp && serverNow() < sp.at + sp.dur + RESULT_HOLD) {
      drawWheel(sp.wheel, sp.skip, S.seenSpin === sp.n ? sp.pick : null);
      S.holdTimer = setTimeout(renderWheelIfIdle, sp.at + sp.dur + RESULT_HOLD - serverNow() + 50);
      return;
    }
    drawWheel(v.selected, v.skip);
  }

  function handleSpin(initial) {
    const sp = V().spin;
    if (!sp || sp.n === S.seenSpin) return;
    const end = sp.at + sp.dur;
    if (initial && serverNow() >= end) {
      // Tirage déjà terminé à l'ouverture de la page : on montre simplement la roue arrêtée.
      S.seenSpin = sp.n;
      S.wheelKey = '';
      S.rot = mod(targetAngle(sp, 0), 360);
      return;
    }
    S.seenSpin = sp.n;
    startSpin(sp);
  }

  const ease = (t) => 1 - Math.pow(1 - t, 3.6);

  function startSpin(sp) {
    closeResult(true);
    S.wheelKey = '';
    drawWheel(sp.wheel, sp.skip);
    const from = mod(S.rot, 360);
    S.rot = from;
    const to = targetAngle(sp, from);
    const p0 = Math.min(1, Math.max(0, (serverNow() - sp.at) / sp.dur));
    const e0 = ease(p0);
    const a = 360 / sp.wheel.length;
    let lastSlice = Math.floor(mod(-from, 360) / a);
    S.anim = { sp };
    if (sp.by !== S.seat) toast(`${V().players[sp.by]?.name ?? 'Votre partenaire'} lance la roulette !`, 'turn', 2200);
    sound('whoosh');

    const frame = () => {
      if (!S.anim || S.anim.sp !== sp) return;
      const t = Math.min(1, Math.max(0, (serverNow() - sp.at) / sp.dur));
      const k = e0 >= 0.999 ? 1 : (ease(t) - e0) / (1 - e0);
      S.rot = from + (to - from) * Math.max(0, k);
      paintRotation();
      const slice = Math.floor(mod(-S.rot, 360) / a);
      if (slice !== lastSlice) {
        lastSlice = slice;
        tick();
      }
      if (t >= 1) finishSpin(sp, to);
      else S.anim.raf = requestAnimationFrame(frame);
    };
    S.anim.raf = requestAnimationFrame(frame);
    // Filet de sécurité si l'onglet est en arrière-plan (requestAnimationFrame suspendu)
    S.anim.timer = setTimeout(() => finishSpin(sp, to), Math.max(0, sp.at + sp.dur - serverNow()) + 400);
    render();
  }

  function tick() {
    const p = $('#pointer');
    p.classList.remove('flick');
    void p.offsetWidth;
    p.classList.add('flick');
    sound('tick');
  }

  function finishSpin(sp, to) {
    if (!S.anim || S.anim.sp !== sp) return;
    cancelAnimationFrame(S.anim.raf);
    clearTimeout(S.anim.timer);
    S.anim = null;
    S.rot = to;
    S.wheelKey = '';
    drawWheel(sp.wheel, sp.skip, sp.pick);
    paintRotation();
    sound('win');
    render();
    setTimeout(() => showResult(sp), 1300);
  }

  /* ---------- Résultat et lancement ---------- */

  function showResult(sp) {
    const g = GAMES[sp.dir] || { name: sp.dir, theme: ['#777', '#333'] };
    const badge = $('#resultBadge');
    badge.innerHTML = '';
    badge.append(swatch(g));
    badge.style.setProperty('--c1', g.theme[0]);
    badge.style.setProperty('--c2', g.theme[1]);
    $('#resultTitle').textContent = `Ce sera ${g.name} !`;
    S.shown = sp;
    const mine = seated() && sp.token;
    $('#goBtn').textContent = mine ? 'Jouer maintenant' : 'Regarder la partie';
    $('#stayBtn').textContent = mine ? 'Rester sur la roulette' : 'Fermer';
    $('#resultModal').hidden = false;
    if (mine) {
      const other = partner()?.name;
      $('#resultText').textContent = `La partie est prête${other ? ` avec ${other}` : ''} : ouverture de la table…`;
      const bar = $('#countBar');
      $('#countdown').hidden = false;
      bar.style.transition = 'none';
      bar.style.width = '0%';
      void bar.offsetWidth;
      bar.style.transition = `width ${AUTO_GO}ms linear`;
      bar.style.width = '100%';
      clearTimeout(S.go);
      S.go = setTimeout(() => openGame(sp), AUTO_GO);
    } else {
      $('#resultText').textContent = 'La partie est lancée pour les deux joueurs.';
      $('#countdown').hidden = true;
    }
  }

  function closeResult(silent) {
    clearTimeout(S.go);
    S.go = null;
    $('#resultModal').hidden = true;
    if (!silent && S.shown) toast('Retrouvez la partie dans « Derniers tirages ».', 'info', 2600);
    S.shown = null;
  }

  $('#goBtn').addEventListener('click', () => S.shown && openGame(S.shown));
  $('#stayBtn').addEventListener('click', () => closeResult(false));

  /** Range le jeton dans le stockage du jeu tiré (comme s'il avait créé ou rejoint la partie), puis ouvre la table. */
  function openGame(h) {
    const g = GAMES[h.dir];
    if (!g || !h.code) return;
    clearTimeout(S.go);
    if (h.token) {
      try {
        localStorage.setItem(g.key + 't.' + h.code, h.token);
        if (myName()) localStorage.setItem(g.key + 'name', myName());
      } catch { }
    }
    location.href = '../' + encodeURIComponent(h.dir) + '/?g=' + encodeURIComponent(h.code);
  }

  /* ---------- Actions ---------- */

  function spin() {
    if ($('#spinBtn').disabled) return;
    unlockAudio();
    action('spin');
  }
  $('#spinBtn').addEventListener('click', spin);
  $('#hubBtn').addEventListener('click', spin);
  $('#allBtn').addEventListener('click', () => action('select', { games: ALL }));
  $('#noneBtn').addEventListener('click', () => action('select', { games: [] }));
  $('#noRepeat').addEventListener('change', (e) => action('option', { noRepeat: e.target.checked }));

  /* ---------- Événements et discussion ---------- */

  function handleEvents(evs, initial) {
    const maxId = evs.length ? evs[evs.length - 1].id : 0;
    if (initial || S.lastEvent === null) { S.lastEvent = maxId; return; }
    for (const ev of evs) {
      if (ev.id <= S.lastEvent || ev.seat === S.seat) continue;
      switch (ev.kind) {
        case 'join': toast(ev.text, 'call', 3000); sound('join'); break;
        case 'spin': break;   // annoncé au départ de la roue
        default: toast(ev.text, 'info', 2600);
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
      for (const m of fresh) toast(`💬 ${V().players[m.p]?.name ?? ''} : ${m.text}`, 'info', 4000);
    }
    sound('msg');
  }

  function renderChat() {
    const log = $('#chatLog');
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.innerHTML = '';
    const chat = V() ? V().chat : [];
    if (!chat.length) log.append(el('div', 'empty', 'Aucun message pour le moment.'));
    for (const m of chat) {
      const d = el('div', 'msg' + (m.p === S.seat ? ' mine' : ''));
      d.append(el('b', '', V().players[m.p]?.name ?? ''), document.createTextNode(m.text));
      log.append(d);
    }
    if (atBottom) log.scrollTop = log.scrollHeight;
  }

  function updateBadge() {
    const b = $('#chatBadge');
    b.hidden = !S.unread;
    b.textContent = S.unread > 9 ? '9+' : String(S.unread);
  }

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
      try { await navigator.share({ title: 'On tire notre jeu au sort ?', text: 'Viens faire tourner la roulette avec moi !', url }); return; }
      catch { }
    }
    if (await copy(url)) toast('Lien de la roulette copié !', 'info', 2000);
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

  const soundBtn = $('#soundBtn');
  soundBtn.classList.toggle('off', !S.sound);
  soundBtn.addEventListener('click', () => {
    S.sound = !S.sound;
    store.set('sound', S.sound ? 'on' : 'off');
    soundBtn.classList.toggle('off', !S.sound);
    if (S.sound) { unlockAudio(); sound('click'); }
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
    g.gain.exponentialRampToValueAtTime(vol, actx.currentTime + start + 0.005);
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
      if (kind === 'tick') { swish(3800, 0.35, 0.025); tone(1500, 0, 0.03, 'square', 0.025); }
      else if (kind === 'click') swish(2600, 0.3, 0.04);
      else if (kind === 'whoosh') { swish(900, 0.5, 0.5); swish(1600, 0.3, 0.35, 0.05); }
      else if (kind === 'join') { tone(660, 0, 0.18); tone(990, 0.12, 0.3); }
      else if (kind === 'msg') tone(880, 0, 0.12, 'sine', 0.08);
      else if (kind === 'error') tone(180, 0, 0.18, 'square', 0.05);
      else if (kind === 'win') [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.09, 0.4, 'triangle', 0.13));
    } catch { }
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.st) poll(); });

  if (S.game) enterRoom(); else showLobby();
})();
