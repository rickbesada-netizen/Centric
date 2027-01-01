import * as Clipboard from 'expo-clipboard';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Linking, Pressable, ScrollView, Share, Switch, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cloud, isDemo, rpc, type Mode, type Trail } from './api';
import { boundsOf, clock, eventText, km, lasted, metres, showPhone, stops, type Drive, type Ev } from './logic';
import { MapPane } from './Map';
import { directions } from './MapScreen';
import { PhoneSignIn } from './PhoneSignIn';
import { loadPrefs, savePrefs, useStore, type Prefs } from './store';
import * as Track from './track';
import { canCheck, updater } from './update';
import { UpdateCard } from './UpdateCard';
import { Btn, Card, COLORS, confirm, Dot, Field, Icon, Page, Pick, Row, Txt, useJob, useTheme, type IconName } from './ui';

// ---------- messages and alerts ----------
const look: Record<string, IconName> = { arrive: 'home-outline', leave: 'walk-outline', sos: 'warning', safe: 'shield-checkmark-outline', checkin: 'checkmark-circle-outline', ask: 'help-circle-outline', battery: 'battery-dead-outline', speed: 'speedometer-outline', late: 'alarm-outline', made: 'alarm-outline', view: 'eye-outline', join: 'person-add-outline', left: 'exit-outline' };
export function FeedScreen() {
  const { state, me, act } = useStore(), t = useTheme(), i = useSafeAreaInsets(), list = useRef<ComponentRef<typeof ScrollView>>(null);
  const [text, setText] = useState(''), [show, setShow] = useState<'all' | 'msg' | 'alerts'>('all'), [busy, run] = useJob();
  const events = state.events.filter(e => show === 'all' || (e.kind === 'msg') === (show === 'msg'));
  const asked = [...state.events].reverse().find(e => e.kind === 'ask' && e.to_user === me), answered = asked && state.events.some(e => e.id > asked.id && e.user_id === me && e.kind === 'checkin');
  const send = () => run(async () => { await act('hm_say', { p_circle: state.circle.id, p_kind: 'msg', p_body: text }); setText(''); });
  const item = (e: Ev) => {
    if (e.kind !== 'msg') return <Pressable key={e.id} disabled={e.lat == null} onPress={() => directions({ lat: e.lat!, lng: e.lng! })} style={{ flexDirection: 'row', gap: 10, alignItems: 'center', paddingVertical: 5, paddingHorizontal: e.kind === 'sos' ? 12 : 0, borderRadius: 12, backgroundColor: e.kind === 'sos' ? t.redTint : 'transparent' }}>
      <Icon name={look[e.kind] ?? 'ellipse-outline'} size={19} color={e.kind === 'sos' || e.kind === 'late' ? t.red : t.soft} /><Txt size={15} style={{ flex: 1 }} bold={e.kind === 'sos'}>{eventText(e, me)}{e.lat != null ? '. Tap for directions.' : ''}</Txt><Txt size={13} soft>{clock(e.at)}</Txt></Pressable>;
    const mine = e.user_id === me, link = e.body?.match(/https:\/\/\S+/)?.[0];
    return <Pressable key={e.id} disabled={!link} onPress={() => Linking.openURL(link!)} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '82%', backgroundColor: mine ? t.tint : t.card, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 9 }}>
      {mine ? null : <Txt size={13} bold color={t.dark ? t.teal : state.members.find(m => m.id === e.user_id)?.color}>{e.who}</Txt>}<Txt>{e.body}</Txt><Txt size={12} soft style={{ alignSelf: 'flex-end' }}>{clock(e.at)}</Txt></Pressable>;
  };
  let day = '';
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: t.bg, paddingTop: i.top + 12 }}>
      <View style={{ paddingHorizontal: 16, gap: 10, paddingBottom: 8 }}><Txt size={28} bold>{state.circle.name}</Txt><Pick options={[['all', 'All'], ['msg', 'Messages'], ['alerts', 'Alerts']]} value={show} onChange={setShow} /></View>
      <ScrollView ref={list} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 8 }} onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}>
        {events.length ? events.map(e => { const d = new Date(e.at).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' }), head = d !== day; day = d; return <View key={e.id} style={{ gap: 8 }}>{head ? <Txt size={13} soft style={{ textAlign: 'center' }}>{d}</Txt> : null}{item(e)}</View>; }) : <Txt soft>Nothing yet. Messages, arrivals and check-ins show up here.</Txt>}
      </ScrollView>
      {asked && !answered ? <View style={{ padding: 12, paddingHorizontal: 16, backgroundColor: t.tint, flexDirection: 'row', alignItems: 'center', gap: 10 }}><Txt bold style={{ flex: 1 }}>{asked.who} is asking if you're OK</Txt><Btn title="I'm OK" busy={busy} onPress={() => run(() => act('hm_say', { p_circle: state.circle.id, p_kind: 'checkin' }))} /></View> : null}
      <View style={{ flexDirection: 'row', gap: 8, padding: 12, alignItems: 'flex-end' }}>
        <TextInput accessibilityLabel="Message" placeholder={`Message ${state.circle.name}`} placeholderTextColor={t.soft} value={text} onChangeText={setText} multiline maxLength={500} style={{ flex: 1, minHeight: 48, maxHeight: 120, borderRadius: 24, backgroundColor: t.card, color: t.ink, paddingHorizontal: 18, paddingVertical: 12, fontSize: 16 }} />
        <Btn title="Send" busy={busy} disabled={!text.trim()} onPress={send} />
      </View>
    </KeyboardAvoidingView>
  );
}

// ---------- trail ----------
const names: Record<string, string> = { drive: 'Drive', passenger: 'Passenger', transit: 'Train, tram or bus' };
export function TrailScreen() {
  const { state, me, trailWho, go } = useStore(), t = useTheme(), i = useSafeAreaInsets();
  const [back, setBack] = useState(0), [data, setData] = useState<Trail | null>(null), [picked, setPicked] = useState<Drive | null>(null), [error, setError] = useState(''), [again, setAgain] = useState(0);
  const who = state.members.find(m => m.id === trailWho) ?? state.members.find(m => m.id === me)!;
  const day = new Date(); day.setHours(0, 0, 0, 0); day.setDate(day.getDate() - back);
  const next = new Date(day); next.setDate(next.getDate() + 1);
  useEffect(() => {
    let live = true; setData(null); setPicked(null); setError('');
    rpc<Trail>('hm_history', { p_circle: state.circle.id, p_user: who.id, p_from: day.toISOString(), p_to: next.toISOString() }).then(d => live && setData(d), e => live && setError(e.message));
    return () => { live = false; };
  }, [who.id, back, state.circle.id, again]);
  const path = useMemo(() => picked?.path ?? data?.points.map(p => [p[0], p[1]] as [number, number]) ?? [], [data, picked]);
  const stays = useMemo(() => stops(data?.points ?? []), [data]);
  const far = useMemo(() => (data?.drives ?? []).filter(d => d.kind === 'drive').reduce((n, d) => n + d.metres, 0), [data]);
  const near = (s: { lat: number; lng: number }) => state.places.find(p => metres(p, s) < p.radius + 60)?.name ?? 'Stopped here';
  const items = [...stays.map((s, n) => ({ at: s.from * 1000, s, n })), ...(data?.drives ?? []).map(d => ({ at: +new Date(d.started), d }))].sort((a, b) => a.at - b.at) as ({ at: number; s?: (typeof stays)[0]; n?: number; d?: Drive })[];
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={{ height: '44%' }}>
        <MapPane dark={t.dark} circles={[]} path={path} pathColor={t.dark ? '#3FBDB4' : who.color} focus={{ key: `${who.id}${back}${data ? path.length : ''}${picked?.id ?? ''}`, bounds: path.length ? boundsOf(path.map(p => ({ lat: p[0], lng: p[1] }))) : undefined }}
          pins={picked ? [] : stays.map((s, n) => ({ id: `s${n}`, lat: s.lat, lng: s.lng, color: '#17232E', label: String(n + 1), small: true }))} />
        <View style={{ position: 'absolute', top: i.top + 8, left: 0, right: 0 }}><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 14 }}>
          {state.members.map(m => <Pressable key={m.id} accessibilityRole="button" accessibilityState={{ selected: m.id === who.id }} onPress={() => go('trail', m.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingLeft: 6, paddingRight: 14, borderRadius: 22, backgroundColor: t.card, borderWidth: 2, borderColor: m.id === who.id ? t.teal : t.card }}><Dot name={m.name} color={m.color} size={30} /><Txt bold size={15}>{m.id === me ? 'You' : m.name}</Txt></Pressable>)}
        </ScrollView></View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: t.card, paddingHorizontal: 8 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Day before" disabled={back >= 29} onPress={() => setBack(back + 1)} style={{ padding: 13, opacity: back >= 29 ? 0.3 : 1 }}><Icon name="chevron-back" /></Pressable>
        <View style={{ flex: 1, alignItems: 'center' }}><Txt bold>{back === 0 ? 'Today' : back === 1 ? 'Yesterday' : day.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}</Txt>{far ? <Txt size={13} soft>{km(far)} driven</Txt> : null}</View>
        <Pressable accessibilityRole="button" accessibilityLabel="Day after" disabled={!back} onPress={() => setBack(back - 1)} style={{ padding: 13, opacity: back ? 1 : 0.3 }}><Icon name="chevron-forward" /></Pressable>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 4 }}>
        {error ? <><Txt>{error}</Txt><Btn title="Try again" kind="plain" onPress={() => setAgain(again + 1)} /></> : !data ? <Txt soft>Loading the trail…</Txt> : !data.points.length && !data.drives.length ? <Txt soft>{who.id === me ? 'Nothing recorded for this day.' : `${who.name} has nothing to show for this day. Times when exact sharing was off stay private.`}</Txt> : null}
        {items.map(x => x.s ? <Row key={`s${x.n}`} left={<View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: '#17232E', borderWidth: t.dark ? 1 : 0, borderColor: t.soft, alignItems: 'center', justifyContent: 'center' }}><Txt bold size={14} color="#fff">{x.n! + 1}</Txt></View>} title={near(x.s)} sub={`${clock(x.s.from * 1000)} to ${clock(x.s.to * 1000)} · ${lasted((x.s.to - x.s.from) * 1000)}`} /> : (() => { const d = x.d!, on = picked?.id === d.id; return (
          <View key={d.id} style={{ backgroundColor: on ? t.tint : t.card, borderRadius: 14, paddingHorizontal: 12, marginVertical: 4 }}>
            <Row onPress={() => setPicked(on ? null : d)} left={<Icon name={d.kind === 'transit' ? 'train-outline' : 'car-outline'} size={26} color={t.teal} />} title={`${names[d.kind]}, ${km(d.metres)}`} sub={`${clock(d.started)} to ${clock(d.ended)} · top ${d.top_kmh} km/h`} />
            {on ? <View style={{ gap: 10, paddingBottom: 12 }}>{d.kind === 'drive' ? <Txt size={14}>Hard braking: {d.brakes} · Fast starts: {d.starts}. These are estimates from GPS.</Txt> : null}
              {who.id === me ? <><Txt size={14} soft>Not driving? Change it:</Txt><Pick options={[['drive', 'I drove'], ['passenger', 'Passenger'], ['transit', 'Train, tram or bus']]} value={d.kind} onChange={async k => { await rpc('hm_drive_kind', { p_drive: d.id, p_kind: k }).catch(() => {}); setData({ ...data!, drives: data!.drives.map(q => (q.id === d.id ? { ...q, kind: k } : q)) }); setPicked({ ...d, kind: k }); }} /></> : null}</View> : null}
          </View>); })())}
      </ScrollView>
    </View>
  );
}

