# POSSESSION

A browser roguelike in plain JavaScript: no build step, no dependencies, no `package.json`. You play a spirit
that possesses the bodies of the dead. `index.html` loads the scripts from `src/` in order; each module attaches
itself to `globalThis.PZ`. The tests load the same sim files into Node with `vm.runInThisContext`.

## Layout
- **Sim** (deterministic; runs in the browser and headless): `src/rng.js`, `vec.js`, `balance.js`, `arena.js`,
  `physics.js`, `game.js`, `ai.js`, `run.js`, `autopsy.js`, `meta.js`, `data/*`. The list in `test/harness.js`
  is the definition of what counts as sim code.
- **Presentation** (browser only): `src/main.js`, `ui.js`, `audio.js`, `music.js`, `render/*`, `anim/*`, `style.css`.
- **Tests**: `test/*.js`, scripted scenarios built on `test/harness.js`, plus `test/sim.js` (the bot's runs).
- **Tools**: `tools/*-preview.html` mockups (drawn by `src/anim/rigs.js`); `tools/watch.html` shows the sim bot
  playing through the game's renderer.
- `PLAN.md` tracks the replay-loop package ("Why play again?").

## Commands
```
node test/parry.js        # each scenario file: parry, bosses, economy, twins, king, necromancer, deeds, levels
node test/sim.js [runs=150] [tier=0]
```
Scenario files print `PASS`/`FAIL` lines and exit nonzero on failure. `test/sim.js` exits nonzero on a
determinism mismatch, invariant errors or a crash. Its environment knobs:
- `BAL_<key>=<json>` overrides any number in `PZ.BALANCE_BASE`; `KING_<key>` and `WATCH_<key>` do the same for
  the Bone King and the Still's watching rule; `parry<Name>=...` mirrors the `?parry...=` URL params.
- `BOTSTILL=1` makes the bot pause to think, like a person (the realistic baseline). `BOTPICK=random` restores
  the old coin-flip drafting (legacy comparisons only).
- `PERKS=a,b` / `BUILD=<tag>` grant perks from the start (`PERKS=quick:3` at level 3; `LV_<perk>=<n>` tries a number); `NATURE=<id>`; `REVENANT=1`; `STARTFLOOR=<n>`.
- `SEEDBASE=<x>` picks a different seed set; `SEEDS=a,b` runs exactly those seeds.
- `node test/sweep.js mix <outdir>` measures what each perk level is worth (about 4,000 runs, 20 min).
- `PERKTEST=K` measures every perk's worth; `BOSSTIME` (boss fight lengths and phase turns in real seconds), `NECROSTAT`, `STILLSTAT`, `DEEDHIST`, `LISTWINS`, `TRACE` print extras.

## Rules
- **A push to `main` is a release.** GitHub Pages serves the repo root and redeploys in about 40 s. Confirm with
  the user before pushing. A pre-push hook runs the syntax check, every scenario file and a 10-run sim first.
- **Sim code never uses `Math.random`.** Use the seeded streams from `src/rng.js` (e.g. `stream(run, 'doors')`
  in `run.js`) so every seed replays exactly. `Math.random` is fine in presentation code.
- **Verify headlessly.** Use the scenario tests and `test/sim.js`; don't drive browser tools, and never read or
  write the player's localStorage save. Ask the user to playtest anything visual or UI.
- **Mock up new visuals first** as a `tools/*-preview.html` page, and get the user's pick before building.
- **Balance targets**, measured with the smart bot and `BOTSTILL=1`: about 20–25% wins at Grave 0, and each
  boss (floors 4, 8 and 12) kills 15–35% of the runs that reach it. The bot dodges almost perfectly, so it can't
  judge regular floors: tune bosses with the bot and regular floors from the user's play. Use `/balance`.
- **Firefox at 165 FPS.** The user plays in Firefox, whose Canvas2D has slow paths Chrome hides. Avoid `clip()`
  (crop with `blitIn`), dashed strokes outside `emulateDashes`, paths wider than a quarter of the view, text
  re-rasterized every frame, and zero-length arcs or round-capped lines. Run the `firefox-perf-reviewer` agent
  on changes to `src/render/`, `src/anim/` or other canvas code.
- **Chrome at 165 FPS too.** The user also checks Chrome. Its slow paths are different: readbacks
  (`getImageData`), `willReadFrequently` canvases redrawn and blitted each frame, canvases resized or snapshotted
  every frame, `shadowBlur`/`filter`, per-frame garbage. Run the `chrome-perf-reviewer` agent alongside the Firefox
  one.
- New mechanics, bosses and perks get a scripted scenario file in `test/` (the `new-scenario` skill).
