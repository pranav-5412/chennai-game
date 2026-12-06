// Self-check for the pure logic modules. Run: npm run check (Node 22.18+ runs .ts directly).
import { sunDirection, istClock, istDayNumber, migrateDay } from '../src/world/solar.ts';
import { PRESETS, stepDown, stepUp, textureSizeFor, type QualitySettings } from '../src/core/quality.ts';
import { STOPS, fare, payment, stopPoint } from '../src/missions/data.ts';
import { DAILY_DUE, Economy, LOAN_TOTAL, SEIZE_PENALTY } from '../src/missions/economy.ts';
import { nextTurn, route, routeLength } from '../src/missions/route.ts';
import { SEARCH_RADIUS, SIGHT_DIST, Wanted } from '../src/combat/wanted.ts';
import { DRAIN, ENERGY_MAX, ENERGY_START, Energy } from '../src/player/energy.ts';
import { BASKET_MAX, MENUS, SHELVES } from '../src/world/food.ts';
import { SHOP_SIGNS } from '../src/world/textures.ts';
import { SignalCycle } from '../src/world/signalCycle.ts';
import { bearingU, pickSkies, skyTurn } from '../src/world/skyPick.ts';
import { BOUNDS, inWater } from '../src/world/layout.ts';
import { CRASH_DV, PETROL_PRICE, REPAIR_PRICE, TANK, Upkeep } from '../src/vehicles/upkeep.ts';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
const ist = (iso: string) => Date.parse(`${iso}+05:30`);
const elevDeg = (iso: string) => (Math.asin(sunDirection(ist(iso)).y) * 180) / Math.PI;

// --- Sun ---
assert(istClock(ist('2026-06-21T14:05:00')) === '14:05', 'istClock formats IST');
// Day numbers keep counting across New Year (day-of-year used to wrap 365 -> 1).
assert(istDayNumber(ist('2027-01-01T00:30:00')) === istDayNumber(ist('2026-12-31T23:30:00')) + 1, 'day number crosses New Year');
assert(istDayNumber(ist('2026-12-01T23:59:00')) === istDayNumber(ist('2026-12-01T00:00:00')), 'day number changes at IST midnight');
// Old saves: a day-of-year converts to the same day; last year's 365 seen in January is yesterday-ish.
assert(migrateDay(335, ist('2026-12-01T10:00:00')) === istDayNumber(ist('2026-12-01T10:00:00')), 'migrate today');
assert(migrateDay(365, ist('2027-01-02T10:00:00')) === istDayNumber(ist('2026-12-31T10:00:00')), 'migrate last year');
assert(migrateDay(20_000, 0) === 20_000, 'new day numbers pass through');
assert(Math.abs(elevDeg('2026-06-21T12:09:00') - 79.6) < 2, 'June noon: sun ~80° high');
assert(sunDirection(ist('2026-06-21T12:09:00')).z < 0, 'June noon: sun to the north (Chennai is south of the tropic)');
assert(Math.abs(elevDeg('2026-12-21T12:09:00') - 53.5) < 2, 'December noon: sun ~53° high');
assert(sunDirection(ist('2026-12-21T12:09:00')).z > 0, 'December noon: sun to the south');
assert(elevDeg('2026-03-20T00:00:00') < -60, 'midnight: sun well below horizon');
assert(sunDirection(ist('2026-03-20T08:00:00')).x > 0.5, 'morning: sun in the east');
assert(sunDirection(ist('2026-03-20T17:00:00')).x < -0.5, 'evening: sun in the west');
assert(elevDeg('2026-03-20T05:50:00') < 0 && elevDeg('2026-03-20T06:40:00') > 0, 'sunrise ~6:15 IST');

