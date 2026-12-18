import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { customerKey, jsonBody, rupees, useCustomer } from './commerce';
import { MarketRequestError, marketRequest } from './marketTypes';
import type { Customer } from './commerce';
import type { Receipt } from './marketTypes';
import { DeliveryDetails } from './FulfillmentFields';

export function CustomerAccess({ create = true }: { create?: boolean }) {
  const client = useQueryClient();
  const [register, setRegister] = useState(create);
  const [recovering, setRecovering] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [newAccount, setNewAccount] = useState<{ password: string; customer: Customer }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const form = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (recovering) {
        const response = await marketRequest<{ message: string }>('customer/recovery', jsonBody(form));
        setRecoveryMessage(response.message);
        return;
      }
      const result = await marketRequest<{ customer: Customer; password?: string }>('customer/' + (register ? 'register' : 'login'), jsonBody(form));
      if (!result.customer) throw new Error('The account service needs an update. Please try again later.');
      if (result.password) setNewAccount({ password: result.password, customer: result.customer });
      else client.setQueryData(customerKey, result.customer);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not open your account.');
    } finally { setBusy(false); }
  }
  if (newAccount) return <div className="space-y-3">
    <h3 className="font-semibold">Save your generated password</h3>
    <p className="text-sm text-muted-foreground">Use it with your email next time. This is the only time it is displayed.</p>
    <Input aria-label="Generated password" value={newAccount.password} readOnly onFocus={event => event.target.select()} />
    <Button className="w-full" onClick={() => { client.setQueryData(customerKey, newAccount.customer); setNewAccount(undefined); }}>I’ve saved it</Button>
  </div>;
  if (recovering) return <form key="recovery" className="space-y-3" onSubmit={submit}>
    <h3 className="font-semibold">Reset your password</h3>
    <p className="text-sm text-muted-foreground">Enter the email you used to create your account.</p>
    <label className="block space-y-1"><span>Email address</span><Input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {recoveryMessage && <p role="status" className="text-sm">{recoveryMessage}</p>}
    <Button className="w-full" type="submit" disabled={busy || Boolean(recoveryMessage)}>{busy ? 'Sending…' : 'Send reset link'}</Button>
    <button className="text-sm underline" type="button" disabled={busy} onClick={() => { setRecovering(false); setRecoveryMessage(''); setError(''); }}>Back to sign in</button>
  </form>;
  return <form key={String(register)} className="space-y-3" onSubmit={submit}>
    <h3 className="font-semibold">{register ? 'Create a customer account' : 'Sign in to your account'}</h3>
    {register && <label className="block space-y-1"><span>Full name</span><Input name="name" autoComplete="name" maxLength={120} required /></label>}
    <label className="block space-y-1"><span>Email address</span><Input name="email" type="email" autoComplete="email" required /></label>
    {register
      ? <label className="block space-y-1"><span>Mobile number</span><Input name="mobile" type="tel" autoComplete="tel-national" placeholder="+91" required /></label>
      : <label className="block space-y-1"><span>Password</span><Input name="password" type="password" autoComplete="current-password" required /></label>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Button className="w-full" type="submit" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}</Button>
    <div className="flex flex-wrap gap-x-5 gap-y-2">
      <button className="text-sm underline" type="button" disabled={busy} onClick={() => { setRegister(!register); setError(''); }}>{register ? 'I already have an account' : 'Create an account'}</button>
      {!register && <button className="text-sm underline" type="button" disabled={busy} onClick={() => { setRecovering(true); setError(''); }}>Forgot password?</button>}
    </div>
  </form>;
}

// Keep this estimate in sync with resetPasswordScore in customer_recovery.go.
function resetPasswordScore(password: string) {
  const characters = Array.from(password);
  if (characters.length < 8 || characters.length > 16) return 0;
  if (/password|passw0rd|qwerty|123456|letmein|changeme|welcome/i.test(password)) return 1;

  const groups = [/[\p{Ll}\p{Lo}]/u, /\p{Lu}/u, /\p{N}/u, /[\p{P}\p{S}]/u]
    .filter(group => group.test(password)).length;
  const distinct = new Set(characters).size;
  if (characters.length >= 12 && distinct >= 8 && groups >= 3) return 3;
  if (distinct >= 6 && (groups >= 2 || characters.length >= 12)) return 2;
  return 1;
}

const strengthLabels = ['', 'Weak', 'Moderate', 'Strong'];
const strengthColors = ['', 'bg-red-500', 'bg-amber-500', 'bg-emerald-600'];

