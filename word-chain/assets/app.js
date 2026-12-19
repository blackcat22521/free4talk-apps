// Word Chain / Nối Từ: a Free4Talk External App.
//
// Players take turns saying a word that continues the chain: in Vietnamese the
// next two-syllable word starts with the last syllable (bánh mì -> mì gói), in
// English the next word starts with the last letter (apple -> egg).
//
// The OWNER's browser is the referee. It alone loads the dictionary, checks
// every word, runs the clock and broadcasts a public STATE over TCP. Everyone
// else sends their moves to it. Words that are not in the dictionary can be put
// to a room vote; the host's browser remembers the words the room accepts.
(function () {
  'use strict';

  const L = window.WC_LANG;
  const STARTERS = window.WC_STARTERS;
  const I18N = window.WC_I18N;

  const VOTE_MS = 12000;
  const MAX_ASKS = 2;
  const LIVES = [1, 2, 3, 5];
  const TIMES = [10, 15, 20, 30];
  const COLORS = ['#ff8a5c', '#4cc9f0', '#ffd166', '#7bd389', '#c79bff', '#ff6f9c', '#5eead4', '#f4a261', '#9ab8ff', '#d9f26b'];
  const FONT = "'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
  const DEFAULTS = { lang: 'vi', lives: 3, time: 20, speed: true, letters: 1, dead: false, vote: true };

  const $ = s => document.querySelector(s);
  function h(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function button(cls, text, onClick) {
    const b = h('button', cls, text);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  function shuffle(list) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const store = {
    get(k, d) {
      try {
        const v = localStorage.getItem(k);
        return v == null ? d : JSON.parse(v);
      } catch (err) {
        return d;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(k, JSON.stringify(v));
      } catch (err) {
        /* storage blocked: settings just aren't remembered */
      }
    },
  };

  // ------------------------------------------------------------ preferences (this device)
  let uiLang = store.get('wc-lang', '') || ((navigator.language || '').toLowerCase().startsWith('vi') ? 'vi' : 'en');
  if (!I18N[uiLang]) uiLang = 'en';
  let soundOn = store.get('wc-sound', true) !== false;
  let wantWatch = store.get('wc-watch', false) === true;

  function tr(key, ...args) {
    const v = I18N[uiLang][key] !== undefined ? I18N[uiLang][key] : I18N.en[key];
    if (typeof v === 'function') return v(...args);
    return v === undefined ? key : v;
  }

  // ------------------------------------------------------------ session
  let me = { id: '', role: '' };
  let others = []; // everyone else who has the app open: [{ id, role }]
  let display = 'NORMAL';
  let started = false;

  const isOwner = () => me.role === 'OWNER';
  function ownerId() {
    if (isOwner()) return me.id;
    const o = others.find(p => p.role === 'OWNER');
    return o ? o.id : '';
  }
  function present() {
    const ids = others.map(p => p.id);
    if (me.id) ids.unshift(me.id);
    return [...new Set(ids)];
  }

  // ------------------------------------------------------------ network
  function send(to, data, protocol) {
    window.F4T.send([].concat(to).filter(id => id && id !== me.id), data, protocol);
  }
  function toAll(data) {
    send(present(), data);
    onClient(me.id, data);
  }
  function toOne(id, data) {
    if (id === me.id) onClient(me.id, data);
    else send(id, data);
  }
  function toOwner(data) {
    if (isOwner()) onOwner(me.id, data);
    else if (ownerId()) send(ownerId(), data);
  }

  // ------------------------------------------------------------ public state (sent by the owner)
  let S = {
    phase: 'LOBBY', // LOBBY | PLAY | VOTE | END
    game: 0,
    settings: { ...DEFAULTS },
    dict: 'loading', // loading | ready | error (the host's dictionary for settings.lang)
    learned: 0,
    watchers: [],
    roster: [], // players in this game
    order: [], // turn order
    lives: {},
    score: {},
    out: [], // in the order they were knocked out
    left: [], // closed the app during the game
    turn: '',
    turnNo: 0,
    lap: 0,
    turnTime: DEFAULTS.time,
    link: null, // what the next word must start with: { key, shown }
    chain: [], // { w, by, s: 1 for an opening word, v: 1 if the room voted it in }
    news: null, // { k, w }
    vote: null, // { w, by, voters, yes, no }
    asks: 0,
    end: null, // { ranking, winner, total, longest }
  };
  const inGame = () => S.phase === 'PLAY' || S.phase === 'VOTE';
  const alive = id => (S.lives[id] || 0) > 0 && !S.left.includes(id);

  // ------------------------------------------------------------ owner: the referee
  const O = {
    endsAt: 0,
    turnLeft: 0, // turn time saved while a vote runs
    used: new Set(),
    pending: null, // the word being voted on
    dicts: {},
    heads: {}, // first syllables (vi) or first 1-2 letters (en) of every dictionary word
    loading: '',
    bag: { vi: [], en: [] },
    learned: { vi: new Set(store.get('wc-learned-vi', [])), en: new Set(store.get('wc-learned-en', [])) },
    init: false,
  };

  function ownerInit() {
    if (O.init) return;
    O.init = true;
    const saved = store.get('wc-settings', {}) || {};
    const s = { ...DEFAULTS };
    if (L.LANGS[saved.lang]) s.lang = saved.lang;
    if (LIVES.includes(saved.lives)) s.lives = saved.lives;
    if (TIMES.includes(saved.time)) s.time = saved.time;
    if (typeof saved.speed === 'boolean') s.speed = saved.speed;
    if (saved.letters === 1 || saved.letters === 2) s.letters = saved.letters;
    if (typeof saved.dead === 'boolean') s.dead = saved.dead;
    if (typeof saved.vote === 'boolean') s.vote = saved.vote;
    S.settings = s;
    S.turnTime = s.time;
    loadDict(s.lang);
  }

  function loadDict(lang) {
    if (O.dicts[lang]) {
      S.dict = 'ready';
      return;
    }
    S.dict = 'loading';
    if (O.loading === lang) return;
    O.loading = lang;
    fetch(`./assets/dict/${lang}.txt`)
      .then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then(text => {
        const words = new Set();
        const heads = new Set();
        for (const k of text.split(/\r?\n/)) {
          if (!k) continue;
          words.add(k);
          for (const x of L.headsOf(lang, k)) heads.add(x);
        }
        O.dicts[lang] = words;
        O.heads[lang] = heads;
      })
      .catch(() => {})
      .then(() => {
        O.loading = '';
        if (S.settings.lang === lang) {
          S.dict = O.dicts[lang] ? 'ready' : 'error';
          push();
        }
      });
  }

  function hasHead(lang, key) {
    if (O.heads[lang].has(key)) return true;
    for (const w of O.learned[lang]) if (L.headsOf(lang, w).includes(key)) return true;
    return false;
  }
  function saveLearned(lang) {
    store.set(`wc-learned-${lang}`, [...O.learned[lang]].slice(-3000));
  }

  const remaining = () => (O.endsAt ? Math.max(0, O.endsAt - Date.now()) : 0);
  function push() {
    if (!isOwner() || !started) return;
    S.learned = O.learned[S.settings.lang].size;
    toAll({ t: 'S', s: S, rem: remaining(), trem: S.phase === 'VOTE' ? O.turnLeft : 0 });
  }
  const evt = (k, p = {}) => toAll({ t: 'E', k, ...p });

  function onOwner(from, d) {
    if (!d || typeof d !== 'object' || !from) return;
    switch (d.t) {
      case 'HI':
      case 'SEAT':
        setWatch(from, d.watch === true);
        return push();
      case 'WORD':
        return judge(from, d.w, d.ask === true);
      case 'GIVEUP':
        if (S.phase === 'PLAY' && S.turn === from) loseLife(from, 'giveup');
        return;
      case 'VOTE':
        return castVote(from, d.yes === true);
      default:
    }
  }

  function setWatch(id, on) {
    const w = new Set(S.watchers);
    if (on) w.add(id);
    else w.delete(id);
    S.watchers = [...w];
  }

  function setSetting(key, value) {
    if (!isOwner() || S.phase !== 'LOBBY') return;
    S.settings = { ...S.settings, [key]: value };
    S.turnTime = S.settings.time;
    store.set('wc-settings', S.settings);
    if (key === 'lang') loadDict(value);
    push();
  }

  function lobbyPlayers() {
    return present().filter(id => !S.watchers.includes(id));
  }

  function startGame() {
    if (!isOwner() || S.phase !== 'LOBBY' || S.dict !== 'ready') return;
    const players = lobbyPlayers();
    if (!players.length) return;
    const st = S.settings;
    Object.assign(S, {
      phase: 'PLAY',
      game: S.game + 1,
      roster: players,
      order: shuffle(players),
      lives: {},
      score: {},
      out: [],
      left: [],
      lap: 0,
      turnTime: st.time,
      chain: [],
      vote: null,
      end: null,
    });
    players.forEach(id => {
      S.lives[id] = st.lives;
      S.score[id] = 0;
    });
    O.used = new Set();
    O.pending = null;
    freshWord('start');
    beginTurn(S.order[0]);
    evt('start');
  }

  function backToLobby() {
    if (!isOwner() || S.phase !== 'END') return;
    Object.assign(S, { phase: 'LOBBY', turn: '', vote: null, news: null });
    O.endsAt = 0;
    push();
  }

  // An opening word: at the start, and after a lost life.
  function freshWord(reason) {
    const lang = S.settings.lang;
    const rules = L.LANGS[lang];
    const ok = w => w && !O.used.has(w.key) && hasHead(lang, L.link(lang, w, S.settings.letters).key);
    let word = null;
    for (let i = 0; i < STARTERS[lang].length * 2 && !word; i++) {
      if (!O.bag[lang].length) O.bag[lang] = shuffle(STARTERS[lang]);
      const w = rules.parse(O.bag[lang].pop());
      if (ok(w)) word = w;
    }
    if (!word) {
      // Every opening word was used (a very long game): take any dictionary word.
      const all = [...O.dicts[lang]];
      for (let i = 0; i < 500 && !word; i++) {
        const w = rules.parse(all[Math.floor(Math.random() * all.length)]);
        if (ok(w)) word = w;
      }
    }
    O.used.add(word.key);
    S.chain.push({ w: word.shown, by: '', s: 1 });
    S.link = L.link(lang, word, S.settings.letters);
    S.news = { k: reason };
  }

  function beginTurn(id) {
    S.turn = id;
    S.turnNo++;
    S.asks = 0;
    O.endsAt = Date.now() + S.turnTime * 1000;
    push();
  }

  function nextAfter(from) {
    const n = S.order.length;
    const i = S.order.indexOf(from);
    for (let j = 1; j <= n; j++) {
      const id = S.order[(i + j) % n];
      if (alive(id)) return { id, wrapped: i + j >= n };
    }
    return null;
  }

  function advance(from) {
    if (checkEnd()) return;
    const next = nextAfter(from);
    if (!next) return endGame();
    if (next.wrapped) {
      S.lap++;
      const t = S.settings.time;
      if (S.settings.speed) S.turnTime = Math.max(Math.ceil(t / 2), t - S.lap);
    }
    beginTurn(next.id);
  }

  function checkEnd() {
    const live = S.order.filter(alive);
    const over = S.roster.length >= 2 ? live.length <= 1 : live.length === 0;
    if (over) endGame();
    return over;
  }

  function endGame() {
    const live = S.order.filter(alive).sort((a, b) => S.score[b] - S.score[a]);
    const ranking = [...new Set([...live, ...[...S.out].reverse(), ...[...S.left].reverse()])];
    const words = S.chain.filter(c => !c.s);
    const longest = words.reduce((best, c) => (!best || [...c.w].length > [...best.w].length ? c : best), null);
    S.end = { ranking, winner: S.roster.length >= 2 ? live[0] || '' : '', total: words.length, longest };
    S.phase = 'END';
    S.turn = '';
    S.vote = null;
    O.pending = null;
    O.endsAt = 0;
    push();
    evt('end');
  }

  function loseLife(id, why) {
    S.lives[id] = Math.max(0, (S.lives[id] || 0) - 1);
    const out = S.lives[id] === 0;
    if (out) S.out.push(id);
    evt(out ? 'out' : 'life', { id });
    if (checkEnd()) return;
    freshWord(out ? 'out' : why);
    advance(id);
  }

  const voterList = by => S.roster.filter(id => id !== by && !S.left.includes(id) && present().includes(id));

  function judge(id, text, ask) {
    if (S.phase !== 'PLAY' || S.turn !== id) return;
    const lang = S.settings.lang;
    const rules = L.LANGS[lang];
    const nope = (k, extra = {}) => toOne(id, { t: 'NO', k, n: S.turnNo, ...extra });
    const w = rules.parse(String(text || '').slice(0, 60));
    if (!w) return nope('format');
    if (!L.follows(lang, w, S.link)) return nope('chain', { x: S.link.shown });
    if (O.used.has(w.key)) return nope('used', { w: w.shown });
    if (rules.blocked(w.key)) return nope('blocked');
    if (O.dicts[lang].has(w.key) || O.learned[lang].has(w.key)) {
      const next = L.link(lang, w, S.settings.letters);
      if (!S.settings.dead && !hasHead(lang, next.key)) return nope('dead', { x: next.shown });
      return accept(id, w, false);
    }
    const voters = voterList(id);
    // Playing alone there is nobody to ask: the player may count the word themselves.
    const solo = S.settings.vote && S.roster.length === 1;
    if (solo) return ask ? accept(id, w, false) : nope('unknown', { w: w.shown, canSelf: true });
    const canVote = S.settings.vote && voters.length > 0;
    const canAsk = canVote && S.asks < MAX_ASKS;
    if (ask && canAsk) return startVote(id, w, voters);
    return nope(ask && canVote ? 'noAsks' : 'unknown', { w: w.shown, canAsk });
  }

  function accept(id, w, voted) {
    O.used.add(w.key);
    S.chain.push(voted ? { w: w.shown, by: id, v: 1 } : { w: w.shown, by: id });
    S.score[id] = (S.score[id] || 0) + 1;
    S.link = L.link(S.settings.lang, w, S.settings.letters);
    S.news = voted ? { k: 'voteYes', w: w.shown } : null;
    evt('ok', { id });
    advance(id);
  }

  function startVote(id, w, voters) {
    O.pending = w;
    O.turnLeft = Math.max(3000, remaining());
    O.endsAt = Date.now() + VOTE_MS;
    S.asks++;
    S.phase = 'VOTE';
    S.vote = { w: w.shown, by: id, voters, yes: [], no: [] };
    push();
    evt('vote', { id });
  }

  function castVote(id, yes) {
    const v = S.vote;
    if (S.phase !== 'VOTE' || !v || !v.voters.includes(id)) return;
    v.yes = v.yes.filter(x => x !== id);
    v.no = v.no.filter(x => x !== id);
    (yes ? v.yes : v.no).push(id);
    if (v.yes.length + v.no.length >= v.voters.length) return resolveVote();
    push();
  }

  function resolveVote() {
    const v = S.vote;
    const w = O.pending;
    S.phase = 'PLAY';
    S.vote = null;
    O.pending = null;
    if (!v || !w) return push();
    if (v.no.length <= v.yes.length) {
      const lang = S.settings.lang;
      O.learned[lang].add(w.key);
      saveLearned(lang);
      return accept(v.by, w, true);
    }
    O.endsAt = Date.now() + O.turnLeft;
    S.news = { k: 'voteNo', w: v.w };
    toOne(v.by, { t: 'NO', k: 'voteNo', n: S.turnNo });
    push();
    evt('voteNo', { id: v.by });
  }

  // Someone closed the app: drop them from the game without a penalty.
  function ownerRoster() {
    const here = present();
    S.watchers = S.watchers.filter(id => here.includes(id));
    if (inGame()) {
      const gone = S.roster.filter(id => !here.includes(id) && !S.left.includes(id));
      if (gone.length) {
        S.left.push(...gone);
        if (S.vote) {
          const v = S.vote;
          v.voters = v.voters.filter(id => here.includes(id));
          v.yes = v.yes.filter(id => here.includes(id));
          v.no = v.no.filter(id => here.includes(id));
          if (gone.includes(v.by)) {
            S.phase = 'PLAY';
            S.vote = null;
            O.pending = null;
          }
        }
        if (checkEnd()) return;
        if (gone.includes(S.turn)) {
          S.news = { k: 'left' };
          return advance(S.turn);
        }
        if (S.vote && S.vote.yes.length + S.vote.no.length >= S.vote.voters.length) return resolveVote();
      }
    }
    push();
  }

  function ownerTick() {
    if (!isOwner() || !O.endsAt || Date.now() < O.endsAt) return;
    if (S.phase === 'PLAY') loseLife(S.turn, 'time');
    else if (S.phase === 'VOTE') resolveVote();
    else O.endsAt = 0;
  }

  function forgetLearned() {
    const lang = S.settings.lang;
    O.learned[lang].clear();
    saveLearned(lang);
    push();
  }

  // ------------------------------------------------------------ client
  let deadline = 0;
  let total = 1;
  let myNo = null; // why my last word was refused: { k, ... }
  let typing = ''; // what the current player is typing (UDP preview)
  let seen = { game: -1, turnNo: -1, phase: '' };

  function onClient(from, d) {
    if (!d || typeof d !== 'object') return;
    const fromOwner = from === ownerId();
    switch (d.t) {
      case 'S':
        if (fromOwner) applyState(d);
        return;
      case 'E':
        if (fromOwner) onEvent(d);
        return;
      case 'NO':
        if (fromOwner && d.n === S.turnNo) showNo(d);
        return;
      case 'TY':
        if (from !== me.id && from === S.turn && d.n === S.turnNo) {
          typing = String(d.x || '').slice(0, 40);
          renderTyping();
        }
        return;
      default:
    }
  }

  function applyState(d) {
    if (!d.s || typeof d.s !== 'object') return;
    S = d.s;
    total = S.phase === 'VOTE' ? VOTE_MS : Math.max(1, S.turnTime * 1000);
    deadline = d.rem ? Date.now() + d.rem : 0;
    const newTurn = S.turnNo !== seen.turnNo || S.game !== seen.game;
    if (newTurn) {
      myNo = null;
      typing = '';
      tySent = '';
      $('#word-in').value = '';
    }
    const phaseChanged = S.phase !== seen.phase;
    seen = { game: S.game, turnNo: S.turnNo, phase: S.phase };
    render();
    if ((newTurn || phaseChanged) && S.phase === 'PLAY' && S.turn === me.id) {
      if (newTurn) sound.turn();
      // Only when the app already has focus: never steal it from the Free4Talk chat.
      if (display === 'NORMAL' && document.hasFocus()) $('#word-in').focus({ preventScroll: true });
    }
  }

  function onEvent(d) {
    switch (d.k) {
      case 'start':
        return sound.start();
      case 'ok':
        sound.ok();
        if (d.id === me.id) $('#word-in').value = '';
        return flashSeat(d.id, 'ok');
      case 'life':
        sound.life();
        if (d.id === me.id) toast(tr('toast.life'));
        return flashSeat(d.id, 'hit');
      case 'out':
        sound.out();
        if (d.id === me.id) toast(tr('toast.out'));
        return flashSeat(d.id, 'hit');
      case 'vote':
        return sound.vote();
      case 'voteNo':
        return d.id === me.id ? null : sound.soft();
      case 'end':
        return sound.win();
      default:
    }
  }

  function showNo(d) {
    myNo = d;
    renderEntry();
    sound.bad();
  }

  function usedKeys() {
    const rules = L.LANGS[S.settings.lang];
    return new Set(S.chain.map(c => (rules.parse(c.w) || {}).key));
  }

  function submit(ask) {
    if (S.phase !== 'PLAY' || S.turn !== me.id) return;
    const input = $('#word-in');
    const lang = S.settings.lang;
    const w = L.LANGS[lang].parse(input.value);
    // Catch the obvious mistakes here, before asking the referee.
    if (!w) return showNo({ k: 'format' });
    if (!L.follows(lang, w, S.link)) return showNo({ k: 'chain', x: S.link.shown });
    if (usedKeys().has(w.key)) return showNo({ k: 'used', w: w.shown });
    toOwner({ t: 'WORD', w: input.value, ask: !!ask });
  }

  let tyTimer = 0;
  let tySent = '';
  function sendTyping() {
    tyTimer = 0;
    const x = $('#word-in').value.slice(0, 40);
    if (x === tySent || S.turn !== me.id) return;
    tySent = x;
    send(present(), { t: 'TY', x, n: S.turnNo }, 'UDP');
  }

  // ------------------------------------------------------------ profile iframes (cached: moving one reloads it)
  const frames = new Map();
  function frame(slot, type, id, style) {
    const k = `${slot}:${type}:${id}`;
    if (!frames.has(k)) {
      const f = type === 'avatar' ? window.F4T.avatar(id, style) : window.F4T.name(id, style);
      f.className = type === 'avatar' ? 'av' : 'nm';
      frames.set(k, f);
    }
    return frames.get(k);
  }
  const avatar = (slot, id, px) => {
    const f = frame(slot, 'avatar', id, { width: `${px}px`, height: `${px}px` });
    f.style.width = f.style.height = `${px}px`;
    return f;
  };
  const nameTag = (slot, id, size = 13, color = '#eef0ff', textAlign = 'left') =>
    frame(slot, 'name', id, {
      textAlign,
      fontFamily: FONT,
      fontSize: `${size}px`,
      fontWeight: '700',
      color,
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      lineHeight: `${Math.round(size * 1.4)}px`,
    });
  // Avatar + name, kept as one cached node per slot and player.
  const chips = new Map();
  function chip(slot, id, px, size, color) {
    const k = `${slot}:${id}`;
    if (!chips.has(k)) {
      const c = h('span', 'chip');
      const nm = h('span', 'inline-name');
      nm.append(nameTag(slot, id, size, color));
      c.append(avatar(slot, id, px), nm);
      chips.set(k, c);
    }
    return chips.get(k);
  }
  function place(box, nodes) {
    // Only touch the DOM when the children really change.
    const want = [].concat(nodes);
    const cur = [...box.childNodes];
    if (want.length === cur.length && want.every((n, i) => n === cur[i])) return;
    cur.forEach(n => !want.includes(n) && n.remove());
    want.forEach((n, i) => {
      if (box.childNodes[i] !== n) box.insertBefore(n, box.childNodes[i] || null);
    });
  }
  const colorOf = id => COLORS[Math.max(0, S.roster.indexOf(id)) % COLORS.length];

  // ------------------------------------------------------------ render
  function render() {
    document.documentElement.lang = uiLang;
    document.body.classList.toggle('mini', display === 'MINIMIZED');
    $('#title').textContent = tr('title');
    $('#lang-btn').textContent = tr('langBtn');
    $('#lang-btn').title = tr('langTitle');
    $('#sound-btn').textContent = soundOn ? '🔊' : '🔇';
    $('#sound-btn').title = soundOn ? tr('soundOn') : tr('soundOff');
    $('#sound-btn').setAttribute('aria-pressed', String(soundOn));
    $('#help-btn').title = tr('help');

    const hostGone = started && !isOwner() && me.id && !ownerId();
    const view = hostGone ? 'gone' : S.phase === 'END' ? 'end' : inGame() ? 'play' : 'lobby';
    ['lobby', 'play', 'end', 'gone'].forEach(v => ($(`#${v}`).hidden = v !== view));
    renderStatus(view);
    renderSeats(view);
    if (view === 'gone') $('#gone-text').textContent = tr('host.gone');
    if (view === 'lobby') renderLobby();
    if (view === 'play') renderPlay();
    if (view === 'end') renderEnd();
    if (!$('#help').hidden) renderHelp();
  }

  function renderStatus(view) {
    let t = '';
    if (view === 'lobby') t = tr('phase.LOBBY');
    else if (view === 'end') t = tr('phase.END');
    else if (view === 'play') {
      t = S.phase === 'VOTE' ? tr('phase.VOTE') : `${tr('phase.PLAY', S.lap + 1)} · ${tr('perTurn', S.turnTime)}`;
      const watching = present().filter(id => !S.roster.includes(id)).length;
      if (watching) t += ` · 👁 ${watching}`;
    }
    $('#status').textContent = t;
  }

  function renderSeats(view) {
    const box = $('#seats');
    if (view === 'gone') return place(box, []);
    const ids = view === 'lobby' ? [...lobbyPlayers(), ...present().filter(id => S.watchers.includes(id))] : S.order;
    const max = Math.max(...Object.values(S.lives), S.settings.lives);
    place(
      box,
      ids.map(id => {
        const el = seatEl(id);
        const watch = view === 'lobby' && S.watchers.includes(id);
        const out = view !== 'lobby' && !alive(id);
        el.classList.toggle('me', id === me.id);
        el.classList.toggle('watch', watch);
        el.classList.toggle('turn', view === 'play' && S.turn === id);
        el.classList.toggle('out', out);
        el.style.setProperty('--c', view === 'lobby' ? '#3a3f6b' : colorOf(id));
        let tag = '';
        if (view === 'lobby') tag = watch ? tr('seat.watch') : tr('seat.play');
        else if (S.left.includes(id)) tag = tr('seat.left');
        else if (out) tag = tr('seat.out');
        if (id === ownerId()) tag = `★ ${tag}`;
        el._tag.textContent = tag;
        if (view === 'lobby') {
          el._hearts.textContent = '';
          el._score.textContent = '';
        } else {
          const n = S.lives[id] || 0;
          el._hearts.textContent = '♥'.repeat(n) + '♡'.repeat(Math.max(0, max - n));
          el._score.textContent = String(S.score[id] || 0);
        }
        return el;
      })
    );
  }

  const seatEls = new Map();
  function seatEl(id) {
    if (seatEls.has(id)) return seatEls.get(id);
    const el = h('div', 'seat');
    const face = h('div', 'face');
    face.append(avatar('seat', id, 40));
    const nm = h('div', 'seat-name');
    nm.append(nameTag('seat', id, 13, '#eef0ff', 'center'));
    el._tag = h('span', 'tag');
    el._hearts = h('span', 'hearts');
    el._score = h('span', 'score');
    const meta = h('div', 'meta');
    meta.append(el._hearts, el._score);
    el.append(face, nm, el._tag, meta);
    seatEls.set(id, el);
    return el;
  }

  function flashSeat(id, kind) {
    const el = seatEls.get(id);
    if (!el) return;
    el.classList.remove('flash-ok', 'flash-hit');
    void el.offsetWidth; // restart the animation
    el.classList.add(kind === 'ok' ? 'flash-ok' : 'flash-hit');
  }

  // ---------------- lobby
  function renderLobby() {
    const st = S.settings;
    $('#how-title').textContent = tr('how.title');
    const steps = [...tr(st.lang === 'vi' ? 'how.vi' : 'how.en')];
    if (st.lang === 'en' && st.letters === 2) steps[0] = tr('how.en2');
    $('#how-steps').replaceChildren(
      ...steps.map(([icon, text, ex]) => {
        const li = h('li');
        li.append(h('span', 'ico', icon), h('span', null, text));
        if (ex) li.append(h('code', 'ex', ex));
        return li;
      })
    );

    $('#set-title').textContent = tr('lobby.settings');
    const rows = [
      seg(tr('set.lang'), 'lang', [['vi', 'Tiếng Việt'], ['en', 'English']]),
      seg(tr('set.lives'), 'lives', LIVES.map(n => [n, `${n} ♥`])),
      seg(tr('set.time'), 'time', TIMES.map(n => [n, `${n}s`])),
      seg(tr('set.speed'), 'speed', [[true, tr('set.on')], [false, tr('set.off')]]),
    ];
    if (st.lang === 'en') rows.push(seg(tr('set.letters'), 'letters', [[1, tr('set.last1')], [2, tr('set.last2')]]));
    rows.push(
      seg(tr('set.dead'), 'dead', [[false, tr('set.deadNo')], [true, tr('set.deadYes')]]),
      seg(tr('set.vote'), 'vote', [[true, tr('set.voteYes')], [false, tr('set.voteNo')]])
    );
    $('#set-rows').replaceChildren(...rows);

    const note = $('#set-note');
    note.replaceChildren();
    if (!isOwner()) note.textContent = tr('lobby.hostOnly');
    else if (S.learned > 0) {
      note.append(h('span', null, `${tr('set.learned', S.learned)} `));
      note.append(button('link', tr('set.forget'), forgetLearned));
    }

    $('#seat-choice').replaceChildren(
      button(wantWatch ? '' : 'on', tr('lobby.iPlay'), () => setWantWatch(false)),
      button(wantWatch ? 'on' : '', tr('lobby.iWatch'), () => setWantWatch(true))
    );

    const n = lobbyPlayers().length;
    const start = $('#start-btn');
    start.hidden = !isOwner();
    start.textContent = tr('lobby.start', n);
    start.disabled = S.dict !== 'ready' || n === 0;
    let msg = '';
    if (!isOwner()) msg = started ? tr('lobby.waitHost') : '';
    else if (S.dict === 'loading') msg = tr('lobby.loading');
    else if (S.dict === 'error') msg = tr('lobby.dictError');
    else if (!n) msg = tr('lobby.needPlayer');
    $('#lobby-msg').textContent = msg;
  }

  function seg(label, key, options) {
    const row = h('div', 'set-row');
    row.append(h('span', 'set-label', label));
    const box = h('div', 'seg');
    options.forEach(([value, text]) => {
      const b = button(S.settings[key] === value ? 'on' : '', text, () => {
        sound.click();
        setSetting(key, value);
      });
      b.disabled = !isOwner();
      box.append(b);
    });
    row.append(box);
    return row;
  }

  function setWantWatch(on) {
    wantWatch = on;
    store.set('wc-watch', on);
    sound.click();
    toOwner({ t: 'SEAT', watch: on });
    render();
  }

  // ---------------- playing
  function renderPlay() {
    const last = S.chain[S.chain.length - 1];
    const lang = S.settings.lang;

    // News line (no names: those only exist inside Free4Talk's iframes)
    const nw = S.news;
    $('#news').textContent = nw ? tr(`news.${nw.k}`, nw.w) : '';

    // The current word, with the part the next word must start with
    const cur = $('#current');
    cur.replaceChildren();
    if (last && S.link) {
      const word = h('div', 'word');
      const linkLen = lang === 'vi' ? [...last.w.split(' ')[1]].length : [...S.link.shown].length;
      const chars = [...last.w];
      word.append(h('span', null, chars.slice(0, chars.length - linkLen).join('')), h('mark', null, chars.slice(-linkLen).join('')));
      if (last.by) word.style.setProperty('--c', colorOf(last.by));
      else word.classList.add('opening');
      const next = h('div', 'next');
      next.append(h('span', 'arrow', '→'), h('b', null, S.link.shown), h('span', 'blank', lang === 'vi' ? ' ___' : '___'));
      cur.append(word, next);
    }

    // Whose turn
    const line = $('#turn-line');
    const mine = S.turn === me.id;
    if (mine && S.phase === 'PLAY') {
      line.className = 'mine';
      place(line, [h('b', null, tr('play.yourTurn')), h('span', 'muted', ` ${tr('play.sayIt')}`)]);
    } else if (S.turn) {
      line.className = '';
      const parts = [h('span', 'muted', tr('play.turnOf')), chip('turn', S.turn, 26, 15, '#ffffff')];
      const next = nextAfter(S.turn);
      if (next && next.id === me.id && S.order.length > 1) parts.push(h('span', 'soon', tr('play.youNext')));
      else if (!S.roster.includes(me.id) || S.left.includes(me.id)) parts.push(h('span', 'soon dim', tr('play.watching')));
      else if (!alive(me.id)) parts.push(h('span', 'soon dim', tr('play.out')));
      // place() keeps the cached chip where it is; only the text parts change.
      place(line, parts);
    } else place(line, []);

    renderEntry();
    renderTyping();
    renderVote();

    // Chain
    $('#chain-title').textContent = tr('play.chain', S.chain.filter(c => !c.s).length);
    const list = $('#chain');
    const recent = S.chain.slice(-30);
    list.replaceChildren(...recent.map(chainTile));
    list.scrollLeft = list.scrollWidth;
  }

  function chainTile(c) {
    const li = h('li', c.s ? 'tile opening' : 'tile');
    if (!c.s) li.style.setProperty('--c', colorOf(c.by));
    li.append(h('span', 'w', c.w));
    if (c.s) li.append(h('small', null, tr('play.start')));
    if (c.v) li.append(h('small', 'voted', '✓'));
    return li;
  }

  function renderEntry() {
    const mine = S.phase === 'PLAY' && S.turn === me.id;
    $('#entry').hidden = !mine;
    $('#entry-extra').hidden = !mine;
    if (!mine) return;
    const input = $('#word-in');
    input.placeholder = S.link ? tr(`play.ph.${S.settings.lang}`, S.link.shown) : '';
    input.lang = S.settings.lang;
    $('#send-btn').textContent = tr('play.send');
    $('#giveup-btn').textContent = tr('play.giveUp');
    const fb = $('#feedback');
    fb.textContent = myNo ? noText(myNo) : '';
    fb.className = myNo ? 'bad' : '';
    const ask = $('#ask-btn');
    ask.hidden = !(myNo && myNo.k === 'unknown' && (myNo.canAsk || myNo.canSelf));
    ask.textContent = myNo && myNo.canSelf ? `✓ ${tr('play.selfOk')}` : `🗳 ${tr('play.ask')}`;
  }

  function noText(d) {
    switch (d.k) {
      case 'format':
        return tr(`no.format.${S.settings.lang}`);
      case 'chain':
        return tr('no.chain', d.x);
      case 'used':
        return tr('no.used', d.w);
      case 'blocked':
        return tr('no.blocked');
      case 'dead':
        return tr('no.dead', d.x);
      case 'unknown':
        return tr('no.unknown', d.w) + (d.canAsk ? tr('no.unknownAsk') : d.canSelf ? tr('no.unknownSelf') : '');
      case 'noAsks':
        return `${tr('no.unknown', d.w)} ${tr('no.noAsks')}`;
      case 'voteNo':
        return tr('no.voteNo');
      default:
        return '';
    }
  }

  function renderTyping() {
    const el = $('#typing');
    const show = S.phase === 'PLAY' && S.turn !== me.id && typing;
    el.textContent = show ? `✎ ${typing}` : '';
  }

  function renderVote() {
    const box = $('#vote');
    const v = S.vote;
    box.hidden = !(S.phase === 'VOTE' && v);
    if (box.hidden) return;
    const parts = [
      h('h3', null, tr('vote.title')),
      h('div', 'vote-word', `“${v.w}”`),
      h('span', 'muted vote-by', tr('vote.by')),
      chip('vote', v.by, 24, 14, '#ffffff'),
    ];
    if (v.voters.includes(me.id)) {
      const row = h('div', 'row');
      row.append(
        button(v.yes.includes(me.id) ? 'yes on' : 'yes', tr('vote.yes'), () => {
          sound.click();
          toOwner({ t: 'VOTE', yes: true });
        }),
        button(v.no.includes(me.id) ? 'no on' : 'no', tr('vote.no'), () => {
          sound.click();
          toOwner({ t: 'VOTE', yes: false });
        })
      );
      parts.push(row);
    } else if (v.by === me.id) parts.push(h('p', 'muted', tr('vote.wait')));
    parts.push(h('p', 'tally', tr('vote.tally', v.yes.length, v.no.length, v.voters.length)));
    parts.push(h('p', 'muted small', tr('vote.rule')));
    place(box, parts);
  }

  // ---------------- game over
  function renderEnd() {
    const e = S.end;
    if (!e) return;
    const win = $('#winner');
    if (e.winner) {
      place(win, [chip('win', e.winner, 52, 22, '#ffd166'), h('div', 'win-line', `🏆 ${tr('end.wins')}`)]);
    } else if (S.roster.length === 1) {
      place(win, [chip('win', S.roster[0], 52, 22, '#ffd166'), h('div', 'win-line', `🔗 ${tr('end.solo', e.total)}`)]);
    } else {
      place(win, [h('div', 'win-line', tr('end.nobody'))]);
    }

    const stats = $('#stats');
    stats.replaceChildren();
    const stat = (label, value) => {
      const d = h('div', 'stat');
      d.append(h('span', 'muted', label), value);
      stats.append(d);
    };
    stat(tr('end.total'), h('b', null, String(e.total)));
    if (e.longest) {
      const b = h('b', 'longest', e.longest.w);
      b.style.setProperty('--c', colorOf(e.longest.by));
      stat(tr('end.longest'), b);
    }

    $('#rank-title').textContent = tr('end.ranking');
    const sig = JSON.stringify([S.game, uiLang, e.ranking]);
    const ranking = $('#ranking');
    if (ranking.dataset.sig !== sig) {
      ranking.dataset.sig = sig;
      ranking.replaceChildren(
        ...e.ranking.map((id, i) => {
          const li = h('li', 'rank');
          li.style.setProperty('--c', colorOf(id));
          const status = S.left.includes(id) ? tr('seat.left') : alive(id) ? '' : tr('seat.out');
          li.append(
            h('span', 'pos', String(i + 1)),
            chip('rank', id, 28, 14),
            h('span', 'muted small', status),
            h('b', 'pts', tr('end.words', S.score[id] || 0))
          );
          return li;
        })
      );
    }

    $('#full-title').textContent = tr('play.chain', e.total);
    $('#full-chain').replaceChildren(...S.chain.map(chainTile));

    const again = $('#again-btn');
    again.hidden = !isOwner();
    again.textContent = tr('end.again');
    $('#end-msg').textContent = isOwner() ? '' : tr('end.waitHost');
  }

  // ---------------- help
  function renderHelp() {
    $('#help-title').textContent = tr('help.title');
    $('#help-close').textContent = tr('close');
    $('#help-body').replaceChildren(...tr('help.body').flatMap(([dt, dd]) => [h('dt', null, dt), h('dd', null, dd)]));
  }
  function setHelp(open) {
    $('#help').hidden = !open;
    if (open) {
      renderHelp();
      $('#help-close').focus({ preventScroll: true });
    }
  }

  let toastTimer = 0;
  function toast(text) {
    const t = $('#toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 2600);
  }

  // ------------------------------------------------------------ clock
  let lastBeep = -1;
  function tick() {
    ownerTick();
    const box = $('#timer');
    if (!inGame() || !deadline) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const left = Math.max(0, deadline - Date.now());
    const secs = Math.ceil(left / 1000);
    box.querySelector('i').style.width = `${Math.min(100, (100 * left) / total)}%`;
    box.querySelector('span').textContent = String(secs);
    box.classList.toggle('hurry', S.phase === 'PLAY' && secs <= 5);
    box.classList.toggle('voting', S.phase === 'VOTE');
    if (S.phase === 'PLAY' && S.turn === me.id && secs <= 5 && secs > 0 && secs !== lastBeep) {
      lastBeep = secs;
      sound.tick();
    }
    if (secs > 5) lastBeep = -1;
  }

  // ------------------------------------------------------------ sound (WebAudio, silent when minimized)
  const sound = (() => {
    let ctx = null;
    let muted = false;
    function ensure() {
      if (!ctx) {
        try {
          ctx = new (window.AudioContext || window.webkitAudioContext)();
        } catch (err) {
          ctx = null;
        }
      }
      if (ctx && ctx.state === 'suspended' && !muted) ctx.resume();
      return ctx;
    }
    function play(notes, step = 0.09, type = 'triangle', vol = 0.05) {
      if (!soundOn || muted || !ensure()) return;
      const t0 = ctx.currentTime + 0.01;
      notes.forEach((f, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = type;
        o.frequency.value = f;
        const t = t0 + i * step;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + step * 1.8);
        o.connect(g).connect(ctx.destination);
        o.start(t);
        o.stop(t + step * 2);
      });
    }
    return {
      unlock: ensure,
      mute(on) {
        muted = on;
        if (ctx) (on ? ctx.suspend() : ctx.resume()).catch(() => {});
      },
      click: () => play([660], 0.04, 'square', 0.02),
      turn: () => play([523, 784], 0.08, 'triangle', 0.06),
      ok: () => play([659, 988], 0.07, 'triangle', 0.05),
      bad: () => play([220, 165], 0.1, 'sawtooth', 0.025),
      soft: () => play([330, 262], 0.08, 'sine', 0.03),
      life: () => play([392, 294, 220], 0.11, 'square', 0.03),
      out: () => play([392, 330, 262, 196], 0.13, 'square', 0.03),
      vote: () => play([880, 880], 0.12, 'sine', 0.04),
      tick: () => play([1200], 0.03, 'square', 0.02),
      start: () => play([523, 659, 784], 0.08, 'triangle', 0.05),
      win: () => play([523, 659, 784, 1047, 1319], 0.11, 'triangle', 0.06),
    };
  })();

  // ------------------------------------------------------------ wiring
  const input = $('#word-in');
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      submit(false);
    }
  });
  input.addEventListener('input', () => {
    if (myNo) {
      myNo = null;
      renderEntry();
    }
    if (!tyTimer) tyTimer = setTimeout(sendTyping, 150);
  });
  $('#send-btn').addEventListener('click', () => submit(false));
  $('#ask-btn').addEventListener('click', () => {
    sound.click();
    submit(true);
  });
  $('#giveup-btn').addEventListener('click', () => {
    if (S.phase === 'PLAY' && S.turn === me.id) toOwner({ t: 'GIVEUP' });
  });
  $('#start-btn').addEventListener('click', () => {
    sound.click();
    startGame();
  });
  $('#again-btn').addEventListener('click', () => {
    sound.click();
    backToLobby();
  });
  $('#lang-btn').addEventListener('click', () => {
    uiLang = uiLang === 'vi' ? 'en' : 'vi';
    store.set('wc-lang', uiLang);
    sound.click();
    render();
  });
  $('#sound-btn').addEventListener('click', () => {
    soundOn = !soundOn;
    store.set('wc-sound', soundOn);
    sound.click();
    render();
  });
  $('#help-btn').addEventListener('click', () => setHelp($('#help').hidden));
  $('#help-close').addEventListener('click', () => setHelp(false));
  $('#help').addEventListener('click', e => e.target === e.currentTarget && setHelp(false));
  window.addEventListener('keydown', e => e.key === 'Escape' && setHelp(false));
  window.addEventListener('pointerdown', () => sound.unlock(), { once: true });

  window.addEventListener('f4t:me', e => {
    const d = e.detail || {};
    me = { id: String(d.id || ''), role: d.role };
    if (isOwner()) ownerInit();
    render();
  });
  window.addEventListener('f4t:participants', e => {
    others = e.detail
      .filter(p => p && p.id != null)
      .map(p => ({ id: String(p.id), role: p.role }))
      .filter(p => p.id !== me.id);
    if (isOwner() && started) ownerRoster();
    else render();
  });
  window.addEventListener('f4t:display', e => {
    display = e.detail === 'MINIMIZED' ? 'MINIMIZED' : 'NORMAL';
    sound.mute(display === 'MINIMIZED');
    render();
  });
  window.addEventListener('f4t:message', e => {
    const { from, data } = e.detail;
    if (!data || typeof data !== 'object') return;
    if (isOwner()) onOwner(from, data);
    onClient(from, data);
  });
  window.addEventListener('f4t:ready', () => {
    if (started) return;
    started = true;
    if (isOwner()) {
      ownerInit();
      setWatch(me.id, wantWatch);
      push();
    } else toOwner({ t: 'HI', watch: wantWatch });
    render();
  });

  render();
  setInterval(tick, 100);
  window.F4T.ready();
})();