// --- Quality ladder: AO first, then resolution, shadows, post-processing, effects ---
const order: string[] = [];
let s: QualitySettings | null = { ...PRESETS.high };
let prev = s;
while ((s = stepDown(prev))) {
  order.push(s.post !== prev.post ? 'post' : s.resScale !== prev.resScale ? 'res' : s.shadows !== prev.shadows ? 'shadows' : 'effects');
  prev = s;
}
assert(order.join(',') === 'post,res,res,res,res,res,shadows,shadows,post,effects', `step-down order: ${order}`);
assert(prev.resScale === 0.5 && prev.shadows === 0 && !prev.effects && prev.post === 0, 'bottom of ladder');
let up: QualitySettings = prev;
for (let i = 0; i < 10; i++) up = stepUp(up) ?? up;
assert(JSON.stringify(up) === JSON.stringify(PRESETS.high), 'step-up climbs back to high');
assert(stepUp(PRESETS.high) === null, 'high is the ceiling');
// Ultra (manual only): stepping down sheds full-res AO, the far view, supersampling and 4096 shadows,
// in that order, and lands exactly on high; auto mode never climbs back above high.
{
  const steps: string[] = [];
  let u: QualitySettings | null = { ...PRESETS.ultra };
  while (u && JSON.stringify(u) !== JSON.stringify(PRESETS.high)) {
    const next: QualitySettings | null = stepDown(u);
    if (!next) break;
    steps.push(next.post !== u.post ? 'post' : next.far !== u.far ? 'far' : next.resScale !== u.resScale ? 'res' : 'shadows');
    u = next;
  }
  assert(steps.join(',') === 'post,far,res,shadows', `ultra step-down order: ${steps}`);
  assert(JSON.stringify(u) === JSON.stringify(PRESETS.high), 'ultra steps down to exactly high');
}
// Scanned textures: low keeps the drawn ones, sizes grow with the mode, auto matches high.
assert(textureSizeFor('low') === 0 && textureSizeFor('medium') === 512, 'low = drawn, medium = 512 px');
assert(textureSizeFor('auto') === textureSizeFor('high') && textureSizeFor('ultra') === 2048, 'auto = high, ultra = 2048 px');

// --- Fares ---
assert(fare(0) === 40, 'minimum fare is the base fare');
assert(fare(100) === 160 && fare(100) % 5 === 0, 'fare grows with distance, rounded to ₹5');
assert(payment(100, 10).tip === 32 && payment(100, 120).tip === 0, 'quick rides tip 20%, slow ones none');
for (const s of STOPS) {
  const k = stopPoint(s, 'kerb');
  const w = stopPoint(s, 'sidewalk');
  assert(Math.hypot(k.x - w.x, k.z - w.z) > 2 && k.x > BOUNDS.x0 && k.x < 205 && k.z > BOUNDS.z0 && k.z < BOUNDS.z1 && !inWater(k.x, k.z, 1) && !inWater(w.x, w.z, 1), `stop ${s.name} inside the town (not in the sea)`);
}

// --- Economy ---
const eco = new Economy();
assert(eco.tickDay(100) === null, 'first day just starts');
eco.earn(300);
assert(eco.pay(1000) === 300 && eco.cash === 0 && eco.loan === LOAN_TOTAL - 300, 'pay limited by cash');
assert(eco.dueToday === DAILY_DUE - 300, 'part of today paid');
assert(eco.tickDay(101) === 'missed' && eco.missedDays === 1, 'short payment = missed day');
eco.earn(600);
eco.pay(DAILY_DUE);
assert(eco.tickDay(102) === 'ok' && eco.missedDays === 0, 'full payment resets the count');
eco.earn(LOAN_TOTAL * 2);
eco.pay(Infinity);
assert(eco.paidOff && eco.loan === 0 && eco.dueToday === 0, 'loan can be paid off, never below zero');

// --- Route guidance ---
const LINES = [-70, -25, 25, 70];
const r1 = route({ x: 21.6, z: -4 }, { x: -64, z: 0 }, LINES, LINES); // East Mada St -> tank bus stop
for (let i = 1; i < r1.length - 2; i++) {
  const a = r1[i], b = r1[i + 1];
  assert(a.x === b.x || a.z === b.z, `route leg ${i} follows a road`);
}
assert(Math.abs(routeLength(r1) - (3.4 + 21 + 50 + 45 + 25 + 6)) < 1, `shortest route via a Mada St junction: ${routeLength(r1).toFixed(1)}`);
const r2 = route({ x: 23, z: -10 }, { x: 23, z: 10 }, LINES, LINES);
const r3 = route({ x: 20, z: 0 }, { x: 128, z: -60 }, [-70, -25, 25, 70, 125], LINES); // temple -> Beach Road
assert(r3[r3.length - 2].x === 125 && r3.every((p, i) => i === 0 || i === r3.length - 1 || p.x <= 125), 'beach route ends on the Beach Road, never past it'); // same street
assert(r2.length === 4 && routeLength(r2) < 25, 'same street: straight along it');
// Turn-by-turn: north up a road, then east = right turn; the door hop at the end = arrive.
const t1 = nextTurn([{ x: 2, z: 100 }, { x: 0, z: 100 }, { x: 0, z: 0 }, { x: 50, z: 0 }, { x: 50, z: -6 }]);
assert(t1?.kind === 'right' && Math.abs(t1.dist - 100) < 0.01 && t1.next?.x === 50, `north then east is a right turn in 100 m: ${JSON.stringify(t1)}`);
const t2 = nextTurn([{ x: 0, z: 0 }, { x: 50, z: 0 }, { x: 50, z: -6 }]);
assert(t2?.kind === 'arrive' && t2.side === 'left' && Math.abs(t2.dist - 50) < 0.01, `east then a hop north = arrive on the left: ${JSON.stringify(t2)}`);

