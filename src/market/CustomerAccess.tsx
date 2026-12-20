import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { customerKey, jsonBody, rupees, signOutCustomer, useCustomer } from './commerce';
import { marketRefreshMs, MarketRequestError, marketRequest, orderStatus, warmAccountApi } from './marketTypes';
import type { Customer } from './commerce';
import type { PremiumOrder, PremiumPlan, PremiumPlanId, Receipt } from './marketTypes';
import { PremiumOrderDetails } from './PremiumOrderDetails';
import { DeliveryDetails, PriceBreakdown } from './FulfillmentFields';
import { GoogleCustomerAccess } from './GoogleCustomerAccess';
import './customer-access.css';

export function CustomerAccess({ create = false, showGoogle = true, onAuthenticated }: {
  create?: boolean;
  showGoogle?: boolean;
  onAuthenticated?: () => void;
}) {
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
      await client.cancelQueries({ queryKey: customerKey });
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
    <div className="customer-access-intro">
      <h2>{recovering ? 'Reset your password' : register ? 'Create your account' : 'Sign in to your account'}</h2>
      <p>{recovering ? 'Enter the email you used to create your account.' : register
        ? 'Create an account to check out and keep your receipts.' : 'Access your orders and Premium Market membership.'}</p>
    </div>
    {!recovering && showGoogle && <GoogleCustomerAccess key={register ? "google-register" : "google-sign-in"} create={register} onAuthenticated={customer => {
      void client.cancelQueries({ queryKey: customerKey }).then(() => {
        client.setQueryData(customerKey, customer);
        onAuthenticated?.();
      });
    }} />}
    <form key={recovering ? 'email-recovery' : register ? 'email-register' : 'email-sign-in'} className="customer-access-form" onSubmit={submit}>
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
  const account = useCustomer();
  const customer = account.data;
  const customerId = customer?.id;
  const navigate = useNavigate();
  const ordersOnly = location.pathname === '/orders';
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const orders = useQuery({
    queryKey: ['customer-orders', customer?.id],
    queryFn: ({ signal }) => marketRequest<Receipt[]>('customer/orders', { signal }),
    enabled: Boolean(customer) && reset === null && ordersOnly,
    refetchInterval: query => query.state.data?.some(order => !order.cancelledAt &&
      (order.method === 'cod' ? order.deliveryStatus !== 'delivered' : order.pickupStatus !== 'collected')) ? marketRefreshMs : false,
  });
  const [selectedPlan, setSelectedPlan] = useState<PremiumPlanId>('30-days');
  const premiumKey = ['customer-premium', customer?.id];
  const premium = useQuery({
    queryKey: premiumKey,
    queryFn: ({ signal }) => marketRequest<{ plans: PremiumPlan[]; orders: PremiumOrder[] }>('customer/premium', { signal }),
    enabled: Boolean(customer) && reset === null,
    refetchInterval: query => query.state.data?.orders.some(order => order.status === 'pending') ? marketRefreshMs : false,
  });
  const pendingPremium = premium.data?.orders.find(order => order.status === 'pending');
  const activePremium = premium.data?.orders.find(order => order.status === 'active');
  const scheduledPremium = premium.data?.orders.find(order => order.status === 'scheduled');
  const premiumActive = Boolean(activePremium);
  const customerPremium = customer?.premium;
  useEffect(() => {
    if (customerId && premiumActive && !customerPremium) {
      void client.invalidateQueries({ queryKey: customerKey });
    }
  }, [client, customerId, customerPremium, premiumActive]);
  const plan = premium.data?.plans.find(item => item.id === selectedPlan) ?? premium.data?.plans[0];

  useEffect(() => {
    if (!customerId || location.hash !== '#premium') return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById('premium')?.scrollIntoView({ block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [customerId, location.hash]);

  async function refreshPaymentStatus() {
    setBusy(true);
    setMessage('');
    try {
      const updated = await marketRequest<Customer>('customer');
      if (client.getQueryData<Customer>(customerKey) === customer) {
        client.setQueryData(customerKey, updated);
        void client.invalidateQueries({ queryKey: ['customer-orders', customer?.id] });
        void premium.refetch();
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
    if (!plan || !customer) return;
    setBusy(true);
    try {
      const request = await marketRequest<PremiumOrder>('customer/premium', jsonBody({ plan: plan.id }));
      client.setQueryData<{ plans: PremiumPlan[]; orders: PremiumOrder[] }>(premiumKey, current =>
        current ? { ...current, orders: [request, ...current.orders.filter(order => order.reference !== request.reference)] } : current);
      setMessage('Premium request saved. Give the reference below to staff at the counter.');
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'Could not start your Premium request.');
    } finally { setBusy(false); }
  }
  if (reset !== null) return <div className="store-page space-y-5">
    <header className="store-title"><h1>Password recovery</h1></header>
    <Card className="galaxy-card max-w-lg"><CardContent className="p-6"><ResetPassword key={reset} token={reset} /></CardContent></Card>
  </div>;
  if (account.isPending) return <div className="store-page"><p role="status">Checking your account…</p></div>;
  if (account.isError && !customer) return <div className="store-page space-y-3">
    <p role="alert">Your session could not be checked. Try again shortly.</p>
    <Button variant="outline" onClick={() => void account.refetch()}>Retry account check</Button>
  </div>;
  if (!customer) return <div className="store-page">
    <div className="customer-entry">
      <div className="customer-entry-art" aria-hidden="true" />
      <section className="customer-entry-panel" aria-label="Customer sign-in and registration">
        <h1 className="sr-only">Customer account</h1>
        {passwordReset && <p role="status" className="text-sm">Password changed. Sign in with your new password.</p>}
        <CustomerAccess key={String(registration)} create={registration} />
      </section>
    </div>
  </div>;
  if (ordersOnly) return <div className="store-page customer-profile">
    <header className="customer-profile-section-header">
      <div><h1>Your orders</h1><p>Open any receipt to see its items and payment status.</p></div>
      <Button variant="outline" asChild><Link to="/profile">Back to profile</Link></Button>
    </header>
    <Card className="galaxy-card">
      <CardContent className="space-y-3 pt-6">
        {orders.isPending && <p role="status">Loading orders…</p>}
        {orders.error && <p role="alert">{orders.error.message}</p>}
        {orders.data?.length === 0 && <p>No product orders yet. <Link className="underline" to="/shop">Browse products</Link></p>}
        {orders.data?.map(order => <details key={order.id} className="customer-receipt">
          <summary><strong>{order.number}</strong><span>{rupees.format(order.total / 100)}</span><span>{orderStatus(order)}</span></summary>
          <DeliveryDetails order={order} />
          <PriceBreakdown order={order} />
          <ul className="mt-2">{order.items.map(line => <li key={line.productId}>{line.quantity} × {line.name}</li>)}</ul>
        </details>)}
      </CardContent>
    </Card>
    <Card className="galaxy-card">
      <CardHeader><CardTitle>Premium orders</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {premium.isPending && <p role="status">Loading Premium orders…</p>}
        {premium.error && <p role="alert">{premium.error.message}</p>}
        {premium.data?.orders.length === 0 && <p>No Premium orders yet.</p>}
        {premium.data?.orders.map(order => <article key={order.reference} className="customer-receipt">
          <PremiumOrderDetails order={order} />
        </article>)}
      </CardContent>
    </Card>
  </div>;

  const initials = customer.name.split(/\s+/).filter(Boolean).slice(0, 2)
    .map(part => Array.from(part)[0]).join('').toUpperCase() || 'M';
  return <div className="store-page customer-profile">
    <header className="customer-profile-hero">
      <div className="customer-profile-identity">
        <span className="customer-profile-avatar" aria-hidden="true">{initials}</span>
        <div><h1>Your profile</h1><p>{customer.name}</p></div>
      </div>
      <Button variant="secondary" asChild><Link to="/orders">View orders</Link></Button>
    </header>
    <div className="customer-profile-grid">
      <Card className="galaxy-card">
        <CardHeader><CardTitle>Account details</CardTitle></CardHeader>
        <CardContent>
          <dl className="customer-profile-details">
            <div><dt>Name</dt><dd>{customer.name}</dd></div>
            <div><dt>Email</dt><dd>{customer.email}</dd></div>
            {customer.mobile && <div><dt>Mobile</dt><dd>{customer.mobile}</dd></div>}
          </dl>
        </CardContent>
      </Card>
      <Card className="galaxy-card">
        <CardHeader><CardTitle>Sign-in methods</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="customer-profile-section-header">
            <h2 className="font-semibold">Google sign-in</h2>
            <span className="customer-connection" data-connected={Boolean(customer.googleLinked)} role="status">
              {customer.googleLinked ? 'Connected' : 'Not connected'}
            </span>
          </div>
          {customer.googleLinked ? <p className="text-sm text-muted-foreground">Use your connected Google account the next time you sign in.</p> : <>
            <p className="break-words text-sm text-muted-foreground">Choose the Google account that uses <strong>{customer.email}</strong>.</p>
            <GoogleCustomerAccess linking onLinked={() => {
              client.setQueryData<Customer>(customerKey, current => current?.id === customer.id ? { ...current, googleLinked: true } : current);
            }} />
          </>}
        </CardContent>
      </Card>
      <Card id="premium" className="galaxy-card customer-profile-membership scroll-mt-24">
        <CardHeader><CardTitle>Premium Market</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {activePremium ? <PremiumOrderDetails order={activePremium} /> :
            customer.premium && <p>Premium access active</p>}
          {scheduledPremium && <div className="customer-receipt"><PremiumOrderDetails order={scheduledPremium} /></div>}
          <p className="text-sm text-muted-foreground">Active Premium members automatically get an extra 10% off merchandise after coupons.</p>
          {premium.isPending && <p role="status">Checking Premium status…</p>}
          {premium.error && <p role="alert">{premium.error.message}</p>}
          {pendingPremium && <div className="customer-receipt">
            <PremiumOrderDetails order={pendingPremium} />
            <p className="mt-2 text-sm">Show the reference to staff when you pay at the counter.</p>
          </div>}
          {(!customer.premium || activePremium?.endsAt) && !pendingPremium && !scheduledPremium && plan && <fieldset className="space-y-2">
            <legend className="font-medium">{activePremium ? 'Renew Premium' : 'Choose a Premium plan'}</legend>
            <p className="text-sm text-muted-foreground">{activePremium ? 'Your renewal starts when your current plan ends.' : 'You can buy a plan without placing any orders. The plan starts when staff confirm payment.'}</p>
            {premium.data?.plans.map(item => <label key={item.id} className="flex items-center gap-2">
              <input type="radio" name="premium-plan" checked={plan.id === item.id} disabled={busy}
                onChange={() => setSelectedPlan(item.id)} />
              {item.label} <span className="text-muted-foreground">{rupees.format(item.amount / 100)}</span>
            </label>)}
            <Button type="button" disabled={busy} onClick={() => void beginPremium()}>{activePremium ? 'Request renewal' : 'Request Premium payment'}</Button>
            <p className="text-sm text-muted-foreground">You can also earn Premium by paying two recent orders ({customer.paidOrders} of 2 paid).</p>
          </fieldset>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => void refreshPaymentStatus()}>Refresh payment status</Button>
            <Button asChild variant="outline"><Link to="/shop?premium=true">View Premium products</Link></Button>
          </div>
        </CardContent>
      </Card>
    </div>
    {message && <p role="status" className="break-words text-sm">{message}</p>}
    <Button type="button" variant="outline" disabled={busy} onClick={() => {
      setBusy(true);
      setMessage('');
      void signOutCustomer(client).then(() => navigate('/store', { replace: true })).catch(() => {
        setMessage('Could not sign out. Try again shortly.');
      }).finally(() => setBusy(false));
    }}>Sign out</Button>
  </div>;
}
