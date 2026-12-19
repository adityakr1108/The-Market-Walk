import { Link, useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { Minus, Plus, Printer, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CustomerAccess } from './CustomerAccess';
import { rupees, setQuantity } from './commerce';
import { useCheckout } from './useCheckout';
import { DeliveryDetails, FulfillmentFields, needsFulfillmentUpdate, pickupDraft, PriceBreakdown } from './FulfillmentFields';

export default function Checkout() {
  const [params] = useSearchParams();
  const fromMall = params.get('from') === 'mall';
  const { catalog, account, units, lineItems, missing, current, receipt, problem, storefrontIssue, recoveringQuote, busy, checkout, refreshQuote, fulfillment, applyFulfillment } = useCheckout();
  const [draft,setDraft] = useState(pickupDraft);
  const needsUpdate = needsFulfillmentUpdate(draft,fulfillment);
  const customer = account.data;

  return <div className="store-page">
    <header className="store-title"><h1>{receipt ? 'Order receipt' : 'Cart'}</h1><p>{receipt ? receipt.method === 'cod' ? 'Pay when your order arrives.' : 'Pay at the counter using your receipt number.' : 'Review your items and sign in to complete billing.'}</p></header>
    {receipt ? <Card className="galaxy-card max-w-2xl market-checkout-receipt">
      <CardHeader><CardTitle>{receipt.number}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p>{customer?.name} · {receipt.method === 'cod' ? 'Cash on delivery' : 'Payment due at counter'}</p>
        <DeliveryDetails order={receipt} />
        {receipt.items.map(line => <div key={line.productId} className="flex justify-between gap-3 border-b pb-2"><span>{line.quantity} × {line.name}</span><strong>{rupees.format(line.unitPrice * line.quantity / 100)}</strong></div>)}
        <PriceBreakdown order={receipt} />
        <Button className="market-receipt-print" onClick={() => window.print()}><Printer size={16} /> Print receipt</Button>
        <Link className="ml-4 underline" to={fromMall ? '/mall' : '/shop'}>Continue shopping</Link>
      </CardContent>
    </Card> : <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(19rem,24rem)] lg:gap-7">
      <div className="min-w-0 space-y-4">
        {catalog.isPending && <p role="status">Loading your basket…</p>}
        {catalog.error && <p role="alert">{catalog.error.message}</p>}
        {units.length === 0 && <p>Your cart is empty. <Link className="underline" to={fromMall ? '/mall' : '/shop'}>Browse products</Link></p>}
        {missing && missing.length > 0 && <div role="alert">Some items are no longer available. <Button variant="outline" onClick={() => missing.forEach(([id])=>setQuantity(id,0))}>Remove unavailable items</Button></div>}
        {lineItems.map(({product,quantity}) => <Card key={product.id} className="galaxy-card">
          <CardContent className="flex gap-4 p-5 sm:gap-6 sm:p-6">
            <Link to={'/product/'+product.id} className="h-20 w-20 shrink-0 overflow-hidden rounded-xl sm:h-24 sm:w-24"><img className="h-full w-full object-cover" src={product.image} alt={product.name} /></Link>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex justify-between gap-3">
                <Link className="text-lg font-semibold hover:underline" to={'/product/'+product.id}>{product.name}</Link>
                <Button variant="ghost" size="icon" aria-label={'Remove '+product.name} disabled={busy} onClick={()=>setQuantity(product.id,0)}><Trash2 size={16} /></Button>
              </div>
              <p className="text-sm font-medium">{product.brand}</p>
              <p className="text-sm text-muted-foreground">{product.description}</p>
              <p className="text-sm text-muted-foreground">Stock: {product.stock} available</p>
              <div className="flex flex-wrap justify-between gap-3 pt-2">
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="icon" aria-label={'Decrease '+product.name} disabled={busy} onClick={()=>setQuantity(product.id,quantity-1)}><Minus size={14} /></Button>
                  {quantity}
                  <Button variant="outline" size="icon" aria-label={'Increase '+product.name} disabled={busy || quantity>=Math.min(20,product.stock)} onClick={()=>setQuantity(product.id,quantity+1)}><Plus size={14} /></Button>
                </div>
                <div className="text-right"><p className="text-sm text-muted-foreground">{rupees.format(product.price/100)} each</p><strong>{rupees.format(product.price*quantity/100)}</strong></div>
              </div>
            </div>
          </CardContent>
        </Card>)}
      </div>
      <Card className="galaxy-card self-start lg:sticky lg:top-24">
        <CardHeader><CardTitle>Order summary</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {units.length > 0 && account.isPending && <p role="status">Checking your account…</p>}
          {units.length > 0 && account.isError && !customer && <Button variant="outline" onClick={() => void account.refetch()}>Retry account check</Button>}
          {units.length > 0 && account.isSuccess && !customer && <CustomerAccess />}
          {customer && <p className="text-sm">{customer.name} · {customer.email}</p>}
          {units.length > 0 && <FulfillmentFields draft={draft} onChange={setDraft} apply={applyFulfillment} busy={busy} changed={needsUpdate} />}
          <PriceBreakdown order={needsUpdate ? undefined : current} />
          {recoveringQuote && <p role="status">Updating your bill…</p>}
          {storefrontIssue && <p role="alert">
            {storefrontIssue.url
              ? <>Checkout is available on the <a href={storefrontIssue.url + location.pathname}>live storefront</a>.</>
              : 'Checkout is unavailable on this storefront.'}
          </p>}
          {problem && <div className="space-y-2"><p className="text-sm text-destructive" role="alert">{problem}</p>
            <Button type="button" variant="outline" disabled={busy} onClick={refreshQuote}>Refresh prices</Button></div>}
          <Button className="w-full" disabled={!customer || !current || needsUpdate || busy || !!missing?.length || lineItems.some(line=>line.quantity>line.product.stock)} onClick={()=>void checkout()}>{busy ? 'Saving…' : fulfillment.pin ? 'Place order · cash on delivery' : 'Place order · pay at counter'}</Button>
        </CardContent>
      </Card>
    </div>}
  </div>;
}
