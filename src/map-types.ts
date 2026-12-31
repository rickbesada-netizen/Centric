export type Pin = { id: string; lat: number; lng: number; color: string; label: string; faded?: boolean; alarm?: boolean; area?: boolean; small?: boolean };
export type Circle = { id: string; lat: number; lng: number; radius: number; name?: string; color: string };
export type Focus = { key: string; bounds?: [number, number, number, number]; center?: { lat: number; lng: number }; zoom?: number };
export type MapProps = { pins: Pin[]; circles: Circle[]; path?: [number, number][]; pathColor?: string; focus: Focus; bottom?: number; dark: boolean; onPin?: (id: string) => void; onMove?: (c: { lat: number; lng: number }) => void };
