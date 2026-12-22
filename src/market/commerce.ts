import { useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type { Product } from '@/lib/database';
import { trackFirstBasketAdd } from './basketAnalytics';
import { MarketRequestError, marketRequest } from './marketTypes';
import type { MarketProduct, MarketStore } from './marketTypes';

export interface Customer { id: string; name: string; email: string; mobile: string; premium: boolean; paidOrders: number; googleLinked?: boolean }
export const customerKey = ['market-customer'];
export const useCustomer = () => useQuery({
  queryKey: customerKey,
  queryFn: async ({ signal }) => {
    try {
      return await marketRequest<Customer>('customer', {
        signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]),
      });
    } catch (error) {
      if (error instanceof MarketRequestError && error.status === 401) return null;
      throw error;
    }
  },
  staleTime: 60_000,
  retry: 2,
});

export async function signOutCustomer(client: QueryClient) {
  await marketRequest('customer/logout', { method: 'POST' });
  await client.cancelQueries({ queryKey: customerKey });
  client.setQueryData(customerKey, null);
  client.removeQueries({ queryKey: ['customer-orders'] });
}
export const catalogKey = ['market-store'];
export const useCatalog = () => useQuery({
  queryKey: catalogKey,
  queryFn: async ({ signal }) => {
    if (import.meta.env.PROD) {
      try {
        return await marketRequest<MarketStore>('catalog', { signal, credentials: 'omit' });
      } catch {
        signal.throwIfAborted();
        // Local production previews and deployments without Redis can still browse.
      }
    }
    return marketRequest<MarketStore>('store', { signal });
  },
  staleTime: 30_000,
  refetchInterval: 60_000,
});
export const mallProductHref = (id: string) => '/mall?' + new URLSearchParams({ product: id });
export const jsonBody = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const isPremium = (product: MarketProduct) => product.roomId === 'premium';
export const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export function classicProduct(item: MarketProduct): Product {
  return {
    id: item.id, name: item.name, description: item.description, brand: item.brand, category: item.category,
    price: item.price / 100, imageUrl: item.image, images: item.image ? [item.image] : [], stock: item.stock,
    inStock: item.stock > 0, isPremiumExclusive: isPremium(item), isTrending: ['in-boat-earbuds','in-lava-smartphone','premium-macbook','premium-sony'].includes(item.id),
    rating: 0, reviewCount: 0, tags: [], specifications: {},
  };
}

type Basket = { key: string; units: Record<string, number> };
const storageKey = 'galaxy-market-basket';
function readBasket(): Basket {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (saved?.key && saved.units && typeof saved.units === 'object') {
      return { key: saved.key, units: Object.fromEntries(Object.entries(saved.units).filter(([id,n]) =>
        /^[a-z0-9-]{1,100}$/.test(id) && typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 20)) as Record<string,number> };
    }
  } catch { /* Browsing remains available when storage is disabled. */ }
  return { key: crypto.randomUUID(), units: {} };
}
let basket = readBasket();
const watchers = new Set<() => void>();
const subscribe = (listener: () => void) => {
  watchers.add(listener);
  return () => { watchers.delete(listener); };
};
const read = () => basket;
export const useBasket = () => useSyncExternalStore(subscribe, read);
function write(next: Basket) {
  basket = next;
  try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* The current session still keeps the basket. */ }
  watchers.forEach(listener => listener());
}
window.addEventListener('storage', event => {
  if (event.key !== storageKey) return;
  basket = readBasket();
  watchers.forEach(listener => listener());
});
export function setQuantity(id: string, quantity: number) {
  const units = { ...basket.units };
  if (quantity > 0) units[id] = Math.min(20, quantity);
  else delete units[id];
  write({ key: crypto.randomUUID(), units });
}
export function addProduct(id: string, stock: number, quantity = 1) {
  const current = basket.units[id] || 0;
  const next = Math.min(20, stock, current + quantity);
  if (next > current) {
    setQuantity(id, next);
    trackFirstBasketAdd();
  }
}
export function clearBasket(expectedKey: string) {
  if (basket.key === expectedKey) write({ key: crypto.randomUUID(), units: {} });
}
