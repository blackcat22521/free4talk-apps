// Guess matching, shared by the app (browser) and tests (Node).
//
// A guess and a word are compared by their "key": NFC, lower case, letters and
// digits only (spaces and punctuation dropped), with Vietnamese tone marks in one
// canonical place, so hoà = hòa and "ice cream" = "icecream".
// With typos allowed, the comparison also drops every accent (con meo = con mèo)
// and lets a long word be off by a letter or two (harbour = harbor).
(function (root) {
  // Lower case, NFC, single spaces. This is also how a guess is shown.
  function clean(text) {
    return String(text || '')
      .normalize('NFC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }

  const TONE_ROWS = ['aàáảãạ', 'eèéẻẽẹ', 'iìíỉĩị', 'oòóỏõọ', 'uùúủũụ', 'yỳýỷỹỵ'];
  const TONES = {};
  TONE_ROWS.forEach(row => [...row].forEach((ch, i) => (TONES[ch] = [row[0], i])));
  const withTone = (vowel, i) => {
    const row = TONE_ROWS.find(r => r[0] === vowel);
    return row ? row[i] : vowel;
  };
  // Old tone placement on an open oa / oe / uy moves to the first vowel
  // (hoà -> hòa, khoẻ -> khỏe, thuý -> thúy); after a bare consonant, final y = i (kỹ = kĩ).
  function canonSyllable(s) {
    let m = s.match(/^(.*?)(o)([àáảãạèéẻẽẹ])$/) || s.match(/^(.*?)(u)([ỳýỷỹỵ])$/);
    if (m && !m[1].endsWith('q')) {
      const [base, tone] = TONES[m[3]];
      s = m[1] + withTone(m[2], tone) + base;
    }
    m = s.match(/^([bcdđghklmnpqrstvx]+|qu)([yỳýỷỹỵ])$/);
    if (m) s = m[1] + withTone('i', TONES[m[2]][1]);
    return s;
  }

  const key = text => clean(text).split(' ').map(canonSyllable).join('');
  // Without any accent: đ -> d, ơ -> o, ấ -> a...
  const fold = k => k.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');

  function distance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let best = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        best = Math.min(best, cur[j]);
      }
      if (best > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  // How many letters a word may be off by: none up to 4 letters, 1 up to 8, then 2.
  const slack = n => (n <= 4 ? 0 : n <= 8 ? 1 : 2);

  // The index of the word in `words` that `guess` names, or -1. Exact matches win,
  // then (with typos allowed) accent-free ones, then the closest spelling.
  // `only(i)` limits the search to some of the words.
  function find(guess, words, typos, only = () => true) {
    const g = key(guess);
    if (!g) return -1;
    const keys = words.map(key);
    const idx = keys.map((_, i) => i).filter(only);
    let hit = idx.find(i => keys[i] === g);
    if (hit !== undefined || !typos) return hit === undefined ? -1 : hit;
    const gf = fold(g);
    hit = idx.find(i => fold(keys[i]) === gf);
    if (hit !== undefined) return hit;
    let best = -1;
    let bestD = Infinity;
    for (const i of idx) {
      const wf = fold(keys[i]);
      const max = slack(wf.length);
      if (!max) continue;
      const d = distance(gf, wf, max);
      if (d <= max && d < bestD) {
        best = i;
        bestD = d;
      }
    }
    return best;
  }

  const api = { clean, key, fold, distance, find };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QC_MATCH = api;
})(typeof window !== 'undefined' ? window : globalThis);
