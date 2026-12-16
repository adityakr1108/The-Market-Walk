import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Orbit } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/contexts/AuthContext';

export default function SignIn({ registration = false }: { registration?: boolean }) {
  const { login, register } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const previousPage = location.state?.from;
  const returnTo = typeof previousPage === 'string' && /^\/(?!\/|\\)/.test(previousPage) ? previousPage : '/';
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name') ?? '').trim();
    const email = String(data.get('email') ?? '').trim();
    const password = String(data.get('password') ?? '');

    if (registration && (!name || password.length < 6 || password !== data.get('confirm'))) {
      setError(!name ? 'Enter your name.' : password.length < 6
        ? 'Use at least six characters for your password.'
        : 'The passwords don’t match.');
      return;
    }

    setBusy(true);
    try {
      const ok = registration ? await register(name, email, password) : await login(email, password);
      if (ok) navigate(returnTo, { replace: true });
      else setError(registration ? 'An account with that email already exists.' : 'Check your email and password and try again.');
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="account-page">
      <section className="account-art">
        <Link to="/" className="store-brand"><span className="store-brand-icon"><Orbit size={20} aria-hidden="true" /></span>Galaxy Store</Link>
        <img src="/storefront-headphones.webp" alt="" width={1200} height={1050} />
        <Link to="/shop?category=Audio" className="inline-flex items-center gap-3 self-start rounded-full border border-white/50 bg-[#18162f]/60 px-5 py-3 text-sm font-semibold hover:bg-[#18162f]">Explore audio <ArrowRight size={17} aria-hidden="true" /></Link>
      </section>
      <section className="account-surface">
        <div className="account-form">
          <Link to={returnTo} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft size={16} /> Back to store</Link>
          <h1>{registration ? 'Create your account' : 'Welcome back'}</h1>
          <p>{registration ? 'Save favorites and keep your orders in one place.' : 'Sign in to see your wishlist and manage orders.'}</p>
          <form key={String(registration)} className="mt-7 space-y-4" onSubmit={submit}>
            {registration && <div className="space-y-2"><Label htmlFor="account-name">Full name</Label><Input id="account-name" name="name" autoComplete="name" required /></div>}
            <div className="space-y-2"><Label htmlFor="account-email">Email address</Label><Input id="account-email" name="email" type="email" autoComplete="email" required /></div>
            <div className="space-y-2">
              <Label htmlFor="account-password">Password</Label>
              <div className="relative">
                <Input id="account-password" name="password" className="pr-12" type={visible ? 'text' : 'password'} autoComplete={registration ? 'new-password' : 'current-password'} minLength={registration ? 6 : undefined} required />
                <button className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted-foreground" type="button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>
                  {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
            {registration && <div className="space-y-2"><Label htmlFor="account-confirm">Confirm password</Label><Input id="account-confirm" name="confirm" type={visible ? 'text' : 'password'} autoComplete="new-password" required /></div>}
            {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm">{error}</p>}
            <Button className="mt-2 h-11 w-full justify-between rounded-full px-5" type="submit" disabled={busy}>
              {busy ? 'Please wait…' : registration ? 'Create account' : 'Sign in'}<ArrowRight size={17} aria-hidden="true" />
            </Button>
          </form>
          <div className="mt-6 flex flex-wrap justify-between gap-3 text-sm">
            <Link className="font-semibold hover:underline" to={registration ? '/sign-in' : '/register'} state={{ from: returnTo }} onClick={() => { setError(''); setVisible(false); }}>
              {registration ? 'Already have an account? Sign in' : 'New to Galaxy Store? Create an account'}
            </Link>
            <Link className="text-muted-foreground hover:underline" to="/admin-login">Admin sign-in</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
