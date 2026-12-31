// A made-up family around Melbourne, so the app can be tried without an account. Nothing here leaves the phone.
import type { Home, Member, Place, State, Timer } from './api';
import type { Drive, Ev, TrailPt } from './logic';
import { metres } from './logic';

const now = Date.now(), iso = (ms: number) => new Date(ms).toISOString(), C = 'demo';
const home = { lat: -37.8896, lng: 145.0574 }, uni = { lat: -37.8478, lng: 145.1147 }, work = { lat: -37.8142, lng: 144.9632 };
const road: [number, number][] = [[-37.8896, 145.0574], [-37.8876, 145.0579], [-37.8851, 145.0833], [-37.8800, 145.0845], [-37.8745, 145.0906], [-37.8672, 145.0921], [-37.8631, 145.1129], [-37.8560, 145.1142], [-37.8478, 145.1147]];
function along(f: number) { // f from 0 to 1 along the road
  const d = road.slice(1).map((p, i) => metres({ lat: road[i][0], lng: road[i][1] }, { lat: p[0], lng: p[1] }));
  let left = f * d.reduce((a, b) => a + b, 0);
  for (let i = 0; i < d.length; i++) { if (left <= d[i]) { const k = left / d[i]; return { lat: road[i][0] + (road[i + 1][0] - road[i][0]) * k, lng: road[i][1] + (road[i + 1][1] - road[i][1]) * k }; } left -= d[i]; }
  return uni;
}
const m = (id: string, name: string, color: string, x: Partial<Member>): Member => ({ id, name, color, admin: id === 'me', mode: 'exact', until: null, sos: false, at: iso(now), lat: null, lng: null, acc: 12, speed: 0, battery: 80, charging: false, place: null, ...x });
const members: Member[] = [
  m('me', 'Alex', '#0B7A75', { ...home, battery: 76, place: 'Home' }),
  m('noor', 'Noor', '#B4552D', { battery: 58 }),
  m('sam', 'Sam', '#4059AD', { ...work, battery: 14, place: 'Work', at: iso(now - 4 * 60000) }),
  m('tess', 'Tess', '#8A4F7D', { lat: -37.92, lng: 145.02, acc: 1500, mode: 'area', speed: null, battery: null, charging: null }),
];
const places: Place[] = [{ id: 'p1', name: 'Home', ...home, radius: 150 }, { id: 'p2', name: 'Uni', ...uni, radius: 300 }, { id: 'p3', name: 'Work', ...work, radius: 150 }];
const timers: Timer[] = [{ id: 't1', user_id: 'sam', label: 'Home from work', due: iso(now + 95 * 60000), late: false }];
let circle = { id: C, name: 'Demo family', speed_limit: 110 as number | null, admin: true }, id = 100, sos = false;
const events: Ev[] = [];
const add = (user_id: string, kind: string, body: string | null = null, at = Date.now(), to_user: string | null = null) =>
  events.push({ id: ++id, circle_id: C, circle: circle.name, user_id, who: members.find(x => x.id === user_id)!.name, to_user, kind, body, lat: null, lng: null, at: iso(at) });
add('sam', 'arrive', 'Work', now - 200 * 60000); add('noor', 'msg', 'Leaving soon, need anything from the shops?', now - 40 * 60000);
add('sam', 'msg', 'Milk please', now - 38 * 60000); add('tess', 'view', null, now - 30 * 60000, 'me'); add('noor', 'leave', 'Home', now - 6 * 60000); add('sam', 'battery', '14', now - 4 * 60000);

function trail(from: number, to: number) {
  const points: TrailPt[] = [], drives: Drive[] = [], day = new Date(from); day.setHours(0, 0, 0, 0);
  const at = (h: number) => day.getTime() / 1000 + h * 3600;
  const stay = (p: { lat: number; lng: number }, a: number, b: number) => { for (let t = a; t < b; t += 300) points.push([p.lat, p.lng, t, 0]); };
  const go = (a: number, back: boolean, top: number, brakes: number) => {
    const path: [number, number][] = [];
    for (let i = 0; i <= 40; i++) { const p = along(back ? 1 - i / 40 : i / 40); points.push([p.lat, p.lng, a + i * 27, 42]); path.push([p.lat, p.lng]); }
    drives.unshift({ id: `${a}`, started: iso(a * 1000), ended: iso((a + 1080) * 1000), metres: 9200, top_kmh: top, brakes, starts: 0, kind: 'drive', path });
  };
  stay(home, at(0), at(8.4)); go(at(8.4), false, 71, 1); stay(uni, at(8.75), at(15.5)); go(at(15.5), true, 64, 0); stay(home, at(15.85), at(24));
  const end = Math.min(to, Date.now());
  return { points: points.filter(p => p[2] * 1000 <= end), drives: drives.filter(d => +new Date(d.ended) <= end) };
}

export function demo(name: string, a: Record<string, any>): unknown {
  const me = members[0], noor = members[1], f = ((Date.now() - now) / 1000 / 600 + 0.35) % 1;
  Object.assign(noor, along(f), { speed: 14.5, at: iso(Date.now()) }); me.at = iso(Date.now());
  switch (name) {
    case 'hm_home': return { me: { id: 'me', name: me.name, color: me.color, sos }, circles: [{ id: C, name: circle.name }], last_event: id } as Home;
    case 'hm_state': return JSON.parse(JSON.stringify({ circle, members, places, timers, events })) as State;
    case 'hm_profile': me.name = a.p_name; me.color = a.p_color; return;
    case 'hm_say': add('me', a.p_kind, a.p_body ?? null, Date.now(), a.p_to ?? null); if (a.p_kind === 'ask') add(a.p_to, 'checkin', null, Date.now() + 1); return;
    case 'hm_share': me.mode = a.p_mode; me.until = a.p_minutes ? iso(Date.now() + a.p_minutes * 60000) : null; return;
    case 'hm_place': places.push({ id: `p${++id}`, name: a.p_name, lat: a.p_lat, lng: a.p_lng, radius: a.p_radius }); return;
    case 'hm_place_delete': places.splice(places.findIndex(p => p.id === a.p_place), 1); return;
    case 'hm_sos': sos = me.sos = a.p_on; add('me', a.p_on ? 'sos' : 'safe'); return;
    case 'hm_timer': timers.push({ id: `t${++id}`, user_id: 'me', label: a.p_label, due: a.p_due, late: false }); return;
    case 'hm_timer_done': timers.splice(timers.findIndex(t => t.id === a.p_timer), 1); return;
    case 'hm_history': return trail(+new Date(a.p_from), +new Date(a.p_to));
    case 'hm_speed_limit': circle = { ...circle, speed_limit: a.p_kmh }; return;
    case 'hm_invite': return { code: 'DEMOCODE', until: iso(Date.now() + 3 * 86400000) };
    case 'hm_drive_kind': case 'hm_drive': case 'hm_erase_trail': return;
    case 'hm_post': return [];
    default: throw new Error("That isn't part of the demo");
  }
}
