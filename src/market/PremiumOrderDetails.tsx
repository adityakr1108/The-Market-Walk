import { money, type PremiumOrder } from './marketTypes';

const planLabels = {
  '30-days': '30 days',
  '6-months': '6 months',
  '1-year': '1 year',
  legacy: 'Legacy Premium',
};

const statusLabels = {
  pending: 'Payment due',
  active: 'Active',
  scheduled: 'Renewal scheduled',
  expired: 'Expired',
};

const indiaTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
});

function OrderTime({ value }: { value: string }) {
  return <time dateTime={value}>{indiaTime.format(new Date(value))} IST</time>;
}

export function PremiumOrderDetails({ order }: { order: PremiumOrder }) {
  return <>
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <strong>{planLabels[order.plan]}</strong>
      <span>{money(order.amount, 'INR', 'en-IN')}</span>
      <span className="text-sm text-muted-foreground">{statusLabels[order.status]}</span>
    </div>
    <dl className="mt-2 space-y-1 text-sm">
      <div><dt className="inline font-medium">Reference </dt><dd className="inline break-all">{order.reference}</dd></div>
      {order.requestedAt && <div><dt className="inline font-medium">Requested </dt><dd className="inline"><OrderTime value={order.requestedAt} /></dd></div>}
      <div><dt className="inline font-medium">Starts </dt><dd className="inline">
        {order.startsAt ? <OrderTime value={order.startsAt} /> : 'After staff confirm payment'}
      </dd></div>
      {order.startsAt && <div><dt className="inline font-medium">Ends </dt><dd className="inline">
        {order.endsAt ? <OrderTime value={order.endsAt} /> : 'No expiry on this membership'}
      </dd></div>}
    </dl>
  </>;
}
