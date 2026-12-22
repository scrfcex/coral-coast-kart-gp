# Coral Coast Kart GP

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/scrfcex/coral-coast-kart-gp/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/scrfcex/coral-coast-kart-gp/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

An 8-kart sunset beach racer for the make.fun kart racer bounty ($100):
three laps of a tropical coastal circuit with a start grid, countdown,
drift boosts, item boxes (turbo, shield, banana peel, coin magnet),
boost pads, coin arcs, a pier-boardwalk shortcut, seven AI rivals with
rubber-banding and item use, a live position tower, minimap, lap timing,
confetti finish with full results, and fully synthesised WebAudio sound.
Original idea, art, names and sounds; no assets, no network, no build step.

## Play

Serve the `game/` folder with any static server and open it in a desktop
browser, for example:

```sh
python3 -m http.server 8080 --directory game
# then open http://localhost:8080
```

Opening `game/index.html` directly also works in most browsers.

## Controls

- **Drive:** Arrow keys / WASD, or hold the mouse to steer
- **Drift:** Shift / Space — hold through a corner, release for a boost
- **Item:** E or click
- **Pause:** P / Esc · **Restart:** R · **Mute:** M
- Hold gas during the countdown for a launch boost on GO

## Layout

- `game/index.html` + `game/src/` — the game (`track.js` circuit and
  pickups, `karts.js` racers and AI, `render.js` pseudo-3D renderer and
  HUD, `audio.js` synthesised sound, `main.js` race logic and input)
- `main.ts` — hand-in program: copies `game/` and `screenshots/` to the
  output folder and writes `dossier.json` via `vendor/makefun-game.ts`
- `screenshots/` — four real renders of the game (`?shot=1..4` states)
- `shots.json` — the screenshot queries

Deterministic hooks: `?shot=1..4&seed=7` renders fixed race states,
`?auto=1` lets the autopilot drive, `?auto=1&sim=1` simulates a whole
Grand Prix headlessly and reports the result in `window.__game`.

MIT licensed. Built for the make.fun bounty
`best-kart-racer-game-20261222-1600`.
