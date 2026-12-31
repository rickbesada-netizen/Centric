import * as Application from 'expo-application';
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

export type UpdateInfo = { version: number; available: number; allowed: boolean; silent: boolean; auto: boolean };
export type InstallState = 'asking' | 'cancelled' | 'failed' | 'reinstall';
type Native = { info(): Promise<UpdateInfo>; check(): Promise<UpdateInfo>; install(): Promise<void>; setAuto(on: boolean): Promise<void>; setBusy(on: boolean): Promise<void>; setSharing(on: boolean, title: string, body: string): Promise<void>; openPermission(): Promise<void>; addListener(name: 'state', f: (e: { state: InstallState }) => void): { remove(): void } };
/** Android only. An iPhone does not let an app replace itself, so there we can only say that a new version exists. */
export const updater = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('CentricUpdater') : null;
export const canCheck = !!updater || Platform.OS === 'ios';

export async function checkUpdate(): Promise<UpdateInfo> {
  if (updater) return updater.check();
  const r = await fetch('https://api.github.com/repos/rickbesada-netizen/Centric/releases/latest');
  if (!r.ok) throw new Error('No answer');
  const newest = +(/^v(\d+)$/.exec((await r.json()).tag_name)?.[1] ?? 0), version = +(Application.nativeBuildVersion ?? 0);
  return { version, available: newest > version ? newest : 0, allowed: false, silent: false, auto: false };
}
