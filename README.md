# Free4Talk apps

External apps for [Free4Talk](https://www.free4talk.com), hosted on GitHub Pages.

| App | Path | URL |
|---|---|---|
| Word Chain · Nối Từ | `word-chain` | https://blackcat22521.github.io/free4talk-apps/word-chain/ |
| Quick Clue · Tả Nhanh | `quick-clue` | https://blackcat22521.github.io/free4talk-apps/quick-clue/ |

## Word Chain · Nối Từ

A word-chain game for a voice room. Players take turns saying a word that continues the chain, then type it. Run out of time or give up and you lose a life; the last player with a life left wins. Alone, it becomes practice: how long can your chain get?

- **Tiếng Việt:** two-syllable words, starting with the last syllable of the previous word: *bánh mì → mì gói → gói quà*. Tone marks count (*ga* is not *gà*); both spellings *hoà* / *hòa* and *kỹ* / *kĩ* are accepted.
- **English:** start with the last letter of the previous word (*apple → egg → giraffe*), or the last two letters in hard mode.

How a turn works:

- **Voice first.** The app never hears the mic. A banner shows whose turn it is and tells the next player to get ready; everyone else sees what the player is typing, live.
- **Mistakes are free.** A word that doesn't follow, was already used or isn't a word is refused privately, and the player tries again while the clock runs. Only running out of time or pressing *Give up* costs a life. The next player then gets a fresh opening word.
- **Room vote.** Dictionaries list fixed compounds, not everyday phrases like *con mèo* or *trà sữa*. When a word isn't in the dictionary, the player can press *Ask the room*: everyone else in the game votes, ties count as yes, the turn clock is paused, at most twice a turn. The host's browser remembers accepted words for later games (and can forget them from the lobby).
- **Dead ends.** By default a dictionary word that nothing can follow is refused, so nobody is stuck with an impossible link. The host can allow them.
- **Faster every round.** Optionally, each round takes a second off the clock, down to half.

Room and screen:

- **The OWNER's browser is the referee.** It alone loads the dictionary, checks words, runs the clock and broadcasts a public `STATE` over TCP. Players send their moves to it. The live typing preview goes over UDP; losing a packet only skips a frame.
- **Players and watchers.** In the lobby everyone picks *Play* or *Watch* (remembered). People who join mid-game, or leave and come back, watch until the next game. A player who closes the app is dropped without a penalty; if it was their turn, the next player continues the chain.
- **The host leaving ends the game.** Free4Talk has no ownership transfer, so guests are told to ask the host to reopen the app.
- **Each player picks EN or VI** for their own screen; the host picks the word language for the room.
- **Minimized mode** shows just the word, the clock and your input, and mutes all sound.
- **Settings (host):** word language, lives (1, 2, 3, 5), seconds a turn (10–30), faster every round, link by 1 or 2 letters (English), dead ends, and whether unknown words go to a vote.

Privacy: no accounts, no personal data, no network calls besides Free4Talk messages and the app's own files. `localStorage` keeps only this device's choices (`wc-lang`, `wc-sound`, `wc-watch`) and, for a host, the settings and learned words (`wc-settings`, `wc-learned-vi`, `wc-learned-en`). Names and avatars are shown through Free4Talk's profile iframe.

### Files

```
word-chain/
  index.html, icon.png (48×48)
  assets/f4t.js        Free4Talk protocol (postMessage), written from the official docs
  assets/lang.js       word rules: parsing, canonical spelling, links (shared with the build script)
  assets/app.js        referee and interface
  assets/i18n.js       English and Vietnamese text
  assets/starters.js   opening words
  assets/dict/         vi.txt and en.txt, with NOTICE.md
tools/build-dict.mjs   rebuilds the dictionaries and checks the opening words
dev/                   local test bench: a fake Free4Talk room
```

## Quick Clue · Tả Nhanh

A describe-and-guess race for a voice room. The describer sees a board of 16 words and describes any of them, in any order, out loud in the room, without saying the word itself. Everyone else races to type the words: the first right guess takes the word, and wrong guesses cost nothing. Everyone describes in turn; most points after the last round wins.

- **Points:** Easy 10, Normal 20, Hard 30, Insane 50 (or *Mixed*). With describer points on, the describer also gets half of each word found.
- **Bonus words:** when only 4 words are left, 4 more appear, up to 32 a turn. Find them all and the turn ends early.
- **English and Vietnamese:** each player picks EN or VI for their own screen; the host picks the language of the words (240 easy, 240 normal, 200 hard and 130 insane words in each).
- **Typos:** *Allowed* takes a guess without accents (*con meo* = *con mèo*) and lets a long word be off by a letter or two (*harbour* = *harbor*). *Exact only* wants the accents right. Either way, case, spaces and the old or new tone placement (*hoà* / *hòa*) don't matter.
- **Teams:** individual, or 2, 3 or 4 teams. Players pick a team in the lobby (or the host shuffles); every team needs at least 2 players. Teams take turns: only the describer's team guesses, the other teams watch the board. A round gives every team as many turns as the biggest team has players, so everyone describes and every team describes as often.
- **Custom words (host):** one word a line, with 10, 20, 30, 40 or 50 at the end for its points (else 20); at least 16. Only the host sees the list. Saved in the host's browser.
- **Settings (host):** words, level, rounds (1–10), turn length (30 s to 3 min), play as, typos, describer points, custom words.

Room and screen:

- **The OWNER's browser is the referee.** It deals the words, checks every guess, runs the clock and broadcasts a public `STATE` over TCP that never holds a word before it is found. The words go privately (`B`) to the describer and to everyone not guessing this turn.
- **Every guess shows** under the guesser's seat, so the describer can steer them. The board shows found words in the finder's colour; guessers see the other tiles only as their points.
- **Players and watchers** as in Word Chain: people who join mid-game watch (and see the board). A player who closes the app is dropped; if it was the describer, the turn ends. The host leaving ends the game.
- **Minimized mode** keeps the clock, the board and the guess box.

Privacy: no accounts, no personal data, no network calls besides Free4Talk messages and the app's own files. `localStorage` keeps only this device's choices (`qc-lang`, `qc-sound`, `qc-watch`) and, for a host, the settings and custom words (`qc-settings`, `qc-custom`).

```
quick-clue/
  index.html, icon.png (48×48)
  assets/f4t.js        Free4Talk protocol (same file as word-chain)
  assets/match.js      guess matching: canonical spelling, accents, typos (Node-testable)
  assets/words-en.js   English words by level
  assets/words-vi.js   Vietnamese words by level
  assets/app.js        referee and interface
  assets/i18n.js       English and Vietnamese text
```

## Local development

```bash
node dev/server.js
# open http://localhost:6969/ : a fake Free4Talk room with 3 players
# open http://localhost:6969/?app=quick-clue for another app
```

Each player can minimize or close the app; *+ Add player* adds more, and UDP loss can be simulated. The fake room serves the repo on `http://localhost:3456/`, the origin `f4t.js` treats as dev.

Rebuild the dictionaries (downloads the sources into `tools/.cache/`):

```bash
node tools/build-dict.mjs
```

## License

The code is GPL-3.0 (see [LICENSE](LICENSE)). The Vietnamese word list is derived from Hồ Ngọc Đức's GPL word lists, and the English one is the public-domain ENABLE list: see [word-chain/assets/dict/NOTICE.md](word-chain/assets/dict/NOTICE.md). Quick Clue's word lists were written for this repo.
