import { ArrowDownToLine, MapPin, ScanLine } from 'lucide-react';
import type { MarketStore } from './marketTypes';
import { featureIslands } from './floorFeatures';

export function FloorMap({ store, area, onVisit }: { store: MarketStore; area: string; onVisit: (id: string) => void }) {
  const points = [...store.rooms, ...featureIslands];
  const pinPosition = (x: number, z: number) => ({
    left: (50 + x * 5.5) + '%',
    top: (50 + z * 2.65) + '%',
  });

  return <div className="floor-map" aria-label="Choose a location on the mall floor">
    <div className="floor-map-plan">
      {points.map(point => <button key={point.id} type="button" style={pinPosition(point.x, point.z)}
        aria-current={area === point.id ? 'location' : undefined} onClick={() => onVisit(point.id)}>
        <MapPin size={15} aria-hidden="true" style={{ color: point.color }} /><span>{point.label}</span>
      </button>)}
      <button type="button" className="floor-map-destination" style={pinPosition(store.billingPoint.x, store.billingPoint.z)}
        aria-current={area === 'billing' ? 'location' : undefined} onClick={() => onVisit('billing')}><ScanLine size={16} aria-hidden="true" /> Checkout</button>
      <button type="button" className="floor-map-destination" style={pinPosition(0, 13)}
        aria-current={area === 'floor' ? 'location' : undefined} onClick={() => onVisit('floor')}><ArrowDownToLine size={16} aria-hidden="true" /> Entrance</button>
    </div>
  </div>;
}
