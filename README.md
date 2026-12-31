# Marvel Ranked

Rank every Marvel movie and show. A static site (no build step): `index.html`, `styles.css`, `app.js` and plain data files, deployed on Vercel.

## Run locally

```sh
python3 -m http.server 8080    # then open http://localhost:8080
```

## Files

| File | What it holds |
|---|---|
| `data.js` | Every title with phase, year and release order, the Coming up list, and Henry's rankings (`HENRY`), kept by hand |
| `releases.js` | Release dates for the Upcoming tab, kept by hand (official dates only, `null` = TBA); a title past its exact date joins the unranked pool until moved into `data.js` |
| `covers.js` | Title -> poster URL |
| `imdb.js`, `rt.js` | IMDb ratings and Rotten Tomatoes scores per movie |
| `characters.js` | Hero and villain rosters, portraits in `art/characters/` (96 px roster thumbs in `art/characters/96/`) |
| `art/` | Local poster art for titles without a usable Wikipedia image, plus `art/120/` and `art/250/` thumbs (`cwebp -q 80 -resize <w> 0`) |

## Refresh the data

Each script rewrites one data file; review the diff before committing.

```sh
node scripts/fetch-covers.mjs                # covers.js
node scripts/fetch-imdb.mjs                  # imdb.js
node scripts/fetch-rt.mjs                    # rt.js
node scripts/fetch-characters.mjs            # characters.js + art/characters/
```

Each tab has its own link: `#xmen`, `#upcoming`, … (the tab names in `index.html`).

Rankings live only on the site: each browser keeps its boards in localStorage (no server, no sync), one board per signed-in name (`marvelRankedEdits.v2:<name>`, `marvelRankedGuesses.v2:<name>`), so one name never changes another's. Before 2026-12-09 all names in a browser shared the plain keys; the first name signed in after that keeps a copy of that board, later names start empty. Signing in as "Henry" with nothing saved under that name starts from `HENRY` in `data.js`. The Google Sheet sync was retired on 2026-11-30.

"Signed in" (here and in the code) means a name saved in this browser (`marvelRankedUser`); there is no password and no server, so the site itself never says "sign in", "account" or "sync", only "Enter your name" and "switch name" (Henry, 2026-12-26: "Keep names only"). Signed out, every tab with rankings asks for a name (`gatePanel`) and nothing saved here is read or written: `store` is an empty in-memory store, only `disk` is localStorage. "Try it without saving" opens an empty board in that memory, gone on reload. Upcoming, quiz links and share links work signed out; a share link shows only the list it carries. Boards ranked signed out before 2026-12-26 stay on the plain keys: the first name to sign in gets a copy, later names can load it from "Paste rankings" (`tests/signed-out.test.mjs`).

After one visit the site opens without a connection (`sw.js`, network first, the saved copy after 3 s without an answer; covers from other hosts may be missing). A new file loaded by `index.html` goes in its `SHELL` list.

The Compare tab (`#compare`) puts two boards side by side, read-only: your own, the other names signed in on this browser, Henry's published list (`HENRY`), and snapshots added from a share link. "Copy share link" encodes your movie and show rankings (not guesses or roster orders) in the link's `#add=` hash; opening it fills the add form, and "Add" saves a dated snapshot in `marvelRankedFriends.v1`. Snapshots never update on their own: paste a newer link with the same name to refresh one. Pasted codes are size-capped and only known titles with 0–10 ratings are kept; "It's mine" turns a link into your own board on a new phone or browser; it only shows while this browser has no saved board for that name (or an empty one), so a link never replaces a ranking. Otherwise Compare never writes any board (`tests/compare.test.mjs`).

"Copy my rankings" and "Paste rankings" (top of the Rankings tab) move a whole board to another name or browser: movies, shows, expected ratings, roster orders and added legacy seasons, as the same kind of code with no name or date in it. Pasting shows what was found and what it replaces, and nothing changes until "Replace my rankings" is pressed (then 5 s of Undo). Unknown titles and bad ratings are dropped; a share link works too and leaves the expected ratings and roster orders alone (`tests/copy-board.test.mjs`).

On the Rankings tab the whole box drags (`makeDraggable`): a mouse after a few pixels, a finger after holding 250 ms, so a swipe scrolls. A tap, click or Enter opens the title's popup to rate it, move it to a number or unrank it; the arrow keys move a focused title. "Clear rankings" empties movies, shows or both after a confirm, with 5 s of Undo. "View" hides the phase lists, Coming up, movies or shows, and shows covers in the rankings; it is kept per name in `marvelRankedView.v1:<name>` (`tests/box-drag.test.mjs`, `tests/clear-view.test.mjs`).

"Quick rank" shows the unranked titles one poster at a time in release order; one tap rates a title 9, 7, 5 or 3 and saves (`openQuickRank`). "Haven't seen it" leaves a title unranked and remembers it per name in `marvelRankedUnseen.v1:<name>`. The last screen names the three best-rated of those movies as worth watching next (`watchNext`). Done offers the usual Undo for the whole run. "Settle the order" is the head-to-head popup limited to neighbours with the same rating, so ratings never change (`tests/quick-rank.test.mjs`).

"How well do you know …?" asks ten "which is higher?" questions about a board with 8 or more ranked movies or shows. It opens from Compare or from a link, `#quiz=` plus the same code as a share link. The whole list is in the link, so there is no server and nobody but the player sees the score. The only thing it saves is the best score per person, `marvelRankedQuizBest.v1` (`tests/quiz.test.mjs`).

The Stats tab's "Your year in Marvel" lists one release year's rated movies and shows together, with a shareable card. "Did it live up to it?" sets each rating against the expected rating picked before it.

## Tests

```sh
node --test    # checks data.js, releases.js, and the fetched data files
```

`scripts/`, `tests/` and this README are kept out of the deploy by `.vercelignore`.
