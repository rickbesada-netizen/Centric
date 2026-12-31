// Pure functions: no phone or network here, so all of it can be tested.
export type Pt = { t: number; lat: number; lng: number; acc?: number | null; speed?: number | null };
export type Ev = { id: number; circle_id: string; circle: string; user_id: string; who: string; to_user: string | null; kind: string; body: string | null; lat: number | null; lng: number | null; at: string };
export type Drive = { id: string; started: string; ended: string; metres: number; top_kmh: number; brakes: number; starts: number; kind: string; path: [number, number][] };

export function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180, s = Math.sin(((b.lat - a.lat) * r) / 2), o = Math.sin(((b.lng - a.lng) * r) / 2);
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, s * s + Math.cos(a.lat * r) * Math.cos(b.lat * r) * o * o)));
}

/** Keep a point if it says something new: moved, or five minutes passed. */
export const worthKeeping = (last: Pt | null, p: Pt) => (p.acc ?? 0) <= 200 && (!last || p.t - last.t >= 300_000 || (p.t > last.t && metres(last, p) > Math.max(25, p.acc ?? 0)));

/** Turns what someone types into +61412345678 form, or null if it can't be a mobile number. No leading + means Australia. */
export function phoneOf(typed: string): string | null {
  const raw = typed.trim(); let d = raw.replace(/\D/g, '');
  if (/[a-z]/i.test(raw)) return null;
  if (raw.startsWith('+')) { /* already has its country */ } else if (/^0011/.test(d)) d = d.slice(4); else if (/^00/.test(d)) d = d.slice(2);
  else if (/^04\d{8}$/.test(d)) d = '61' + d.slice(1); else if (/^4\d{8}$/.test(d)) d = '61' + d; else if (!/^614\d{8}$/.test(d)) return null;
  d = d.replace(/^610/, '61'); // +61 (0)4...
  if (d.startsWith('61')) return /^614\d{8}$/.test(d) ? '+' + d : null;
  return /^[1-9]\d{7,14}$/.test(d) ? '+' + d : null;
}
export const showPhone = (p: string) => { const d = p.replace(/\D/g, ''); return /^614\d{8}$/.test(d) ? `0${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}` : `+${d}`; };

// ---------- drives ----------
export type DriveState = { pts: Pt[]; lastMoving: number; top: number; brakes: number; starts: number; quick: number };
export const noDrive: DriveState = { pts: [], lastMoving: 0, top: 0, brakes: 0, starts: 0, quick: 0 };
export type FoundDrive = { started: number; ended: number; metres: number; top: number; brakes: number; starts: number; path: [number, number][] };
const START = 5.5, STOP_MS = 4 * 60_000, HARD = 3; // m/s, ms, m/s²

function finish(s: DriveState): FoundDrive | null {
  const pts = s.pts.filter(p => p.t <= s.lastMoving);
  let m = 0;
  for (let i = 1; i < pts.length; i++) m += metres(pts[i - 1], pts[i]);
  if (pts.length < 4 || m < 800) return null;
  const every = Math.ceil(pts.length / 300);
  const path = pts.filter((_, i) => i % every === 0 || i === pts.length - 1).map(p => [+p.lat.toFixed(5), +p.lng.toFixed(5)] as [number, number]);
  return { started: pts[0].t, ended: s.lastMoving, metres: Math.round(m), top: Math.round(s.top * 3.6), brakes: s.brakes, starts: s.starts, path };
}

export function driveStep(s: DriveState, p: Pt): { state: DriveState; drive: FoundDrive | null } {
  if ((p.acc ?? 0) > 60) return { state: s, drive: null };
  const last = s.pts[s.pts.length - 1];
  if (last && p.t <= last.t) return { state: s, drive: null };
  const dt = last ? (p.t - last.t) / 1000 : 0;
  const v = p.speed != null && p.speed >= 0 ? p.speed : last && dt > 0 ? metres(last, p) / dt : 0;
  const q = { ...p, speed: v };
  if (v > 90) return { state: s, drive: null }; // a GPS jump, or a plane
  // Too long since the last movement: the drive is over, whether or not this point is moving.
  if (s.lastMoving && p.t - s.lastMoving > STOP_MS) {
    const drive = finish(s);
    return { state: { ...noDrive, pts: [q], quick: v >= START ? 1 : 0 }, drive };
  }
  if (!s.lastMoving) { // waiting for three quick points in a row, so one bad reading cannot start a drive
    if (v < START) return { state: { ...noDrive, pts: [q] }, drive: null }; // remembered, to measure the next step from
    const pts = [...s.pts, q], quick = s.quick + 1;
    return { state: quick < 3 ? { ...noDrive, pts, quick } : { ...noDrive, pts, quick, lastMoving: p.t, top: Math.max(...pts.map(x => x.speed ?? 0)) }, drive: null };
  }
  const change = last && dt >= 0.8 && dt <= 12 ? (v - (last.speed ?? 0)) / dt : 0;
  return { state: { pts: [...s.pts, q], quick: 3, lastMoving: v >= 2 ? p.t : s.lastMoving, top: Math.max(s.top, v),
    brakes: s.brakes + (change <= -HARD ? 1 : 0), starts: s.starts + (change >= HARD ? 1 : 0) }, drive: null };
}

