import { Ionicons } from '@expo/vector-icons';
import { createContext, useContext, useState, type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const light = { dark: false, bg: '#EEF2F3', card: '#FFFFFF', ink: '#17232E', soft: '#566775', line: '#D9E1E4', teal: '#0B7A75', onTeal: '#FFFFFF', tint: '#DDEFED', red: '#D7263D', redTint: '#FBE4E7' };
const dark: typeof light = { dark: true, bg: '#111A21', card: '#1B2730', ink: '#EAF0F2', soft: '#9DB0BC', line: '#2E3D48', teal: '#3FBDB4', onTeal: '#06201F', tint: '#1C3B3C', red: '#FF6276', redTint: '#43222A' };
export type Theme = typeof light;
export const themes = { light, dark };
export const ThemeCtx = createContext(light);
export const useTheme = () => useContext(ThemeCtx);
export type IconName = ComponentProps<typeof Ionicons>['name'];
export const COLORS = ['#0B7A75', '#B4552D', '#4059AD', '#8A4F7D', '#5B7B2A', '#A33B5E', '#7A5C1E', '#37474F'];

export function Txt({ children, size = 16, bold, soft, color, style, lines }: { children: ReactNode; size?: number; bold?: boolean; soft?: boolean; color?: string; style?: TextStyle; lines?: number }) {
  const t = useTheme();
  return <Text numberOfLines={lines} style={[{ fontSize: size, lineHeight: Math.round(size * 1.35), color: color ?? (soft ? t.soft : t.ink), fontWeight: bold ? '700' : '400' }, style]}>{children}</Text>;
}
/** Runs a job, shows a spinner while it does, and tells the person if it fails. */
export function useJob(): [boolean, (job: () => Promise<unknown>) => Promise<boolean>] {
  const [busy, setBusy] = useState(false);
  return [busy, async job => { setBusy(true); try { await job(); return true; } catch (e) { tell("That didn't work", e instanceof Error ? e.message : String(e)); return false; } finally { setBusy(false); } }];
}
export function tell(title: string, body?: string) { if (Platform.OS === 'web') console.warn(title, body); else Alert.alert(title, body); }
export function confirm(title: string, body: string, yes: string, go: () => void) {
  if (Platform.OS === 'web') return go();
  Alert.alert(title, body, [{ text: 'Cancel', style: 'cancel' }, { text: yes, style: 'destructive', onPress: go }]);
}
export function Btn({ title, icon, onPress, kind = 'main', busy, disabled, style }: { title: string; icon?: IconName; onPress: () => void; kind?: 'main' | 'plain' | 'white' | 'quiet'; busy?: boolean; disabled?: boolean; style?: ViewStyle }) {
  const t = useTheme();
  const [bg, fg] = { main: [t.teal, t.onTeal], plain: [t.tint, t.ink], white: ['#fff', '#7A0D1C'], quiet: ['transparent', t.red] }[kind];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} disabled={busy || disabled} onPress={onPress}
      style={({ pressed }) => [{ minHeight: 48, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, backgroundColor: bg, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.45 : pressed ? 0.75 : 1 }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={20} color={fg} /> : null}
      <Text style={{ color: fg, fontWeight: '700', fontSize: 16, textAlign: 'center', flexShrink: 1 }}>{title}</Text>
    </Pressable>
  );
}
export function Field({ label, ...p }: { label: string } & TextInputProps) {
  const t = useTheme();
  return <View style={{ gap: 6 }}><Txt size={14} bold>{label}</Txt><TextInput accessibilityLabel={label} placeholderTextColor={t.soft} {...p} style={{ minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: t.line, backgroundColor: t.card, color: t.ink, paddingHorizontal: 14, fontSize: 16 }} /></View>;
}
export function Pick<T extends string | number | null>({ options, value, onChange }: { options: [T, string][]; value: T; onChange: (v: T) => void }) {
  const t = useTheme();
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{options.map(([v, l]) => (
    <Pressable key={String(v)} accessibilityRole="radio" accessibilityState={{ selected: v === value }} onPress={() => onChange(v)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 22, borderWidth: 1.5, borderColor: v === value ? t.teal : t.line, backgroundColor: v === value ? t.tint : t.card }}><Txt size={15} bold={v === value}>{l}</Txt></Pressable>
  ))}</View>;
}
export function Dot({ name, color, size = 42, alarm }: { name: string; color: string; size?: number; alarm?: boolean }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: alarm ? '#D7263D' : color, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontWeight: '800', fontSize: size * 0.42 }}>{name.slice(0, 1).toUpperCase()}</Text></View>;
}
export function Row({ left, title, sub, right, onPress }: { left?: ReactNode; title: string; sub?: string; right?: ReactNode; onPress?: () => void }) {
  return (
    <Pressable disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} onPress={onPress} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8, opacity: pressed ? 0.6 : 1 })}>
      {left}<View style={{ flex: 1 }}><Txt bold>{title}</Txt>{sub ? <Txt size={14} soft>{sub}</Txt> : null}</View>{right}
    </Pressable>
  );
}
export function Card({ title, children }: { title?: string; children: ReactNode }) {
  const t = useTheme();
  return <View style={{ backgroundColor: t.card, borderRadius: 16, padding: 16, gap: 12 }}>{title ? <Txt size={18} bold>{title}</Txt> : null}{children}</View>;
}
export function Page({ title, children }: { title: string; children: ReactNode }) {
  const t = useTheme(), i = useSafeAreaInsets();
  return <ScrollView style={{ flex: 1, backgroundColor: t.bg }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingTop: i.top + 12, paddingBottom: 32, gap: 14 }}><Txt size={28} bold>{title}</Txt>{children}</ScrollView>;
}
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const t = useTheme(), i = useSafeAreaInsets();
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(8,16,22,.45)' }]} />
        <View style={{ backgroundColor: t.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '86%' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, paddingBottom: 4 }}><Txt size={21} bold style={{ flex: 1 }}>{title}</Txt>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={12}><Ionicons name="close" size={26} color={t.soft} /></Pressable></View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: i.bottom + 20, gap: 14 }}>{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
export const Icon = ({ name, size = 22, color }: { name: IconName; size?: number; color?: string }) => <Ionicons name={name} size={size} color={color ?? useTheme().ink} />;
