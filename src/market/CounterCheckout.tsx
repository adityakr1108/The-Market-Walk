import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'qrcode';
import { ArrowLeft, Check, Printer, ScanLine, ShoppingBasket, Volume2, VolumeX } from 'lucide-react';
import { CustomerAccess } from './CustomerAccess';
import { setQuantity } from './commerce';
import { money } from './marketTypes';
import type { MarketQuote } from './marketTypes';
import { counterScanTiming, type TillDisplay } from './marketTill';
import { useCheckout } from './useCheckout';
import { DeliveryDetails, FulfillmentFields, needsFulfillmentUpdate, pickupDraft, PriceBreakdown } from './FulfillmentFields';

type ScanUnit = { productId: string; price: number };
type Scan = { quote: MarketQuote; steps: ScanUnit[]; index: number; total: number; read: boolean };

function playBeep(context: AudioContext | undefined) {
  if (!context || context.state !== 'running') return;
  const start = context.currentTime;
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  oscillator.frequency.value = 1360;
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(.18, start + .008);
  envelope.gain.exponentialRampToValueAtTime(.0001, start + .13);
  oscillator.connect(envelope).connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + .14);
  oscillator.onended = () => { oscillator.disconnect(); envelope.disconnect(); };
}

export default function CounterCheckout({ onDisplay, onClose, showGoogle }: {
  showGoogle: boolean;
  onDisplay: (state?: TillDisplay) => void;
  onClose: () => void;
}) {
  const { catalog, account, units, lineItems, missing, current, receipt, problem, storefrontIssue, recoveringQuote, busy, checkout, refreshQuote, fulfillment, applyFulfillment } = useCheckout();
  const [draft,setDraft] = useState(pickupDraft);
  const needsUpdate = needsFulfillmentUpdate(draft,fulfillment);
  const [scan, setScan] = useState<Scan>();
  const [muted, setMuted] = useState(false);
  const audio = useRef<AudioContext>();
  const silent = useRef(false);
  const job = current && scan?.quote === current ? scan : undefined;
  const active = job?.steps[job.index];
  const item = active && lineItems.find(line => line.product.id === active.productId);
  const finished = Boolean(job && !active);
  const scanImage = item?.product.image;
  const scanName = item?.product.name;
  const scannedUnits = new Map<string, number>();
  if (job) {
    for (const { productId } of job.steps.slice(0,job.index + Number(job.read))) {
      scannedUnits.set(productId,(scannedUnits.get(productId) ?? 0) + 1);
    }
  }
  const invalidStock = current?.items.some(line => (line.stock ?? 0) < (units.find(([id]) => id === line.productId)?.[1] ?? 0));
  const qr = useMemo(() => {
    if (!receipt) return undefined;
    const code = create('THE MARKET WALK | ORDER REFERENCE | ' + (receipt.number ?? receipt.id), { errorCorrectionLevel: 'M' });
    return code.modules;
  }, [receipt]);

  function enableAudio() {
    if (typeof AudioContext !== 'undefined') {
      try {
        audio.current ??= new AudioContext();
        void audio.current.resume().catch(() => {});
      } catch { /* The monitor still confirms each item if audio is unavailable. */ }
    }
  }

  function openBasket() {
    if (!current || needsUpdate || invalidStock || missing?.length) return;
    if (!silent.current) enableAudio();
    const counts = new Map(units);
    const steps = current.items.flatMap(line => {
      const quantity = counts.get(line.productId) ?? 0;
      return Array.from({ length: quantity }, (_, index) => ({
        productId: line.productId,
        price: Math.floor(line.subtotal * (index + 1) / quantity) - Math.floor(line.subtotal * index / quantity),
      }));
    });
    setScan({ quote: current, steps, index: 0, total: 0, read: false });
  }

  useEffect(() => {
    if (!job || !active) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = job.read ? (reduced ? 95 : counterScanTiming.nextAt - counterScanTiming.soundAt) : (reduced ? 140 : counterScanTiming.soundAt);
    const timer = window.setTimeout(() => {
      if (job.read) setScan({ ...job, index: job.index + 1, read: false });
      else {
        if (!silent.current) playBeep(audio.current);
        setScan({ ...job, total: job.total + active.price, read: true });
      }
    }, duration);
    return () => window.clearTimeout(timer);
  }, [job, active]);
  useEffect(() => () => { if (audio.current) void audio.current.close().catch(() => {}); }, []);

  useEffect(() => {
    if (receipt && qr) {
      onDisplay({
        phase: 'receipt', label: 'Amount due', amount: money(receipt.total, receipt.currency, 'en-IN'),
        detail: receipt.number ?? 'Bill ready', qr, receiptId: receipt.id,
      });
      return;
    }
    if (job) {
      onDisplay({
        phase: finished ? 'review' : 'scan',
        label: finished ? 'Basket checked' : job.read ? 'Item scanned' : 'Scanning item',
        amount: money(job.total,job.quote.currency,'en-IN'),
        detail: finished ? 'Ready to generate bill' : scanName ? scanName + ' · ' + (job.index + 1) + '/' + job.steps.length : 'Checking basket',
        image: scanImage,
        scanStep: job.index,
        read: job.read,
      });
      return;
    }
    onDisplay();
  }, [onDisplay, receipt, qr, job, finished, scanImage, scanName]);
  useEffect(() => () => onDisplay(), [onDisplay]);

  const qrPath = useMemo(() => {
    if (!qr) return '';
    return Array.from(qr.data, (filled, index) => filled
      ? 'M' + (index % qr.size + 4) + ' ' + (Math.floor(index / qr.size) + 4) + 'h1v1h-1z'
      : '').join('');
  }, [qr]);

  return <div className="market-panel-inner till-checkout">
    <button className="market-back" type="button" onClick={onClose} disabled={busy}><ArrowLeft size={15} /> Back to the mall</button>
    {receipt ? <div className="market-receipt till-receipt">
      <h2>Bill ready</h2>
      <p>{receipt.number} · {receipt.method === 'cod' ? 'Cash on delivery' : 'Payment due at counter'}</p>
      <DeliveryDetails order={receipt} />
      {receipt.items.map(line => <div key={line.productId}><span>{line.quantity} × {line.name}</span><strong>{money(line.unitPrice*line.quantity, receipt.currency, 'en-IN')}</strong></div>)}
      <PriceBreakdown order={receipt} />
      {qr && <figure className="till-qr">
        <svg role="img" aria-label="Order reference QR code" viewBox={`0 0 ${qr.size+8} ${qr.size+8}`} shapeRendering="crispEdges">
          <rect width="100%" height="100%" fill="white" /><path d={qrPath} fill="black" />
        </svg>
        <figcaption>{receipt.method === 'cod' ? 'Order reference. Pay cash on delivery.' : 'Order reference. Pay at the counter.'}</figcaption>
      </figure>}
      <button className="market-primary" type="button" onClick={() => window.print()}><Printer size={16} /> Print bill</button>
    </div> : <>
      <div className="till-heading"><span><ScanLine size={21} /></span><h1>Checkout counter</h1>
        <button className="till-sound" type="button" aria-label={muted ? 'Unmute scanner' : 'Mute scanner'} onClick={() => {
          silent.current = !silent.current;
          setMuted(silent.current);
          if (!silent.current) enableAudio();
        }}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
      </div>
      {catalog.isPending && <p role="status">Loading your basket…</p>}
      {catalog.error && <p role="alert">{catalog.error.message}</p>}
      {!units.length && <p>Your basket is empty. Pick up an item to start checkout.</p>}
      {missing?.length ? <p className="market-error" role="alert">An item is no longer available. <button type="button" className="market-back" onClick={() => missing.forEach(([id]) => setQuantity(id,0))}>Remove unavailable items</button></p> : null}
      {lineItems.length > 0 && <>
        <ul className="till-items" aria-label="Items to scan">
          {lineItems.map(({ product, quantity }) => {
            const scanned = scannedUnits.get(product.id) ?? 0;
            const checked = scanned === quantity;
            const scanning = active?.productId === product.id;
            return <li key={product.id} className={scanning ? 'till-item-active' : undefined}>
              {product.image && <img src={product.image} alt="" />}
              <span><b>{product.name}</b><small>{money(product.price, catalog.data.currency, catalog.data.locale)} each</small>
                <small>{job ? `${scanned} of ${quantity} scanned` : `Qty ${quantity}`}</small></span>
              {checked ? <Check size={17} aria-hidden="true" /> :
                <button type="button" className="market-back" aria-label={'Remove ' + product.name} disabled={busy || !!job} onClick={() => setQuantity(product.id,0)}>Remove</button>}
            </li>;
          })}
        </ul>
        {job && <>
          <p className="till-progress" role="status">{finished ? 'All items checked.' : `${job.read ? 'Scanned' : 'Scanning'} item ${job.index + 1} of ${job.steps.length}`}</p>
          {!finished && <div className="till-total"><span>Running total</span><strong>{money(job.total,job.quote.currency,'en-IN')}</strong></div>}
        </>}
        {account.isPending ? <p role="status">Checking your account…</p> :
          account.isSuccess && !account.data && <CustomerAccess showGoogle={showGoogle} />}
        {account.error && <div><p role="alert">{account.error.message}</p>
          <button className="market-back" type="button" onClick={() => void account.refetch()}>Retry account check</button></div>}
        {!job && <FulfillmentFields draft={draft} onChange={setDraft} apply={applyFulfillment} busy={busy} changed={needsUpdate} />}
        {invalidStock && <p className="market-error" role="alert">The basket exceeds available stock. Remove the affected item before scanning.</p>}
        {recoveringQuote && <p role="status">Updating your bill…</p>}
        {storefrontIssue && <p role="alert">
          {storefrontIssue.url
            ? <>Checkout is available on the <a href={storefrontIssue.url + location.pathname}>live storefront</a>.</>
            : 'Checkout is unavailable on this storefront.'}
        </p>}
        {problem && <p className="market-error" role="alert">{problem} <button type="button" className="market-back" onClick={() => { setScan(undefined); refreshQuote(); }}>Refresh bill</button></p>}
        {account.data && !job &&
          <button className="market-primary" type="button" disabled={!current || needsUpdate || !!missing?.length || invalidStock} onClick={openBasket}><ShoppingBasket size={17} /> Open basket</button>}
        {job && !finished && <button className="market-back" type="button" onClick={() => setScan(undefined)}>Cancel scan</button>}
        {finished && job && <>
          <PriceBreakdown order={job.quote} />
          <button className="market-primary" type="button" disabled={busy || !current || !!problem || !!storefrontIssue || !account.data} onClick={() => void checkout()}><ScanLine size={17} /> {busy ? 'Generating bill…' : 'Generate bill'}</button>
          <button className="market-back" type="button" disabled={busy} onClick={() => setScan(undefined)}>Edit basket</button>
        </>}
      </>}
    </>}
  </div>;
}