// --- Wanted level ---
const w = new Wanted();
assert(w.report('theft') === 1 && !w.shootOnSight, 'theft = warning star, no shooting');
assert(w.report('keepStolen') === 2 && w.shootOnSight, 'keeping the stolen ride = shoot on sight');
assert(w.report('assaultPolice') === 3 && w.report('assault') === 3, 'capped at 3 stars');
w.seenAt(0, 0);
assert(!w.update(0.1, 100, 0, SIGHT_DIST + 50) && w.level === 3, 'inside the search circle: still wanted');
assert(!w.update(0.1, 140, 0, 10) && w.cx === 140, 'police close by: the circle moves with you');
assert(w.update(0.1, 140 + SEARCH_RADIUS[3] + 1, 0, SIGHT_DIST + 50) && w.level === 0, 'out of the circle: they give up');
w.report('theft');
w.seenAt(0, 0);
assert(w.update(0.1, SEARCH_RADIUS[1] + 1, 0, Infinity) && w.level === 0, 'one star: a smaller circle');
assert(w.report('assault') === 1, 'first assault = 1 star');

// --- Energy + food ---
const en = new Energy();
assert(en.update(10, 'run') === 0 && en.value < ENERGY_START, 'running drains energy, no damage while not empty');
en.value = 0.01;
assert(en.update(1, 'idle') > 0 && en.value === 0, 'empty: health starts to go');
en.eat(500);
assert(en.value === ENERGY_MAX && !en.low, 'eating caps at max');
assert(ENERGY_MAX / DRAIN.walk > 10 * 60, 'walking from full lasts over 10 minutes');
for (const [shop, menu] of Object.entries(MENUS)) {
  assert(menu.items.length >= 1 && menu.items.length <= 4, `${shop}: 1-4 items (keys 1-4)`);
  for (const it of menu.items) assert(it.price > 0 && it.energy > 0 && it.seconds >= 3, `${shop} / ${it.name}: sane numbers`);
  assert(SHOP_SIGNS.some((s) => s.en === shop), `${shop}: has a signboard`);
}
for (const shelf of SHELVES) {
  assert(shelf.items.length >= 1 && shelf.items.length <= 4, `${shelf.name}: 1-4 items (keys 1-4)`);
  for (const it of shelf.items) assert(it.price > 0 && it.energy > 0, `${shelf.name} / ${it.name}: sane numbers`);
}
assert(BASKET_MAX >= 1, 'basket holds something');
const wp = new Wanted();
assert(wp.report('assaultPolice') === 2 && wp.report('assaultPolice') === 3, 'hitting police: 2 stars, then 3');

// --- Fines on the loan + save snapshot ---
const ec = new Economy();
ec.cash = 200;
const fine = ec.charge(500);
assert(fine.paid === 200 && fine.owed === 300 && ec.cash === 0 && ec.loan === LOAN_TOTAL + 300, 'fine short of cash: the rest goes on the kadan');
const ec2 = new Economy();
ec2.restore(ec.snapshot());
assert(ec2.loan === ec.loan && ec2.cash === ec.cash, 'economy survives a save / load');

