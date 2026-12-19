import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { catalogKey, clearBasket, customerKey, jsonBody, useBasket, useCatalog, useCustomer } from './commerce';
import { marketRequest, MarketRequestError } from './marketTypes';
import type { Fulfillment, MarketQuote, MarketStore, Receipt } from './marketTypes';

const quoteRetryDelays = [650, 1500, 3000];

function storefrontFor(error: MarketRequestError) {
  if (!error.storefront) return undefined;
  try {
    const url = new URL(error.storefront);
    return url.protocol === 'https:' && url.origin !== window.location.origin ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

export function useCheckout() {
  const client = useQueryClient();
  const catalog = useCatalog();
  const account = useCustomer();
  const basket = useBasket();
  const [quote, setQuote] = useState<{ value: MarketQuote; customerId?: string; premium?: boolean; revision: number }>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [problem, setProblem] = useState('');
  const [storefrontIssue, setStorefrontIssue] = useState<{ url?: string }>();
  const [recoveringQuote, setRecoveringQuote] = useState(false);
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
  const premium = customer?.premium;
  const current = quote?.value.key === key && quote.customerId === customerId &&
    quote.premium === premium && quote.revision === revision ? quote.value : undefined;
  useEffect(() => {
    setQuote(undefined);
    setProblem('');
    setStorefrontIssue(undefined);
    setRecoveringQuote(false);
    if (!Object.keys(basket.units).length) return;
    const abort = new AbortController();
    let timer: number | undefined;
    const items = Object.entries(basket.units).map(([productId, quantity]) => ({ productId, quantity }));
    const body = jsonBody({ key, items, fulfillment: { pin: fulfillment.pin, coupon: fulfillment.coupon } });

    async function requestQuote(attempt: number) {
      try {
        const value = await marketRequest<MarketQuote>('quote', { ...body, signal: abort.signal });
        if (abort.signal.aborted) return;
        setRecoveringQuote(false);
        setQuote({ value, customerId, premium, revision });
      } catch (error) {
        if (abort.signal.aborted) return;
        const transient = error instanceof TypeError ||
          error instanceof MarketRequestError && [502, 503, 504].includes(error.status);
        if (transient && attempt < quoteRetryDelays.length) {
          setRecoveringQuote(true);
          timer = window.setTimeout(() => void requestQuote(attempt + 1), quoteRetryDelays[attempt]);
          return;
        }
        setRecoveringQuote(false);
        if (error instanceof MarketRequestError && (error.code === 'storefront_origin' ||
          error.status === 403 && error.message === 'Requests must come from this storefront.')) {
          setStorefrontIssue({ url: storefrontFor(error) });
        } else {
          setProblem(transient ? 'The store is taking too long to respond. Try again shortly.' : error.message);
        }
      }
    }

    void requestQuote(0);
    return () => {
      abort.abort();
      window.clearTimeout(timer);
    };
  }, [basket, customerId, key, revision, premium, fulfillment]);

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
      // The receipt is committed. Read live stock once before resuming cached browsing.
      void client.cancelQueries({ queryKey: catalogKey }).then(() => client.fetchQuery({
        queryKey: catalogKey,
        queryFn: ({ signal }) => marketRequest<MarketStore>('store', { signal, cache: 'no-store' }),
        staleTime: 0,
      })).catch(() => client.invalidateQueries({ queryKey: catalogKey }));
      void client.invalidateQueries({ queryKey: ['customer-orders'] });
    } catch (reason) {
      if (reason instanceof MarketRequestError && [401, 403, 404, 409].includes(reason.status)) setQuote(undefined);
      if (reason instanceof MarketRequestError && reason.code === 'storefront_origin') {
        setStorefrontIssue({ url: storefrontFor(reason) });
      } else {
        setProblem(reason instanceof Error ? reason.message : 'Checkout failed.');
      }
      if (reason instanceof MarketRequestError && reason.status === 401
        && client.getQueryData(customerKey) === customer) {
        client.setQueryData(customerKey, null);
      }
      void client.invalidateQueries({ queryKey: catalogKey });
    } finally {
      placing.current = false;
      setBusy(false);
    }
  }

  return { catalog, account, units, lineItems, missing, current, receipt, problem, storefrontIssue, recoveringQuote, busy, checkout, fulfillment,
    applyFulfillment: (details: Fulfillment) => { setFulfillment(details); setRevision(value => value + 1); },
    refreshQuote: () => setRevision(value => value + 1) };
}
