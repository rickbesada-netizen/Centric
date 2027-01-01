import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, useColorScheme, View } from 'react-native';
import { SafeAreaInsetsContext, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { cloud, hasCloud, isDemo, rpc, setDemo, type Home, type State } from './src/api';
import { MapScreen } from './src/MapScreen';
import { FeedScreen, GroupForms, MeScreen, TrailScreen } from './src/screens';
import { PhoneSignIn } from './src/PhoneSignIn';
import { Sos } from './src/Sos';
import { StoreCtx, type Tab } from './src/store';
import * as Track from './src/track';
import { canCheck, checkUpdate, updater, type UpdateInfo } from './src/update';
import { Btn, Card, COLORS, Field, Icon, Page, ThemeCtx, themes, Txt, useJob, useTheme, type IconName } from './src/ui';

type Stage = 'loading' | 'welcome' | 'name' | 'location' | 'group' | 'app' | 'offline';
const TABS: [Tab, string, IconName][] = [['map', 'Map', 'map-outline'], ['feed', 'Messages', 'chatbubbles-outline'], ['trail', 'Trail', 'footsteps-outline'], ['me', 'You', 'person-circle-outline']];

export default function App() {
  const theme = useColorScheme() === 'dark' ? themes.dark : themes.light;
  return <SafeAreaProvider><ThemeCtx.Provider value={theme}><StatusBar style={theme.dark ? 'light' : 'dark'} /><Main /></ThemeCtx.Provider></SafeAreaProvider>;
}

function Main() {
  const t = useTheme(), inset = useSafeAreaInsets();
  const [stage, setStage] = useState<Stage>('loading'), [home, setHome] = useState<Home | null>(null), [circle, setCircle] = useState<string | null>(null), [state, setState] = useState<State | null>(null);
  const [tab, setTab] = useState<Tab>('map'), [trailWho, setTrailWho] = useState(''), [now, setNow] = useState(Date.now()), [stale, setStale] = useState(false), [sos, setSos] = useState(false), [update, setUpdate] = useState<UpdateInfo | null>(null);
  const want = useRef<string | null>(null); want.current = circle;

  const reloadHome = useCallback(async () => {
    const h = await rpc<Home>('hm_home'); setHome(h);
    if (!h.me) return setStage('name');
    if (!h.circles.length) { setState(null); setCircle(null); return setStage('group'); }
    const saved = want.current ?? (await AsyncStorage.getItem('centric.circle'));
    setCircle(h.circles.find(c => c.id === saved)?.id ?? h.circles[0].id);
    if (!isDemo() && (await Track.access()) === 'none' && !(await AsyncStorage.getItem('centric.asked'))) return setStage('location');
    setStage('app');
    await Track.start(h.last_event).catch(() => {});
  }, []);
  const open = useCallback(async () => {
    if (!cloud) return setStage('welcome');
    const { data } = await cloud.auth.getSession();
    if (!data.session) return setStage('welcome');
    await reloadHome().catch(() => setStage('offline'));
  }, []);
  useEffect(() => { open(); }, []);

  const refresh = useCallback(async () => {
    const id = want.current; if (!id) return;
    try { const s = await rpc<State>('hm_state', { p_circle: id }); if (want.current === id) { setState(s); setStale(false); setNow(Date.now()); } }
    catch (e) { if (/Not in this group/.test(String(e))) await reloadHome().catch(() => {}); else setStale(true); }
  }, []);
  useEffect(() => {
    if (stage !== 'app' || !circle) return;
    AsyncStorage.setItem('centric.circle', circle); refresh();
    const x = setInterval(() => { if (AppState.currentState === 'background') return; refresh(); Track.nudge().catch(() => {}); }, 8000);
    const sub = AppState.addEventListener('change', s => { if (s === 'active') { refresh(); Track.start().catch(() => {}); } });
    return () => { clearInterval(x); sub.remove(); };
  }, [stage, circle]);

  // Look for a new version when the app opens, and every few hours while it stays open.
  useEffect(() => {
    if (!canCheck) return;
    let last = 0;
    const look = () => { if (Date.now() - last < 3 * 3600_000) return; last = Date.now(); checkUpdate().then(setUpdate, () => { last = 0; }); };
    look();
    const sub = AppState.addEventListener('change', s => { if (s !== 'active') return; look(); updater?.info().then(setUpdate).catch(() => {}); });
    return () => sub.remove();
  }, []);
  useEffect(() => { updater?.info().then(setUpdate).catch(() => {}); }, [tab]); // settings may have changed on the You tab
  // Never replace the app in the middle of an SOS.
  useEffect(() => { updater?.setBusy(!!home?.me?.sos).catch(() => {}); }, [home?.me?.sos]);

  const signOut = async () => {
    if (isDemo()) setDemo(false); else { await Track.stop(); await cloud?.auth.signOut({ scope: 'local' }); await AsyncStorage.multiRemove(['centric.circle', 'centric.asked']); }
    setHome(null); setCircle(null); setState(null); setTab('map'); setStage('welcome');
  };

  if (stage === 'welcome') return <Welcome demo={() => { setDemo(true); reloadHome(); }} signedIn={() => reloadHome().catch(() => setStage('offline'))} />;
  if (stage === 'name') return <NameStep done={reloadHome} />;
  if (stage === 'location') return <LocationStep done={async () => { await AsyncStorage.setItem('centric.asked', '1'); await reloadHome(); }} />;
  if (stage === 'group') return <Page title={`Hi ${home?.me?.name ?? ''}`}><Txt soft>Join someone's group, or start your own and invite them.</Txt><GroupForms done={async id => { want.current = id; await reloadHome(); }} /><Btn title="Sign out" kind="plain" onPress={signOut} /></Page>;
  if (stage === 'offline') return <Page title="No connection"><Txt>Centric can't reach the internet right now.</Txt><Btn title="Try again" onPress={() => { setStage('loading'); open(); }} /></Page>;
  if (stage === 'loading' || !home || !state || state.circle.id !== circle) return <View style={{ flex: 1, justifyContent: 'center', gap: 20, padding: 24, backgroundColor: t.bg }}><ActivityIndicator size="large" color={t.teal} />{stale ? <Btn title="No connection. Try again" kind="plain" onPress={refresh} /> : null}</View>;

  const notice = update?.available ? 'Update ready' : updater && update?.auto && !update.allowed ? 'Turn on automatic updates' : '';
  const Screen = { map: MapScreen, feed: FeedScreen, trail: TrailScreen, me: MeScreen }[tab];
  return (
    <StoreCtx.Provider value={{ home, state, me: home.me!.id, tab, trailWho, update, now, stale, go: (x, who) => { if (who) setTrailWho(who); setTab(x); }, act: async (n, a) => { await rpc(n, a); await refresh(); }, choose: id => { setCircle(id); setTrailWho(''); }, reloadHome, signOut, sos: () => setSos(true) }}>
      <View style={{ flex: 1, backgroundColor: t.bg }}>
        {isDemo() ? <View style={{ backgroundColor: t.ink, paddingTop: inset.top + 4, paddingBottom: 6, alignItems: 'center' }}><Txt size={13} bold color={t.bg}>Demo: these people are made up</Txt></View> : null}
        {notice && tab !== 'me' ? <Pressable accessibilityRole="button" accessibilityLabel={notice} onPress={() => setTab('me')} style={{ backgroundColor: t.tint, paddingTop: isDemo() ? 14 : inset.top + 10, paddingBottom: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }}><Icon name="download-outline" color={t.teal} /><Txt bold style={{ flex: 1 }}>{notice}</Txt><Icon name="chevron-forward" size={18} color={t.soft} /></Pressable> : null}
        <SafeAreaInsetsContext.Provider value={{ ...inset, top: isDemo() || (notice && tab !== 'me') ? 0 : inset.top }}><View style={{ flex: 1 }}><Screen /></View></SafeAreaInsetsContext.Provider>
        <View style={{ flexDirection: 'row', backgroundColor: t.card, borderTopWidth: 1, borderColor: t.line, paddingBottom: inset.bottom }}>
          {TABS.map(([id, name, icon]) => <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: tab === id }} onPress={() => setTab(id)} style={{ flex: 1, alignItems: 'center', paddingVertical: 8, minHeight: 56 }}><Icon name={icon} size={24} color={tab === id ? t.teal : t.soft} /><Txt size={12} bold={tab === id} color={tab === id ? t.teal : t.soft}>{name}</Txt></Pressable>)}
        </View>
      </View>
      {sos ? <Sos close={() => setSos(false)} /> : null}
    </StoreCtx.Provider>
  );
}

