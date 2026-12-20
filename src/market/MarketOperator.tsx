import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, CreditCard, History, LockKeyhole, Package, Plus, ReceiptText, RefreshCw, Search, Truck } from 'lucide-react';
import { marketRefreshMs, marketRequest, MarketRequestError, money } from './marketTypes';
import type { MarketProduct, MarketStore, Receipt } from './marketTypes';
import FulfillmentAdmin from './FulfillmentAdmin';
import type { FulfillmentSettings } from './FulfillmentAdmin';
import OperatorOrders from './OperatorOrders';
import './market.css';
import OperatorPremiumOrders from './OperatorPremiumOrders';
import type { PremiumOrder } from './marketTypes';
import './operator.css';

const emptyProduct = { id: '', name: '', description: '', brand: '', image: '', roomId: '', price: 0, stock: 0, category: '' };
type InventoryMovement = { id: string; product: string; change: number; stock: number; reason: 'purchase' | 'cancellation' | 'admin'; order?: string; recordedAt: string };
const movementLabels = { purchase: 'Purchase', cancellation: 'Stock returned', admin: 'Admin adjustment' };

export default function MarketOperator() {
  const [checkingSession, setCheckingSession] = useState(true);
  const [store, setStore] = useState<MarketStore>();
  const [archived, setArchived] = useState<MarketProduct[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [memberships, setMemberships] = useState<PremiumOrder[]>([]);
  const [editing, setEditing] = useState<MarketProduct>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pendingDelete, setPendingDelete] = useState('');
  const [section, setSection] = useState<'catalog' | 'receipts' | 'premium' | 'fulfillment'>('catalog');
  const [settings, setSettings] = useState<FulfillmentSettings>({zones:[],coupons:[]});
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [restockOnly, setRestockOnly] = useState(false);
  const [movements, setMovements] = useState<InventoryMovement[]>();
  const matchingProducts = store?.products.filter(product =>
    (!restockOnly || product.stock <= 5) &&
    (!department || product.roomId === department) &&
    [product.name,product.brand,product.category].some(value => value.toLowerCase().includes(search.trim().toLowerCase()))) ?? [];
  const restockCount = store?.products.filter(product => product.stock <= 5).length ?? 0;

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const [catalog, deleted, sales, requests, fulfillment] = await Promise.all([
      marketRequest<MarketStore>('store', { signal }),
      marketRequest<MarketProduct[]>('operator/products/archived', { signal }),
      marketRequest<Receipt[]>('operator/orders', { signal }),
      marketRequest<PremiumOrder[]>('operator/memberships', { signal }),
      marketRequest<FulfillmentSettings>('operator/fulfillment', { signal }),
    ]);
    if (signal?.aborted) return;
    setStore(catalog);
    setArchived(deleted);
    setReceipts(sales);
    setMemberships(requests);
    setSettings(fulfillment);
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    marketRequest('operator/session', { signal: abort.signal })
      .then(() => refresh(abort.signal))
      .catch(reason => {
        if (!abort.signal.aborted && !(reason instanceof MarketRequestError && reason.status === 401)) {
          setError(reason instanceof Error ? reason.message : 'Could not check the staff session.');
        }
      })
      .finally(() => { if (!abort.signal.aborted) setCheckingSession(false); });
    return () => abort.abort();
  }, [refresh]);

  const clearConsole = useCallback(() => {
    setStore(undefined); setArchived([]); setReceipts([]); setEditing(undefined); setPendingDelete('');
    setMemberships([]); setSettings({ zones: [], coupons: [] }); setSection('catalog'); setSearch(''); setDepartment('');
    setRestockOnly(false); setMovements(undefined);
  }, []);

  const signedIn = store !== undefined;
  useEffect(() => {
    if (!signedIn || busy || section === 'fulfillment') return;
    let request: AbortController | undefined;
    let timer: number | undefined;

    function stop() {
      window.clearTimeout(timer);
      request?.abort();
    }

    async function refreshSection() {
      if (document.hidden) return;
      window.clearTimeout(timer);
      request?.abort();
      const controller = new AbortController();
      request = controller;
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
      let delay = marketRefreshMs;
      try {
        if (section === 'premium') {
          const orders = await marketRequest<PremiumOrder[]>('operator/memberships', { signal });
          if (!signal.aborted) setMemberships(orders);
        } else if (section === 'receipts') {
          const orders = await marketRequest<Receipt[]>('operator/orders', { signal });
          if (!signal.aborted) setReceipts(orders);
        } else {
          const catalog = await marketRequest<MarketStore>('store', { signal });
          if (!signal.aborted) setStore(catalog);
        }
      } catch (reason) {
        if (controller.signal.aborted) return;
        if (reason instanceof MarketRequestError && reason.status === 401) {
          clearConsole();
          setError('Your staff session expired. Sign in again.');
          return;
        }
        delay = 60_000;
      }
      if (!controller.signal.aborted && !document.hidden) timer = window.setTimeout(refreshSection, delay);
    }

    function onVisibility() {
      if (document.hidden) stop();
      else void refreshSection();
    }

    if (!document.hidden) timer = window.setTimeout(refreshSection, marketRefreshMs);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [busy, clearConsole, section, signedIn]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try { await action(); }
    catch (reason) {
      if (reason instanceof MarketRequestError && reason.status === 401) clearConsole();
      setError(reason instanceof Error ? reason.message : 'The operation could not be completed.');
    }
    finally { setBusy(false); }
  }

  function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    void run(async () => {
      await marketRequest('operator/session', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: values.get('username'), password: values.get('password') }),
      });
      form.reset();
      await refresh();
    });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const values = new FormData(event.currentTarget);
    const id = editing.id;
    const stock = Number(values.get('stock'));
    const body = {
      name: values.get('name'),
      description: values.get('description'),
      brand: values.get('brand'),
      image: values.get('image'),
      roomId: values.get('roomId'),
      price: Math.round(Number(values.get('price')) * 100),
      stock: !id || stock !== editing.stock ? stock : undefined,
      expectedStock: id && stock !== editing.stock ? editing.stock : undefined,
    };
    void run(async () => {
      const photo = values.get('photo');
      if (photo instanceof File && photo.size) {
        const upload = new FormData();
        upload.append('photo',photo);
        const result = await marketRequest<{image:string}>('operator/photos', {method:'POST',body:upload});
        body.image = result.image;
      }
      const product = await marketRequest<MarketProduct>(id ? 'operator/products/' + id : 'operator/products', {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      setEditing(undefined);
      setNotice(id ? 'Updated ' + product.name : 'Added ' + product.name);
      await refresh();
    });
  }

  function confirmPayment(path: string) {
    if (!window.confirm('Confirm only after receiving the full payment. Mark it as paid?')) return;
    void run(async () => {
      await marketRequest('operator/' + path + '/paid', {method:'POST'});
      await refresh();
      setNotice('Payment confirmed.');
    });
  }

  function updateOrder(id: string, action: string, status?: string) {
    if (action === 'cancel' && !window.confirm('Cancel this unpaid order and return its items to stock?')) return;
    void run(async () => {
      await marketRequest('operator/orders/' + id + '/' + action, status
        ? { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) }
        : { method: 'POST' });
      await refresh();
      setMovements(undefined);
      if (action === 'cancel') setNotice('Order cancelled and stock returned.');
    });
  }

  function archive(product: MarketProduct, restore = false) {
    void run(async () => {
      await marketRequest('operator/products/' + product.id + (restore ? '/restore' : ''), {
        method: restore ? 'POST' : 'DELETE',
      });
      setPendingDelete('');
      if (editing?.id === product.id) setEditing(undefined);
      setNotice(restore ? 'Restored ' + product.name : 'Removed ' + product.name + ' from the catalog');
      await refresh();
    });
  }

  return (
    <main className="operator-shell">
      <header className="operator-header">
        <Link to="/store" className="operator-brand"><span><Package size={18} /></span><b>The Market Walk</b></Link>
        <div className="operator-actions">
        <Link to="/store">View storefront <ArrowUpRight size={15} /></Link>
        {store && <button type="button" className="market-basket-button" disabled={busy} onClick={() => void run(async () => {
          await marketRequest('operator/session', { method: 'DELETE' });
          clearConsole();
        })}>Sign out</button>}
        </div>
      </header>
      <div className={store ? 'operator-workspace' : 'operator-login'}>
        {store && <nav aria-label="Admin sections" className="operator-nav">
          <button type="button" aria-pressed={section === 'catalog'} onClick={() => setSection('catalog')}><Package size={18} /> Catalog</button>
          <button type="button" aria-pressed={section === 'receipts'} onClick={() => setSection('receipts')}><ReceiptText size={18} /> Orders</button>
          <button type="button" aria-pressed={section === 'fulfillment'} onClick={() => setSection('fulfillment')}><Truck size={18} /> Delivery &amp; discounts</button>
          <button type="button" aria-pressed={section === 'premium'} onClick={() => setSection('premium')}><CreditCard size={18} /> Premium</button>
        </nav>}
        <div className="operator-content">
          <div className="operator-title">{!store && <LockKeyhole size={25} />}<h1>{store ? {catalog:'Product catalog',receipts:'Orders and receipts',premium:'Premium orders',fulfillment:'Delivery and discounts'}[section] : 'Staff sign-in'}</h1>
            {store && <button className="operator-secondary" type="button" disabled={busy} onClick={() => void run(refresh)}><RefreshCw size={16} />Refresh</button>}
          </div>
          {error && <p role="alert" className="market-error">{error}</p>}
          {notice && <p className="operator-notice" role="status">{notice}</p>}
          {checkingSession ? <p role="status">Checking staff session…</p> : !store ? (
            <form onSubmit={signIn} className="market-admin-form max-w-sm">
              <label>Username<input name="username" autoComplete="username" maxLength={120} required /></label>
              <label>Password<input name="password" type="password" autoComplete="current-password" maxLength={512} required /></label>
              <button type="submit" className="market-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
            </form>
          ) : (
            <>
              {section === 'catalog' && <dl className="operator-metrics">
                <div><dt>Active products</dt><dd>{store.products.length}</dd></div>
                <div><dt>Needs restocking (0–5)</dt><dd>{restockCount}</dd></div>
                <div><dt>Archived products</dt><dd>{archived.length}</dd></div>
              </dl>}
              {section === 'catalog' && <section className="operator-card">
                <div className="operator-panel-heading">
                  <h2>Inventory</h2>
                  <button type="button" className="market-basket-button" disabled={busy} onClick={() => setEditing({ ...emptyProduct, roomId: store.rooms[0]?.id || '' })}><Plus size={16} />Add product</button>
                </div>
                <div className="operator-filters">
                  <label><Search size={16} /><input type="search" aria-label="Search inventory" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or brand" /></label>
                  <select aria-label="Filter by department" value={department} onChange={e => setDepartment(e.target.value)}><option value="">All departments</option>{store.rooms.map(room => <option key={room.id} value={room.id}>{room.label}</option>)}</select>
                </div>
                <div className="market-admin-actions mb-3">
                  <button className="operator-secondary" type="button" aria-pressed={restockOnly} onClick={() => setRestockOnly(value => !value)}>Needs restocking <span>{restockCount}</span></button>
                  <button className="operator-secondary" type="button" aria-expanded={Boolean(movements)} disabled={busy} onClick={() => {
                    if (movements) setMovements(undefined);
                    else void run(async () => setMovements(await marketRequest<InventoryMovement[]>('operator/inventory')));
                  }}><History size={16} />{movements ? 'Hide stock history' : 'View stock history'}</button>
                </div>
                {movements && <section className="operator-inset">
                  <h3>Recent stock changes</h3>
                  {movements.length === 0 && <p>No stock changes recorded yet.</p>}
                  <ul>{movements.map(change => <li className="market-line" key={change.id}>
                    <span>{change.product} · {movementLabels[change.reason]}{change.order && ' · ' + change.order}</span>
                    <span>{change.change > 0 ? '+' : ''}{change.change} · {change.stock} left · {new Date(change.recordedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</span>
                  </li>)}</ul>
                </section>}
                {editing && <form key={editing.id || 'new'} className="market-admin-form" onSubmit={save}>
                  <h3 className="font-semibold">{editing.id ? 'Edit product' : 'New product'}</h3>
                  <label>Product name<input name="name" defaultValue={editing.name} required maxLength={160} /></label>
                  <label>Description<textarea name="description" defaultValue={editing.description} rows={3} maxLength={3000} required /></label>
                  <label>Brand<input name="brand" defaultValue={editing.brand} maxLength={120} required /></label>
                  <label>Department<select name="roomId" defaultValue={editing.roomId} required>
                    {store.rooms.map(room => <option key={room.id} value={room.id}>{room.label}</option>)}
                  </select></label>
                  <label>Upload product photo<input type="file" name="photo" accept="image/jpeg,image/png" /></label>
                  <small>JPEG or PNG, up to 8 MB. The uploaded photo replaces the current image in both storefronts.</small>
                  <label>Image URL<input name="image" defaultValue={editing.image} placeholder="https://… or /mall-photos/…" maxLength={2000} /></label>
                  <div className="grid grid-cols-2 gap-2">
                    <label>Price (₹)<input type="number" name="price" min="0" max="10000000" step=".01" defaultValue={editing.price / 100} required /></label>
                    <label>Stock<input type="number" name="stock" min="0" max="100000" step="1" defaultValue={editing.stock} required /></label>
                  </div>
                  <div className="market-admin-actions">
                    <button className="market-basket-button" type="submit" disabled={busy}>Save product</button>
                    <button className="market-back" type="button" disabled={busy} onClick={() => setEditing(undefined)}>Cancel</button>
                  </div>
                </form>}
                <div className="operator-product-list">
                  {matchingProducts.length > 0 && <div className="operator-inventory-head" aria-hidden="true"><span>Product</span><span>Department</span><span>Stock</span><span>Price</span><span>Actions</span></div>}
                  {!matchingProducts.length && <p className="operator-order-empty">No products match these filters.</p>}
                  {matchingProducts.map(product => <div className="operator-inventory-row" key={product.id}>
                    <div className="operator-product">{product.image && <img src={product.image} alt="" loading="lazy" />}<span><b>{product.name}</b><small>{product.brand}</small></span></div>
                    <span className="operator-inventory-value" data-label="Department">{product.category}</span>
                    <span className="operator-stock"><span className="operator-order-badge" data-stock={product.stock === 0 ? 'out' : product.stock <= 5 ? 'low' : 'healthy'}>
                      {product.stock === 0 ? 'Out of stock' : product.stock <= 5 ? product.stock + ' left · Low stock' : product.stock + ' in stock'}
                    </span></span>
                    <b className="operator-inventory-value" data-label="Price">{money(product.price, store.currency, store.locale)}</b>
                    <div className="market-admin-actions">
                      {pendingDelete === product.id ? <>
                        <button type="button" disabled={busy} onClick={() => archive(product)}>Remove</button>
                        <button type="button" disabled={busy} onClick={() => setPendingDelete('')}>Cancel</button>
                      </> : <>
                        <button type="button" aria-label={'Edit ' + product.name} disabled={busy} onClick={() => setEditing(product)}>Edit</button>
                        <button type="button" aria-label={'Archive ' + product.name} disabled={busy} onClick={() => setPendingDelete(product.id)}>Archive</button>
                      </>}
                    </div>
                  </div>)}
                </div>
                {archived.length > 0 && <details className="operator-inset">
                  <summary>Removed products ({archived.length})</summary>
                  {archived.map(product => <div className="market-line" key={product.id}>
                    <span>{product.name}</span><button type="button" disabled={busy} onClick={() => archive(product, true)}>Restore</button>
                  </div>)}
                </details>}
              </section>}
              {section === 'fulfillment' && <FulfillmentAdmin settings={settings} busy={busy} run={run} refresh={refresh} />}
              {section === 'receipts' && <OperatorOrders receipts={receipts} locale={store.locale} busy={busy}
                confirmPayment={confirmPayment} updateOrder={updateOrder} />}
              {section === 'premium' && <OperatorPremiumOrders orders={memberships} busy={busy} confirmPayment={confirmPayment} />}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
