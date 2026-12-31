import { useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Member } from './api';
import { ago, boundsOf, clock, km, meetPoint, metres } from './logic';
import { MapPane } from './Map';
import type { Focus, Pin } from './map-types';
import { useStore } from './store';
import { here } from './track';
import { Btn, Dot, Field, Icon, Pick, Row, Sheet, Txt, tell, useJob, useTheme } from './ui';

const PANEL = 286;
const spot = (m: Member) => (m.lat != null && m.lng != null ? { lat: m.lat, lng: m.lng } : null);
export const directions = (p: { lat: number; lng: number }) => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`);

export function memberLine(m: Member, now: number) {
  if (m.mode === 'off' && !m.sos) return m.until ? `Paused until ${clock(m.until)}` : 'Paused';
  if (!spot(m)) return 'No location yet';
  if (m.mode === 'area' && !m.sos) return `Sharing their area only · ${ago(m.at, now)}`;
  const kmh = Math.round((m.speed ?? 0) * 3.6), fresh = now - new Date(m.at!).getTime() < 180_000;
  return `${m.place ? `At ${m.place}` : kmh >= 8 && fresh ? `Moving, ${kmh} km/h` : 'Out and about'} · ${ago(m.at, now)}`;
}

export function MapScreen() {
  const { state, me, home, choose, act, go, now, sos, stale } = useStore(), t = useTheme(), inset = useSafeAreaInsets();
  const [focus, setFocus] = useState<Focus | null>(null), [who, setWho] = useState<string | null>(null), [groups, setGroups] = useState(false);
  const [meet, setMeet] = useState<string[] | null>(null), [met, setMet] = useState<{ lat: number; lng: number } | null>(null);
  const [adding, setAdding] = useState(false), [centre, setCentre] = useState<{ lat: number; lng: number } | null>(null), [name, setName] = useState(''), [radius, setRadius] = useState(150);
  const [busy, run] = useJob();
  const shown = state.members.filter(m => spot(m)), mine = state.members.find(m => m.id === me);
  const start = useMemo<Focus>(() => ({ key: `all-${state.circle.id}-${shown.length > 0}`, bounds: shown.length ? boundsOf(shown.map(m => spot(m)!)) : undefined }), [state.circle.id, shown.length > 0]);
  const pins: Pin[] = shown.map(m => ({ id: m.id, ...spot(m)!, color: m.color, label: m.name, alarm: m.sos, area: m.mode === 'area' && !m.sos, faded: now - new Date(m.at!).getTime() > 3600_000 }));
  if (met) pins.push({ id: 'meet', ...met, color: '#17232E', label: 'Meet here', small: true });
  const circles = [...state.places.map(p => ({ ...p, color: t.teal })), ...shown.filter(m => m.mode === 'area' && !m.sos).map(m => ({ id: m.id, ...spot(m)!, radius: 1500, color: m.color }))];
  if (adding && centre) circles.push({ id: 'new', ...centre, radius, color: '#B4552D' });
  const person = state.members.find(m => m.id === who);
  const look = (m: Member) => { const p = spot(m); if (p) setFocus({ key: `${m.id}-${Date.now()}`, center: p, zoom: m.mode === 'area' ? 12.5 : 15.5 }); };
  const canMeet = shown.filter(m => m.mode === 'exact' || m.sos);
  const beginPlace = () => run(async () => { const p = await here(); if (p) setFocus({ key: `add-${Date.now()}`, center: p, zoom: 15 }); setCentre(p); setAdding(true); });

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <MapPane pins={adding ? [] : pins} circles={circles} focus={focus ?? start} bottom={adding ? 300 : met ? PANEL + 150 : PANEL} dark={t.dark} onPin={id => (id === 'meet' ? undefined : setWho(id))} onMove={adding ? setCentre : undefined} />
      {adding ? <View pointerEvents="none" style={{ position: 'absolute', top: '50%', left: '50%', marginLeft: -15, marginTop: -15 }}><Icon name="add" size={30} color="#B4552D" /></View> : null}

      <View style={{ position: 'absolute', top: inset.top + 10, left: 14, right: 14, flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Group: ${state.circle.name}. Change group`} onPress={() => setGroups(true)} style={{ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: t.card, borderRadius: 24, paddingHorizontal: 18, height: 48, elevation: 4, boxShadow: '0 2px 8px rgba(0,0,0,.18)' }}>
          <Txt bold size={17} lines={1} style={{ flexShrink: 1 }}>{state.circle.name}</Txt><Icon name="chevron-down" size={18} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={home.me?.sos ? 'SOS is on. Open' : 'SOS'} onPress={sos} style={{ backgroundColor: '#D7263D', borderRadius: 24, height: 48, minWidth: 72, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', elevation: 4, boxShadow: '0 2px 8px rgba(0,0,0,.18)' }}>
          <Txt bold size={17} color="#fff">{home.me?.sos ? 'SOS on' : 'SOS'}</Txt></Pressable>
      </View>
      {stale ? <View style={{ position: 'absolute', top: inset.top + 68, alignSelf: 'center', backgroundColor: t.ink, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 6 }}><Txt size={14} color={t.bg}>No connection. Showing the last update.</Txt></View> : null}

      {adding ? (
        <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: t.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16, gap: 12 }}>
          <Txt soft size={14}>Move the map until the cross is on the place.</Txt>
          <Field label="Place name" placeholder="Home, school, gym" value={name} onChangeText={setName} maxLength={40} />
          <Pick options={[[100, 'Small'], [150, 'Building'], [300, 'Block'], [800, 'Area']]} value={radius} onChange={setRadius} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn title="Cancel" kind="plain" style={{ flex: 1 }} onPress={() => setAdding(false)} />
            <Btn title="Save place" busy={busy} disabled={!name.trim() || !centre} style={{ flex: 1 }} onPress={() => run(async () => { await act('hm_place', { p_circle: state.circle.id, p_name: name, p_lat: centre!.lat, p_lng: centre!.lng, p_radius: radius }); setAdding(false); setName(''); })} />
          </View>
        </View>
      ) : (
        <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: PANEL, backgroundColor: t.card, borderTopLeftRadius: 22, borderTopRightRadius: 22 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, padding: 14, paddingBottom: 6 }}>
            <Btn title="Check in" icon="checkmark-circle-outline" kind="plain" busy={busy} onPress={() => run(async () => { await act('hm_say', { p_circle: state.circle.id, p_kind: 'checkin' }); go('feed'); })} />
            <Btn title="Meet up" icon="people-outline" kind="plain" onPress={() => (canMeet.length < 2 ? tell('Not enough people yet', 'Meeting halfway needs at least two people sharing their exact location.') : setMeet(canMeet.map(m => m.id)))} />
            <Btn title="Add place" icon="location-outline" kind="plain" onPress={beginPlace} />
          </ScrollView>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 12 }}>
            {state.members.map(m => (
              <Row key={m.id} onPress={() => { look(m); if (m.id !== me) setWho(m.id); }} left={<Dot name={m.name} color={m.color} alarm={m.sos} />} title={m.id === me ? `${m.name} (you)` : m.name} sub={memberLine(m, now)}
                right={m.battery != null ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Icon name={m.charging ? 'battery-charging' : m.battery <= 15 ? 'battery-dead' : 'battery-half'} size={18} color={m.battery <= 15 && !m.charging ? t.red : t.soft} /><Txt size={14} soft>{m.battery}%</Txt></View> : null} />
            ))}
            {state.members.length === 1 ? <Btn title="Invite someone" icon="person-add-outline" onPress={() => go('me')} /> : null}
          </ScrollView>
        </View>
      )}

      {groups ? <Sheet title="Your groups" onClose={() => setGroups(false)}>
        {home.circles.map(c => <Row key={c.id} title={c.name} onPress={() => { choose(c.id); setGroups(false); setFocus(null); setMet(null); }} right={c.id === state.circle.id ? <Icon name="checkmark" color={t.teal} /> : null} />)}
        <Btn title="Start or join a group" kind="plain" icon="add" onPress={() => { setGroups(false); go('me'); }} />
      </Sheet> : null}

      {person ? <Sheet title={person.name} onClose={() => setWho(null)}>
        <Txt soft>{memberLine(person, now)}{spot(person) && mine && spot(mine) && person.id !== me ? ` · ${km(metres(spot(mine)!, spot(person)!))} from you` : ''}</Txt>
        {spot(person) ? <Btn title="Directions" icon="navigate-outline" onPress={() => directions(spot(person)!)} /> : null}
        {person.id !== me ? <Btn title="Ask if they're OK" icon="help-circle-outline" kind="plain" busy={busy} onPress={() => run(async () => { await act('hm_say', { p_circle: state.circle.id, p_kind: 'ask', p_to: person.id }); setWho(null); go('feed'); })} /> : null}
        <Btn title="Trail and drives" icon="footsteps-outline" kind="plain" onPress={() => { setWho(null); go('trail', person.id); }} />
        {person.id !== me ? <Txt size={14} soft>{person.name} gets a note when you open their trail.</Txt> : null}
      </Sheet> : null}

      {meet ? <Sheet title="Meet halfway" onClose={() => setMeet(null)}>
        <Txt soft>Finds the spot that keeps the longest trip as short as possible, in a straight line.</Txt>
        {canMeet.map(m => <Row key={m.id} left={<Dot name={m.name} color={m.color} />} title={m.name} right={<Icon name={meet.includes(m.id) ? 'checkbox' : 'square-outline'} color={t.teal} size={26} />} onPress={() => setMeet(meet.includes(m.id) ? meet.filter(x => x !== m.id) : [...meet, m.id])} />)}
        <Btn title="Find the spot" disabled={meet.length < 2} onPress={() => { const p = meetPoint(canMeet.filter(m => meet.includes(m.id)).map(m => spot(m)!)); setMet(p); setFocus({ key: `meet-${Date.now()}`, center: p, zoom: 14 }); setMeet(null); }} />
      </Sheet> : null}
      {met && !adding ? <View style={{ position: 'absolute', bottom: PANEL + 34, left: 14, right: 14, backgroundColor: t.card, borderRadius: 16, padding: 12, gap: 10, elevation: 4 }}>
        <View style={{ flexDirection: 'row' }}><Txt bold style={{ flex: 1 }}>Halfway spot</Txt><Pressable accessibilityRole="button" accessibilityLabel="Remove halfway spot" hitSlop={12} onPress={() => setMet(null)}><Icon name="close" color={t.soft} /></Pressable></View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn title="Cafes nearby" kind="plain" style={{ flex: 1 }} onPress={() => Linking.openURL(`https://www.google.com/maps/search/cafe/@${met.lat},${met.lng},15z`)} />
          <Btn title="Send to group" busy={busy} style={{ flex: 1 }} onPress={() => run(async () => { await act('hm_say', { p_circle: state.circle.id, p_kind: 'msg', p_body: `Meet around here? https://www.google.com/maps/search/?api=1&query=${met.lat.toFixed(5)},${met.lng.toFixed(5)}` }); go('feed'); })} />
        </View></View> : null}
    </View>
  );
}
