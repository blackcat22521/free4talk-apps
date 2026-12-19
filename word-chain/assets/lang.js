// Word rules shared by the app (browser) and tools/build-dict.mjs (Node).
// A word is compared by its "key": a canonical spelling, so that the different
// ways people type the same Vietnamese word (hoà / hòa, kỹ / kĩ) count as one.
(function (root) {
  const VI_CHARS =
    'aàáảãạăằắẳẵặâầấẩẫậbcdđeèéẻẽẹêềếểễệghiìíỉĩịklmnoòóỏõọôồốổỗộơờớởỡợpqrstuùúủũụưừứửữựvxyỳýỷỹỵ';
  const VI_SYLLABLE = new RegExp(`^[${VI_CHARS}]{1,7}$`);
  const EN_WORD = /^[a-z]{2,24}$/;

  // Toned vowel -> [plain vowel, tone index], used to move or swap a tone mark.
  const TONES = {};
  ['aàáảãạ', 'eèéẻẽẹ', 'iìíỉĩị', 'oòóỏõọ', 'uùúủũụ', 'yỳýỷỹỵ'].forEach(row => {
    [...row].forEach((ch, i) => (TONES[ch] = [row[0], i]));
  });
  const withTone = (vowel, i) => {
    const row = ['aàáảãạ', 'eèéẻẽẹ', 'iìíỉĩị', 'oòóỏõọ', 'uùúủũụ', 'yỳýỷỹỵ'].find(r => r[0] === vowel);
    return row ? row[i] : vowel;
  };

  // Lower case, NFC, single spaces. This is also how a word is shown.
  function clean(text) {
    return String(text || '')
      .normalize('NFC')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function canonSyllable(s) {
    // Old tone placement on open oa / oe / uy moves to the first vowel:
    // hoà -> hòa, khoẻ -> khỏe, thuý -> thúy. "qu" is a consonant, so quý stays.
    let m = s.match(/^(.*?)(o)([àáảãạèéẻẽẹ])$/) || s.match(/^(.*?)(u)([ỳýỷỹỵ])$/);
    if (m && !m[1].endsWith('q')) {
      const [base, tone] = TONES[m[3]];
      s = m[1] + withTone(m[2], tone) + base;
    }
    // After a bare consonant onset, final y and i are the same sound: kỹ = kĩ, lý = lí, quý = quí.
    m = s.match(/^([bcdđghklmnpqrstvx]+|qu)([yỳýỷỹỵ])$/);
    if (m) s = m[1] + withTone('i', TONES[m[2]][1]);
    return s;
  }

  // Swear words never count, even if the room votes for them.
  const VI_BLOCK = new Set(['lồn', 'cặc', 'buồi', 'đụ', 'địt', 'đéo', 'đĩ']);
  const EN_BLOCK = new Set(
    (
      'fuck fucks fucked fucker fuckers fucking motherfucker shit shits shitty shithead cunt cunts ' +
      'nigger niggers nigga niggas faggot faggots fag fags bitch bitches whore whores slut sluts ' +
      'dick dicks dickhead cock cocks pussy pussies twat twats wank wanker wankers asshole assholes ' +
      'bastard bastards retard retards dyke dykes kike kikes spic spics chink chinks tranny trannies'
    ).split(' ')
  );

  const LANGS = {
    vi: {
      // "bánh mì" -> { key: 'bánh mì', parts: ['bánh','mì'] } or null if not a two-syllable word
      parse(text) {
        const shown = clean(text);
        const parts = shown.split(' ');
        if (parts.length !== 2 || !parts.every(p => VI_SYLLABLE.test(p))) return null;
        const keys = parts.map(canonSyllable);
        return { shown, key: keys.join(' '), head: keys[0], tail: keys[1], shownTail: parts[1] };
      },
      blocked: key => key.split(' ').some(p => VI_BLOCK.has(p)),
    },
    en: {
      parse(text) {
        const shown = clean(text);
        if (!EN_WORD.test(shown)) return null;
        return { shown, key: shown, head: shown, tail: shown, shownTail: shown };
      },
      blocked: key => EN_BLOCK.has(key),
    },
  };

  // What the next word has to start with.
  //   vi: the last syllable ("bánh mì" -> "mì")
  //   en: the last `letters` letters ("apple" -> "e", or "le" in hard mode)
  function link(lang, word, letters = 1) {
    if (lang === 'vi') return { key: word.tail, shown: word.shownTail };
    const n = Math.min(letters, word.key.length);
    const k = word.key.slice(-n);
    return { key: k, shown: k };
  }
  function follows(lang, word, prevLink) {
    if (lang === 'vi') return word.head === prevLink.key;
    return word.key.startsWith(prevLink.key) && word.key.length > prevLink.key.length;
  }
  // The index used to tell whether anything at all can follow a link.
  function headsOf(lang, key) {
    if (lang === 'vi') return [key.split(' ')[0]];
    return [key.slice(0, 1), key.slice(0, 2)];
  }

  const api = { clean, canonSyllable, LANGS, link, follows, headsOf, VI_CHARS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WC_LANG = api;
})(typeof window !== 'undefined' ? window : globalThis);
