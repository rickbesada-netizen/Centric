import { useEffect, useState } from 'react';
import { AppState, Switch, View } from 'react-native';
import { checkUpdate, updater, type InstallState, type UpdateInfo } from './update';
import { Btn, Card, Txt } from './ui';

const said: Record<InstallState, string> = { asking: 'Tap Update in the box your phone shows.', cancelled: 'Update cancelled. You can try again any time.', failed: "The update didn't install. Try again in a moment.", reinstall: 'This version has to be uninstalled before the new one can go on. Your account and groups are kept.' };
export function UpdateCard({ first }: { first?: UpdateInfo | null }) {
  const [info, setInfo] = useState<UpdateInfo | null>(first ?? null), [busy, setBusy] = useState(false), [note, setNote] = useState('');
  const check = async () => { setBusy(true); setNote(''); try { const i = await checkUpdate(); setInfo(i); if (!i.available) setNote("You're on the newest version."); } catch { setNote("Couldn't check for updates. Try again when you're online."); } finally { setBusy(false); } };
  useEffect(() => {
    if (!updater) return;
    updater.info().then(setInfo).catch(() => {});
    const a = updater.addListener('state', e => { setBusy(false); setNote(said[e.state]); });
    const b = AppState.addEventListener('change', s => { if (s === 'active') updater!.info().then(setInfo).catch(() => {}); }); // back from the permission screen
    return () => { a.remove(); b.remove(); };
  }, []);
  const install = async () => { setBusy(true); setNote('Downloading the update…'); try { await updater!.install(); setNote('Installing. Centric closes for a moment.'); } catch { setNote("The download didn't finish. Try again in a moment."); } finally { setBusy(false); } };
  return (
    <Card title={info?.available ? 'Update ready' : 'App updates'}>
      {info?.available ? <>
        <Txt>Version {info.available} is out. You have version {info.version}.</Txt>
        {!updater ? <Txt size={14} soft>On an iPhone, a new version has to be installed the same way as the first one.</Txt>
          : info.allowed ? <Btn title="Update now" icon="download-outline" busy={busy} onPress={install} />
            : <><Txt size={14} soft>Your phone needs your OK once: turn on "Allow from this source", then come back.</Txt><Btn title="Allow updates" onPress={() => updater!.openPermission()} /></>}
      </> : <>{info ? <Txt size={14} soft>Version {info.version}</Txt> : null}<Btn title="Check for updates" kind="plain" busy={busy} onPress={check} /></>}
      {note ? <Txt size={14}>{note}</Txt> : null}
      {updater && info ? <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><View style={{ flex: 1 }}><Txt bold>Update by itself</Txt><Txt size={14} soft>{info.silent ? 'New versions install on Wi-Fi while Centric is closed.' : info.allowed ? 'This phone asks you before each update.' : 'Needs your OK once. Then, on Android 12 or newer, new versions install on Wi-Fi while Centric is closed.'}</Txt></View>
          <Switch accessibilityLabel="Update by itself" value={info.auto} onValueChange={v => { setInfo({ ...info, auto: v }); updater!.setAuto(v).catch(() => {}); }} /></View>
        {!info.allowed && !info.available ? <Btn title="Allow updates" kind="plain" onPress={() => updater!.openPermission()} /> : null}
      </> : null}
    </Card>
  );
}
