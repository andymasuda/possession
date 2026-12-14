---
name: new-scenario
description: Write a scripted headless scenario test for POSSESSION (test/<topic>.js on test/harness.js). Use when adding or changing a boss, perk, enemy, elite, mechanic or rule, to pin down how it should behave.
---

# Scripted scenario tests

Each scenario file builds a floor, places the player and enemies, steps the real sim with buffered input and
checks what happened. `example.js` next to this file is a short template to copy.

## Where
- Add cases to the file that already covers the topic: `parry.js` (parries and perks around them),
  `bosses.js` (the Ossuary Mother, boss phases, ally perks), `twins.js`, `king.js`, `necromancer.js`,
  `economy.js` (prices, rerolls). Otherwise create `test/<topic>.js`.
- First line: `// Scripted scenarios for <what>. Usage: node test/<topic>.js`
- Every file that does `require('./harness')` runs automatically in the pre-push gate.

## The harness (`test/harness.js`)
- `setup(body)`: an empty act-1 floor, no pillars, bells or shades, the player at (640, 400) as `'spirit'` or a host body.
- `enemy(s, body, dx, dy, elite)`: an awake enemy relative to the player. It attacks only when told
  (`G.beginAttack(s, e, angle)`), since its `cd` is 99.
- `run(s, act, done, limit)`: steps until `done(s)` or `limit` steps. `act(s, i)` returns presses such as
  `{ parry: true }`, `{ attack: true }`, `{ possess: true }`, `{ mx, my }` (movement) or `{ ax, ay }` (aim).
  Presses are buffered for 0.12 s, as in `main.js`. Returns the events (`{ type, ... }`).
- **Time:** the default input has `wait: true`, which means time flows (Space held). `{ wait: false, mx: 0, my: 0 }`
  stands still, which freezes world time.
- `remaining(e)`: world seconds until an enemy's strike lands. `arriving(s, t)`: an enemy bolt will hit within `t`.
- `has(evs, type)`, `grant(s, ...perkIds)` (perks taken mid-floor, attack rebuilt).
- `check(name, ok, detail)` prints PASS/FAIL. Put the observed values in `detail`, so a failure explains itself.
- `summary('<topic> scenarios')` goes last; it sets the exit code.

For a special floor (a boss, a given floor number), build it the way `twinsFloor` in `test/twins.js` or
`bossFloor` in `test/bosses.js` does: `PZ.Run.newRun(seed, 0)`, set `floor` and `carry`, `PZ.Run.beginFloor(run)`,
then strip what the test doesn't need (pillars, bells, `startPhase`, spawn timers).

## Style
- One `{ ... }` block per case with a fresh floor; no state shared between cases.
- Test names say the rule in plain words: `'brute host, parry in time: no damage taken'`. Indent follow-up
  checks of the same case with two spaces.
- Check the boundaries of a rule (just inside and just outside a window), not only the happy path.
- Run the file with `node test/<topic>.js` and make sure every case passes before finishing.
