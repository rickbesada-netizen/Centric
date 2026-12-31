import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext } from 'react';
import type { UpdateInfo } from './update';
import { rpc, type Home, type State } from './api';

export type Tab = 'map' | 'feed' | 'trail' | 'me';
export type Store = { home: Home; state: State; me: string; tab: Tab; go: (t: Tab, who?: string) => void; trailWho: string; update: UpdateInfo | null; now: number; stale: boolean;
  act: (name: string, args?: Record<string, unknown>) => Promise<void>; choose: (circle: string) => void; reloadHome: () => Promise<void>; signOut: () => Promise<void>; sos: () => void };
export const StoreCtx = createContext<Store>(null as unknown as Store);
export const useStore = () => useContext(StoreCtx);

export type Prefs = { emergency: string; contacts: string };
export const loadPrefs = async (): Promise<Prefs> => ({ emergency: '000', contacts: '', ...JSON.parse((await AsyncStorage.getItem('centric.prefs')) ?? '{}') });
export const savePrefs = (p: Prefs) => AsyncStorage.setItem('centric.prefs', JSON.stringify(p));
export { rpc };
