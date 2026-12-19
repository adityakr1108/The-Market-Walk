import { useEffect, useRef, useState } from 'react';
import { jsonBody } from './commerce';
import type { Customer } from './commerce';
import { marketRequest } from './marketTypes';

type Proof = { credential: string; verifier: string };
type GoogleAPI = {
  initialize: (settings: {client_id: string; nonce: string; callback: (value: {credential?: string}) => void}) => void;
  renderButton: (container: HTMLElement, settings: { theme: string; size: string; text: string }) => void;
};
type GoogleWindow = Window & { google?: { accounts?: { id?: GoogleAPI } } };

const storefrontOrigin = 'https://marketwalk.adityakr1108.tech';
const previewHost = window.location.hostname.endsWith('.the-market-walk.pages.dev') ||
  window.location.hostname === 'the-market-walk.pages.dev';
const productionClientId = window.location.origin === storefrontOrigin
  ? '865849062860-h0jlpuadja0g6e0ov041sovj1gut06qg.apps.googleusercontent.com'
  : '';
const clientId = import.meta.env.VITE_MARKET_GOOGLE_CLIENT_ID?.trim() || productionClientId;
let googleLibrary: Promise<GoogleAPI> | undefined;

function loadGoogleLibrary() {
  const googleWindow = window as GoogleWindow;
  const existing = googleWindow.google?.accounts?.id;
  if (existing) return Promise.resolve(existing);
  if (!googleLibrary) {
    googleLibrary = new Promise<GoogleAPI>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.onload = () => {
        const api = googleWindow.google?.accounts?.id;
        if (api) resolve(api);
        else reject(new Error('Google sign-in is unavailable.'));
      };
      script.onerror = () => {
        script.remove();
        reject(new Error('Google sign-in is unavailable.'));
      };
      document.head.appendChild(script);
    }).catch(error => {
      googleLibrary = undefined;
      throw error;
    });
  }
  return googleLibrary;
}

function toHex(bytes: Uint8Array) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

export function GoogleCustomerAccess({ linking = false, create = false, onAuthenticated, onLinked }: {
  linking?: boolean;
  create?: boolean;
  onAuthenticated?: (customer: Customer) => void;
  onLinked?: () => void;
}) {
  const buttonRef = useRef<HTMLDivElement>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [linked, setLinked] = useState(false);
  const submitRef = useRef<(proof: Proof) => Promise<void>>();
  const controllerRef = useRef<AbortController>();
  const activeRequest = useRef(false);

  async function submit(proof: Proof) {
    const signal = controllerRef.current?.signal;
    if (activeRequest.current || signal?.aborted) return;
    activeRequest.current = true;
    setWorking(true);
    setError('');
    try {
      const result = await marketRequest<{ customer?: Customer }>(
        linking ? 'customer/google/link' : 'customer/google',
        { ...jsonBody(proof), signal },
      );
      if (signal?.aborted) return;
      if (linking) {
        setLinked(true);
        onLinked?.();
      }
      else if (result.customer) onAuthenticated?.(result.customer);
      else throw new Error('Google sign-in did not complete.');
    } catch (reason) {
      if (!signal?.aborted) setError(reason instanceof Error ? reason.message : 'Google sign-in failed.');
    } finally {
      activeRequest.current = false;
      if (!signal?.aborted) setWorking(false);
    }
  }

  useEffect(() => { submitRef.current = submit; });

  useEffect(() => {
    const container = buttonRef.current;
    if (!clientId || !container) return;
    const controller = new AbortController();
    controllerRef.current = controller;

    async function mountButton(target: HTMLElement, id: string) {
      try {
        const verifier = toHex(crypto.getRandomValues(new Uint8Array(32)));
        const nonce = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
        const google = await loadGoogleLibrary();
        if (controller.signal.aborted) return;
        google.initialize({
          client_id: id,
          nonce,
          callback: ({ credential }) => {
            if (!controller.signal.aborted && credential) void submitRef.current?.({ credential, verifier });
          },
        });
        google.renderButton(target, { theme: 'outline', size: 'large', text: linking ? 'continue_with' : create ? 'signup_with' : 'signin_with' });
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Google sign-in is unavailable.');
      }
    }

    void mountButton(container, clientId);
    return () => {
      controller.abort();
      container.replaceChildren();
    };
  }, [create, linking]);

  if (!clientId) {
    if (linking) return <p className="text-sm text-muted-foreground">Google linking is unavailable on this site.</p>;
    if (!previewHost) return null;
    const livePath = window.location.pathname === '/mall' ? '/mall' : create ? '/register' : '/sign-in';
    return <p className="text-sm">Google sign-in is unavailable on this preview.{' '}
      <a className="underline" href={storefrontOrigin + livePath}>Use the live storefront</a>.
    </p>;
  }
  return (
    <div className="space-y-3">
      <div ref={buttonRef} hidden={linked} />
      {working && <p role="status">Checking your Google sign-in…</p>}
      {linked && <p role="status">Google sign-in linked.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!linking && <p className="customer-access-divider">or use email</p>}
    </div>
  );
}
