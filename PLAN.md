# POSSESSION: "Why play again?" package

Goal: make every run feed the next one, without adding rules inside a run.
There are four phases. Each can ship on its own. Each ends with `node test/sim.js` passing, a browser check and a commit.

Step 0: run `git init` and commit the current state (there is no history today). Record a sim baseline.

---

## Phase 1: Foundations (small)

### 1a. Separate random streams so seeds reproduce
Problem: drafts, doors, shrine stock and rerolls, and pacts all draw from the shared `run.rng`
(run.js:116, 158, 174, 211). The menu buttons you press change later rolls, so two players on the
same daily seed diverge after their first draft.

- run.js: add `stream(run, label)`, which returns `new PZ.RNG(PZ.hashString(run.seed + '|' + label + '|' + run.floor))`.
  - `makeDraft` uses 'draft', `makeDoors` uses 'doors', `makePact` uses 'pact', and `makeShrine` uses 'shrine|n'
    (n = rerolls at this shrine, so each reroll differs but is reproducible).
  - `run.rng` then only picks the start bodies in `newRun`.
- Side effect: existing seeds will offer different perks than before. This happens once and is acceptable.

### 1b. Saves that don't lose things
Problem: `load()` (ui.js:21) merges only `settings` and `codex`, and the game saves only at run start, run end and on settings changes.

- ui.js `defaults()` gains `v: 2` and
  `meta: { deeds: {}, open: {}, natureWins: {}, revenant: null, laidToRest: 0, lastNature: 'drifter' }`.
- `migrate(d)`: a one-level merge of every object key in defaults (settings, codex, records, meta).
  On v1 to v2, open every relic already in `codex.perks`, so veterans keep relics that Phase 3 locks.
- main.js: also call `UI.save` in `finishFloor`, so codex bodies and deed progress survive a refresh.

### 1c. Ossuary gets a reward
Problem: `Run.endFloor` returns 'none' for an ossuary (run.js:70), so the room is strictly worse than the others.

- `endFloor` returns 'ossuary'. A new `UI.ossuary` screen offers two free choices:
  Mend (+2 HP to your host; disabled as a spirit) or +3 essence. The values go in balance.js as `ossuaryMend` and `ossuaryEssence`.
- sim.js: the bot mends if hurt, otherwise takes the essence.

---

## Phase 2: Autopsy screen and instant restart (small)

### Data captured on the sim side (deterministic)
- game.js `eject()`: also store `s.prevElite = host.elite`.
- game.js, spirit-death branch of `damage()` (line ~130): store `s.killer = { body, elite, revenant }` from `src`.
- New `src/autopsy.js` holds pure functions. It loads after run.js and is added to the sim FILES.
  - `snapshot(s)` is called in `App.finishFloor` when `s.outcome === 'dead'`, before `endFloor`. It records:
    the Keyholder's remaining HP; boss HP % or the Bone King's form; whether the portal was open and how far away;
    the nearest husk's distance and the time it had left; whether the bell had tolled; the last host's body and elite; and the killer.
  - `epitaph(run, snap)` builds one sentence from short templates. The variant is picked with `hashString(seed + floor)`, never Math.random.
    Example: "Ejected from a Vengeful Brute on floor 7, and caught by a Shade before reaching a Rat."
  - `nearMisses(run, snap, records)` builds candidates only from recorded data and keeps the 3 strongest. Examples:
    - "The Keyholder had 1 HP left"
    - "The way was open, 3 steps away"
    - "A husk was 40px away with 0.6 s left"
    - "One floor short of your best (F8)"
    - "The Twin Lances were at 12%"
    - (Phase 3) "Crowded House: 3/4"

    If there are no candidates, show no line. Never guess.
  - `morgue(run)` returns a one-line text summary, for example
    `POSSESSION · G3 · F7 · 4120 · rat>hound>brute✕archer · slain by Shade · seed K3XQ9A`.

### Screen (ui.js `summary`, rewriting ui.js:415)
- Title (Unmade or Ascended), the epitaph, the host chain (already exists) and the near-miss lines.
- Stats: floor, slain, bodies, ejections, essence and world time.
- Records line: best floor, best score and fastest win for this Grave, with "new best" marks.
  These are stored today but never shown. Best score and fastest win also go on the Grave picker.