// --- Kadan: three missed days and the auto is taken; pay the overdue + penalty to get it back ---
const ks = new Economy();
ks.tickDay(1);
for (let d = 2; d <= 4; d++) ks.tickDay(d);
assert(ks.seized && ks.missedDays === 3, 'three missed days: auto seized');
for (let d = 5; d <= 9; d++) ks.tickDay(d);
assert(ks.missedDays === 3, 'seized: the overdue stops growing (nothing to earn with)');
ks.cash = ks.redeemCost;
const loanBefore = ks.loan;
assert(ks.redeem() && !ks.seized && ks.cash === 0 && ks.loan === loanBefore - 3 * DAILY_DUE, 'redeem: overdue off the loan, penalty kept');
// Broke: he still hands it back and the whole cost goes on the kadan (else you could never earn again).
const kb = new Economy();
kb.tickDay(1);
for (let d = 2; d <= 4; d++) kb.tickDay(d);
const kbLoan = kb.loan;
assert(kb.redeem() && !kb.seized && kb.loan === kbLoan + SEIZE_PENALTY, 'broke redeem: only the penalty is added');
// Nearly paid off: the overdue can't be more than what's owed (no money vanishing).
const kn = new Economy();
kn.tickDay(1);
for (let d = 2; d <= 4; d++) kn.tickDay(d);
kn.loan = 1000;
assert(kn.redeemCost === 1000 + SEIZE_PENALTY, 'redeem cost capped at what is owed + penalty');
// After Chapter 1 (RC book handed over): a fine on the kadan has no daily due, no seizure.
const k2 = new Economy();
k2.loan = 0;
k2.tickDay(1, false);
k2.charge(300);
for (let d = 2; d <= 6; d++) k2.tickDay(d, false);
assert(!k2.seized && k2.missedDays === 0 && k2.loan === 300, 'chapter 2: no daily due, no seizure');

// --- Traffic signals ---
const sc = new SignalCycle();
assert(sc.length === 37, 'signal cycle is 37 s');
const at = (t: number) => { sc.t = t; return `${sc.state('ns')}/${sc.state('ew')}`; };
assert(at(1) === 'green/red' && at(15) === 'amber/red' && at(18) === 'red/red' && at(20) === 'red/green' && at(33) === 'red/amber' && at(36) === 'red/red', 'signal phases: ns green, amber, all red, ew green, amber, all red');

// --- Auto upkeep: petrol, crashes, repair ---
const upk = new Upkeep();
upk.drive(1000);
assert(upk.fuel < TANK && upk.fuel > 0, 'driving burns petrol');
upk.drive(100_000);
assert(upk.fuel === 0 && upk.speedFactor === 0, 'an empty tank stops the engine');
assert(Math.abs(upk.litresFor(PETROL_PRICE * 2) - 2) < 1e-9 && upk.litresFor(1e6) === TANK, 'petrol money buys litres up to a full tank');
upk.fill(TANK);
assert(upk.crash(CRASH_DV - 0.5) === 0, 'braking is not a crash');
const dmg = upk.crash(CRASH_DV + 4);
assert(dmg > 0 && upk.condition === 100 - dmg && upk.repairCost === dmg * REPAIR_PRICE, 'a crash dents the auto; repair costs per point');
upk.repair();
assert(upk.condition === 100 && upk.speedFactor === 1, 'repaired and fuelled = full speed');
{
  const { FUEL_SPEC } = await import('../src/vehicles/upkeep.ts');
  const car = new Upkeep(FUEL_SPEC.hatch.tank, FUEL_SPEC.hatch.perKm);
  assert(car.fuel === FUEL_SPEC.hatch.tank && car.litresFor(1e6) === 0, 'an owned car starts with its own full tank');
  car.drive(10_000);
  assert(Math.abs(car.fuel - (FUEL_SPEC.hatch.tank - 10 * FUEL_SPEC.hatch.perKm)) < 1e-9, 'each vehicle burns at its own rate');
  assert(TANK / new Upkeep().perKm >= 15, 'the auto goes at least 15 km on a tank');
}

// --- Bank: savings cover fines before the kadan grows; pickpockets only get the cash ---
const bk = new Economy();
bk.cash = 1000;
assert(bk.deposit(600) === 600 && bk.cash === 400 && bk.savings === 600, 'deposit');
const fineRes = bk.charge(700);
assert(fineRes.owed === 0 && bk.cash === 0 && bk.savings === 300, 'fine paid from cash, then the bank');
assert(bk.withdraw(1000) === 300 && bk.cash === 300 && bk.savings === 0, 'withdraw is capped by savings');
assert(bk.pickpocket(0.25) === 75 && bk.cash === 225, 'pickpocket takes a share of the cash');

