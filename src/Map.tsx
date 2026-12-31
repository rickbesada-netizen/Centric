import { Camera, GeoJSONSource, Layer, Map as GL, Marker, type CameraRef } from '@maplibre/maplibre-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { MAP_DARK, MAP_LIGHT } from './config';
import { ring } from './logic';
import type { MapProps } from './map-types';
import { PinView } from './Pin';

export function MapPane({ pins, circles, path, pathColor = '#0B7A75', focus, bottom = 0, dark, onPin, onMove }: MapProps) {
  const cam = useRef<CameraRef>(null), [ready, setReady] = useState(false);
  const padding = { top: 130, left: 50, right: 50, bottom: bottom + 50 };
  useEffect(() => {
    if (!ready) return;
    if (focus.bounds) cam.current?.fitBounds(focus.bounds, { padding, duration: 600 });
    else if (focus.center) cam.current?.easeTo({ center: [focus.center.lng, focus.center.lat], zoom: focus.zoom ?? 15, padding: onMove ? { top: 0, left: 0, right: 0, bottom: 0 } : padding, duration: 600 });
  }, [focus.key, ready]);
  const areas = useMemo(() => ({ type: 'FeatureCollection' as const, features: circles.map(c => ({ type: 'Feature' as const, properties: { color: c.color }, geometry: { type: 'Polygon' as const, coordinates: [ring(c.lat, c.lng, c.radius)] } })) }), [JSON.stringify(circles)]);
  const line = useMemo(() => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: (path ?? []).map(p => [p[1], p[0]]) } }), [path]);
  return (
    <GL style={StyleSheet.absoluteFill} mapStyle={dark ? MAP_DARK : MAP_LIGHT} touchPitch={false} logo={false} compass={false} attribution attributionPosition={{ bottom: bottom + 6, left: 8 }}
      onDidFinishLoadingMap={() => setReady(true)}
      onRegionDidChange={e => onMove?.({ lat: e.nativeEvent.center[1], lng: e.nativeEvent.center[0] })}>
      <Camera ref={cam} initialViewState={{ center: [145.02, -37.87], zoom: 10 }} />
      <GeoJSONSource id="areas" data={areas}>
        <Layer id="areas-fill" type="fill" paint={{ 'fill-color': ['get', 'color'], 'fill-opacity': 0.16 }} />
        <Layer id="areas-line" type="line" paint={{ 'line-color': ['get', 'color'], 'line-width': 1.5 }} />
      </GeoJSONSource>
      {path && path.length > 1 ? (
        <GeoJSONSource id="trail" data={line}>
          <Layer id="trail-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': pathColor, 'line-width': 5 }} />
        </GeoJSONSource>
      ) : null}
      {pins.map(p => (
        <Marker key={p.id} id={p.id} lngLat={[p.lng, p.lat]} anchor={p.small ? 'center' : 'bottom'} onPress={() => onPin?.(p.id)}>
          <PinView pin={p} />
        </Marker>
      ))}
    </GL>
  );
}
