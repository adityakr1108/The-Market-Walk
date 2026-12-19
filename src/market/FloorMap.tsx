import { useState } from 'react';
import { ArrowDownToLine, MapPin, ScanLine, Search } from 'lucide-react';
import type { MarketProduct, MarketStore } from './marketTypes';
import { featureIslands } from './floorFeatures';

export function FloorMap({ store, area, onVisit, onFindProduct }: {
  store: MarketStore;
  area: string;
  onVisit: (id: string) => void;
  onFindProduct: (product: MarketProduct) => void;
}) {
  const [search, setSearch] = useState('');
  const points = [...store.rooms, ...featureIslands];
  const term = search.trim().toLocaleLowerCase();
  const areas = term ? points.filter(point => point.label.toLocaleLowerCase().includes(term)).slice(0, 5) : [];
  const products = term ? store.products.filter(product =>
    [product.name, product.brand, product.category].some(value => value.toLocaleLowerCase().includes(term))
  ).slice(0, 7) : [];
  const pinPosition = (x: number, z: number) => ({
    left: (50 + x * 5.5) + '%',
    top: (50 + z * 2.65) + '%',
  });

  return <div className="floor-map" aria-label="Choose a location on the mall floor">
    <div className="floor-map-search">
      <label><Search size={17} aria-hidden="true" />
        <input type="search" aria-label="Search departments or products" placeholder="Search departments or products"
          value={search} onChange={event => setSearch(event.target.value)} />
      </label>
      {term && <ul className="floor-map-results" aria-label="Matching locations and products">
        {areas.map(point => <li key={'area-' + point.id}>
          <button type="button" onClick={() => onVisit(point.id)}>{point.label}<small>Go to area</small></button>
        </li>)}
        {products.map(product => <li key={'product-' + product.id}>
          <button type="button" onClick={() => onFindProduct(product)}>{product.name}
            <small>{store.rooms.find(room => room.id === product.roomId)?.label ?? product.category} · Get directions</small>
          </button>
        </li>)}
        {!areas.length && !products.length && <li role="status">No matching departments or products.</li>}
      </ul>}
    </div>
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