// --- Canal and river: water between the bridges, dry on every road crossing ---
assert(inWater(-115, 0) && inWater(-115, 100) && inWater(0, 330) && inWater(-175, 330), 'canal and river are water');
assert(!inWater(-115, -25) && !inWater(-115, 70) && !inWater(-25, 330) && !inWater(125, 330), 'roads cross the water on bridges');

console.log('check: all passed');

// --- Story: chapters advance when their needed goals are done ---
{
  const { Story } = await import('../src/missions/story.ts');
  const st = new Story();
  const base = { loan: 5000, rides: 0, cash: 0, savings: 0, homesBought: 0, storyRides: 0, seshadri: false, fleet: 0, fleetEarned: 0, ganesh: 0, warehouse: false, cabs: 0, vans: 0, logistics: 0 };
  assert(st.update(base) === null && st.chapter === 1, 'chapter 1 while the kadan is unpaid');
  assert(st.update({ ...base, loan: 0 })?.n === 2 && st.chapter === 2, 'paying the kadan opens chapter 2');
  assert(st.update({ ...base, loan: 0, savings: 60000 }) === null, 'chapter 2 needs a home too');
  assert(st.update({ ...base, loan: 0, savings: 60000, homesBought: 1 }) === null && st.chapter === 2, 'chapter 2 needs Seshadri sir met too');
  assert(st.update({ ...base, loan: 0, savings: 60000, homesBought: 1, seshadri: true })?.n === 3, 'home + savings + the bag open chapter 3');
  assert(!st.current.goals[3].done({ ...base, ganesh: 2 }) && st.current.goals[3].done({ ...base, ganesh: 3 }), 'chapter 3 needs all three Ganesh missions');
  const ch3 = { ...base, loan: 0, savings: 60000, fleet: 5, fleetEarned: 20000 };
  assert(st.update({ ...ch3, ganesh: 2 }) === null && st.chapter === 3, 'chapter 3 waits for the Ganesh missions');
  assert(st.update({ ...ch3, ganesh: 3 })?.n === 4 && st.chapter === 4, 'fleet + savings + Ganesh open chapter 4');
  const ch4 = { ...ch3, ganesh: 3, warehouse: true, cabs: 2, vans: 1, fleetEarned: 40000, logistics: 3 };
  assert(st.update({ ...ch4, warehouse: false }) === null && st.update({ ...ch4, vans: 0 }) === null, 'chapter 4 needs the warehouse and a van');
  assert(st.update(ch4) === null && st.chapter === 4, 'chapter 4 waits while chapter 5 is not built');
  assert(new Story({ chapter: 99 }).chapter === 4, 'a saved chapter is clamped to the last one that is built');
}
console.log('check: story passed');

// --- Rent (chapter 2) and story rides ---
{
  const { Rent, RENT, RENT_EVERY, EVICT_AFTER } = await import('../src/missions/rent.ts');
  const r = new Rent();
  assert(r.tick(10) === null, 'no rent before it starts');
  r.start(10);
  assert(r.tick(10 + RENT_EVERY - 1) === 'reminder', 'reminder the day before');
  assert(r.tick(10 + RENT_EVERY) === 'due' && r.owed === RENT, 'first week falls due');
  assert(r.pay(RENT * 5) === RENT && r.owed === 0, 'paying clears only what is owed');
  let ev = null;
  for (let d = 10 + RENT_EVERY + 1; d <= 10 + RENT_EVERY * (EVICT_AFTER + 1); d++) ev = r.tick(d) ?? ev;
  assert(r.evicted && ev === 'evicted' && r.unpaidWeeks === EVICT_AFTER, `evicted after ${EVICT_AFTER} unpaid weeks`);
  assert(r.pay(RENT) === RENT && r.evicted, 'part payment keeps you locked out');
  r.pay(r.owed);
  assert(!r.evicted && r.owed === 0, 'paying it all lets you back in');
  r.stop();
  assert(r.tick(999) === null && !r.active, 'no rent once you own a home');

  const { STORY_MISSIONS, judge, nextMission } = await import('../src/missions/storyMissions.ts');
  for (const m of STORY_MISSIONS) {
    for (const n of [m.from, m.to, m.via].filter(Boolean)) assert(STOPS.some((s) => s.name === n), `story ride ${m.id}: stop "${n}" exists`);
  }
  const labour = STORY_MISSIONS.find((m) => m.id === 'labour')!;
  assert(judge(labour, { onTime: true, bumps: 0, reds: 0 }) && !judge(labour, { onTime: true, bumps: 0, reds: 1 }) && !judge(labour, { onTime: true, bumps: 2, reds: 0 }), 'labour ride: no red lights, at most one bump');
  assert(nextMission([])?.id === STORY_MISSIONS[0].id && nextMission(STORY_MISSIONS.map((m) => m.id)) === null, 'story rides come in order, then stop');
}
console.log('check: rent + story rides passed');