- Buttons: Descend again [R] (the default), Same seed, Copy and Title.
- Keys: R, Space or Enter descend again, but they are ignored for the first 0.8 s. Space is held during play, so this prevents accidental restarts.
- Copy uses `navigator.clipboard.writeText`. If that fails (file:// has no clipboard), it falls back to a pre-selected read-only text field.
- Small extra: show a "+N clean" banner when a floor is cleared clean. The bonus already exists at game.js:867 but gives no feedback.

---

## Phase 3: Deeds that unlock Natures (medium; the core of the package)

All perks stay unlocked. Locks apply only to natures, 2 relics (Echo and Black Bell) and 2 new palettes.

### Natures: `src/data/natures.js` (a pre-run choice that bends a core verb)
| Nature | Rule | Unlocked by |
|---|---|---|
| Drifter | No change. The default. | none |
| Wisp | Spirit moves 30% faster, but husks fade 0.6 s sooner. | Crowded House |
| Tether | Start floor 1 already inside a Rat with +1 max HP that never rots. Swap (E) is disabled, so you only change bodies when your host dies. | Old Grudge |
| Gravebound | Husks of enemies you killed last 1.5 s longer. Husks of enemies killed any other way fade 1 s sooner. | Massacre |

- Hook: `PZ.buildMods(perks, relics, curses, nature)`. The nature's `apply(m)` runs last.
  New mod flags: `noSwap` (checked at game.js:970), and `ownHuskAdd` / `foreignHuskSub`
  (read in `makeHusk`, which already knows `fromPlayer`).
- Tether: `newRun` sets `run.carry = { body: 'rat', hp: 2, maxHp: 2, noRot: true }`. `createFloor` already skips
  the start husks when you arrive carrying a body. `noRot` lives on the entity and travels in `carry`; `updateRot` checks `p.noRot`.
- `run.nature` is stored. The HUD room line shows it, and so do the summary and the morgue line.

### Deeds: `src/meta.js` (10 deeds)
| # | Deed | Condition | Reward |
|---|---|---|---|
| 1 | Crowded House | Possess 4 different bodies on one floor | Nature: Wisp |
| 2 | Old Grudge | Finish 3 floors in a row in the same host | Nature: Tether |
| 3 | Massacre | A 4-kill multi-kill | Nature: Gravebound |
| 4 | Broken Mother | Slay the Ossuary Mother | Relic: Echo |
| 5 | Split Lances | Slay the Twin Lances | Relic: Black Bell |
| 6 | Last Gasp | Possess a husk with under 0.4 s left | Palette: Ash |
| 7 | Ascension | Defeat the Bone King | Palette: Moss |
| 8 | Skewered | Kill 3 enemies with one dash | codex mark |
| 9 | Before the Toll | Kill the Keyholder before the bell on 3 floors of one run | codex mark |
| 10 | Untouched | Clear a combat or elite floor without your host being hit (rot doesn't count) | codex mark |

How it works. `meta.js` watches the existing event stream instead of adding hooks throughout game.js:
- game.js adds a few fields to existing events: `possess.left` (time left on the husk), `death.keyholder`,
  and `land.kills` (dash kill count, from a counter on the dashing entity). Everything else already exists
  (`multikill.n`, `hit.player`, `toll`, `exit`, `kingdeath`).
- `Meta.observe(run, s, events)` is pure and updates `run.deeds` (progress, plus anything completed this run).
  main.js calls it in the frame loop before `renderer.consume(s)`, which clears the events. sim.js calls it in its event loop.
- `Meta.settle(store.meta, run)` runs in `finishFloor` and `endRun`. It merges completions, opens rewards and saves.
- Completing a deed mid-run shows a banner, "DEED · Crowded House: Wisp awakens", queued the same way as `pendingResonance`.
  Unlocks apply from the next run.
- `run.unlocks` is a snapshot passed to `newRun(seed, tier, { nature, unlocks })`; `null` means everything is open.
  Daily and custom seeds pass `null`, and the daily always uses Drifter, so shared seeds stay comparable.
  The relic draft filters by `run.unlocks`. With 2 of 7 relics locked, 5 remain, which is enough for the 3 offered.

### UI
- Prepare screen (replaces `tiers()`): the Grave list plus a Nature row. It appears only once a second nature
  or Grave 1 exists, so first-time players still go straight in. Locked natures appear as dithered silhouettes with
  their hint and progress ("Crowded House: 3/4 bodies on one floor"). It remembers the last choice (`meta.lastNature`).
- Codex: a Deeds section first (done, progress, hint). Natures get a win sticker showing the highest Grave won
  with them (`meta.natureWins`).
- Autopsy: the nearest unfinished deed appears as a near-miss line.
- Settings: locked palettes show as sealed swatches labelled with their deed.
- Palettes Ash and Moss: entries in `PALETTES` (scene.js:11) and `body.pal-*` in style.css. fg/bg only, two colors always.

### Sim
- FILES gains `src/data/natures.js`, `src/meta.js` and `src/autopsy.js`.
- `NATURE=wisp` env var gives a per-nature baseline. Win % and average floor should land within a few points of Drifter.
- A report line counts how often each deed fired across runs, which catches unreachable deeds.

---

## Phase 4: Revenants (medium)

Your last death returns as a crowned enemy.

- Record: in `App.endRun`, for normal seeds only and deaths on floor 2 or later, save
  `meta.revenant = { name, body, elite, floor, perks: top 3 (rares first), runNo, tier }`.
  The name comes from a syllable generator seeded by `hashString(seed)`, for example Mora, Vesk or Ilith.
  A newer death overwrites a revenant you haven't met yet, so there is only ever one.
- Into the run: the record is copied in via `newRun(..., { revenant })` as `run.revenant`.
  The store is never read mid-run, which keeps the sim safe.
- Spawn: on the recorded floor if it is a combat or elite floor (a boss floor moves it one floor earlier).
  Otherwise it appears on the next combat or elite floor, and expires after 2 floors.
  In `createFloor`, after `populate`, using `rng.fork('revenant')`: the recorded body and elite, +1 HP per recorded
  perk (max +3), and `e.revenant = name`. It is never the Keyholder. It is an extra enemy, not a replacement.
- Presentation: a floor banner, "MORA WALKS AGAIN: Brute · fell on floor 6", and a dotted halo with a small name
  over the sprite (scene.js, beside the keyholder crown at :1213). No new rig art.
- Laying it to rest: +4 essence, and your next draft is guaranteed one of its recorded perks that you don't own
  (a forced card in `makeDraft`). Then `meta.revenant = null` and `meta.laidToRest++`, which the codex shows.
- If it kills you: the epitaph reads "slain by the ghost of Mora", and your new death becomes the next revenant.
- Off for daily and custom seeds. The sim gets `REVENANT=1`, which forces one each run for crash and determinism coverage.

---

## Verification for each phase
1. `node test/sim.js`: determinism OK, 0 invariant errors, 0 crashes. Compare win % and average death floor with the
   baseline from Step 0. Phases 1 and 2 should match in shape; Phases 3 and 4 should be within noise.
2. Open index.html in the browser and play the new screens end to end:
   - death, the restart key lock, and the copy fallback;
   - the prepare screen, first-time and veteran;
   - the deed banner;
   - a revenant floor.
3. Commit.

## Deliberately not included
Two-archetype capstones, the streak meter, act omens, event rooms, vows, vaults and mid-run resume.
Revisit them after playing this package. The full scouting report is the workflow output from this session.

---

## Status (built)
All four phases are implemented and committed: foundations, autopsy, deeds and natures, revenants.
Headless sim: determinism OK and 0 invariant errors at Grave 0, 3 and 5, for every nature and with `REVENANT=1`.

Changes from the plan, made after sim tuning:
- Wisp: +15% spirit speed and husks fade 0.8 s sooner (the planned +30% won 23% of runs vs 14% for Drifter).
- Deed changes, because the sim showed the planned versions were too easy or too hard:
  - Massacre counts only your own kills.
  - Last Gasp is under 0.25 s.
  - Untouched needs an elite floor.
  - Old Grudge means carrying one host through a whole floor (goal 2).
  - Before the Toll fired in 79% of runs, so it was replaced by Puppeteer's Feast (8 enemy-on-enemy kills on one floor).
- Sim win rate moved from about 11–12% to about 14–15% after the RNG-stream change. Draft, door and capstone distributions
  are identical between old and new code, so this is most likely seed-set variance, though not fully ruled out.

Not yet verified in a real browser: all new screens (prepare, autopsy, ossuary, codex deeds, sealed palettes),
deed banners, the revenant halo and banner, and copy-to-clipboard.
