# Word lists

Both files hold one word per line, in the canonical spelling built by
`../lang.js`. `tools/build-dict.mjs` regenerates them from the sources below.

## vi.txt: Vietnamese

- **Source:** the Vietnamese word lists compiled by Hồ Ngọc Đức
  (<https://informatik.uni-leipzig.de/~duc/software/misc/wordlist.html>), taken from
  <https://github.com/duyet/vietnamese-wordlist> (`Viet22K.txt`, `Viet39K.txt`, `Viet74K.txt`).
- **License:** GNU General Public License. The copy in that repository carries GPL-2.0, included here as
  [`LICENSE-GPL-2.0.txt`](LICENSE-GPL-2.0.txt). `vi.txt` is distributed under the same terms.
- **Changes:** no words were added. The build keeps only lower-case entries of exactly two syllables
  (capitalised entries are names), drops a few swear words, and rewrites each word in one canonical
  spelling (old/new tone placement such as hoà/hòa, and i/y such as kỹ/kĩ). That leaves 44,503 words.

## en.txt: English

- **Source:** the ENABLE word list (`enable1.txt`), via <https://norvig.com/ngrams/enable1.txt>.
- **License:** public domain.
- **Changes:** a few swear words and slurs are dropped. That leaves 172,768 words.
