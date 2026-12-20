import { useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { DeliveryDetails, PriceBreakdown } from './FulfillmentFields';
import { deliveryLabels, money } from './marketTypes';
import type { Receipt } from './marketTypes';

const stages = {
  pending: 'Payment pending',
  processing: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
} as const;
type Stage = keyof typeof stages;
const filters = ['all', 'pending', 'processing', 'completed', 'cancelled'] as const;
const nextDelivery = { pending: 'packed', packed: 'out_for_delivery', out_for_delivery: 'delivered', delivered: undefined } as const;
const orderDate = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
});

function describeOrder(order: Receipt): { stage: Stage; progress: string } {
  if (order.cancelledAt) return { stage: 'cancelled', progress: '' };
  if (!order.customerOrder && order.method === 'cash') return { stage: 'completed', progress: 'Counter sale' };
  if (order.deliveryStatus === 'delivered' || order.pickupStatus === 'collected') {
    return { stage: 'completed', progress: order.deliveryStatus === 'delivered' ? 'Delivered' : 'Collected' };
  }
  const progress = order.deliveryStatus && order.deliveryStatus !== 'pending' ? deliveryLabels[order.deliveryStatus]
    : order.pickupStatus === 'ready' ? 'Ready for pickup' : '';
  if (!order.paidAt && order.customerOrder) {
    return { stage: 'pending', progress: progress || (order.method === 'cod' ? 'Cash on delivery' : 'Pay at counter') };
  }
  return { stage: 'processing', progress: progress || (order.paidAt ? 'Paid · Awaiting fulfillment' : 'Receipt recorded') };
}

export default function OperatorOrders({ receipts, locale, busy, confirmPayment, updateOrder }: {
  receipts: Receipt[];
  locale: string;
  busy: boolean;
  confirmPayment: (path: string) => void;
  updateOrder: (id: string, action: string, status?: string) => void;
}) {
  const [filter, setFilter] = useState<(typeof filters)[number]>('all');
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const counts = { all: receipts.length, pending: 0, processing: 0, completed: 0, cancelled: 0 };
  const orders = receipts.map(order => {
    const status = describeOrder(order);
    counts[status.stage]++;
    return { order, ...status };
  });
  const visibleOrders = orders.filter(({ order, stage }) =>
    (filter === 'all' || filter === stage) &&
    (!query || (order.number || order.id).toLowerCase().includes(query) ||
      order.items.some(item => item.name.toLowerCase().includes(query))),
  );

  return <section className="operator-card operator-orders" aria-label="Recent orders">
    <div className="operator-order-filters" role="group" aria-label="Filter by order status">
      {filters.map(key => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>
        <span>{key === 'all' ? 'All orders' : stages[key]}</span><strong>{counts[key]}</strong>
      </button>)}
    </div>
    <div className="operator-order-toolbar">
      <p role="status">{visibleOrders.length} {visibleOrders.length === 1 ? 'order' : 'orders'}</p>
      <label className="operator-order-search"><Search size={17} aria-hidden="true" />
        <input type="search" aria-label="Search receipts or items" placeholder="Search receipts or items"
          value={search} onChange={event => setSearch(event.target.value)} />
      </label>
    </div>
    {visibleOrders.length === 0 ? <p className="operator-order-empty">{receipts.length ? 'No orders match these filters.' : 'No orders yet.'}</p> :
      <div className="operator-order-list">
        {visibleOrders.map(({ order, stage, progress }) => {
          const delivery = !order.cancelledAt && order.deliveryStatus && nextDelivery[order.deliveryStatus];
          const pickup = !order.cancelledAt && order.method === 'counter' && order.paidAt && order.pickupStatus !== 'collected'
            ? order.pickupStatus === 'ready' ? 'collected' : 'ready' : undefined;
          const unpaid = stage === 'pending';
          const number = order.number || order.id.slice(0, 8).toUpperCase();
          const units = order.items.reduce((count, line) => count + line.quantity, 0);
          return <details className="operator-order" data-stage={stage} key={order.id}>
            <summary className="operator-order-summary">
              <span className="operator-order-reference">
                <strong>{number}</strong>
                <time dateTime={order.createdAt}>{orderDate.format(new Date(order.createdAt))} IST</time>
              </span>
              <span className="operator-order-progress">
                <span className="operator-order-badge">{stages[stage]}</span>
                {progress && <small>{progress}</small>}
              </span>
              <span className="operator-order-total">
                <strong>{money(order.total, order.currency, locale)}</strong>
                <small>{units} {units === 1 ? 'item' : 'items'}</small>
              </span>
              <ChevronDown className="operator-order-chevron" size={19} aria-hidden="true" />
            </summary>
            <div className="operator-order-body">
              <div>
                <h3>Items</h3>
                <ul>{order.items.map(line => <li key={line.productId}>
                  <span>{line.quantity} × {line.name}</span>
                  <span>{money(line.unitPrice, order.currency, locale)} each</span>
                </li>)}</ul>
                {order.method === 'cash' && <p>Cash {money(order.tendered, order.currency, locale)} · Change {money(order.change, order.currency, locale)}</p>}
                {order.paidAt && order.customerOrder && <p>Paid on {orderDate.format(new Date(order.paidAt))} IST</p>}
                {order.cancelledAt && <p>Cancelled on {orderDate.format(new Date(order.cancelledAt))} IST</p>}
                <DeliveryDetails order={order} />
              </div>
              <PriceBreakdown order={order} />
            </div>
            <div className="market-admin-actions operator-order-actions">
              {unpaid && (order.method !== 'cod' || order.deliveryStatus === 'out_for_delivery') &&
                <button type="button" className="market-basket-button" disabled={busy}
                  onClick={() => confirmPayment('orders/' + order.id)}>Confirm payment</button>}
              {pickup && <button type="button" className="market-basket-button" disabled={busy}
                onClick={() => updateOrder(order.id, 'pickup', pickup)}>{pickup === 'ready' ? 'Mark ready for pickup' : 'Mark collected'}</button>}
              {delivery && <button type="button" className="market-basket-button" disabled={busy || (delivery === 'delivered' && !order.paidAt)}
                onClick={() => updateOrder(order.id, 'delivery', delivery)}>Mark {deliveryLabels[delivery].toLowerCase()}</button>}
              {unpaid && order.deliveryStatus !== 'out_for_delivery' && order.deliveryStatus !== 'delivered' &&
                <button type="button" className="operator-order-cancel" disabled={busy}
                  onClick={() => updateOrder(order.id, 'cancel')}>Cancel order</button>}
            </div>
          </details>;
        })}
      </div>}
  </section>;
}