// ---------- joining ----------
export function GroupForms({ done }: { done: (id: string) => Promise<void> }) {
  const [name, setName] = useState(''), [code, setCode] = useState(''), [busy, run] = useJob(), t = useTheme();
  return <>
    <Card title="Join with a code"><Field label="Invite code" placeholder="8 letters and numbers" autoCapitalize="characters" autoCorrect={false} value={code} onChangeText={setCode} />
      <Txt size={14} soft>People in the group will see your exact location until you change it.</Txt>
      <Btn title="Join group" busy={busy} disabled={code.replace(/\W/g, '').length < 8} onPress={() => run(async () => { const r = await rpc<{ id?: string; error?: string }>('hm_join', { p_code: code }); if (!r.id) throw new Error(r.error); setCode(''); await done(r.id); })} /></Card>
    <Card title="Start a new group"><Field label="Group name" placeholder="Family, housemates, road trip" value={name} onChangeText={setName} maxLength={40} />
      <Btn title="Create group" kind="plain" busy={busy} disabled={!name.trim()} onPress={() => run(async () => { const id = await rpc<string>('hm_create_circle', { p_name: name }); setName(''); await done(id); })} /></Card>
  </>;
}

// ---------- me ----------
export function MeScreen() {
  const { state, me, home, act, now, choose, reloadHome, signOut, update } = useStore(), t = useTheme(), c = state.circle, mine = state.members.find(m => m.id === me)!;
  const [busy, run] = useJob(), [mode, setMode] = useState<Mode>(mine.mode), [mins, setMins] = useState<number | null>(null), [label, setLabel] = useState(''), [due, setDue] = useState(60);
  const [invite, setInvite] = useState<{ code: string; until: string } | null>(null), [prefs, setPrefs] = useState<Prefs | null>(null), [low, setLow] = useState(false), [acc, setAcc] = useState<Track.Access>('always'), [name, setName] = useState(mine.name);
  useEffect(() => { loadPrefs().then(setPrefs); Track.saver().then(setLow); if (!isDemo()) Track.access().then(setAcc); }, [now]);
  useEffect(() => { setMode(mine.mode); setMins(null); setInvite(null); }, [c.id, mine.mode]);
  const [phone, setPhone] = useState(''), [moving, setMoving] = useState(false);
  const readPhone = async () => { if (!isDemo()) setPhone((await cloud?.auth.getSession())?.data.session?.user.phone ?? ''); };
  useEffect(() => { readPhone(); }, []);
  const needsOk = !!updater && !!update?.auto && !update.allowed; // put the card at the top until updates are allowed
  const pref = (p: Partial<Prefs>) => { const n = { ...prefs!, ...p }; setPrefs(n); savePrefs(n); };
  const timers = state.timers.filter(x => x.user_id === me);
  return (
    <Page title="You">
      {update?.available || needsOk ? <UpdateCard first={update} /> : null}
      {acc !== 'always' ? <Card title={acc === 'none' ? 'Location is off' : 'Location only works while Centric is open'}><Txt>{acc === 'none' ? "Your groups can't see you, and you won't get alerts in the background." : 'For arrival alerts and trails, choose "Allow all the time" in the location settings for Centric.'}</Txt><Btn title="Fix this" busy={busy} onPress={() => run(async () => { const a = await Track.askAccess(); setAcc(a); if (a !== 'always') await Linking.openSettings(); else await Track.start(); })} /></Card> : null}

      <Card title={`What ${c.name} can see`}>
        <Pick<Mode> options={[['exact', 'Exact spot'], ['area', 'Area only'], ['off', 'Nothing']]} value={mode} onChange={setMode} />
        <Txt size={14} soft>{{ exact: 'Your live spot, battery, arrivals, trail and drives.', area: 'Roughly which suburb. No arrivals, trail or battery.', off: 'Shows you as paused. SOS still sends your spot.' }[mode]}</Txt>
        {mode !== mine.mode ? <><Txt size={14} bold>For how long?</Txt><Pick options={[[null, 'Until I change it'], [60, '1 hour'], [240, '4 hours'], [1440, '1 day']]} value={mins} onChange={setMins} />
          <Btn title="Save" busy={busy} onPress={() => run(() => act('hm_share', { p_circle: c.id, p_mode: mode, p_minutes: mins }))} /></> : mine.until ? <><Txt size={14}>Goes back to normal at {clock(mine.until)}.</Txt><Btn title="Keep it like this" kind="plain" busy={busy} onPress={() => run(() => act('hm_share', { p_circle: c.id, p_mode: mine.mode }))} /></> : null}
      </Card>

      <Card title="Home-by timer">
        <Txt size={14} soft>If you don't tap "I made it" in time, {c.name} gets an alert with your last known spot, even if you've paused sharing or your phone is off.</Txt>
        {timers.map(x => <Row key={x.id} left={<Icon name="alarm-outline" size={26} color={x.late ? t.red : t.teal} />} title={x.label} sub={x.late ? 'Time ran out. Your group was alerted.' : `Due ${clock(x.due)}`} right={<Btn title="I made it" busy={busy} onPress={() => run(() => act('hm_timer_done', { p_timer: x.id }))} />} />)}
        <Field label="What are you doing?" placeholder="Walking home from the station" value={label} onChangeText={setLabel} maxLength={60} />
        <Pick options={[[15, '15 min'], [30, '30 min'], [60, '1 hour'], [120, '2 hours'], [240, '4 hours']]} value={due} onChange={setDue} />
        <Btn title="Start timer" kind="plain" busy={busy} disabled={!label.trim()} onPress={() => run(async () => { await act('hm_timer', { p_circle: c.id, p_label: label, p_due: new Date(Date.now() + due * 60000).toISOString() }); setLabel(''); })} />
      </Card>

      <Card title={c.name}>
        {state.members.map(m => <Row key={m.id} left={<Dot name={m.name} color={m.color} size={34} />} title={m.name} sub={m.admin ? 'Admin' : undefined} right={c.admin && m.id !== me ? <Btn title="Remove" kind="quiet" onPress={() => confirm(`Remove ${m.name}?`, 'They stop seeing the group straight away. The current invite code stops working too.', 'Remove', () => run(() => act('hm_remove', { p_circle: c.id, p_user: m.id })))} /> : null} />)}
        {c.admin ? invite ? <View style={{ alignItems: 'center', gap: 8 }}><Txt size={30} bold style={{ letterSpacing: 3 }}>{invite.code.slice(0, 4)}-{invite.code.slice(4)}</Txt><Txt size={14} soft>Works for 3 days. Making a new one replaces it.</Txt>
          <View style={{ flexDirection: 'row', gap: 8 }}><Btn title="Copy" kind="plain" onPress={() => Clipboard.setStringAsync(invite.code)} /><Btn title="Share" onPress={() => Share.share({ message: `Join "${c.name}" on Centric with this code: ${invite.code.slice(0, 4)}-${invite.code.slice(4)}` })} /></View></View>
          : <Btn title="Make an invite code" icon="person-add-outline" busy={busy} onPress={() => run(async () => setInvite(await rpc('hm_invite', { p_circle: c.id })))} /> : <Txt size={14} soft>Ask an admin for an invite code to add someone.</Txt>}
        {state.places.length ? <Txt bold>Places</Txt> : null}
        {state.places.map(p => <Row key={p.id} left={<Icon name="location-outline" color={t.teal} />} title={p.name} right={<Btn title="Delete" kind="quiet" onPress={() => confirm(`Delete ${p.name}?`, 'Arrival alerts for it stop for everyone in the group.', 'Delete', () => run(() => act('hm_place_delete', { p_place: p.id })))} />} />)}
        {c.admin ? <><Txt bold>Alert the group when someone goes over</Txt><Pick options={[[null, 'Off'], [100, '100 km/h'], [110, '110 km/h'], [130, '130 km/h']]} value={c.speed_limit} onChange={v => run(() => act('hm_speed_limit', { p_circle: c.id, p_kmh: v }))} /></> : c.speed_limit ? <Txt size={14}>The group is alerted when someone goes over {c.speed_limit} km/h.</Txt> : null}
        <Btn title="Leave group" kind="quiet" onPress={() => confirm(`Leave ${c.name}?`, 'They stop seeing you straight away.', 'Leave', () => run(async () => { await rpc('hm_leave', { p_circle: c.id }); await reloadHome(); }))} />
      </Card>
      <GroupForms done={async id => { await reloadHome(); choose(id); }} />

      {prefs ? <Card title="SOS">
        <Field label="Emergency number" keyboardType="phone-pad" value={prefs.emergency} onChangeText={v => pref({ emergency: v })} />
        <Field label="Also text these numbers" placeholder="0400 000 000, 0400 111 111" keyboardType="phone-pad" value={prefs.contacts} onChangeText={v => pref({ contacts: v })} />
        <Txt size={14} soft>Kept on this phone only. Centric opens a ready-made text for you to send.</Txt></Card> : null}

      <Card title="Your details">
        <Field label="Name" value={name} onChangeText={setName} maxLength={40} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{COLORS.map((x, n) => <Pressable key={x} accessibilityRole="radio" accessibilityLabel={`Colour ${n + 1}`} accessibilityState={{ selected: x === mine.color }} onPress={() => run(() => act('hm_profile', { p_name: mine.name, p_color: x }))} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: x, borderWidth: 4, borderColor: x === mine.color ? t.ink : t.card }} />)}</View>
        {name.trim() && name !== mine.name ? <Btn title="Save name" busy={busy} onPress={() => run(() => act('hm_profile', { p_name: name, p_color: mine.color }))} /> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><View style={{ flex: 1 }}><Txt bold>Battery saver</Txt><Txt size={14} soft>Checks your spot about once a minute. Drives may be missed.</Txt></View><Switch accessibilityLabel="Battery saver" value={low} onValueChange={v => { setLow(v); run(() => Track.setSaver(v)); }} /></View>
      </Card>
      {phone ? <Card title="Mobile number">
        <Txt>{showPhone(phone)}</Txt><Txt size={14} soft>This is how you sign in, on this phone or a new one. Your groups can't see it.</Txt>
        {moving ? <><PhoneSignIn change done={async () => { await cloud!.auth.refreshSession(); await readPhone(); setMoving(false); }} /><Btn title="Cancel" kind="plain" onPress={() => setMoving(false)} /></> : <Btn title="Change number" kind="plain" onPress={() => setMoving(true)} />}
      </Card> : null}
      {canCheck && !update?.available && !needsOk ? <UpdateCard first={update} /> : null}
      <Card title="Your data">
        <Txt size={14} soft>Trails, drives, messages and alerts are deleted after 30 days. There are no ads, and nothing is sold.</Txt>
        <Btn title="Erase my trail now" kind="quiet" onPress={() => confirm('Erase your trail?', 'All your saved locations and drives are deleted for good.', 'Erase', () => run(() => act('hm_erase_trail')))} />
        <Btn title={isDemo() ? 'Leave the demo' : 'Sign out'} kind="plain" onPress={() => run(signOut)} />
        {isDemo() ? null : <Btn title="Delete my account" kind="quiet" onPress={() => confirm('Delete your account?', 'Your account, trail, drives and messages are deleted for good. This cannot be undone.', 'Delete', () => run(async () => { await rpc('hm_delete_account'); await signOut(); }))} />}
      </Card>
    </Page>
  );
}
