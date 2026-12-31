// Keeps this phone's location up to date, finds drives, and picks up new alerts on the way.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Battery from 'expo-battery';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { cloud, isDemo, rpc } from './api';
import { updater } from './update';
import { driveStep, eventText, noDrive, worthKeeping, type DriveState, type Ev, type FoundDrive, type Pt } from './logic';

const TITLE = 'Centric is on', BODY = 'Sharing with your groups, as you chose in the app';
const TASK = 'centric-location', KEY = 'centric.track.';
type Saved = { queue: Pt[]; last: Pt | null; drive: DriveState; drives: (FoundDrive & { id: string })[]; sent: number };
const fresh = (): Saved => ({ queue: [], last: null, drive: noDrive, drives: [], sent: 0 });

let line: Promise<unknown> = Promise.resolve(); // one job at a time, so two updates never overwrite each other
const inTurn = <T,>(job: () => Promise<T>): Promise<T> => { const p = line.then(job, job); line = p.catch(() => {}); return p; };
const load = async (): Promise<Saved> => { try { return { ...fresh(), ...JSON.parse((await AsyncStorage.getItem(KEY + 'state')) ?? '{}') }; } catch { return fresh(); } };
const save = (s: Saved) => AsyncStorage.setItem(KEY + 'state', JSON.stringify(s));
const uuid = () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)); // a label, not a secret

Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });

async function announce(events: Ev[]) {
  if (!cloud || !events.length) return;
  const me = (await cloud.auth.getSession()).data.session?.user.id ?? '';
  for (const e of events) {
    if (e.user_id === me) continue;
    const urgent = e.kind === 'sos' || e.kind === 'late';
    await Notifications.scheduleNotificationAsync({
      content: { title: e.kind === 'msg' ? `${e.who} · ${e.circle}` : e.circle, body: eventText(e, me), sound: true, data: { circle: e.circle_id } },
      trigger: Platform.OS === 'android' ? { channelId: urgent ? 'urgent' : 'alerts' } : null,
    }).catch(() => {});
  }
}

async function upload(s: Saved) {
  const after = await AsyncStorage.getItem(KEY + 'event');
  const level = await Battery.getBatteryLevelAsync().catch(() => -1), st = await Battery.getBatteryStateAsync().catch(() => 0);
  const batch = s.queue.slice(0, 400);
  const events = await rpc<Ev[]>('hm_post', { p_points: batch, p_battery: level < 0 ? null : Math.round(level * 100), p_charging: st === Battery.BatteryState.CHARGING || st === Battery.BatteryState.FULL, p_after: +(after ?? 0) });
  s.queue = s.queue.slice(batch.length); s.sent = Date.now();
  if (events.length) await AsyncStorage.setItem(KEY + 'event', String(events[events.length - 1].id));
  if (after != null) await announce(events);
  while (s.drives.length) {
    const d = s.drives[0];
    try { await rpc('hm_drive', { p: d }); } catch (e) { if (!/Bad drive/.test(String(e))) throw e; }
    s.drives.shift();
  }
}

async function take(points: Pt[]) {
  const s = await load();
  let moved = false;
  for (const p of points) {
    if (worthKeeping(s.last, p)) { s.queue.push(p); s.last = p; moved = true; }
    const r = driveStep(s.drive, p); s.drive = r.state;
    if (r.drive) s.drives.push({ ...r.drive, id: uuid() });
  }
  if (s.queue.length > 6000) s.queue = s.queue.slice(-6000);
  if ((moved && Date.now() - s.sent > 9000) || Date.now() - s.sent > 45_000) {
    try { await upload(s); } catch { /* offline: everything stays queued for next time */ }
  }
  await save(s);
}
const toPt = (l: Location.LocationObject): Pt => ({ t: Math.round(l.timestamp), lat: l.coords.latitude, lng: l.coords.longitude, acc: l.coords.accuracy, speed: l.coords.speed });

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
  if (!error && data?.locations?.length) await inTurn(() => take(data.locations.map(toPt)));
});

export type Access = 'always' | 'open' | 'none';
export async function access(): Promise<Access> {
  if (!(await Location.getForegroundPermissionsAsync()).granted) return 'none';
  return (await Location.getBackgroundPermissionsAsync()).granted ? 'always' : 'open';
}
export async function askAccess(): Promise<Access> {
  if ((await Location.requestForegroundPermissionsAsync()).granted) await Location.requestBackgroundPermissionsAsync();
  return access();
}
export async function askNotifications() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('alerts', { name: 'Arrivals, messages and check-ins', importance: Notifications.AndroidImportance.DEFAULT });
    await Notifications.setNotificationChannelAsync('urgent', { name: 'SOS and late timers', importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 600, 300, 600, 300, 600] });
  }
  return (await Notifications.requestPermissionsAsync()).granted;
}

export const saver = async () => (await AsyncStorage.getItem(KEY + 'saver')) === '1';
/** Call with the app open: Android only lets tracking start from there. */
export async function start(lastEvent?: number) {
  if (isDemo() || (await access()) === 'none') return;
  if (lastEvent != null && (await AsyncStorage.getItem(KEY + 'event')) == null) await AsyncStorage.setItem(KEY + 'event', String(lastEvent));
  const low = await saver();
  await Location.startLocationUpdatesAsync(TASK, {
    accuracy: low ? Location.Accuracy.Balanced : Location.Accuracy.High, timeInterval: low ? 60_000 : 10_000,
    distanceInterval: Platform.OS === 'ios' ? (low ? 100 : 20) : 0, pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: true,
    activityType: Location.ActivityType.OtherNavigation,
    foregroundService: { notificationTitle: TITLE, notificationBody: BODY, notificationColor: '#0B7A75', killServiceOnDestroy: false },
  });
  await updater?.setSharing((await access()) === 'always', TITLE, BODY); // so it resumes after an update or restart
}
export async function setSaver(on: boolean) { await AsyncStorage.setItem(KEY + 'saver', on ? '1' : '0'); await start(); }
export async function stop() {
  await updater?.setSharing(false, '', '').catch(() => {});
  if (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(TASK);
  await inTurn(async () => { await AsyncStorage.multiRemove([KEY + 'state', KEY + 'event']); });
}
/** With the app open: send what is waiting and collect new alerts. */
export const nudge = () => inTurn(async () => { if (isDemo()) return; const s = await load(); if (Date.now() - s.sent < 7000) return; try { await upload(s); } finally { await save(s); } });
export async function here(): Promise<{ lat: number; lng: number } | null> {
  if (isDemo()) return { lat: -37.8896, lng: 145.0574 };
  try {
    const quick = await Location.getLastKnownPositionAsync({ maxAge: 60_000, requiredAccuracy: 100 });
    const p = quick ?? await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), new Promise<null>(r => setTimeout(() => r(null), 8000))]) ?? await Location.getLastKnownPositionAsync();
    return p && { lat: p.coords.latitude, lng: p.coords.longitude };
  } catch { return null; }
}
