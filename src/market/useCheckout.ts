import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { clearBasket, customerKey, jsonBody, useBasket, useCatalog, useCustomer } from './commerce';
import { marketRequest, MarketRequestError } from './marketTypes';
import type { Fulfillment, MarketQuote, Receipt } from './marketTypes';

export function useCheckout() {
  const client = useQueryClient();
  const catalog = useCatalog();
  const account = useCustomer();
  const basket = useBasket();
  const [quote, setQuote] = useState<{ value: MarketQuote; customerId?: string; revision: number }>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [fulfillment, setFulfillment] = useState<Fulfillment>({ pin: '', address: '', coupon: '' });
  const placing = useRef(false);
  const units = Object.entries(basket.units);
  const lineItems = units.flatMap(([id, quantity]) => {
    const product = catalog.data?.products.find(item => item.id === id);
    return product ? [{ product, quantity }] : [];
  });
  const missing = catalog.data && units.filter(([id]) => !lineItems.some(line => line.product.id === id));
  const key = basket.key;
  const customer = account.data;
  const customerId = customer?.id;
  const current = quote?.value.key === key && quote.customerId === customerId && quote.revision === revision ? quote.value : undefined;
  useEffect(() => {
    setQuote(undefined);
    if (!Object.keys(basket.units).length) return;
    const abort = new AbortController();
    setProblem('');
    const items = Object.entries(basket.units).map(([productId, quantity]) => ({ productId, quantity }));
    marketRequest<MarketQuote>('quote', { ...jsonBody({ key, items, fulfillment: { pin: fulfillment.pin, coupon: fulfillment.coupon } }), signal: abort.signal })
      .then(result => { if (!abort.signal.aborted) setQuote({ value: result, customerId, revision }); })
      .catch(error => { if (!abort.signal.aborted) setProblem(error.message); });
    return () => abort.abort();
  }, [basket, customerId, key, revision, customer?.premium, fulfillment]);

  async function checkout() {
    if (!customer || !current || placing.current || missing?.length) return;
    placing.current = true;
    setBusy(true);
    setProblem('');
    try {
      const result = await marketRequest<Receipt>('orders', jsonBody({
        key,
        items: lineItems.map(({ product, quantity }) => ({ productId: product.id, quantity })),
        expectedTotal: current.total,
        method: fulfillment.pin ? 'cod' : 'counter',
        fulfillment,
      }));
      setReceipt(result);
      clearBasket(key);
      void client.invalidateQueries({ queryKey: ['market-store'] });
      void client.invalidateQueries({ queryKey: ['customer-orders'] });
    } catch (reason) {
      if (reason instanceof MarketRequestError && [401, 403, 404, 409].includes(reason.status)) setQuote(undefined);
      setProblem(reason instanceof Error ? reason.message : 'Checkout failed.');
      if (reason instanceof MarketRequestError && reason.status === 401
        && client.getQueryData(customerKey) === customer) {
        client.setQueryData(customerKey, null);
      }
      void client.invalidateQueries({ queryKey: ['market-store'] });
    } finally {
      placing.current = false;
      setBusy(false);
    }
  }

  return { catalog, account, units, lineItems, missing, current, receipt, problem, busy, checkout, fulfillment,
    applyFulfillment: (details: Fulfillment) => { setFulfillment(details); setRevision(value => value + 1); },
    refreshQuote: () => setRevision(value => value + 1) };
}
