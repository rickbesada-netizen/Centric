import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { CLOUD_KEY, CLOUD_URL } from './config';
import { demo } from './demo';
import type { Drive, Ev, TrailPt } from './logic';

export type Mode = 'exact' | 'area' | 'off';
export type Member = { id: string; name: string; color: string; admin: boolean; mode: Mode; until: string | null; sos: boolean; at: string | null; lat: number | null; lng: number | null; acc: number | null; speed: number | null; battery: number | null; charging: boolean | null; place: string | null };
export type Place = { id: string; name: string; lat: number; lng: number; radius: number };
export type Timer = { id: string; user_id: string; label: string; due: string; late: boolean };
export type State = { circle: { id: string; name: string; speed_limit: number | null; admin: boolean }; members: Member[]; places: Place[]; timers: Timer[]; events: Ev[] };
export type Home = { me: { id: string; name: string; color: string; sos: boolean } | null; circles: { id: string; name: string }[]; last_event: number };
export type Trail = { points: TrailPt[]; drives: Drive[] };

export const hasCloud = !!(CLOUD_URL && CLOUD_KEY);
export const cloud = hasCloud ? createClient(CLOUD_URL, CLOUD_KEY, { auth: { storage: AsyncStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } }) : null;

let demoOn = false;
export const setDemo = (on: boolean) => { demoOn = on; };
export const isDemo = () => demoOn;

/** Calls one of the hm_ functions, on the real database or the made-up one. */
export async function rpc<T = void>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  if (demoOn) return demo(name, args) as T;
  if (!cloud) throw new Error('The app is not connected yet');
  const { data, error } = await cloud.rpc(name, args);
  if (error) throw new Error(/fetch|network/i.test(error.message) ? 'No connection. Try again in a moment.' : error.message);
  return data as T;
}