// ---------- trail ----------
export type TrailPt = [lat: number, lng: number, t: number, kmh: number];
export type Stop = { lat: number; lng: number; from: number; to: number };
export function stops(points: TrailPt[], minMinutes = 8): Stop[] {
  const out: Stop[] = [];
  let i = 0;
  while (i < points.length) {
    const a = { lat: points[i][0], lng: points[i][1] };
    let j = i;
    while (j + 1 < points.length && metres(a, { lat: points[j + 1][0], lng: points[j + 1][1] }) < 120) j++;
    if (points[j][2] - points[i][2] >= minMinutes * 60) { out.push({ ...a, from: points[i][2], to: points[j][2] }); i = j + 1; } else i++;
  }
  return out;
}

/** The point that keeps the longest straight-line trip as short as possible. */
export function meetPoint(ps: { lat: number; lng: number }[]) {
  const c = { lat: ps.reduce((n, p) => n + p.lat, 0) / ps.length, lng: ps.reduce((n, p) => n + p.lng, 0) / ps.length };
  for (let i = 1; i <= 3000; i++) {
    const far = ps.reduce((a, b) => (metres(c, b) > metres(c, a) ? b : a));
    c.lat += (far.lat - c.lat) / (i + 1); c.lng += (far.lng - c.lng) / (i + 1);
  }
  return c;
}

export function ring(lat: number, lng: number, r: number): [number, number][] {
  return Array.from({ length: 49 }, (_, i) => {
    const a = (i / 48) * 2 * Math.PI;
    return [lng + (r * Math.sin(a)) / (111320 * Math.cos((lat * Math.PI) / 180)), lat + (r * Math.cos(a)) / 110540];
  });
}

export function boundsOf(ps: { lat: number; lng: number }[]): [number, number, number, number] {
  const la = ps.map(p => p.lat), ln = ps.map(p => p.lng), m = 0.002;
  return [Math.min(...ln) - m, Math.min(...la) - m, Math.max(...ln) + m, Math.max(...la) + m];
}

// ---------- words ----------
export function ago(at: string | number | null, now = Date.now()) {
  if (at == null) return '';
  const s = Math.max(0, (now - new Date(at).getTime()) / 1000);
  return s < 90 ? 'now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
}
export const clock = (t: number | string) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const km = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`);
export function lasted(ms: number) {
  const m = Math.max(1, Math.round(ms / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

export function eventText(e: Ev, me: string): string {
  const w = e.user_id === me ? 'You' : e.who, you = e.user_id === me;
  switch (e.kind) {
    case 'join': return `${w} joined ${e.circle}`;
    case 'left': return `${w} left ${e.circle}`;
    case 'arrive': return `${w} arrived at ${e.body}`;
    case 'leave': return `${w} left ${e.body}`;
    case 'sos': return you ? 'You sent an SOS' : `SOS: ${w} needs help`;
    case 'safe': return you ? 'You said you are safe' : `${w} is safe now`;
    case 'checkin': return e.body ? `${w} checked in: ${e.body}` : `${w} checked in: all good`;
    case 'ask': return you ? 'You asked for a check-in' : `${w} is asking: are you OK?`;
    case 'battery': return you ? `Your battery is at ${e.body}%` : `${w}'s battery is at ${e.body}%`;
    case 'speed': return you ? `You were going ${e.body} km/h` : `${w} was going ${e.body} km/h`;
    case 'late': return you ? `Your timer ran out: ${e.body}` : `${w} hasn't finished their timer: ${e.body}`;
    case 'made': return you ? `You finished your timer: ${e.body}` : `${w} finished their timer: ${e.body}`;
    case 'view': return `${w} looked at your trail`;
    default: return e.body ?? '';
  }
}
