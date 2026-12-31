import test from 'node:test';
import assert from 'node:assert/strict';
import { ago, driveStep, eventText, meetPoint, metres, noDrive, phoneOf, showPhone, stops, worthKeeping, type FoundDrive, type Pt, type TrailPt } from '../src/logic.ts';

/** Feed speeds (m/s), one every `gap` seconds, heading north. */
function run(speeds: number[], gap = 10, withSpeed = true) {
  let state = noDrive, lat = -37.9, t = 1e12; const found: FoundDrive[] = [];
  for (const v of speeds) {
    t += gap * 1000; lat += (v * gap) / 111195;
    const r = driveStep(state, { t, lat, lng: 145, acc: 8, speed: withSpeed ? v : null } as Pt);
    state = r.state; if (r.drive) found.push(r.drive);
  }
  return { state, found };
}
const n = (v: number, k: number) => Array(k).fill(v);

test('distance is right to within 1%', () => {
  const d = metres({ lat: -37.8183, lng: 144.9671 }, { lat: -37.8770, lng: 145.0420 }); // Flinders St to Caulfield
  assert.ok(Math.abs(d - 9260) < 95, `${d}`);
});
test('a drive is found with the right length and top speed', () => {
  const { found } = run([...n(0, 5), ...n(15, 60), 20, ...n(0, 40)]);
  assert.equal(found.length, 1);
  assert.ok(Math.abs(found[0].metres - 9100) < 200, `${found[0].metres}`);
  assert.equal(found[0].top, 72); assert.equal(found[0].brakes, 0);
});
test('works out speed when the phone does not give one', () => assert.equal(run([...n(15, 60), ...n(0, 40)], 10, false).found.length, 1));
test('traffic lights do not split a drive, a long stop does', () => {
  assert.equal(run([...n(14, 30), ...n(0, 12), ...n(14, 30), ...n(0, 40)]).found.length, 1);
  assert.equal(run([...n(14, 30), ...n(0, 40), ...n(14, 30), ...n(0, 40)]).found.length, 2);
});
test('walking, short hops and one bad reading are not drives', () => {
  assert.equal(run([...n(1.5, 300), ...n(0, 40)]).found.length, 0);
  assert.equal(run([...n(0, 20), 30, ...n(0, 60)]).found.length, 0);
  assert.equal(run([...n(8, 6), ...n(0, 60)]).found.length, 0);
});
test('hard braking is counted, gentle braking is not', () => {
  const brake = (steps: number[]) => run([...n(20, 80), ...steps, ...n(20, 40), ...n(20, 10)], 2).state.brakes;
  assert.equal(brake([12, 12, 12]), 1);
  assert.equal(brake([17, 14, 11]), 0);
});
test('points are kept only when they say something', () => {
  const a: Pt = { t: 0, lat: -37.9, lng: 145, acc: 10 };
  assert.equal(worthKeeping(null, a), true);
  assert.equal(worthKeeping(a, { ...a, t: 60_000 }), false);
  assert.equal(worthKeeping(a, { ...a, t: 300_000 }), true);
  assert.equal(worthKeeping(a, { ...a, t: 60_000, lat: -37.901 }), true);
  assert.equal(worthKeeping(a, { ...a, t: 60_000, lat: -37.95, acc: 900 }), false);
});
test('stops are found between trips', () => {
  const p: TrailPt[] = [];
  for (let i = 0; i < 4; i++) p.push([-37.9, 145, i * 300, 0]);
  for (let i = 0; i < 5; i++) p.push([-37.91 - i * 0.01, 145, 1000 + i * 60, 60]);
  for (let i = 0; i < 4; i++) p.push([-37.99, 145, 1400 + i * 300, 0]);
  assert.deepEqual(stops(p).map(s => [s.lat, s.from]), [[-37.9, 0], [-37.99, 1400]]);
});
test('meeting point is fair to the person furthest away', () => {
  const far = { lat: -37.7, lng: 145 }, ps = [far, { lat: -38, lng: 145 }, { lat: -38, lng: 145.01 }, { lat: -38, lng: 145.02 }];
  const c = meetPoint(ps); assert.ok(Math.abs(metres(c, far) - metres(c, ps[3])) < 200);
});
test('mobile numbers are understood however they are typed', () => {
  for (const x of ['0412 345 678', '412345678', '+61 412 345 678', '61412345678', '+61 (0)412-345-678', '0011 61 412 345 678']) assert.equal(phoneOf(x), '+61412345678', x);
  assert.equal(phoneOf('+44 7911 123456'), '+447911123456');
  for (const x of ['', '0412 345 67', '03 9555 1234', '+61 3 9555 1234', 'me@example.com', '12345', '+']) assert.equal(phoneOf(x), null, x);
  assert.equal(showPhone('61412345678'), '0412 345 678');
});
test('wording', () => {
  assert.equal(ago(0, 10 * 60_000), '10 min ago');
  const e = { id: 1, circle_id: '', circle: 'Family', user_id: 'b', who: 'Ben', to_user: null, kind: 'arrive', body: 'Home', lat: null, lng: null, at: '' };
  assert.equal(eventText(e, 'a'), 'Ben arrived at Home'); assert.equal(eventText(e, 'b'), 'You arrived at Home');
});
