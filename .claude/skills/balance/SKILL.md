---
name: balance
description: Run POSSESSION's standard balance pass with the sim bot (4x200 seeded runs, with and without BOTSTILL), optionally with balance overrides, and report win rate and boss death rates against the targets.
disable-model-invocation: true
context: fork
argument-hint: "[ENV=val ...]  e.g. BAL_windupMulByAct=[0,1,0.75,0.5] KING_crawl='{\"speed\":140}'"
---

# Balance pass

Overrides for this pass: `$ARGUMENTS` (empty means a plain baseline pass). Each one is an environment variable
that `test/sim.js` reads: `BAL_<key>`, `KING_<key>`, `WATCH_<key>`, `parry<Name>`, `PERKS`, `BUILD`, `NATURE`, ...

## Method
The realistic reference is the smart between-floor policy (the default; never `BOTPICK=random` except for a
legacy comparison) with `BOTSTILL=1`. Measure the plain bot as well: the gap shows how much thinking pauses matter.

1. Run these in parallel, each in the background from the repo root, saving the output to the scratchpad
   (`NODETERM=1` skips the repeated determinism check):
   - `BOTSTILL=1 SEEDBASE=a NODETERM=1 <overrides> node test/sim.js 200`, and the same for `SEEDBASE=b`, `c`, `d`
   - the same four without `BOTSTILL`
2. If there are overrides, run the same 8 jobs without them as the baseline, unless a baseline from this
   working tree is already in the conversation.
3. From each output take: `wins:`, `per act (cleared / entered)`, the `death floor histogram`, the
   `per floor:` table, `causes:`, `invariant errors:` and any `TIMEOUT` or `CRASH` lines. Sum the four seed sets.

## Report
- **G0 win %** for BOTSTILL and plain, against the target of about **20–25%** (BOTSTILL).
- **Act clears** (cleared / entered) for each act.
- **Boss death rates**: the bosses are on floors 4, 8 and 12. The rate is the deaths on that floor (histogram)
  divided by the runs that reached it (`n` on that floor's line in the `per floor:` table). Target **15–35%** each.
- The top 5 **causes of death**.
- With overrides: each number beside the baseline, with the change.
- Any timeouts, crashes or invariant errors, quoted.

End with one line of interpretation (e.g. "boss 2 is now inside the target; wins moved +3 points"). Add the
caveat when relevant: the bot dodges almost perfectly, so regular-floor difficulty can't be judged from it.
Tune bosses with the bot and regular floors from the user's own play.
