# TGS Chess

Live online chess for TGS. Runs on GitHub Pages, with Firebase handling accounts and live games.

**Play:** https://tuff-stuff.github.io/chess/

## What's in it

- Online games against anyone signed in: quick matchmaking (closest rating), challenge links, or challenging someone straight from the "Online now" list
- Every chess.com time control: Bullet (30 sec, 1 min, 1|1, 2|1), Blitz (3 min, 3|2, 5 min, 5|5), Rapid (10 min, 10|5, 15|10, 20 min, 30 min, 60 min) and Daily (1, 3 or 7 days per move)
- Elo ratings per category (start at 800), win streaks, a leaderboard per category plus "Most wins"
- Head-to-head records on every profile ("who beat or stalemated who"), a school-wide results feed, and your biggest rival
- Drag or click to move, a premove (shown as highlighted squares; aim at blocked pieces or plan a recapture), arrows (right-click and drag) and right-click square marks, promotion picker, move list with replay (arrow keys), board flip (F)
- Draw offers, resign, abort, rematch, first-move timer, timeout and every draw rule (stalemate, repetition, 50 moves, insufficient material)
- In-game chat with quick replies (players type, spectators read) and a lobby chat, with a school-appropriate word filter
- Practice matches: a switch on the home screen and in the challenge window. Practice games change no rating, wins, losses or streak (so the leaderboard is untouched), use their own matchmaking queue, and show "Practice" on the game screen and in challenge pop-ups. The database rules stop a game being switched between practice and rated after it's created
- Spectator count: an eye in the top player bar shows how many people are watching a live game; hover or tap it to see who (`watchers/` in the database)
- Boss ideas under the boss list on the Bots page: players suggest a boss (a name, plus an optional picture, rating and notes) and heart the ones they like; the author or an admin can delete one (`bossIdeas/` in the database, code in `js/bossideas.js`)
- Admins can hide a boss from every player (and bring it back) with the button under its Play button on the Bots page (`hiddenBots/` in the database: only admins can read the whole list; everyone else checks one boss at a time). A hidden boss can't be started from a link; an unfinished game against it can still be finished
- Announcements: admins can post, edit or take down a banner at the top of the play page for every player (`announcement` in the database: anyone can read it, only admins can write it).
- Watch anyone's live game, pass-and-play on one device, light and dark mode, board sounds made with ElevenLabs (`sounds/`)
- Eight medieval bots from 250 to about 1500 (Horse, Peasant, Troll, Elf, Squire, Wizard, Knight, Dragon), with hints, takebacks and an optional clock. They run in the browser, so they work signed out and offline. Wins against each bot show on your profile. Above them: Gotham (2300), Hikaru (2800) and Magnus (2900), which run Stockfish at that strength, and Netanyahu (rating ????, full-strength Stockfish, talks during the game). Pictures in `img/coach/`.
- Customize page (`#/customize`, also the Settings gear in the sidebar), in three tabs. **Profile**: avatar, frame and title (locked ones folded away with how to unlock them), bio and banner, with a live preview of how others see you that stays in view. **Board & settings**: board, pieces, gameplay settings, dark mode, sounds and accent colour, with a board to try them on. **Account**: username, password and, in a Danger zone, retiring the account. In detail: avatar as a letter, emoji, chess piece or uploaded photo (cropped and shrunk in the browser), avatar colour, unlockable frames (earned by games played, wins, streaks, and one for beating each bot except the Horse), profile banner and bio, 9 board themes, 6 accent colours, and gameplay settings (legal-move dots, coordinates, premoves, auto-queen, animation speed). Settings sync to your account. The Account section changes your username (every 3 days) or password, or retires the account: after your password, it's hidden from search, leaderboards and friends lists and can't sign in, but its games stay.
- Friends: add people by username, accept or decline requests, see which friends are online or playing, and challenge them in one click. The challenge dialog also takes a username to send a challenge straight to that player
- Direct messages (`#/messages`): message anyone by username or from the Message button on their profile. Unread conversations show a count on the Messages link and a pop-up elsewhere on the site. Only the two players can read a conversation; banned accounts can't send
- Game modes (`#/modes`): a page listing the other ways to play (Chess960 and 4-player chess). New modes are added as entries in `MODES` in `js/modes.js`
- Chess960 (`#/960`): the back row starts in one of 960 random orders. Castle by moving the king onto its rook. Play online through a lobby, pass and play, or against any of the eight bots. Online Chess960 games are casual (no rating change, but wins and losses count), and Game Review skips them because it only knows the normal start
- 4-player chess (`#/four`): Red, Blue, Yellow and Green on a 14x14 board, free-for-all, last king standing wins. Checkmate, stalemate, time and resigning knock a player out; their pieces turn grey and stay as blockers. Play against 3 bots, pass and play with four on one device, or online through a lobby where empty seats are played by bots. Bots run in the browsers of the players in the game (the host's first, then anyone still there), so they keep going if the host leaves. Online 4-player games have a chat and show in each player's Your games list and archive with their finishing place
- Lobbies (`#/lobby/<id>`) for Chess960 and 4-player games: the host picks the time control, invites players from their friends list or the "Online now" list (they get a pop-up with Join), or shares the link, then presses Start. Seats and colors are drawn at random (`lobbies/`, `lobbyInvites/` and `games4/` in the database)
- Admin page (`#/admin`): read bug reports and ideas (with screenshots), find players, remove photos, banners and bios, ban or unban accounts, change a player's username, let them rename again straight away, retire or bring back accounts, delete games (taking back the rating changes), delete lobby chat messages, and cancel or delete tournaments. Admins can also delete any chat message with the × next to it
- Feedback button (speech bubble, bottom left): players report bugs or share ideas with a screenshot (capture the page, upload, or paste). Reports are saved for the admin page and emailed through Web3Forms (`js/report-config.js`)
- Puzzle practice (`#/puzzle/practice`): unlimited puzzles at your level with a puzzle rating, a theme picker and a list of missed puzzles to retry. Puzzle Rush (`#/puzzle/rush`): as many as you can in 3 minutes, 3 mistakes and you’re out, with a school top 10. About 3,000 puzzles in `data/practice/`, one file per rating band (see `tools/puzzles/README.md`)
- Learn (`#/learn`): Basics (how each piece moves, castling, promotion, en passant, check and mate), opening lessons for White and Black, Tactics and Checkmates (an explanation, then 5 puzzles of that theme), Endgames (win a set position against the computer) and Gotham Chess videos. Finished lessons are saved to your account
- Daily puzzle (`#/puzzle`, also on the home page): everyone gets the same puzzle each day, easiest on Monday and hardest by Sunday. Hints, show the solution, a day streak, and who solved it today. Works signed out too (progress is then kept on that device). Puzzles live in `data/puzzles.json`; see `tools/puzzles/README.md` to add more
- Learn tab (`#/learn`): 49 opening lessons, 30 main openings and 19 variations, at Beginner, Intermediate and Advanced level (White and Black on separate pages; every line is checked move by move in `test/openings.test.mjs`) (walk through the moves with a plain-English reason for each, then play it yourself), plus a separate page of Gotham Chess videos with a practice board beside the video. Lessons and video IDs live in `js/openings.js`. Works signed out; finished lessons are remembered on that device
- Achievements: 17 badges on every profile (wins, streaks, ratings, bots, tournaments, puzzles), worked out from what the profile already stores, with a pop-up when you earn one
- Titles: each badge gives a title of the same name (Bot buster, Champion…), worn next to your name in games (bot games too), chat and on your profile. Pick one on the Customize page. Each has its own colour, and harder ones animate: a shimmer, a fire flicker, a rainbow, or Champion's gold (motion stops for players with reduce motion on). Admins can make custom titles and custom frames on the admin page's Titles & frames tab and give them from a player's card (`titles/` + `titleGrants/`, worn as `look/t`; `customFrames/` + `frameGrants/`, worn as `look/f`). Custom ones can also use two more effects: a glow flicker in their own colour, and a cycle through 2 to 6 colours the admin picks, in order. The database checks a title is earned or given before it can be worn
- Your-move alerts: the Play link and the tab title show how many games are waiting for your move, "Your games" on the home page says whose move it is, and you get a pop-up when an opponent moves in a daily game. Rematch offers also pop up wherever the other player is on the site
- Game archive (`#/games/<name>`, linked from each profile): every finished online game with filters for time control, result, color and opponent, win/draw/loss totals, and one-click Game Review
- Game Review with Magnus, the coach (picture in `img/coach/`): after any game, Stockfish checks every move and labels it (brilliant, great, best, excellent, good, book, inaccuracy, mistake, miss, blunder), gives both players an accuracy score and a game rating, draws an evaluation graph, names the opening (from the Lichess list of about 3,900 openings), explains each mistake, shows the best move, and lets you retry the position
- Tournaments that anyone can run: knockout (with byes, best of 1, 3 or 5, sudden death and an optional third-place match), round robin (single or double) or Swiss (3 to 9 rounds). The host picks the name, icon, banner, prize, time control, rated or casual, seeding, no-show forfeit time, rating range, open or invite-link only, and a manual or scheduled start. Knockouts get a live visual bracket (hover a player to trace their path, zoom, live game badges), round robins a crosstable, Swiss events their rounds and standings with tiebreaks. Players press Ready, the game starts on its own, results move the bracket forward, and the podium gets trophies (1st place unlocks the Champion avatar frame)

## Firebase setup (one time)

Project: `chess-a9a38`.

1. **Realtime Database:** Firebase console → Build → Realtime Database → Create database → location **United States (us-central1)** → start in **locked mode**.
   If you choose another region, copy the database URL shown at the top of that page into `databaseURL` in `js/firebase-config.js`.
2. **Rules:** (re-publish whenever `database.rules.json` changes) on the Realtime Database page open the **Rules** tab, replace everything with the contents of `database.rules.json`, and click **Publish**.
3. **Sign-in:** Build → Authentication → Get started → Sign-in method → **Email/Password** → Enable (only the first switch) → Save.
4. **Authorized domains:** Authentication → Settings → Authorized domains → add `tuff-stuff.github.io`.

Players only ever see a username and a password. Behind the scenes the username becomes a Firebase email login (`name@players.chess-a9a38.app`) and the password is padded, so any password works, even one character long.

## Making someone an admin

In Firebase open Realtime Database → Data, click **+** on the root, and add `admins` → `<their user id>` → `true`. A player’s user id is the last part of their profile link (`#/profile/<id>`). They need to sign out and back in once.

## Claude fixes from GitHub

Mention `@claude` in an issue or comment on this repo (for example "@claude fix this") and Claude makes the change on a new branch for you to review. On the admin page, **Send to Claude** on a report opens a ready-made issue. Only the repo owner can trigger it (`.github/workflows/claude.yml`). Nothing reaches the site until you merge the pull request. Project notes for Claude are in `CLAUDE.md`.

One-time setup:
1. Install the Claude GitHub app on this repo: https://github.com/apps/claude
2. Get a token: in a terminal with Claude Code installed, run `claude setup-token` and copy what it prints.
3. On GitHub: repo → Settings → Secrets and variables → Actions → **New repository secret**, name `CLAUDE_CODE_OAUTH_TOKEN`, paste the token.

## Run locally

Any static file server works, e.g. `npx serve .`, then open the printed address. Logic tests: `npm test`.

## Files

- `index.html`, `css/app.css`: page shell and all styling
- `js/app.js`: routing, sign-in, home/lobby, leaderboard, profiles
- `sw.js`: service worker that makes browsers check for a newer copy of every file, so after an update no one gets a mix of old and new files (a blank page). A tab left open across an update reloads itself once before opening a page
- `js/game.js`: the game screen (online and pass-and-play)
- `js/board.js`: the interactive board
- `js/online.js`: everything that reads or writes Firebase
- `js/logic.js`: time controls, clocks, ratings (tested in `test/`)
- `js/engine.js`: the bots' chess engine, run as a Web Worker (tested in `test/`). Game Review also uses it if Stockfish can't start
- `js/stockfish.js`, `engine/`: Stockfish for Game Review (`engine/stockfish.js` and `.wasm` are the unchanged "lite, single-threaded" build of Stockfish.js 19.0.2)
- `data/openings.json`: opening names for Game Review, made from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings)
- `js/bots.js`: bot characters and strength settings
- `js/customize.js`, `js/prefs.js`: the Customize page and saved settings
- `js/review.js`, `js/reviewpage.js`: move classification and the Game Review page (tested in `test/`)
- `js/tourney.js`: tournament pairings, brackets and standings (tested in `test/`)
- `js/chess960.js`: Chess960 start positions and castling on top of chess.js (tested in `test/`)
- `js/four.js`: 4-player chess rules, clocks, the bot and the shared game record (tested in `test/`); `js/fourgame.js`: the 4-player board and game screen
- `js/lobby.js`: the Chess960 and 4-player menu pages and the lobby page
- `js/tournaments.js`: the tournament list, create form and tournament page
- `database.rules.json`: Realtime Database security rules

## Known limits (prototype)

- Results and ratings are written by the players' own browsers. The rules stop anyone from editing someone else's profile, but a determined student could fake their own stats from the browser console. Moving result checks into Firebase Cloud Functions (Blaze plan) closes this.
- Profile photos are stored as small images in the database (`photos/`). Anyone signed in can see them; remove one from the Firebase console if needed.
- Chat filtering is a client-side word list; it stops casual swearing, not someone determined. Messages are kept in the database (`chat/`), so they can be reviewed or deleted from the Firebase console.

## Credits

Logo: TGS. Sounds: generated with ElevenLabs. Pieces: "cburnett" set by Colin M.L. Burnett, GPLv2+ (via lichess.org). Rules engine: [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause). Daily puzzles: the [Lichess puzzle database](https://database.lichess.org/#puzzles) (public domain). Opening names: [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0).

Game Review runs [Stockfish](https://stockfishchess.org/) through [Stockfish.js](https://github.com/nmrugg/stockfish.js) by Nathan Rugg, which is free software under the GNU General Public License v3 (see `engine/COPYING.txt`). The engine files in `engine/` are unmodified; their source code is at https://github.com/nmrugg/stockfish.js/tree/v19.0.2 and https://github.com/official-stockfish/Stockfish.