// --- Every stop's passenger waits on a pavement: not in any road, not inside a block ---
{
  const { X_LINES, Z_LINES, roadHalf, BEACH_ROAD, blocks } = await import('../src/world/layout.ts');
  const bl = blocks();
  for (const s of STOPS) {
    const p = stopPoint(s, 'sidewalk');
    assert(!X_LINES.some((c) => Math.abs(p.x - c) < roadHalf('z', c)), `stop "${s.name}": waits in a north-south road`);
    assert(!(p.x < BEACH_ROAD + 5 && Z_LINES.some((c) => Math.abs(p.z - c) < roadHalf('x', c))), `stop "${s.name}": waits in an east-west road`);
    assert(!bl.some((b) => p.x > b.x0 + 0.3 && p.x < b.x1 - 0.3 && p.z > b.z0 + 0.3 && p.z < b.z1 - 0.3), `stop "${s.name}": waits inside a block`);
  }
}
console.log('check: stops on pavements passed');

// --- Story quests: ids resolve, steps name real people, nobody stands inside a block ---
{
  const { QUESTS } = await import('../src/missions/quests.ts');
  const { STORY_ORDER, GANESH_ORDER, LOGISTICS_ORDER, nextStory } = await import('../src/missions/storyMissions.ts');
  const { blocks } = await import('../src/world/layout.ts');
  const solid = blocks().filter((b) => b.kind !== 'beach');
  const inside = (p: { x: number; z: number }) => solid.some((b) => p.x > b.x0 + 0.3 && p.x < b.x1 - 0.3 && p.z > b.z0 + 0.3 && p.z < b.z1 - 0.3);
  for (let i = 0; i < STORY_ORDER.length; i++) assert(nextStory(STORY_ORDER.slice(0, i)) !== null, `story mission "${STORY_ORDER[i]}" exists`);
  assert(nextStory(STORY_ORDER) === null, 'no story missions after the last');
  const idOf = (n: ReturnType<typeof nextStory>) => n && ('ride' in n ? n.ride.id : n.quest.id);
  assert(idOf(nextStory([], 12, 3)) === 'tyres' && idOf(nextStory(GANESH_ORDER, 12, 3)) === STORY_ORDER[0] && nextStory([...GANESH_ORDER, ...STORY_ORDER], 12, 3) === null, 'chapter 3: Ganesh missions first, then chapter 2 leftovers');
  assert(idOf(nextStory([], 12, 2)) === STORY_ORDER[0], 'chapter 2 never offers Ganesh missions');
  // Timed rides wait for their hours: the nurse only at night (wrapping past midnight), others meanwhile.
  const beforeNurse = STORY_ORDER.slice(0, STORY_ORDER.indexOf('nurse'));
  const pick = (h: number) => {
    const n = nextStory(beforeNurse, h);
    return n && ('ride' in n ? n.ride.id : n.quest.id);
  };
  assert(pick(23) === 'nurse' && pick(2) === 'nurse' && pick(12) === null, 'night ride only at night');
  for (const q of QUESTS) {
    for (const st of q.steps) if (st.kind === 'tail' && st.rider) assert(st.rider in q.people, `quest ${q.id}: tail rider ${st.rider}`);
  }
  for (const q of QUESTS) {
    assert(STORY_ORDER.includes(q.id) || GANESH_ORDER.includes(q.id) || LOGISTICS_ORDER.includes(q.id), `quest ${q.id} is in a story order`);
    for (const st of q.steps) {
      if ('who' in st) assert(st.who in q.people, `quest ${q.id}: step names a real person (${st.who})`);
      if (st.kind === 'search') for (const c of st.clues) assert(c.who in q.people, `quest ${q.id}: clue person ${c.who}`);
    }
    for (const [id, p] of Object.entries(q.people)) if (!p.hidden) assert(!inside(p.at), `quest ${q.id}: ${id} stands inside a block`);
  }
}
console.log('check: quests passed');

