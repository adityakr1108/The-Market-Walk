import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { customerKey, jsonBody, rupees, useCustomer } from './commerce';
import { marketRequest } from './marketTypes';
import type { Receipt } from './marketTypes';

export function CustomerAccess({ onDone, create = true }: { onDone: () => void; create?: boolean }) {
  const [register, setRegister] = useState(create);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const form = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const result = await marketRequest<{password?: string}>('customer/' + (register ? 'register' : 'login'), jsonBody(form));
      if (result.password) setPassword(result.password);
      else onDone();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not open your account.');
    } finally { setBusy(false); }
  }
  if (password) return <div className="space-y-3">
    <h3 className="font-semibold">Save your generated password</h3>
    <p className="text-sm text-muted-foreground">Use it with your email next time. This is the only time it is displayed.</p>
    <Input aria-label="Generated password" value={password} readOnly onFocus={event => event.target.select()} />
    <Button className="w-full" onClick={() => { setPassword(''); onDone(); }}>I’ve saved it</Button>
  </div>;
  return <form key={String(register)} className="space-y-3" onSubmit={submit}>
    <h3 className="font-semibold">{register ? 'Create a customer account' : 'Sign in to your account'}</h3>
    {register && <label className="block space-y-1"><span>Full name</span><Input name="name" autoComplete="name" maxLength={120} required /></label>}
    <label className="block space-y-1"><span>Email address</span><Input name="email" type="email" autoComplete="email" required /></label>
    {register
      ? <label className="block space-y-1"><span>Mobile number</span><Input name="mobile" type="tel" autoComplete="tel-national" placeholder="+91" required /></label>
      : <label className="block space-y-1"><span>Password</span><Input name="password" type="password" autoComplete="current-password" required /></label>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Button className="w-full" type="submit" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}</Button>
    <button className="text-sm underline" type="button" onClick={() => { setRegister(!register); setError(''); }}>{register ? 'I already have an account' : 'Create an account'}</button>
  </form>;
}

export function Account({ registration = false }: { registration?: boolean }) {
  const client = useQueryClient();
  const { data: customer, isPending } = useCustomer();
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const orders = useQuery({
    queryKey: ['customer-orders', customer?.id],
    queryFn: () => marketRequest<Receipt[]>('customer/orders'),
    enabled: Boolean(customer),
  });
  async function beginPremium() {
    setBusy(true);
    try {
      const request = await marketRequest<{reference: string}>('customer/premium', jsonBody({}));
      setMessage('₹99 payment request ' + request.reference + '. Pay at the service counter and ask staff to confirm it.');
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'Could not start your Premium request.');
    } finally { setBusy(false); }
  }
  return <div className="store-page space-y-5">
    <header className="store-title"><h1>{customer ? 'Your account' : 'Customer account'}</h1><p>Sign in for checkout, receipts and Premium Market access.</p></header>
    {isPending && <p role="status">Checking your account…</p>}
    {!isPending && !customer && <Card className="galaxy-card max-w-lg"><CardContent className="p-6"><CustomerAccess create={registration} onDone={() => void client.invalidateQueries({queryKey: customerKey})} /></CardContent></Card>}
    {customer && <>
      <Card className="galaxy-card max-w-xl">
        <CardHeader><CardTitle>Premium Market</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p>{customer.name} · {customer.email}</p>
          <p>{customer.premium ? 'Premium active' : customer.paidOrders + ' of your 2 most recent orders paid'}</p>
          <Button type="button" variant="outline" onClick={() => {
            void client.invalidateQueries({ queryKey: customerKey });
            void orders.refetch();
          }}>Refresh payment status</Button>
          {!customer.premium && <><p className="text-sm text-muted-foreground">Pay your two most recent orders or request Premium for ₹99. Staff confirm payment at the counter.</p><Button type="button" disabled={busy} onClick={() => void beginPremium()}>Start ₹99 Premium payment</Button></>}
          {message && <p role="status" className="break-words text-sm">{message}</p>}
          <Link className="block underline" to="/shop?premium=true">View Premium products</Link>
        </CardContent>
      </Card>
      <Card className="galaxy-card max-w-xl"><CardHeader><CardTitle>Your orders</CardTitle></CardHeader><CardContent className="space-y-3">
        {orders.isPending && <p>Loading orders…</p>}
        {orders.error && <p role="alert">{orders.error.message}</p>}
        {orders.data?.length === 0 && <p>No orders yet.</p>}
        {orders.data?.map(order => <details key={order.id} className="rounded-lg border p-3">
          <summary>{order.number} · {rupees.format(order.total / 100)} · {order.paidAt ? 'Paid' : 'Payment due'}</summary>
          <ul className="mt-2">{order.items.map(line => <li key={line.productId}>{line.quantity} × {line.name}</li>)}</ul>
        </details>)}
      </CardContent></Card>
    </>}
  </div>;
}