function Welcome({ demo, signedIn }: { demo: () => void; signedIn: () => Promise<void> }) {
  return (
    <Page title="Centric">
      <Txt size={19}>See that your people got there safely. Everyone chooses what they share, and with whom.</Txt>
      {hasCloud ? <Card title="Sign in with your mobile"><PhoneSignIn done={signedIn} /></Card> : <Card title="Demo version"><Txt>This build isn't connected to its online database yet, so real accounts and groups are off. You can try every screen with a made-up family.</Txt></Card>}
      <Btn title="Try the demo" icon="play-outline" kind={hasCloud ? 'plain' : 'main'} onPress={demo} />
    </Page>
  );
}
function NameStep({ done }: { done: () => Promise<void> }) {
  const [name, setName] = useState(''), [busy, run] = useJob();
  return <Page title="What should people call you?"><Field label="Name" value={name} onChangeText={setName} maxLength={40} autoComplete="name-given" /><Btn title="Continue" busy={busy} disabled={!name.trim()} onPress={() => run(async () => { await rpc('hm_profile', { p_name: name, p_color: COLORS[Math.floor(Math.random() * COLORS.length)] }); await done(); })} /></Page>;
}
function LocationStep({ done }: { done: () => Promise<void> }) {
  const [busy, run] = useJob();
  return <Page title="Share your location">
    <Card><Txt>Centric collects your location to show it to your groups, send arrival alerts and record your trail and drives, even when the app is closed or not in use.</Txt>
      <Txt>You choose what each group sees: your exact spot, just your area, or nothing. On Android, a notification stays up while Centric is on.</Txt>
      <Txt>Your phone will ask next. Choose "Allow all the time" (Android) or "Always" (iPhone) for alerts to work in the background.</Txt></Card>
    <Btn title="Continue" busy={busy} onPress={() => run(async () => { await Track.askAccess(); await Track.askNotifications(); await done(); })} />
    <Btn title="Not now" kind="plain" onPress={() => run(done)} /></Page>;
}
