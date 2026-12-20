import { useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { PremiumOrderDetails } from './PremiumOrderDetails';
import { money, type PremiumOrder } from './marketTypes';

const premiumStatuses = {
  pending: 'Payment pending',
  active: 'Active',
  scheduled: 'Renewal scheduled',
  expired: 'Expired',
} as const;
const filters = ['all', 'pending', 'active', 'scheduled', 'expired'] as const;
const planNames = { '30-days': '30 days', '6-months': '6 months', '1-year': '1 year', legacy: 'Legacy Premium' };

export default function OperatorPremiumOrders({ orders, busy, confirmPayment }: {
  orders: PremiumOrder[];
  busy: boolean;
  confirmPayment: (path: string) => void;
}) {
  const [filter, setFilter] = useState<(typeof filters)[number]>('all');
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const counts = { all: orders.length, pending: 0, active: 0, scheduled: 0, expired: 0 };
  for (const order of orders) counts[order.status]++;
  const visible = orders.filter(order => (filter === 'all' || order.status === filter) &&
    (!query || order.name?.toLowerCase().includes(query) || order.reference.toLowerCase().includes(query)));

  return <section className="operator-card operator-orders" aria-label="Premium orders">
    <div className="operator-order-filters" role="group" aria-label="Filter by Premium status">
      {filters.map(key => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>
        <span>{key === 'all' ? 'All plans' : premiumStatuses[key]}</span><strong>{counts[key]}</strong>
      </button>)}
    </div>
    <div className="operator-order-toolbar">
      <p role="status">{visible.length} {visible.length === 1 ? 'order' : 'orders'}</p>
      <label className="operator-order-search"><Search size={17} aria-hidden="true" />
        <input type="search" aria-label="Search Premium customers or references" placeholder="Search name or reference"
          value={search} onChange={event => setSearch(event.target.value)} />
      </label>
    </div>
    {!visible.length ? <p className="operator-order-empty">{orders.length ? 'No Premium orders match these filters.' : 'No Premium orders yet.'}</p> :
      <div className="operator-order-list">
        {visible.map(order => <details className="operator-order" data-stage={order.status} key={order.reference}>
          <summary className="operator-order-summary">
            <span className="operator-order-reference"><strong>{order.name || 'Customer'}</strong><small>{planNames[order.plan]}</small></span>
            <span className="operator-order-progress"><span className="operator-order-badge">{premiumStatuses[order.status]}</span></span>
            <span className="operator-order-total"><strong>{money(order.amount, 'INR', 'en-IN')}</strong></span>
            <ChevronDown className="operator-order-chevron" size={19} aria-hidden="true" />
          </summary>
          <div className="operator-premium-details"><PremiumOrderDetails order={order} /></div>
          {order.status === 'pending' && <div className="operator-order-actions">
            <button className="market-basket-button" type="button" disabled={busy}
              onClick={() => confirmPayment('memberships/' + order.reference)}>Confirm Premium payment</button>
          </div>}
        </details>)}
      </div>}
  </section>;
}
