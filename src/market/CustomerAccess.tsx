import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { customerKey, jsonBody, rupees, useCustomer } from './commerce';
import { MarketRequestError, marketRequest, warmAccountApi } from './marketTypes';
import type { Customer } from './commerce';
import type { Receipt } from './marketTypes';
import { DeliveryDetails } from './FulfillmentFields';
import { GoogleCustomerAccess } from './GoogleCustomerAccess';
import './customer-access.css';

export function CustomerAccess({ create = false, onAuthenticated }: { create?: boolean; onAuthenticated?: () => void }) {
  const client = useQueryClient();
  const [register, setRegister] = useState(create);
  const [recovering, setRecovering] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const prefix = useId();

  useEffect(() => {
    warmAccountApi();
  }, []);

  function switchMode(value: boolean) {
    setRegister(value);
    setRecovering(false);
    setRecoveryMessage('');
    setNewPassword('');
    setError('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const form = new FormData(event.currentTarget);
    const fields = Object.fromEntries(form);
    delete fields.confirmPassword;
    if (register && !recovering) {
      const issue = newPasswordIssue(String(fields.password || ''), form.get('confirmPassword'));
      if (issue) {
        setError(issue);
        return;
      }
    }
    setBusy(true);
    try {
      if (recovering) {
        const response = await marketRequest<{ message: string }>('customer/recovery', jsonBody(fields));
        setRecoveryMessage(response.message);
        return;
      }
      const result = await marketRequest<{ customer: Customer }>('customer/' + (register ? 'register' : 'login'), jsonBody(fields));
      client.setQueryData(customerKey, result.customer);
      onAuthenticated?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not open your account.');
    } finally { setBusy(false); }
  }

  return <div className="customer-access">
    {!recovering && <div className="customer-access-switch" role="group" aria-label="Account form">
      <button type="button" disabled={busy} aria-pressed={!register} onClick={() => switchMode(false)}>Sign in</button>
      <button type="button" disabled={busy} aria-pressed={register} onClick={() => switchMode(true)}>Create account</button>
    </div>}
    {!recovering && <GoogleCustomerAccess key={String(register)} create={register} onAuthenticated={customer => {
      client.setQueryData(customerKey, customer);
      onAuthenticated?.();
    }} />}
    <form key={recovering ? 'recovery' : String(register)} className="customer-access-form" onSubmit={submit}>
      <div className="customer-access-intro">
        <h2>{recovering ? 'Reset your password' : register ? 'Create your account' : 'Sign in to your account'}</h2>
        <p>{recovering ? 'Enter the email you used to create your account.' : register
          ? 'Set your own password to shop and view your orders.' : 'Sign in to check out and view your receipts.'}</p>
      </div>
      {register && !recovering && <label>Full name<Input name="name" autoComplete="name" maxLength={120} required /></label>}
      <label>Email address<Input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
      {!recovering && (register ? <>
        <label>Mobile number<Input name="mobile" type="tel" autoComplete="tel" placeholder="+91" required /></label>
        <label>New password<Input name="password" type="password" autoComplete="new-password" required
          aria-describedby={prefix + '-strength'} value={newPassword} onChange={event => setNewPassword(event.target.value)} /></label>
        <PasswordStrength id={prefix + '-strength'} password={newPassword} />
        <label>Confirm new password<Input name="confirmPassword" type="password" autoComplete="new-password" required /></label>
      </> : <label>Password<Input name="password" type="password" autoComplete="current-password" required /></label>)}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {recoveryMessage && <p role="status" className="text-sm">{recoveryMessage}</p>}
      <Button className="w-full" type="submit" disabled={busy || Boolean(recoveryMessage)}>
        {busy ? 'Please wait…' : recovering ? 'Send reset link' : register ? 'Create account' : 'Sign in'}
      </Button>
      {recovering ? <button className="customer-access-link" type="button" disabled={busy} onClick={() => switchMode(false)}>Back to sign in</button>
        : !register && <button className="customer-access-link" type="button" disabled={busy} onClick={() => { setRecovering(true); setError(''); }}>Forgot password?</button>}
    </form>
  </div>;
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

function newPasswordIssue(password: string, confirmation: FormDataEntryValue | null) {
  const score = resetPasswordScore(password);
  if (score === 0) return 'Use a password with 8 to 16 characters.';
  if (score === 1) return 'Choose a moderate or strong password. Avoid common words and repeated characters.';
  return password === confirmation ? '' : 'The passwords do not match.';
}

function PasswordStrength({ id, password }: { id: string; password: string }) {
  const strength = resetPasswordScore(password);
  return <div className="space-y-1">
    <div aria-hidden="true" className="grid grid-cols-3 gap-1">
      {[1, 2, 3].map(level => <span key={level} className={'h-1.5 rounded-full ' + (level <= strength ? strengthColors[strength] : 'bg-border')} />)}
    </div>
    <p id={id} aria-live="polite" className="text-sm text-muted-foreground">
      {strength ? 'Password strength · ' + strengthLabels[strength] : 'Use 8 to 16 characters for a moderate or strong password.'}
    </p>
  </div>;
}

function ResetPassword({ token }: { token: string }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [newPassword, setNewPassword] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get('password') || '');
    const issue = newPasswordIssue(password, fields.get('confirmPassword'));
    if (issue) {
      setError(issue);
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
    <PasswordStrength id="reset-password-strength" password={newPassword} />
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
  if (!customer) return <main className="store-page">
    <div className="customer-entry">
      <div className="customer-entry-art">
        <Link to="/store">The Market Walk</Link>
        <h1>Customer account</h1>
      </div>
      <section className="customer-entry-panel" aria-label="Customer sign-in and registration">
        {passwordReset && <p role="status" className="text-sm">Password changed. Sign in with your new password.</p>}
        <CustomerAccess key={String(registration)} create={registration} />
      </section>
    </div>
  </main>;
  return <div className="store-page space-y-5">
    <header className="store-title"><h1>Your account</h1><p>Manage your orders, receipts and Premium Market access.</p></header>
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
      <GoogleCustomerAccess linking />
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
