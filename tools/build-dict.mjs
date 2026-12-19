// Builds word-chain/assets/dict/{vi,en}.txt from the source word lists.
// Run: node tools/build-dict.mjs
//
// Sources (see word-chain/assets/dict/NOTICE.md):
//   vi: Ho Ngoc Duc's Vietnamese word lists (GPL), via github.com/duyet/vietnamese-wordlist
//   en: ENABLE word list (public domain), via norvig.com
//
// Each output line is one word key, as built by lang.js, so the app can load
// the file straight into a Set. Downloads are cached in tools/.cache/.
import { createRequire } from 'node:module';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const L = require(join(ROOT, 'word-chain/assets/lang.js'));
const STARTERS = require(join(ROOT, 'word-chain/assets/starters.js'));
const CACHE = join(ROOT, 'tools/.cache');
const OUT = join(ROOT, 'word-chain/assets/dict');

const SOURCES = {
  vi: ['Viet22K.txt', 'Viet39K.txt', 'Viet74K.txt'].map(
    f => `https://raw.githubusercontent.com/duyet/vietnamese-wordlist/master/${f}`
  ),
  en: ['https://norvig.com/ngrams/enable1.txt'],
};

async function fetchCached(url) {
  mkdirSync(CACHE, { recursive: true });
  const file = join(CACHE, url.split('/').pop());
  if (!existsSync(file)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return readFileSync(file, 'utf8');
}

async function build(lang) {
  const rules = L.LANGS[lang];
  const keys = new Set();
  let skipped = 0;
  for (const url of SOURCES[lang]) {
    for (const raw of (await fetchCached(url)).split(/\r?\n/)) {
      const line = raw.normalize('NFC').trim();
      if (!line) continue;
      // Capitalised entries are names of people and places: not playable.
      if (line !== line.toLowerCase()) {
        skipped++;
        continue;
      }
      const w = rules.parse(line);
      if (!w || rules.blocked(w.key)) continue;
      keys.add(w.key);
    }
  }
  const sorted = [...keys].sort((a, b) => a.localeCompare(b, lang));
  writeFileSync(join(OUT, `${lang}.txt`), sorted.join('\n') + '\n');

  // How playable is it? Count words that nothing can follow, and check the starters.
  const heads = new Set();
  sorted.forEach(k => L.headsOf(lang, k).forEach(h => heads.add(h)));
  const next = new Map();
  sorted.forEach(k => {
    const h = lang === 'vi' ? k.split(' ')[0] : k[0];
    next.set(h, (next.get(h) || 0) + 1);
  });
  const deadEnds = sorted.filter(k => !heads.has(L.link(lang, rules.parse(k), 1).key)).length;
  console.log(
    `${lang}: ${sorted.length} words (${skipped} names skipped), ` +
      `${deadEnds} dead ends (${((100 * deadEnds) / sorted.length).toFixed(1)}%)`
  );

  const bad = [];
  const seen = new Set();
  for (const s of STARTERS[lang]) {
    const w = rules.parse(s);
    const after = w && (next.get(L.link(lang, w, 1).key) || 0);
    if (!w) bad.push(`${s} (not a ${lang} word)`);
    else if (seen.has(w.key)) bad.push(`${s} (duplicate)`);
    else if (!keys.has(w.key)) bad.push(`${s} (not in the dictionary)`);
    else if (after < 8) bad.push(`${s} (only ${after} words follow)`);
    if (w) seen.add(w.key);
  }
  console.log(`  starters: ${STARTERS[lang].length}, problems: ${bad.length ? bad.join(', ') : 'none'}`);
}

mkdirSync(OUT, { recursive: true });
await build('vi');
await build('en');
