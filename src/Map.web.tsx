// Browser version of the map, for checking screens during development.
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MAP_DARK, MAP_LIGHT } from './config';
import { ring } from './logic';
import type { MapProps } from './map-types';
import { PinView } from './Pin';

const blank = (dark: boolean) => ({ version: 8 as const, sources: {}, layers: [{ id: 'bg', type: 'background' as const, paint: { 'background-color': dark ? '#1b242c' : '#dfe6e4' } }] });
export function MapPane({ pins, circles, path, pathColor = '#0B7A75', focus, bottom = 0, dark, onPin, onMove }: MapProps) {
  const box = useRef<HTMLDivElement>(null), map = useRef<maplibregl.Map | null>(null), marks = useRef<Record<string, maplibregl.Marker>>({}), move = useRef(onMove);
  const [ready, setReady] = useState(false); move.current = onMove;
  useEffect(() => {
    let gone = false;
    (async () => {
      const url = dark ? MAP_DARK : MAP_LIGHT, style = await fetch(url).then(r => (r.ok ? r.json() : blank(dark))).catch(() => blank(dark));
      if (gone || !box.current) return;
      const m = new maplibregl.Map({ container: box.current, style, center: [145.02, -37.87], zoom: 10 });
      map.current = m; m.on('moveend', () => { const c = m.getCenter(); move.current?.({ lat: c.lat, lng: c.lng }); }); m.on('load', () => setReady(true));
    })();
    return () => { gone = true; map.current?.remove(); map.current = null; };
  }, []);
  useEffect(() => {
    const m = map.current; if (!ready || !m) return;
    const areas: any = { type: 'FeatureCollection', features: circles.map(c => ({ type: 'Feature', properties: { color: c.color }, geometry: { type: 'Polygon', coordinates: [ring(c.lat, c.lng, c.radius)] } })) };
    const line: any = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: (path ?? []).map(p => [p[1], p[0]]) } };
    if (!m.getSource('areas')) {
      m.addSource('areas', { type: 'geojson', data: areas }); m.addSource('trail', { type: 'geojson', data: line });
      m.addLayer({ id: 'af', type: 'fill', source: 'areas', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.16 } });
      m.addLayer({ id: 'al', type: 'line', source: 'areas', paint: { 'line-color': ['get', 'color'], 'line-width': 1.5 } });
      m.addLayer({ id: 'tl', type: 'line', source: 'trail', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': pathColor, 'line-width': 5 } });
    } else { (m.getSource('areas') as any).setData(areas); (m.getSource('trail') as any).setData(line); }
  }, [ready, JSON.stringify(circles), path]);
  useEffect(() => {
    const m = map.current; if (!ready || !m) return;
    const padding = { top: 130, left: 50, right: 50, bottom: bottom + 50 };
    if (focus.bounds) m.fitBounds(focus.bounds, { padding, duration: 0 }); else if (focus.center) m.easeTo({ center: [focus.center.lng, focus.center.lat], zoom: focus.zoom ?? 15, padding: onMove ? { top: 0, left: 0, right: 0, bottom: 0 } : padding, duration: 0 });
  }, [ready, focus.key]);
  if (ready && map.current) {
    for (const p of pins) {
      const k = marks.current[p.id];
      if (k) k.setLngLat([p.lng, p.lat]); else marks.current[p.id] = new maplibregl.Marker({ element: document.createElement('div'), anchor: p.small ? 'center' : 'bottom' }).setLngLat([p.lng, p.lat]).addTo(map.current);
    }
    for (const id of Object.keys(marks.current)) if (!pins.some(p => p.id === id)) { marks.current[id].remove(); delete marks.current[id]; }
  }
  return <><div ref={box} style={{ position: 'absolute', inset: 0 }} />{ready ? pins.map(p => createPortal(<div onClick={() => onPin?.(p.id)}><PinView pin={p} /></div>, marks.current[p.id].getElement(), p.id)) : null}</>;
}