// --- Garage: upgrade effects, dealer stock ---
{
  const { UPGRADES, DEALER_STOCK, fuelFactor, fareFactor, bumpDecel } = await import('../src/vehicles/garage.ts');
  assert(fuelFactor([]) === 1 && fuelFactor(['cng']) < 1, 'CNG makes fuel cheaper');
  assert(fareFactor([]) === 1 && Math.abs(fareFactor(['music', 'meter']) - 1.2) < 1e-9, 'music + meter = fares +20%');
  assert(bumpDecel(['seats']) > bumpDecel([]), 'seat covers soften bumps');
  assert(new Set(UPGRADES.map((u) => u.id)).size === UPGRADES.length && new Set(DEALER_STOCK.map((d) => d.id)).size === DEALER_STOCK.length, 'ids are unique');
}
console.log('check: garage passed');

// --- Sleep: drowsy after 18 h awake, collapse at 24, a bed resets it ---
{
  const { Sleep, TIRED_AFTER, COLLAPSE_AFTER } = await import('../src/player/sleep.ts');
  const sl = new Sleep();
  assert(sl.add(TIRED_AFTER - 0.1) === null && !sl.tired, 'fine before 18 h');
  assert(sl.add(0.2) === 'tired' && sl.tired, 'drowsy at 18 h (told once)');
  assert(sl.add(1) === null, 'only told once');
  assert(sl.add(COLLAPSE_AFTER) === 'collapse', 'collapse at 24 h');
  sl.rest();
  assert(sl.awake === 0 && !sl.tired && sl.add(TIRED_AFTER) === 'tired', 'a sleep resets it (and the warning)');
}
console.log('check: sleep passed');

// --- Shopping bag ---
{
  const { Bag, BAG_SLOTS } = await import('../src/player/bag.ts');
  const b = new Bag();
  const vada = { name: 'Vada', price: 15, energy: 10, seconds: 4, color: '#c68a3c' };
  assert(!b.add(vada), 'no bag, no parcels');
  b.owned = true;
  for (let i = 0; i < BAG_SLOTS; i++) assert(b.add(vada), 'room in the bag');
  assert(b.full && !b.add(vada), 'a full bag takes nothing more');
  assert(b.take(0)?.name === 'Vada' && b.items.length === BAG_SLOTS - 1 && b.take(99) === null, 'take an item out to eat it');
  const c = new Bag();
  c.restore(b.snapshot());
  assert(c.owned && c.items.length === BAG_SLOTS - 1, 'bag saves and loads');
}
console.log('check: bag passed');

// --- Anna Travels fleet (chapter 3) ---
{
  const { Fleet, DRIVERS, DRIVER_SHARE, TRAITS, RIVAL_COST } = await import('../src/missions/fleet.ts');
  const f = new Fleet();
  const always = (v: number) => () => v;
  assert(f.tick(5) === null, 'no takings before the business opens');
  f.open(5);
  f.buy();
  f.buy();
  assert(f.tick(6, always(0.99))?.income === 0, 'autos without drivers earn nothing');
  assert(f.hire(0, 'murugan') && !f.hire(1, 'murugan'), "a driver can't drive two autos");
  f.hire(1, 'babu');
  assert(f.candidates.length === DRIVERS.length - 2, 'hired drivers leave the candidate list');
  // rand 0.99: no trouble, takings x 1.196
  const r = f.tick(7, always(0.99))!;
  const want = Math.round((TRAITS.honest.takings + TRAITS.lazy.takings) * (0.8 + 0.99 * 0.4) * (1 - DRIVER_SHARE));
  assert(r.income === want && r.lines.length === 2, 'each driver pays their share');
  assert(f.tick(7) === null, 'a day is settled once');
  // rand 0: the rival strikes (2 autos) and everyone else has every kind of trouble
  const bad = f.tick(8, always(0))!;
  assert(bad.income === -RIVAL_COST && bad.lines.length === 2, "Ganesh slashes a tyre; the lazy driver doesn't turn up");
  assert(f.tick(10, always(0.99))!.lines.length === 4, 'missed days are all settled');
  const g = new Fleet();
  g.restore(f.snapshot());
  assert(g.hired.join() === 'murugan,babu' && g.earned === f.earned, 'fleet saves and loads');
  // Chapter 3 wins: the Tidel contract pays more, the police warning stops Ganesh.
  const plain = g.tick(11, always(0.5))!.income;
  g.contract = g.peace = true;
  assert(g.tick(12, always(0.5))!.income > plain, 'the Tidel contract lifts takings');
  assert(!g.tick(13, always(0.01))!.lines.some((l) => l.includes('Ganesh')), 'no slashed tyres once Ganesh is warned off');
  const h = new Fleet();
  h.restore(g.snapshot());
  assert(h.contract && h.peace, 'contract + peace are saved');
  // Chapter 4: cabs and vans earn more than autos; kinds and the warehouse are saved.
  const u = new Fleet();
  u.open(0);
  u.buy('auto');
  u.buy('van');
  u.hire(0, 'murugan');
  u.hire(1, 'jaya'); // both honest: same trait, different vehicle
  u.warehouse = true;
  const day = u.tick(1, always(0.5))!;
  const [autoLine, vanLine] = day.lines.map((l) => +l.replace(/[^0-9]/g, ''));
  assert(vanLine > autoLine * 2 && u.count('van') === 1 && u.count('cab') === 0, 'a van earns well over twice an auto');
  const w = new Fleet();
  w.restore(u.snapshot());
  assert(w.warehouse && w.count('van') === 1, 'unit kinds + the warehouse are saved');
  w.busContract = true;
  const withBus = w.tick(2, always(0.5))!;
  assert(withBus.lines.some((l) => l.includes('staff bus')) && new Fleet().snapshot().busContract === false, 'the staff bus contract pays daily');
}
console.log('check: fleet passed');

