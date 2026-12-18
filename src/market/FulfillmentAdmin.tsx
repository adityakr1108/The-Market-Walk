import { useState } from 'react';
import type { FormEvent } from 'react';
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
  const [zone, setZone] = useState(emptyZone);
  const [offer, setOffer] = useState(emptyCoupon);

  function save(event: FormEvent<HTMLFormElement>, path: string, body: Zone | Coupon) {
    event.preventDefault();
    void run(async () => {
      await marketRequest(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      await refresh();
    });
  }

  return <section className="operator-card grid gap-6 lg:grid-cols-2">
    <div>
      <h2 className="font-semibold">Delivery zones</h2>
      <p className="text-sm">A PIN uses the longest active matching prefix. Only configured areas can place delivery orders.</p>
      <form className="market-admin-form" onSubmit={event => save(event,'operator/delivery-zones',zone)}>
        <label>PIN prefix<input required pattern="[1-9][0-9]{2,5}" inputMode="numeric" value={zone.prefix} onChange={e => setZone({ ...zone, prefix:e.target.value })} /></label>
        <label>Delivery fee (₹)<input required type="number" min="0" max="10000" step=".01" value={zone.fee/100} onChange={e => setZone({ ...zone, fee:Math.round(Number(e.target.value)*100) })} /></label>
        <label>Estimated days<input required type="number" min="1" max="60" value={zone.days} onChange={e => setZone({ ...zone, days:Number(e.target.value) })} /></label>
        <label>Status<select value={String(zone.active)} onChange={e => setZone({ ...zone, active:e.target.value==='true' })}><option value="true">Active</option><option value="false">Inactive</option></select></label>
        <div className="market-admin-actions">
          <button className="market-primary" type="submit" disabled={busy}>Save zone</button>
          <button className="market-back" type="button" onClick={() => setZone(emptyZone)}>New zone</button>
        </div>
      </form>
      {settings.zones.map(item => <button className="market-item mb-2" key={item.prefix} type="button" onClick={() => setZone(item)}>
        <span>{item.prefix} · {rupees.format(item.fee/100)} · {item.days} days</span><small>{item.active ? 'Active' : 'Inactive'}</small>
      </button>)}
    </div>
    <div>
      <h2 className="font-semibold">Coupons</h2>
      <p className="text-sm">Customers can apply one code to merchandise at checkout.</p>
      <form className="market-admin-form" onSubmit={event => save(event,'operator/coupons',offer)}>
        <label>Coupon code<input required maxLength={24} value={offer.code} onChange={e => setOffer({ ...offer, code:e.target.value.toUpperCase() })} /></label>
        <label>Discount type<select value={offer.kind} onChange={e => setOffer({ ...offer, kind:e.target.value==='fixed'?'fixed':'percent',value:e.target.value==='fixed'?1000:10 })}><option value="percent">Percentage</option><option value="fixed">Fixed amount (₹)</option></select></label>
        <label>Discount value<input required type="number" min={offer.kind==='fixed'?'.01':'1'} max={offer.kind==='fixed'?'10000':'100'} step={offer.kind==='fixed'?'.01':'1'} value={offer.kind==='fixed'?offer.value/100:offer.value} onChange={e => setOffer({ ...offer, value:Math.round(Number(e.target.value)*(offer.kind==='fixed'?100:1)) })} /></label>
        <label>Minimum merchandise subtotal (₹)<input required type="number" min="0" max="10000000" step=".01" value={offer.minimum/100} onChange={e => setOffer({ ...offer, minimum:Math.round(Number(e.target.value)*100) })} /></label>
        <label>Status<select value={String(offer.active)} onChange={e => setOffer({ ...offer, active:e.target.value==='true' })}><option value="true">Active</option><option value="false">Inactive</option></select></label>
        <div className="market-admin-actions">
          <button className="market-primary" type="submit" disabled={busy}>Save coupon</button>
          <button className="market-back" type="button" onClick={() => setOffer(emptyCoupon)}>New coupon</button>
        </div>
      </form>
      {settings.coupons.map(item => <button className="market-item mb-2" key={item.code} type="button" onClick={() => setOffer(item)}>
        <span>{item.code} · {item.kind==='fixed'?rupees.format(item.value/100):item.value+'%'}</span><small>{item.active ? 'Active' : 'Inactive'}</small>
      </button>)}
    </div>
  </section>;
}
