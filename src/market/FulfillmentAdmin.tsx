import { useState } from 'react';
import type { FormEvent } from 'react';
import { MapPin, Plus, Tag } from 'lucide-react';
import { marketRequest } from './marketTypes';
import { rupees } from './commerce';

interface Zone { prefix: string; fee: number; days: number; active: boolean }
interface Coupon { code: string; kind: 'percent' | 'fixed'; value: number; minimum: number; active: boolean }
export interface FulfillmentSettings { zones: Zone[]; coupons: Coupon[] }

const emptyZone: Zone = { prefix: '', fee: 0, days: 3, active: true };
const emptyCoupon: Coupon = { code: '', kind: 'percent', value: 10, minimum: 0, active: true };

export default function FulfillmentAdmin({ settings, busy, run, refresh }: {
  settings: FulfillmentSettings;
  busy: boolean;
  run: (operation: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
}) {
  const [zone, setZone] = useState<Zone>();
  const [offer, setOffer] = useState<Coupon>();

  function save(event: FormEvent<HTMLFormElement>, path: string, body: Zone | Coupon, close: () => void) {
    event.preventDefault();
    void run(async () => {
      await marketRequest(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      await refresh();
      close();
    });
  }

  return <div className="operator-settings-grid">
    <section className="operator-card" aria-labelledby="operator-delivery-title">
      <div className="operator-panel-heading">
        <h2 id="operator-delivery-title"><MapPin size={19} />Delivery zones</h2>
        <button type="button" className="operator-secondary" disabled={busy} onClick={() => setZone(emptyZone)}><Plus size={16} />New zone</button>
      </div>
      <p className="operator-panel-note">Delivery uses the longest active prefix matching the customer’s PIN.</p>
      {zone && <form className="market-admin-form" onSubmit={event => save(event,'operator/delivery-zones',zone,() => setZone(undefined))}>
        <label>PIN prefix<input required pattern="[1-9][0-9]{2,5}" inputMode="numeric" value={zone.prefix} onChange={e => setZone({ ...zone, prefix:e.target.value })} /></label>
        <label>Delivery fee (₹)<input required type="number" min="0" max="10000" step=".01" value={zone.fee/100} onChange={e => setZone({ ...zone, fee:Math.round(Number(e.target.value)*100) })} /></label>
        <label>Estimated days<input required type="number" min="1" max="60" value={zone.days} onChange={e => setZone({ ...zone, days:Number(e.target.value) })} /></label>
        <label>Status<select value={String(zone.active)} onChange={e => setZone({ ...zone, active:e.target.value==='true' })}><option value="true">Active</option><option value="false">Inactive</option></select></label>
        <div className="market-admin-actions">
          <button className="market-primary" type="submit" disabled={busy}>Save zone</button>
          <button className="market-back" type="button" disabled={busy} onClick={() => setZone(undefined)}>Cancel</button>
        </div>
      </form>}
      <ul className="operator-settings-list">
        {settings.zones.map(item => <li key={item.prefix}>
          <span><strong>{item.prefix}</strong><small>{rupees.format(item.fee / 100)} · {item.days} {item.days === 1 ? 'day' : 'days'}</small></span>
          <span className="operator-order-badge" data-setting-active={item.active}>{item.active ? 'Active' : 'Inactive'}</span>
          <button className="operator-secondary" type="button" aria-label={'Edit delivery zone ' + item.prefix} disabled={busy} onClick={() => setZone(item)}>Edit</button>
        </li>)}
      </ul>
      {!settings.zones.length && <p className="operator-order-empty">No delivery zones yet.</p>}
    </section>
    <section className="operator-card" aria-labelledby="operator-coupon-title">
      <div className="operator-panel-heading">
        <h2 id="operator-coupon-title"><Tag size={19} />Coupons</h2>
        <button type="button" className="operator-secondary" disabled={busy} onClick={() => setOffer(emptyCoupon)}><Plus size={16} />New coupon</button>
      </div>
      <p className="operator-panel-note">Customers can use one coupon on merchandise at checkout.</p>
      {offer && <form className="market-admin-form" onSubmit={event => save(event,'operator/coupons',offer,() => setOffer(undefined))}>
        <label>Coupon code<input required maxLength={24} value={offer.code} onChange={e => setOffer({ ...offer, code:e.target.value.toUpperCase() })} /></label>
        <label>Discount type<select value={offer.kind} onChange={e => setOffer({ ...offer, kind:e.target.value==='fixed'?'fixed':'percent',value:e.target.value==='fixed'?1000:10 })}><option value="percent">Percentage</option><option value="fixed">Fixed amount (₹)</option></select></label>
        <label>Discount value<input required type="number" min={offer.kind==='fixed'?'.01':'1'} max={offer.kind==='fixed'?'10000':'100'} step={offer.kind==='fixed'?'.01':'1'} value={offer.kind==='fixed'?offer.value/100:offer.value} onChange={e => setOffer({ ...offer, value:Math.round(Number(e.target.value)*(offer.kind==='fixed'?100:1)) })} /></label>
        <label>Minimum merchandise subtotal (₹)<input required type="number" min="0" max="10000000" step=".01" value={offer.minimum/100} onChange={e => setOffer({ ...offer, minimum:Math.round(Number(e.target.value)*100) })} /></label>
        <label>Status<select value={String(offer.active)} onChange={e => setOffer({ ...offer, active:e.target.value==='true' })}><option value="true">Active</option><option value="false">Inactive</option></select></label>
        <div className="market-admin-actions">
          <button className="market-primary" type="submit" disabled={busy}>Save coupon</button>
          <button className="market-back" type="button" disabled={busy} onClick={() => setOffer(undefined)}>Cancel</button>
        </div>
      </form>}
      <ul className="operator-settings-list">
        {settings.coupons.map(item => <li key={item.code}>
          <span><strong>{item.code}</strong><small>{item.kind === 'fixed' ? rupees.format(item.value / 100) : item.value + '%'} off
            {item.minimum > 0 && ' · Min. ' + rupees.format(item.minimum / 100)}</small></span>
          <span className="operator-order-badge" data-setting-active={item.active}>{item.active ? 'Active' : 'Inactive'}</span>
          <button className="operator-secondary" type="button" aria-label={'Edit coupon ' + item.code} disabled={busy} onClick={() => setOffer(item)}>Edit</button>
        </li>)}
      </ul>
      {!settings.coupons.length && <p className="operator-order-empty">No coupons yet.</p>}
    </section>
  </div>;
}
