import { Text, View } from 'react-native';
import type { Pin } from './map-types';

export function PinView({ pin }: { pin: Pin }) {
  if (pin.small) return <View style={{ minWidth: 26, height: 26, borderRadius: 13, paddingHorizontal: 6, backgroundColor: pin.color, borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>{pin.label}</Text></View>;
  const color = pin.alarm ? '#D7263D' : pin.color;
  return (
    <View style={{ alignItems: 'center', opacity: pin.faded ? 0.6 : 1 }}>
      <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: color, borderWidth: 3, borderColor: '#fff', borderStyle: pin.area ? 'dashed' : 'solid', alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#fff', fontWeight: '800', fontSize: pin.alarm ? 13 : 18 }}>{pin.alarm ? 'SOS' : pin.label.slice(0, 1).toUpperCase()}</Text>
      </View>
      <View style={{ width: 0, height: 0, marginTop: -2, borderLeftWidth: 7, borderRightWidth: 7, borderTopWidth: 9, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: '#fff' }} />
    </View>
  );
}
