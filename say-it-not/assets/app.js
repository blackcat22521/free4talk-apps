// Say It Not: a Free4Talk External App.
//
// One player describes the words on a board of 16, out loud in the room, without
// saying them; the others race to type them. The first right guess takes the
// word. Harder words score more and the describer gets half of what is found.
// Play each for yourself or in 2 to 4 teams; in teams, only the describer's team
// guesses while the others watch the board.
//
// The OWNER's browser is the referee. It deals the words, checks every guess,
// runs the clock and broadcasts a public STATE over TCP that never holds a word
// before it is found. The words go privately (B) to whoever may see the board:
// the describer and everyone who is not guessing this turn.
(function () {
  'use strict';

  const I18N = window.QC_I18N;
  const WORDS = window.QC_WORDS || {};
  const M = window.QC_MATCH;

  const LEVELS = ['easy', 'normal', 'hard', 'insane'];
  const POINTS = { easy: 10, normal: 20, hard: 30, insane: 50 };
  // Every word scores its own level. The Level setting picks the mix on a board:
  // "Normal" is mostly 20-point words with some 10s and 30s.
  const MIXES = {
    easy: { easy: 75, normal: 25 },
    normal: { easy: 15, normal: 65, hard: 20 },
    hard: { normal: 20, hard: 65, insane: 15 },
    insane: { hard: 35, insane: 65 },
    mixed: { easy: 27, normal: 37, hard: 27, insane: 9 },
  };
  const ROUNDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const TIMES = [30, 60, 90, 120, 180];
  const TEAMS = [0, 2, 3, 4];
  const BOARD = 16;
  const BONUS = 4; // words added when only this many are left
  const MAX_WORDS = 32;
  const GUESS_GAP_MS = 200;
  const MAX_CUSTOM = 300;
  const TEAM_COLORS = ['#4cc9f0', '#ff6f9c', '#ffd166', '#7bd389'];
  const COLORS = ['#ff8a5c', '#4cc9f0', '#ffd166', '#7bd389', '#c79bff', '#ff6f9c', '#5eead4', '#f4a261', '#9ab8ff', '#d9f26b'];
  const FONT = "'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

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
  let uiLang = store.get('qc-lang', '') || ((navigator.language || '').toLowerCase().startsWith('vi') ? 'vi' : 'en');
  if (!I18N[uiLang]) uiLang = 'en';
  let soundOn = store.get('qc-sound', true) !== false;
  let wantWatch = store.get('qc-watch', false) === true;

  function tr(key, ...args) {
    const v = I18N[uiLang][key] !== undefined ? I18N[uiLang][key] : I18N.en[key];
    if (typeof v === 'function') return v(...args);
    return v === undefined ? key : v;
  }
  const DEFAULTS = { lang: uiLang, level: 'normal', rounds: 3, time: 90, teams: 0, typos: true, half: true, custom: false };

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
    phase: 'LOBBY', // LOBBY | READY (waiting for the describer to start) | TURN | END
    game: 0,
    settings: { ...DEFAULTS },
    custom: 0, // how many custom words the host has
    watchers: [],
    team: {}, // id -> team index, in team games
    roster: [], // players in this game
    left: [], // closed the app during the game
    score: {}, // id -> points
    tscore: [], // team points
    turnNo: 0,
    turns: 0,
    round: 0,
    describer: '',
    tm: -1, // the team guessing this turn (-1: everyone)
    board: [], // { p, w: '' until found, by }
    last: {}, // id -> { x, ok }: their last guess this turn
    hits: 0,
    turnPts: 0,
    reveal: null, // the last turn's words: { w, p, by }
    prev: null, // the last turn: { describer, tm, hits, total, pts, delta: { id: points }, top }
    end: null, // { ranking, teams }
  };
  const inGame = () => S.phase === 'READY' || S.phase === 'TURN';
  const teamGame = () => S.settings.teams > 0;
  const active = id => S.roster.includes(id) && !S.left.includes(id);
  function isGuesser(id, phase = S.phase) {
    if (phase !== 'TURN' || !active(id) || id === S.describer) return false;
    return !teamGame() || S.team[id] === S.tm;
  }
  // The describer and everyone who isn't guessing may see the words.
  const seesBoard = id => S.phase === 'TURN' && (id === S.describer || !isGuesser(id));
  const levelOf = p => (p <= 10 ? 'easy' : p <= 20 ? 'normal' : p <= 30 ? 'hard' : 'insane');
  function colorOf(id) {
    if (teamGame() && S.team[id] !== undefined) return TEAM_COLORS[S.team[id]];
    const list = S.roster.includes(id) ? S.roster : present();
    return COLORS[Math.max(0, list.indexOf(id)) % COLORS.length];
  }

  // ------------------------------------------------------------ owner: the referee
  const O = {
    endsAt: 0,
    plan: [], // { r, id } or { r, tm }: every turn of the game
    idx: -1,
    members: [], // team -> its players, in describing order
    ptr: [], // team -> who describes next
    board: [], // { w, p, by }
    bags: {}, // shuffled words still to deal, by list
    custom: [], // { w, p }
    customText: '',
    lastGuess: {},
    passed: new Set(), // who passed this turn (teams: the turn moves to a teammate)
    start: {}, // scores when the turn began
    init: false,
  };

  function ownerInit() {
    if (O.init) return;
    O.init = true;
    const saved = store.get('qc-settings', {}) || {};
    const s = { ...DEFAULTS };
    if (saved.lang === 'vi' || saved.lang === 'en') s.lang = saved.lang;
    if ([...LEVELS, 'mixed'].includes(saved.level)) s.level = saved.level;
    if (ROUNDS.includes(saved.rounds)) s.rounds = saved.rounds;
    if (TIMES.includes(saved.time)) s.time = saved.time;
    if (TEAMS.includes(saved.teams)) s.teams = saved.teams;
    ['typos', 'half', 'custom'].forEach(k => typeof saved[k] === 'boolean' && (s[k] = saved[k]));
    S.settings = s;
    setCustom(store.get('qc-custom', ''), false);
    $('#custom-in').value = O.customText;
  }

  // One word a line. 10, 20, 30, 40 or 50 at the end gives its points (else 20);
  // any other number is part of the word ("apollo 11").
  function setCustom(text, save = true) {
    O.customText = String(text || '').slice(0, 10000);
    const seen = new Set();
    O.custom = [];
    for (const line of O.customText.split(/\r?\n/)) {
      const m = line.match(/^(.*?)(?:\s+([1-5]0))?\s*$/);
      const w = M.clean(m[1]).slice(0, 30).trim();
      const k = M.key(w);
      if (!k || seen.has(k) || O.custom.length >= MAX_CUSTOM) continue;
      seen.add(k);
      O.custom.push({ w, p: m[2] ? Number(m[2]) : 20 });
    }
    O.bags.custom = null;
    S.custom = O.custom.length;
    if (save) store.set('qc-custom', O.customText);
  }

  const remaining = () => (O.endsAt ? Math.max(0, O.endsAt - Date.now()) : 0);
  function push() {
    if (!isOwner() || !started) return;
    toAll({ t: 'S', s: S, rem: remaining() });
  }
  const evt = (k, p = {}) => toAll({ t: 'E', k, ...p });

  function onOwner(from, d) {
    if (!d || typeof d !== 'object' || !from) return;
    switch (d.t) {
      case 'HI':
        setWatch(from, d.watch === true);
        if (S.phase === 'LOBBY') fillTeams();
        push();
        return sendBoard(from);
      case 'SEAT':
        setWatch(from, d.watch === true);
        if (S.phase === 'LOBBY') fillTeams();
        return push();
      case 'TEAM':
        if (S.phase !== 'LOBBY' || !teamGame() || !Number.isInteger(d.tm) || d.tm < 0 || d.tm >= S.settings.teams) return;
        S.team = { ...S.team, [from]: d.tm };
        return push();
      case 'G':
        return guess(from, d.x, d.n);
      case 'GO':
        if (S.phase === 'READY' && from === S.describer && d.n === S.turnNo) beginBoard();
        return;
      case 'PASS':
        // The describer, or the host for someone who is away.
        if (S.phase === 'READY' && d.n === S.turnNo && (from === S.describer || from === me.id)) passTurn();
        return;
      case 'DONE':
        if (S.phase === 'TURN' && from === S.describer && d.n === S.turnNo) endTurn();
        return;
      default:
    }
  }

  function setWatch(id, on) {
    const w = new Set(S.watchers);
    if (on) w.add(id);
    else w.delete(id);
    S.watchers = [...w];
  }
  const lobbyPlayers = () => present().filter(id => !S.watchers.includes(id));

  function setSetting(key, value) {
    if (!isOwner() || S.phase !== 'LOBBY') return;
    S.settings = { ...S.settings, [key]: value };
    store.set('qc-settings', S.settings);
    if (key === 'teams') fillTeams();
    push();
  }

  // Every lobby player is on a team; a newcomer joins the smallest one.
  function fillTeams() {
    const n = S.settings.teams;
    const team = {};
    if (n) {
      const players = lobbyPlayers();
      players.forEach(id => {
        const t = S.team[id];
        if (Number.isInteger(t) && t < n) team[id] = t;
      });
      players.forEach(id => {
        if (team[id] !== undefined) return;
        const sizes = Array(n).fill(0);
        Object.values(team).forEach(t => sizes[t]++);
        team[id] = sizes.indexOf(Math.min(...sizes));
      });
    }
    S.team = team;
  }
  function shuffleTeams() {
    if (!isOwner() || S.phase !== 'LOBBY' || !teamGame()) return;
    const team = {};
    shuffle(lobbyPlayers()).forEach((id, i) => (team[id] = i % S.settings.teams));
    S.team = team;
    push();
  }

  // Why the game can't start yet (an i18n key), or ''.
  function startProblem() {
    const players = lobbyPlayers();
    const n = S.settings.teams;
    if (players.length < 2) return 'lobby.need2';
    if (n) {
      const sizes = Array(n).fill(0);
      players.forEach(id => S.team[id] !== undefined && sizes[S.team[id]]++);
      if (players.length < 2 * n) return 'lobby.needMore';
      if (sizes.some(x => x < 2)) return 'lobby.needTeams';
    }
    if (S.settings.custom && S.custom < BOARD) return 'lobby.needCustom';
    if (!S.settings.custom && !WORDS[S.settings.lang]) return 'lobby.noWords';
    return '';
  }

  function startGame() {
    if (!isOwner() || S.phase !== 'LOBBY') return;
    fillTeams();
    if (startProblem()) return push();
    const players = lobbyPlayers();
    const n = S.settings.teams;
    Object.assign(S, { game: S.game + 1, roster: players, left: [], score: {}, tscore: Array(n).fill(0), turnNo: 0, end: null, prev: null, reveal: null });
    players.forEach(id => (S.score[id] = 0));
    O.plan = [];
    if (n) {
      // A round gives every team as many turns as the biggest team has players,
      // so everyone describes at least once and every team describes as often.
      O.members = Array.from({ length: n }, (_, t) => shuffle(players.filter(id => S.team[id] === t)));
      O.ptr = Array(n).fill(0);
      const most = Math.max(...O.members.map(m => m.length));
      const first = Math.floor(Math.random() * n);
      for (let r = 0; r < S.settings.rounds; r++)
        for (let k = 0; k < most; k++) for (let t = 0; t < n; t++) O.plan.push({ r, tm: (first + t) % n });
    } else {
      const order = shuffle(players);
      for (let r = 0; r < S.settings.rounds; r++) order.forEach(id => O.plan.push({ r, id }));
    }
    S.turns = O.plan.length;
    O.idx = -1;
    evt('start');
    nextTurn();
  }

  // The team's next describer, skipping anyone who passed this turn.
  function describerOf(t) {
    const list = O.members[t];
    if (list.filter(active).length < 2) return ''; // nobody left to guess
    for (let i = 0; i < list.length; i++) {
      const id = list[O.ptr[t]++ % list.length];
      if (active(id) && !O.passed.has(id)) return id;
    }
    return '';
  }

  // The next turn waits (READY) until its describer presses Start or Pass.
  function nextTurn() {
    if (S.roster.filter(active).length < 2) return endGame();
    O.passed = new Set();
    while (++O.idx < O.plan.length) {
      const p = O.plan[O.idx];
      const who = p.tm === undefined ? (active(p.id) ? p.id : '') : describerOf(p.tm);
      if (!who) continue;
      Object.assign(S, {
        phase: 'READY',
        describer: who,
        tm: p.tm === undefined ? -1 : p.tm,
        round: p.r + 1,
        turnNo: S.turnNo + 1,
        board: [],
        last: {},
        hits: 0,
        turnPts: 0,
      });
      O.board = [];
      O.lastGuess = {};
      O.endsAt = 0;
      push();
      return evt('ready');
    }
    endGame();
  }

  // Someone who can't (or won't) describe passes: in a team game a teammate
  // describes instead, alone the turn goes to the next player.
  function passTurn() {
    if (S.phase !== 'READY') return;
    O.passed.add(S.describer);
    const p = O.plan[O.idx];
    const mate = p && p.tm !== undefined ? describerOf(p.tm) : '';
    if (!mate) return nextTurn();
    S.describer = mate;
    S.turnNo++;
    push();
    evt('ready');
  }

  const pub = t => ({ p: t.p, w: t.by ? t.w : '', by: t.by });

  function beginBoard() {
    O.start = { ...S.score };
    O.board = deal(BOARD);
    S.board = O.board.map(pub);
    S.phase = 'TURN';
    O.endsAt = Date.now() + S.settings.time * 1000;
    push();
    sendBoard();
    evt('go');
  }

  function sendBoard(only) {
    if (S.phase !== 'TURN') return;
    const msg = { t: 'B', n: S.turnNo, w: O.board.map(t => t.w) };
    (only ? [only] : present()).forEach(id => seesBoard(id) && toOne(id, msg));
  }

  // The levels of n words, in the setting's proportions (the remainder drawn at random).
  function levelsFor(n) {
    const mix = MIXES[S.settings.level] || MIXES.normal;
    const sum = LEVELS.reduce((s, l) => s + (mix[l] || 0), 0);
    const out = [];
    LEVELS.forEach(l => {
      for (let k = 0; k < Math.floor((n * (mix[l] || 0)) / sum); k++) out.push(l);
    });
    while (out.length < n) {
      let r = Math.random() * sum;
      out.push(LEVELS.find(l => (r -= mix[l] || 0) < 0) || 'normal');
    }
    return shuffle(out);
  }
  // The next word from a shuffled bag that isn't on the board. Bags last across
  // games, so words come back only after all the others have been dealt.
  function take(onBoard, lv) {
    const st = S.settings;
    let key = 'custom';
    let src = O.custom;
    if (!st.custom) {
      key = `${st.lang}:${lv}`;
      src = ((WORDS[st.lang] || {})[lv] || []).map(w => ({ w, p: POINTS[lv] }));
    }
    const taken = new Set(onBoard.map(t => M.key(t.w)));
    for (let pass = 0; pass < 2; pass++) {
      const bag = O.bags[key] || [];
      while (bag.length) {
        const c = bag.pop();
        if (!taken.has(M.key(c.w))) {
          O.bags[key] = bag;
          return { w: c.w, p: c.p, by: '' };
        }
      }
      O.bags[key] = shuffle(src);
    }
    return null;
  }
  function deal(n) {
    const out = [];
    for (const lv of levelsFor(n)) {
      const c = take([...O.board, ...out], lv);
      if (!c) break;
      out.push(c);
    }
    return out;
  }

  function guess(id, x, n) {
    if (S.phase !== 'TURN' || n !== S.turnNo || !isGuesser(id)) return;
    const now = Date.now();
    if (now - (O.lastGuess[id] || 0) < GUESS_GAP_MS) return;
    O.lastGuess[id] = now;
    const text = M.clean(x).slice(0, 40);
    if (!text) return;
    const words = O.board.map(t => t.w);
    const typos = S.settings.typos;
    let i = M.find(text, words, typos, j => !O.board[j].by);
    const fresh = i >= 0;
    if (!fresh) i = M.find(text, words, typos, j => !!O.board[j].by);
    const reply = k => toOne(id, { t: 'R', n, k, x: text, ...(i >= 0 ? { w: O.board[i].w, p: O.board[i].p } : {}) });
    if (!fresh) {
      S.last[id] = { x: text, ok: 0 };
      reply(i >= 0 ? 'taken' : 'miss');
      return push();
    }
    const tile = O.board[i];
    tile.by = id;
    const half = S.settings.half ? Math.round(tile.p / 2) : 0;
    S.score[id] = (S.score[id] || 0) + tile.p;
    if (half) S.score[S.describer] = (S.score[S.describer] || 0) + half;
    if (S.tm >= 0) S.tscore[S.tm] += tile.p + half;
    S.turnPts += tile.p + half;
    S.hits++;
    S.board[i] = pub(tile);
    S.last[id] = { x: tile.w, ok: 1 };
    reply('hit');
    // Most of the board found: more words, up to MAX_WORDS a turn.
    let more = [];
    if (O.board.filter(t => !t.by).length <= BONUS && O.board.length < MAX_WORDS) {
      more = deal(Math.min(BONUS, MAX_WORDS - O.board.length));
      O.board.push(...more);
      S.board.push(...more.map(pub));
    }
    if (!O.board.some(t => !t.by)) {
      evt('hit', { id, p: tile.p });
      return endTurn();
    }
    push();
    if (more.length) sendBoard();
    evt('hit', { id, p: tile.p, bonus: more.length });
  }

  // The turn's summary stays on screen while the next describer gets ready.
  function endTurn() {
    if (S.phase !== 'TURN') return;
    const delta = {};
    S.roster.forEach(id => {
      const d = (S.score[id] || 0) - (O.start[id] || 0);
      if (d) delta[id] = d;
    });
    const guessers = Object.keys(delta).filter(id => id !== S.describer);
    const top = guessers.sort((a, b) => delta[b] - delta[a])[0] || '';
    S.prev = { describer: S.describer, tm: S.tm, r: S.round, hits: S.hits, total: O.board.length, pts: S.turnPts, delta, top };
    S.reveal = O.board.map(t => ({ w: t.w, p: t.p, by: t.by }));
    O.endsAt = 0;
    nextTurn();
  }

  function endGame() {
    const ranking = [...S.roster].sort((a, b) => (S.score[b] || 0) - (S.score[a] || 0));
    const teams = teamGame() ? S.tscore.map((_, t) => t).sort((a, b) => S.tscore[b] - S.tscore[a]) : [];
    S.end = { ranking, teams };
    Object.assign(S, { phase: 'END', describer: '', tm: -1, board: [], last: {}, reveal: null, prev: null });
    O.board = [];
    O.endsAt = 0;
    push();
    evt('end');
  }

  function backToLobby() {
    if (!isOwner() || S.phase !== 'END') return;
    S.phase = 'LOBBY';
    fillTeams();
    push();
  }

  function ownerRoster() {
    const there = present();
    S.watchers = S.watchers.filter(id => there.includes(id));
    if (S.phase === 'LOBBY') {
      fillTeams();
      return push();
    }
    if (inGame()) {
      const gone = S.roster.filter(id => !there.includes(id) && !S.left.includes(id));
      if (gone.length) {
        S.left.push(...gone);
        if (S.roster.filter(active).length < 2) return endGame();
        if (gone.includes(S.describer) && S.phase === 'READY') return passTurn();
        if (S.phase === 'TURN' && (gone.includes(S.describer) || !S.roster.some(id => isGuesser(id)))) return endTurn();
      }
    }
    push();
  }

  function ownerTick() {
    if (!isOwner() || !O.endsAt || Date.now() < O.endsAt) return;
    O.endsAt = 0;
    if (S.phase === 'TURN') endTurn();
  }

  // ------------------------------------------------------------ client
  let deadline = 0;
  let total = 1;
  let words = { n: -1, w: [] }; // the board's words, for those who may see them
  let reply = null; // the referee's answer to my last guess
  let seen = { game: -1, turnNo: -1, phase: '' };

  function onClient(from, d) {
    if (!d || typeof d !== 'object' || from !== ownerId()) return;
    switch (d.t) {
      case 'S':
        return applyState(d);
      case 'E':
        return onEvent(d);
      case 'B':
        if (Array.isArray(d.w)) words = { n: d.n, w: d.w.map(String) };
        return render();
      case 'R':
        if (d.n !== S.turnNo) return;
        reply = d;
        if (d.k === 'hit') sound.ok();
        else sound.bad();
        return renderGuess();
      default:
    }
  }

  function applyState(d) {
    if (!d.s || typeof d.s !== 'object') return;
    S = d.s;
    total = Math.max(1, S.settings.time * 1000);
    deadline = d.rem ? Date.now() + d.rem : 0;
    const newTurn = S.turnNo !== seen.turnNo || S.game !== seen.game;
    if (newTurn) {
      reply = null;
      $('#guess-in').value = '';
    }
    const phaseChanged = S.phase !== seen.phase;
    seen = { game: S.game, turnNo: S.turnNo, phase: S.phase };
    render();
    // Only when the app already has focus: never steal it from the Free4Talk chat.
    if (phaseChanged && isGuesser(me.id) && display === 'NORMAL' && document.hasFocus()) $('#guess-in').focus({ preventScroll: true });
  }

  function onEvent(d) {
    switch (d.k) {
      case 'start':
        return sound.start();
      case 'ready':
        return S.describer === me.id ? sound.turn() : sound.soft();
      case 'go':
        return sound.go();
      case 'hit':
        if (d.id !== me.id) sound.ping();
        if (d.bonus) {
          sound.bonus();
          toast(tr('toast.bonus', d.bonus), 'good');
        }
        return flashSeat(d.id);
      case 'end':
        return sound.win();
      default:
    }
  }

  function submitGuess() {
    const input = $('#guess-in');
    const x = input.value.trim();
    if (!x || !isGuesser(me.id)) return;
    toOwner({ t: 'G', x: x.slice(0, 40), n: S.turnNo });
    input.value = ''; // ready for the next guess right away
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
  const teamName = t => tr('team.name', t);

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
      t = tr('round', S.round, S.settings.rounds);
      const watching = present().filter(id => !S.roster.includes(id)).length;
      if (watching) t += ` · 👁 ${watching}`;
    }
    $('#status').textContent = t;
  }

  function renderSeats(view) {
    const box = $('#seats');
    if (view === 'gone') return place(box, []);
    let ids = view === 'lobby' ? [...lobbyPlayers(), ...present().filter(id => S.watchers.includes(id))] : S.roster;
    if (view !== 'lobby' && teamGame()) ids = [...ids].sort((a, b) => S.team[a] - S.team[b]);
    place(
      box,
      ids.map(id => {
        const el = seatEl(id);
        const watch = view === 'lobby' && S.watchers.includes(id);
        const desc = view === 'play' && S.describer === id;
        const next = desc && S.phase === 'READY';
        el.classList.toggle('me', id === me.id);
        el.classList.toggle('watch', watch);
        el.classList.toggle('turn', desc);
        el.classList.toggle('left', view !== 'lobby' && S.left.includes(id));
        el.classList.toggle('idle', view === 'play' && S.phase === 'TURN' && !desc && !isGuesser(id));
        el.style.setProperty('--c', watch ? '#3a3f6b' : colorOf(id));
        let tag = '';
        if (view === 'lobby') tag = watch ? tr('seat.watch') : teamGame() ? teamName(S.team[id]) : tr('seat.play');
        else if (S.left.includes(id)) tag = tr('seat.left');
        else if (desc) tag = `🎤 ${tr(next ? 'seat.next' : 'seat.describing')}`;
        else if (teamGame()) tag = teamName(S.team[id]);
        if (id === ownerId()) tag = `★ ${tag}`;
        el._tag.textContent = tag;
        el._score.textContent = view === 'lobby' ? '' : String(S.score[id] || 0);
        const last = view === 'play' ? S.last[id] : null;
        el._bubble.textContent = last ? (last.ok ? `✓ ${last.x}` : last.x) : '';
        el._bubble.classList.toggle('ok', !!(last && last.ok));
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
    el._score = h('span', 'score');
    el._bubble = h('span', 'bubble');
    el.append(face, nm, el._tag, el._score, el._bubble);
    seatEls.set(id, el);
    return el;
  }
  function flashSeat(id) {
    const el = seatEls.get(id);
    if (!el) return;
    el.classList.remove('flash');
    void el.offsetWidth; // restart the animation
    el.classList.add('flash');
  }

  // ---------------- lobby
  function renderLobby() {
    const st = S.settings;
    $('#how-title').textContent = tr('how.title');
    $('#how-steps').replaceChildren(
      ...tr('how.steps').map(([icon, text]) => {
        const li = h('li');
        li.append(h('span', 'ico', icon), h('span', null, text));
        return li;
      })
    );

    $('#set-title').textContent = tr('lobby.settings');
    const rows = [
      seg(tr('set.lang'), 'lang', [['vi', 'Tiếng Việt'], ['en', 'English']], st.custom),
      seg(tr('set.level'), 'level', [...LEVELS, 'mixed'].map(l => [l, tr(`level.${l}`)]), st.custom),
      seg(tr('set.rounds'), 'rounds', ROUNDS.map(n => [n, String(n)])),
      seg(tr('set.time'), 'time', TIMES.map(n => [n, tr('secs', n)])),
      seg(tr('set.teams'), 'teams', TEAMS.map(n => [n, n ? tr('set.nTeams', n) : tr('set.solo')])),
      seg(tr('set.typos'), 'typos', [[true, tr('set.typosOk')], [false, tr('set.exact')]]),
      seg(tr('set.half'), 'half', [[true, tr('set.halfOn')], [false, tr('set.off')]]),
      seg(tr('set.custom'), 'custom', [[false, tr('set.off')], [true, tr('set.on')]]),
    ];
    $('#set-rows').replaceChildren(...rows);

    const box = $('#custom-box');
    box.hidden = !st.custom;
    const ta = $('#custom-in');
    ta.hidden = !isOwner();
    ta.placeholder = tr('custom.ph');
    $('#custom-note').textContent = isOwner() ? tr('custom.count', S.custom, BOARD) : tr('custom.guest', S.custom);
    let note = '';
    if (!isOwner()) note = tr('lobby.hostOnly');
    else if (st.level === 'mixed') note = tr('note.mixed');
    else {
      const mix = MIXES[st.level];
      const [main, ...rest] = LEVELS.filter(l => mix[l]).sort((a, b) => mix[b] - mix[a]);
      note = tr('note.mix', POINTS[main], rest.map(l => POINTS[l]).sort((a, b) => a - b));
    }
    $('#set-note').textContent = st.custom && isOwner() ? '' : note;

    renderTeams();

    $('#seat-choice').replaceChildren(
      button(wantWatch ? '' : 'on', tr('lobby.iPlay'), () => setWantWatch(false)),
      button(wantWatch ? 'on' : '', tr('lobby.iWatch'), () => setWantWatch(true))
    );

    const problem = startProblem();
    const start = $('#start-btn');
    start.hidden = !isOwner();
    start.textContent = tr('lobby.start');
    start.disabled = !!problem;
    let msg = '';
    if (problem) msg = tr(problem, lobbyPlayers().length, st.teams);
    else if (!isOwner()) msg = started ? tr('lobby.waitHost') : '';
    $('#lobby-msg').textContent = msg;
  }

  function seg(label, key, options, off = false) {
    const row = h('div', 'set-row');
    if (off) row.classList.add('off');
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

  const teamCols = [];
  function renderTeams() {
    const card = $('#teams-card');
    const n = S.settings.teams;
    card.hidden = !n;
    if (!n) return;
    $('#teams-title').textContent = tr('teams.title');
    const shuffleBtn = $('#shuffle-btn');
    shuffleBtn.hidden = !isOwner();
    shuffleBtn.textContent = `🔀 ${tr('teams.shuffle')}`;
    const players = lobbyPlayers();
    const mine = players.includes(me.id) ? S.team[me.id] : undefined;
    const cols = [];
    for (let t = 0; t < n; t++) {
      if (!teamCols[t]) {
        const el = h('div', 'team-col');
        el._head = h('div', 'team-head');
        el._list = h('div', 'team-list');
        el._join = button('ghost tiny', '', () => {
          sound.click();
          toOwner({ t: 'TEAM', tm: t });
        });
        el.append(el._head, el._list, el._join);
        teamCols[t] = el;
      }
      const el = teamCols[t];
      el.style.setProperty('--c', TEAM_COLORS[t]);
      const ids = players.filter(id => S.team[id] === t);
      el._head.replaceChildren(h('b', null, teamName(t)), h('span', 'muted small', String(ids.length)));
      place(el._list, ids.map(id => chip('team', id, 24, 13)));
      el._join.textContent = tr('teams.join');
      el._join.hidden = mine === undefined || mine === t;
      cols.push(el);
    }
    place($('#teams'), cols);
  }

  function setWantWatch(on) {
    wantWatch = on;
    store.set('qc-watch', on);
    sound.click();
    toOwner({ t: 'SEAT', watch: on });
    render();
  }

  // ---------------- playing
  // A word tile. Its level shows in its color and its points badge.
  function tile(t) {
    const li = h('li', `tile lv-${levelOf(t.p)}`);
    if (t.by) {
      li.classList.add('found');
      li.style.setProperty('--c', colorOf(t.by));
    }
    li.append(h('small', 'pts', String(t.p)), h('span', 'w', t.w || '? ? ?'));
    if (!t.w) li.classList.add('hidden');
    return li;
  }

  function renderPlay() {
    renderTeambar();
    const ready = S.phase === 'READY';
    $('#board-card').hidden = ready;
    $('#summary').hidden = !ready;
    if (ready) return renderSummary();

    const desc = S.describer;
    const mineDesc = desc === me.id;
    const forTeam = S.tm >= 0 ? ` · ${teamName(S.tm)}` : '';
    let parts;
    if (mineDesc) parts = [h('b', 'big', `🎤 ${tr('play.describe')}`), h('span', 'muted', tr('play.dontSay'))];
    else {
      parts = [chip('desc', desc, 26, 15, '#ffffff'), h('span', 'muted', tr('play.isDescribing') + forTeam)];
      if (isGuesser(me.id)) parts.push(h('b', 'soon', tr('play.guessNow')));
      else if (!active(me.id)) parts.push(h('span', 'soon dim', tr('play.watching')));
      else parts.push(h('span', 'soon dim', tr('play.otherTeam', teamName(S.tm))));
    }
    place($('#role'), parts);

    const sees = seesBoard(me.id) && words.n === S.turnNo;
    $('#board').replaceChildren(...S.board.map((t, i) => tile({ ...t, w: t.w || (sees ? words.w[i] || '' : '') })));
    $('#found-line').textContent = tr('play.found', S.hits, S.board.length, S.turnPts);
    $('#desc-tools').hidden = !mineDesc;
    $('#done-btn').textContent = tr('play.endTurn');
    renderGuess();
  }

  // ---------------- between turns: the last turn, the leaderboard, who's next
  let sumSig = '';
  function renderSummary() {
    const p = S.prev;
    $('#summary').classList.toggle('has-prev', !!p);
    ['#sum-head', '#sum-words', '#lead-card'].forEach(s => ($(s).hidden = !p));
    renderNext();
    const sig = JSON.stringify([S.game, p, S.score, S.left, uiLang]);
    if (!p || sig === sumSig) return;
    sumSig = sig;

    // The headline: what the last turn scored.
    const team = p.tm >= 0 ? ` · ${teamName(p.tm)}` : '';
    const who = (slot, id) => (id === me.id ? h('b', null, tr('sum.me')) : chip(slot, id, 22, 13));
    // Labels go before names: a name frame has a fixed width, so text after it would float.
    const kicker = h('div', 'sum-kicker');
    if (p.describer === me.id) kicker.append(h('b', null, tr('sum.you') + team));
    else kicker.append(h('span', 'muted', tr('sum.by')), chip('prevd', p.describer, 22, 13));
    if (p.tm >= 0 && p.describer !== me.id) {
      const t = h('span', 'team-tag', teamName(p.tm));
      t.style.setProperty('--c', TEAM_COLORS[p.tm]);
      kicker.append(t);
    }
    const bar = h('div', 'bar');
    const fill = h('i');
    fill.style.width = `${p.total ? Math.round((100 * p.hits) / p.total) : 0}%`;
    bar.append(fill);
    const stats = h('div', 'sum-stats');
    const stat = (icon, label, node, plus) => {
      const row = h('div', 'stat');
      row.append(h('span', 'ico', icon), h('span', 'muted', label));
      if (node) row.append(node);
      row.append(h('b', 'plus', `+${plus}`));
      stats.append(row);
    };
    if (p.top) stat('🏆', tr('sum.top'), who('top', p.top), p.delta[p.top]);
    if (p.delta[p.describer]) stat('🎤', tr('sum.desc'), null, p.delta[p.describer]);
    if (p.delta[me.id] && me.id !== p.top && me.id !== p.describer) stat('⭐', tr('sum.me'), null, p.delta[me.id]);
    $('#sum-head').replaceChildren(
      kicker,
      h('div', `sum-big${p.pts ? '' : ' none'}`, p.pts ? tr('sum.pts', p.pts) : tr('sum.none')),
      h('div', 'muted', tr('sum.found', p.hits, p.total)),
      bar,
      stats
    );

    // Every word of the last turn, and who found it.
    $('#sum-words-title').textContent = tr('sum.words');
    $('#sum-count').textContent = `${p.hits}/${p.total}`;
    $('#reveal').replaceChildren(
      ...(S.reveal || []).map((t, i) => {
        const li = tile(t);
        const by = h('span', 'by');
        if (t.by) by.append(nameTag(`rv${i}`, t.by, 11, colorOf(t.by), 'center'));
        else {
          li.classList.add('missed');
          by.textContent = tr('sum.missed');
        }
        li.append(by);
        return li;
      })
    );

    // Everyone's points, what the turn added and how the ranks moved.
    $('#lead-title').textContent = tr('sum.lead');
    const score = id => S.score[id] || 0;
    const before = id => score(id) - (p.delta[id] || 0);
    // Equal points share a rank; no arrows while everyone was still level.
    const rankBy = (f, id) => 1 + S.roster.filter(x => f(x) > f(id)).length;
    const level = S.roster.every(id => before(id) === before(S.roster[0]));
    const now = [...S.roster].sort((a, b) => score(b) - score(a));
    $('#lead').replaceChildren(
      ...now.map(id => {
        const li = h('li', 'rank');
        li.style.setProperty('--c', colorOf(id));
        const pos = rankBy(score, id);
        const move = level ? 0 : rankBy(before, id) - pos;
        li.append(
          h('span', 'pos', String(pos)),
          chip('lead', id, 24, 13),
          h('span', 'muted small', S.left.includes(id) ? tr('seat.left') : ''),
          h('span', `move${move > 0 ? ' up' : move < 0 ? ' down' : ''}`, move > 0 ? `▲${move}` : move < 0 ? `▼${-move}` : ''),
          h('span', 'plus', p.delta[id] ? `+${p.delta[id]}` : ''),
          h('b', 'pts', String(score(id)))
        );
        return li;
      })
    );
  }

  // Who describes next: they start the turn when ready, or pass.
  let nextSig = '';
  function renderNext() {
    const mine = S.describer === me.id;
    const sig = JSON.stringify([S.game, S.turnNo, S.describer, S.round, uiLang, me.id, isOwner(), active(me.id)]);
    if (sig === nextSig) return;
    nextSig = sig;
    const info = [];
    if (!S.prev || S.prev.r !== S.round) info.push(h('div', 'next-round', tr('next.round', S.round, S.settings.rounds)));
    const tag = S.tm >= 0 ? h('span', 'team-tag', teamName(S.tm)) : null;
    if (tag) tag.style.setProperty('--c', TEAM_COLORS[S.tm]);
    if (mine) {
      info.push(h('div', 'next-you', `🎤 ${tr('next.you')}`));
      if (tag) info.push(tag);
      info.push(h('p', 'muted', tr('next.youTip')));
    } else {
      const row = h('div', 'next-who');
      row.append(h('span', 'muted', tr('next.them')), chip('next', S.describer, 34, 16, '#ffffff'));
      info.push(row);
      if (tag) info.push(tag);
      const guessing = active(me.id) && (!teamGame() || S.team[me.id] === S.tm);
      if (guessing) info.push(h('b', 'soon', tr('next.guess')));
      else info.push(h('span', 'soon dim', active(me.id) ? tr('next.other', teamName(S.tm)) : tr('play.watching')));
    }
    $('#next-info').replaceChildren(...info);
    const go = $('#go-btn');
    const pass = $('#pass-btn');
    go.hidden = !mine;
    go.textContent = tr('next.start');
    // The host can pass for someone who is away.
    pass.hidden = !mine && !isOwner();
    pass.textContent = mine ? tr('next.pass') : tr('next.skip');
    pass.classList.toggle('tiny', !mine);
    $('#next-msg').textContent = mine ? '' : tr('next.wait');
  }

  function renderTeambar() {
    const bar = $('#teambar');
    bar.hidden = !teamGame();
    if (!teamGame()) return;
    bar.replaceChildren(
      ...S.tscore.map((pts, t) => {
        const pill = h('div', 'pill');
        pill.style.setProperty('--c', TEAM_COLORS[t]);
        pill.classList.toggle('on', S.tm === t);
        pill.append(h('span', 'dot'), h('span', null, teamName(t)), h('b', null, String(pts)));
        return pill;
      })
    );
  }

  function renderGuess() {
    const can = isGuesser(me.id);
    $('#guess').hidden = !can;
    const r = $('#reply');
    if (!can) {
      r.textContent = '';
      return;
    }
    const input = $('#guess-in');
    input.placeholder = tr('play.ph');
    input.lang = S.settings.custom ? uiLang : S.settings.lang;
    $('#send-btn').textContent = tr('play.send');
    let text = '';
    if (reply) {
      if (reply.k === 'hit') text = tr('reply.hit', reply.w, reply.p);
      else if (reply.k === 'taken') text = tr('reply.taken', reply.w);
      else text = tr('reply.miss', reply.x);
    }
    r.textContent = text;
    r.className = reply ? reply.k : '';
  }

  // ---------------- game over
  function renderEnd() {
    const e = S.end;
    if (!e) return;
    const win = $('#winner');
    if (teamGame() && e.teams.length) {
      const top = e.teams[0];
      const tie = e.teams.length > 1 && S.tscore[e.teams[1]] === S.tscore[top];
      const line = h('div', 'win-line', tie ? `🤝 ${tr('end.tie')}` : `🏆 ${tr('end.teamWins', teamName(top))}`);
      if (!tie) line.style.color = TEAM_COLORS[top];
      place(win, [line, h('div', 'muted', tr('end.points', S.tscore[top]))]);
    } else {
      const top = e.ranking[0];
      const tie = e.ranking.length > 1 && S.score[e.ranking[1]] === S.score[top];
      if (tie || !top) place(win, [h('div', 'win-line', `🤝 ${tr('end.tie')}`)]);
      else place(win, [chip('win', top, 52, 22, '#ffd166'), h('div', 'win-line', `🏆 ${tr('end.wins')}`), h('div', 'muted', tr('end.points', S.score[top]))]);
    }

    const teamBox = $('#team-results');
    teamBox.hidden = !teamGame();
    if (teamGame()) {
      $('#teams-rank-title').textContent = tr('end.teams');
      $('#team-rank').replaceChildren(
        ...e.teams.map((t, i) => {
          const li = h('li', 'rank');
          li.style.setProperty('--c', TEAM_COLORS[t]);
          li.append(h('span', 'pos', String(i + 1)), h('b', 'team-n', teamName(t)), h('b', 'pts', tr('pts', S.tscore[t])));
          return li;
        })
      );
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
          li.append(
            h('span', 'pos', String(i + 1)),
            chip('rank', id, 28, 14),
            h('span', 'muted small', S.left.includes(id) ? tr('seat.left') : teamGame() ? teamName(S.team[id]) : ''),
            h('b', 'pts', tr('pts', S.score[id] || 0))
          );
          return li;
        })
      );
    }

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
  function toast(text, kind = '') {
    const t = $('#toast');
    t.textContent = text;
    t.className = kind;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 2400);
  }

  // ------------------------------------------------------------ clock
  let lastBeep = -1;
  function tick() {
    ownerTick();
    const box = $('#timer');
    if (S.phase !== 'TURN' || !deadline) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const left = Math.max(0, deadline - Date.now());
    const secs = Math.ceil(left / 1000);
    box.querySelector('i').style.width = `${Math.min(100, (100 * left) / total)}%`;
    box.querySelector('span').textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    box.classList.toggle('hurry', secs <= 10);
    if (secs <= 5 && secs > 0 && secs !== lastBeep) {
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
      go: () => play([523, 659, 784, 1047], 0.06, 'triangle', 0.05),
      ok: () => play([659, 988], 0.07, 'triangle', 0.05),
      ping: () => play([880], 0.05, 'sine', 0.03),
      bad: () => play([220, 165], 0.08, 'sawtooth', 0.02),
      soft: () => play([330, 262], 0.08, 'sine', 0.03),
      bonus: () => play([784, 988, 1175], 0.06, 'triangle', 0.05),
      tick: () => play([1200], 0.03, 'square', 0.02),
      start: () => play([523, 659, 784], 0.08, 'triangle', 0.05),
      win: () => play([523, 659, 784, 1047, 1319], 0.11, 'triangle', 0.06),
    };
  })();

  // ------------------------------------------------------------ wiring
  const input = $('#guess-in');
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      submitGuess();
    }
  });
  $('#send-btn').addEventListener('click', () => {
    submitGuess();
    input.focus({ preventScroll: true });
  });
  $('#done-btn').addEventListener('click', () => {
    sound.click();
    if (S.phase === 'TURN' && S.describer === me.id) toOwner({ t: 'DONE', n: S.turnNo });
  });
  $('#go-btn').addEventListener('click', () => {
    sound.click();
    if (S.phase === 'READY' && S.describer === me.id) toOwner({ t: 'GO', n: S.turnNo });
  });
  $('#pass-btn').addEventListener('click', () => {
    sound.click();
    if (S.phase === 'READY' && (S.describer === me.id || isOwner())) toOwner({ t: 'PASS', n: S.turnNo });
  });
  $('#start-btn').addEventListener('click', () => {
    sound.click();
    startGame();
  });
  $('#again-btn').addEventListener('click', () => {
    sound.click();
    backToLobby();
  });
  $('#shuffle-btn').addEventListener('click', () => {
    sound.click();
    shuffleTeams();
  });
  let customTimer = 0;
  $('#custom-in').addEventListener('input', e => {
    if (!isOwner()) return;
    clearTimeout(customTimer);
    customTimer = setTimeout(() => {
      setCustom(e.target.value);
      push();
      if (!started) render();
    }, 400);
  });
  $('#lang-btn').addEventListener('click', () => {
    uiLang = uiLang === 'vi' ? 'en' : 'vi';
    store.set('qc-lang', uiLang);
    sound.click();
    render();
  });
  $('#sound-btn').addEventListener('click', () => {
    soundOn = !soundOn;
    store.set('qc-sound', soundOn);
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
      fillTeams();
      push();
    } else toOwner({ t: 'HI', watch: wantWatch });
    render();
  });

  // For local tests: read-only peeks at the state.
  window.__qc = { state: () => S, owner: () => O };

  render();
  setInterval(tick, 100);
  window.F4T.ready();
})();