function ResetPassword({ token }: { token: string }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const strength = resetPasswordScore(newPassword);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get('password') || '');
    const score = resetPasswordScore(password);
    if (score < 2) {
      setError(score === 0
        ? 'Use a password with 8 to 16 characters.'
        : 'Choose a moderate or strong password. Avoid common words and repeated characters.');
      return;
    }
    if (password !== fields.get('confirmPassword')) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await marketRequest('customer/recovery/complete', jsonBody({ token, password }));
      client.setQueryData(customerKey, null);
      client.removeQueries({ queryKey: ['customer-orders'] });
      navigate('/profile', { replace: true, state: { passwordReset: true } });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not reset your password.');
    } finally { setBusy(false); }
  }

  return <form className="space-y-3" onSubmit={submit}>
    <h3 className="font-semibold">Choose a new password</h3>
    <p id="reset-password-length" className="text-sm text-muted-foreground">Use 8 to 16 characters. Choose a moderate or strong password.</p>
    <label className="block space-y-1">
      <span>New password</span>
      <Input name="password" type="password" autoComplete="new-password" required
        aria-describedby="reset-password-length reset-password-strength"
        value={newPassword} onChange={event => { setNewPassword(event.target.value); setError(''); }} />
    </label>
    <div className="space-y-1">
      <div aria-hidden="true" className="grid grid-cols-3 gap-1">
        {[1, 2, 3].map(level => <span key={level} className={'h-1.5 rounded-full ' + (level <= strength ? strengthColors[strength] : 'bg-border')} />)}
      </div>
      <p id="reset-password-strength" aria-live="polite" className="text-sm text-muted-foreground">
        {strength ? 'Password strength · ' + strengthLabels[strength] : 'Strength is shown for 8 to 16 characters.'}
      </p>
    </div>
    <label className="block space-y-1"><span>Confirm new password</span><Input name="confirmPassword" type="password" autoComplete="new-password" required /></label>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Button className="w-full" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</Button>
    <Link className="block text-sm underline" replace to="/profile">Back to sign in</Link>
  </form>;
}

export function Account({ registration = false }: { registration?: boolean }) {
  const client = useQueryClient();
  const location = useLocation();
  const reset = new URLSearchParams(location.hash.slice(1)).get('reset');
  const passwordReset = location.state?.passwordReset === true;
  const { data: customer } = useCustomer();
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const orders = useQuery({
    queryKey: ['customer-orders', customer?.id],
    queryFn: () => marketRequest<Receipt[]>('customer/orders'),
    enabled: Boolean(customer) && reset === null,
  });
  async function refreshPaymentStatus() {
    setBusy(true);
    setMessage('');
    try {
      const updated = await marketRequest<Customer>('customer');
      if (client.getQueryData<Customer>(customerKey) === customer) {
        client.setQueryData(customerKey, updated);
        void orders.refetch();
      }
    } catch (reason) {
      if (reason instanceof MarketRequestError && reason.status === 401
        && client.getQueryData<Customer>(customerKey) === customer) {
        client.setQueryData(customerKey, null);
      }
      setMessage(reason instanceof Error ? reason.message : 'Could not refresh payment status.');
    } finally { setBusy(false); }
  }

  async function beginPremium() {
    setBusy(true);
    try {
      const request = await marketRequest<{reference: string}>('customer/premium', jsonBody({}));
      setMessage('₹99 payment request ' + request.reference + '. Pay at the service counter and ask staff to confirm it.');
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'Could not start your Premium request.');
    } finally { setBusy(false); }
  }
  if (reset !== null) return <div className="store-page space-y-5">
    <header className="store-title"><h1>Password recovery</h1></header>
    <Card className="galaxy-card max-w-lg"><CardContent className="p-6"><ResetPassword key={reset} token={reset} /></CardContent></Card>
  </div>;
  return <div className="store-page space-y-5">
    <header className="store-title"><h1>{customer ? 'Your account' : 'Customer account'}</h1><p>Sign in for checkout, receipts and Premium Market access.</p></header>
    {!customer && <Card className="galaxy-card max-w-lg"><CardContent className="space-y-3 p-6">
      {passwordReset && <p role="status" className="text-sm">Password changed. Sign in with your new password.</p>}
      <CustomerAccess create={registration} />
    </CardContent></Card>}
    {customer && <>
      <Card className="galaxy-card max-w-xl">
        <CardHeader><CardTitle>Premium Market</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p>{customer.name} · {customer.email}</p>
          <p>{customer.premium ? 'Premium active' : customer.paidOrders + ' of your 2 most recent orders paid'}</p>
          <Button type="button" variant="outline" disabled={busy} onClick={() => void refreshPaymentStatus()}>Refresh payment status</Button>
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
          <summary>{order.number} · {rupees.format(order.total / 100)} · {order.paidAt ? 'Paid' : order.method === 'cod' ? 'Cash on delivery' : 'Payment due'}</summary>
          <DeliveryDetails order={order} />
          <ul className="mt-2">{order.items.map(line => <li key={line.productId}>{line.quantity} × {line.name}</li>)}</ul>
        </details>)}
      </CardContent></Card>
    </>}
  </div>;
}
