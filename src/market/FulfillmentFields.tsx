import { useId } from 'react';
import type { Fulfillment, MarketQuote, Receipt } from './marketTypes';
import { deliveryLabels } from './marketTypes';
import { rupees } from './commerce';
import './fulfillment.css';

export interface FulfillmentDraft extends Fulfillment {
  delivery: boolean;
}

export const pickupDraft: FulfillmentDraft = { delivery: false, pin: '', address: '', coupon: '' };

export function toFulfillment(draft: FulfillmentDraft): Fulfillment {
  return {
    pin: draft.delivery ? draft.pin.trim() : '',
    address: draft.delivery ? draft.address.trim() : '',
    coupon: draft.coupon.trim().toUpperCase(),
  };
}

export function needsFulfillmentUpdate(draft: FulfillmentDraft, applied: Fulfillment) {
  const value = toFulfillment(draft);
  return (draft.delivery && !value.pin) || value.pin !== applied.pin || value.address !== applied.address || value.coupon !== applied.coupon;
}

export function FulfillmentFields({ draft, onChange, apply, busy, changed }: {
  draft: FulfillmentDraft;
  onChange: (draft: FulfillmentDraft) => void;
  apply: (draft: Fulfillment) => void;
  busy: boolean;
  changed: boolean;
}) {
  const id = useId();
  const validAddress = /^[1-9][0-9]{5}$/.test(draft.pin.trim()) && draft.address.trim().length >= 10;
  return <fieldset className="market-fulfillment" disabled={busy}>
    <legend>Delivery and discounts</legend>
    <div className="market-fulfillment-options">
      <label><input type="radio" name={id} checked={!draft.delivery} onChange={() => onChange({ ...draft, delivery: false })} /> Pickup</label>
      <label><input type="radio" name={id} checked={draft.delivery} onChange={() => onChange({ ...draft, delivery: true })} /> Home delivery</label>
    </div>
    {draft.delivery ? <>
      <label>Delivery PIN<input autoComplete="postal-code" inputMode="numeric" maxLength={6} value={draft.pin} onChange={event => onChange({ ...draft, pin: event.target.value })} /></label>
      <label>Delivery address<textarea autoComplete="street-address" maxLength={400} rows={3} placeholder="House or flat, street, locality, city and state" value={draft.address} onChange={event => onChange({ ...draft, address: event.target.value })} /></label>
      <p>Pay cash on delivery. Enter a complete address and six-digit PIN to check availability.</p>
    </> : <p>Collect your order at The Market Walk billing counter.</p>}
    <label>Coupon code<input maxLength={24} value={draft.coupon} onChange={event => onChange({ ...draft, coupon: event.target.value })} autoComplete="off" /></label>
    <button className="market-fulfillment-apply" type="button" disabled={!changed || (draft.delivery && !validAddress)} onClick={() => apply(toFulfillment(draft))}>Apply delivery and discount</button>
  </fieldset>;
}

export function PriceBreakdown({ order }: { order: MarketQuote | Receipt | undefined }) {
  const pricing = order?.pricing;
  return <dl className="market-price-breakdown">
    <div><dt>Subtotal</dt><dd>{order ? rupees.format((pricing?.subtotal ?? order.total)/100) : '—'}</dd></div>
    <div><dt>{pricing?.pin ? 'Delivery' : 'Pickup'}</dt><dd>{order ? pricing?.deliveryFee ? rupees.format(pricing.deliveryFee/100) : 'Free' : '—'}</dd></div>
    {pricing?.coupon && <div><dt>Discount ({pricing.coupon})</dt><dd>−{rupees.format(pricing.discount/100)}</dd></div>}
    {Boolean(pricing?.premiumDiscount) && <div><dt>Premium discount (10%)</dt><dd>−{rupees.format(pricing.premiumDiscount/100)}</dd></div>}
    {pricing?.deliveryDays && <div><dt>Estimated delivery</dt><dd>{pricing.deliveryDays} {pricing.deliveryDays === 1 ? 'day' : 'days'}</dd></div>}
    <div><dt>Total</dt><dd>{order ? rupees.format(order.total/100) : '—'}</dd></div>
  </dl>;
}

export function DeliveryDetails({ order }: { order: Receipt }) {
  if (!order.deliveryStatus || order.cancelledAt) return null;
  return <div className="market-delivery-details">
    <strong>{deliveryLabels[order.deliveryStatus]}</strong>
    {order.pricing?.recipient && <p>{order.pricing.recipient}{order.pricing.mobile && <> · {order.pricing.mobile}</>}</p>}
    <p>{order.pricing?.address} · PIN {order.pricing?.pin}</p>
  </div>;
}
