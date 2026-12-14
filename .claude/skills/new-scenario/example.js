// Scripted scenarios for <what>. Usage: node test/<topic>.js
// (Template for the new-scenario skill: copy into test/ and replace the cases.)
const { PZ, G, setup, enemy, run, remaining, has, check, grant, summary } = require('./harness');

// an enemy starts its attack; we press parry when `at` world-seconds remain (null = never)
function attackAndParry(playerBody, enemyBody, at) {
  const s = setup(playerBody);
  const e = enemy(s, enemyBody, 55, 0);
  G.beginAttack(s, e, Math.PI); // aimed back at the player
  let pressed = false;
  const evs = run(s, () => {
    if (at !== null && !pressed && e.state === 'windup' && remaining(e) <= at) { pressed = true; return { parry: true }; }
  }, () => s.t > 1.5, 900);
  return { s, e, evs, p: s.player };
}

{
  const r = attackAndParry('brute', 'bomber', null);
  check('brute host, no parry: takes damage', r.p.hp < r.p.maxHp, 'hp=' + r.p.hp + '/' + r.p.maxHp);
}
{
  const r = attackAndParry('brute', 'bomber', 0.05);
  check('brute host, parry in time: no damage taken', r.p.hp === r.p.maxHp && has(r.evs, 'deflect'), 'hp=' + r.p.hp + '/' + r.p.maxHp);
}
{
  // a perk granted mid-floor
  const s = setup('brute');
  grant(s, 'swift');
  check('Swift is in the run', s.run.perks.includes('swift'), 'perks=' + s.run.perks.join(','));
}

summary('<topic> scenarios');
