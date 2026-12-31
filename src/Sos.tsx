import * as Haptics from 'expo-haptics';
import * as SMS from 'expo-sms';
import { useEffect, useState } from 'react';
import { Linking, Modal, View } from 'react-native';
import { rpc } from './api';
import { loadPrefs, useStore, type Prefs } from './store';
import { here, start } from './track';
import { Btn, tell, Txt, useJob } from './ui';

/** Counts down first, so a pocket press can be stopped. It says "sent" only once the server has it. */
export function Sos({ close }: { close: () => void }) {
  const { home, reloadHome, act } = useStore(), on = !!home.me?.sos;
  const [left, setLeft] = useState(on ? 0 : 5), [status, setStatus] = useState<'count' | 'sending' | 'sent' | 'failed'>(on ? 'sent' : 'count'), [spot, setSpot] = useState<{ lat: number; lng: number } | null>(null), [prefs, setPrefs] = useState<Prefs | null>(null), [busy, run] = useJob();
  useEffect(() => { loadPrefs().then(setPrefs); here().then(setSpot); }, []);
  const send = async () => {
    setStatus('sending');
    const p = spot ?? await here(); setSpot(p);
    try { await rpc('hm_sos', { p_on: true, p_lat: p?.lat ?? null, p_lng: p?.lng ?? null }); setStatus('sent'); start().catch(() => {}); reloadHome().catch(() => {}); } catch { setStatus('failed'); }
  };
  useEffect(() => {
    if (status !== 'count') return;
    if (left === 0) { send(); return; }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    const x = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(x);
  }, [left, status]);
  const text = () => run(async () => {
    const to = (prefs?.contacts ?? '').split(/[,;\n]/).map(x => x.replace(/[^\d+]/g, '')).filter(Boolean);
    if (!(await SMS.isAvailableAsync())) return tell("This phone can't send texts");
    await SMS.sendSMSAsync(to, `I need help.${spot ? ` I'm here: https://www.google.com/maps/search/?api=1&query=${spot.lat.toFixed(5)},${spot.lng.toFixed(5)}` : ''}`);
  });
  const W = '#fff';
  return (
    <Modal animationType="fade" onRequestClose={() => (status === 'count' ? close() : undefined)}>
      <View style={{ flex: 1, backgroundColor: '#A81529', padding: 24, justifyContent: 'center', gap: 14 }}>
        {status === 'count' ? <>
          <Txt size={22} bold color={W} style={{ textAlign: 'center' }}>Sending an SOS to all your groups in</Txt>
          <Txt size={110} bold color={W} style={{ textAlign: 'center' }}>{left}</Txt>
          <Btn title="Send now" kind="white" onPress={() => setLeft(0)} /><Btn title="Cancel" kind="white" onPress={close} />
        </> : <>
          <Txt size={30} bold color={W}>{{ sending: 'Sending…', sent: 'SOS sent', failed: 'SOS not sent' }[status]}</Txt>
          <Txt size={17} color={W}>{status === 'failed' ? "Centric couldn't reach your groups. Call or text for help now." : status === 'sent' ? "Your groups can see your exact spot until you say you're safe. Their phones may take a minute or two to alert them, so call if it's urgent. Centric does not contact emergency services." : 'Getting your spot and telling your groups.'}</Txt>
          <Btn title={`Call ${prefs?.emergency || '000'}`} icon="call" kind="white" onPress={() => Linking.openURL(`tel:${prefs?.emergency || '000'}`)} />
          <Btn title="Text someone my spot" icon="chatbubble-outline" kind="white" busy={busy} onPress={text} />
          {status === 'failed' ? <Btn title="Try again" icon="refresh" kind="white" onPress={send} /> : null}
          {status === 'sent' ? <Btn title="I'm safe now" icon="shield-checkmark-outline" kind="white" busy={busy} onPress={() => run(async () => { await act('hm_sos', { p_on: false }); await reloadHome(); close(); })} /> : null}
          {status !== 'sending' ? <Btn title="Back to the map" kind="white" onPress={close} /> : null}
        </>}
      </View>
    </Modal>
  );
}