// --- Traffic by the clock: rush hours full, small hours nearly empty ---
{
  const { trafficDensity } = await import('../src/vehicles/rush.ts');
  assert(trafficDensity(9) === 1 && trafficDensity(18.5) === 1, 'morning and evening rush: all traffic out');
  assert(trafficDensity(3.5) <= 0.1 && trafficDensity(3.5) > 0, '3-4 am: nearly empty roads');
  assert(trafficDensity(13) > 0.5 && trafficDensity(13) < 1, 'daytime: busy, not rush');
  assert(Math.abs(trafficDensity(0) - trafficDensity(24)) < 1e-9 && trafficDensity(-1) === trafficDensity(23), 'wraps round midnight');
}
console.log('check: traffic density passed');

// --- Save parsing: current saves load, junk and unknown versions don't, nothing throws ---
{
  const { parseSave, VERSION } = await import('../src/core/save.ts');
  const ok = JSON.stringify({ v: VERSION, savedAt: 1, gameMs: 2, energy: 50 });
  assert(parseSave(ok)?.gameMs === 2, 'a current save loads');
  assert(parseSave(null) === null && parseSave('') === null, 'no save: null');
  assert(parseSave('{"v":1,"gameMs":') === null, 'a save cut off mid-write: null, no throw');
  assert(parseSave('"text"') === null && parseSave('{"gameMs":1}') === null, 'not a save object: null');
  assert(parseSave(JSON.stringify({ v: VERSION + 1 })) === null, 'a save from a newer build: null');
  assert(parseSave(JSON.stringify({ v: 0 })) === null, 'an old version with no migration step: null');
}
console.log('check: save passed');

// --- HDRI sky choice: blend by sun height, turn so the image's sun lands on the real sun's bearing ---
{
  const elevs = [4.6, 10, 47.9];
  const b = { a: -1, b: -1, t: -1 };
  assert(pickSkies(-5, elevs, b).a === 0 && b.b === 0 && b.t === 0, 'sun below the lowest sky: that sky alone');
  assert(pickSkies(80, elevs, b).a === 2 && b.b === 2 && b.t === 0, 'sun above the highest sky: that sky alone');
  pickSkies(28.95, elevs, b);
  assert(b.a === 1 && b.b === 2 && Math.abs(b.t - 0.5) < 1e-9, 'half way between two skies: even blend');
  assert(pickSkies(10, elevs, b).a === 0 && Math.abs(b.t - 1) < 1e-9, 'exactly on a sky: all of it');
  for (const [x, z] of [[1, 0], [0, -1], [-0.6, 0.8], [0.3, 0.2]]) {
    const turn = skyTurn(0.61, x, z);
    assert(turn >= 0 && turn < 1, 'turn is 0..1');
    const u = (bearingU(x, z) + turn) % 1; // what the shader samples for the sun's own direction
    assert(Math.abs(u - 0.61) < 1e-9, 'turned sky puts its sun on the real sun');
  }
}
console.log('check: sky pick passed');
