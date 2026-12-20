export interface MarketProduct {
  id: string;
  name: string;
  description: string;
  category: string;
  brand: string;
  image: string;
  price: number;
  stock: number;
  roomId: string;
}

export interface Receipt {
  id: string;
  paidAt?: string;
  customerOrder?: boolean;
  number?: string;
  method?: 'counter' | 'cash' | 'cod';
  pricing?: OrderPricing;
  deliveryStatus?: 'pending' | 'packed' | 'out_for_delivery' | 'delivered';
  cancelledAt?: string;
  pickupStatus?: 'ready' | 'collected';
  tendered: number;
  change: number;
  total: number;
  currency: string;
  createdAt: string;
  items: { productId: string; name: string; quantity: number; unitPrice: number }[];
}

export type PremiumPlanId = '30-days' | '6-months' | '1-year';

export interface PremiumPlan {
  id: PremiumPlanId;
  label: string;
  amount: number;
}

export interface PremiumOrder {
  reference: string;
  plan: PremiumPlanId | 'legacy';
  amount: number;
  status: 'pending' | 'active' | 'scheduled' | 'expired';
  requestedAt?: string;
  startsAt?: string;
  endsAt?: string;
  name?: string;
}

export interface MarketQuote {
  key: string;
  total: number;
  currency: string;
  pricing?: OrderPricing;
  items: { productId: string; subtotal: number; stock: number }[];
}

export interface Fulfillment {
  pin: string;
  address: string;
  coupon: string;
}

export interface OrderPricing extends Partial<Fulfillment> {
  subtotal: number;
  discount: number;
  premiumDiscount?: number;
  deliveryFee: number;
  deliveryDays?: number;
  recipient?: string;
  mobile?: string;
}

export const deliveryLabels = {
  pending: 'Order placed',
  packed: 'Packed',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
};

export function orderStatus(order: Receipt) {
  if (order.cancelledAt) return 'Cancelled';
  if (order.pickupStatus === 'ready') return 'Ready for pickup';
  if (order.pickupStatus === 'collected') return 'Collected';
  if (order.deliveryStatus && order.deliveryStatus !== 'pending') return deliveryLabels[order.deliveryStatus];
  if (order.paidAt) return 'Paid';
  return order.method === 'cod' ? 'Cash on delivery' : 'Payment due';
}

export interface MarketRoom {
  id: string;
  label: string;
  subtitle: string;
  visual: string;
  color: string;
  x: number;
  z: number;
}

export interface MarketStore {
  name: string;
  currency: string;
  locale: string;
  billingPoint: { x: number; z: number };
  rooms: MarketRoom[];
  products: MarketProduct[];
}

export function money(amount: number, currency: string, locale: string) {
  return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: Number(amount % 100 !== 0) * 2 }).format(amount / 100);
}

export class MarketRequestError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string, public readonly storefront?: string) {
    super(message);
  }
}

let nextAccountWarmup = 0;

// Start Render while the visitor fills out the form. The form can submit independently.
export function warmAccountApi() {
  const now = Date.now();
  if (now < nextAccountWarmup) return;
  nextAccountWarmup = now + 2 * 60 * 1000;

  void fetch('/market-api/health', {
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout?.(75_000),
  }).catch(() => {
    // A failed warm-up must never prevent sign-in or registration.
  });
}

export const marketRefreshMs = 20_000;

export async function marketRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch('/market-api/' + path, options);
  if (!response.headers.get('content-type')?.includes('application/json')) throw new MarketRequestError('The market server is unavailable.', response.status);
  const result = await response.json();
  if (!response.ok) throw new MarketRequestError(result.error || 'The market could not complete the request.', response.status, result.code, result.storefront);
  return result as T;
}
