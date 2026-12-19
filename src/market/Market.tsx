import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Armchair, Box, Compass, CookingPot, Cpu, Map, MapPin, Maximize, Minimize, Plus, RotateCw, ScanLine, Shirt, ShoppingBag, ShoppingBasket, UserRound, Wheat, X } from 'lucide-react';
import { addProduct, isPremium, useBasket, useCatalog, useCustomer } from './commerce';
import { money } from './marketTypes';
import type { MarketProduct, MarketRoom } from './marketTypes';
import { openMarketFloor } from './marketScene';
import CounterCheckout from './CounterCheckout';
import { CustomerAccess } from './CustomerAccess';
import type { TillDisplay } from './marketTill';
import type { GuideStatus } from './marketGuide';
import { featureIslands } from './floorFeatures';
import { ShoppingMode } from '@/components/ShoppingMode';
import { FloorMap } from './FloorMap';
import './market.css';

type Aim = { kind: 'counter' } | { kind: 'directory' } | { kind: 'product'; id: string };
type HoverItem = { id: string; x: number; y: number };
const movement = [
  { key: 'KeyW', label: 'Walk forward', Icon: ArrowUp, area: 'forward' },
  { key: 'ArrowLeft', label: 'Turn left', Icon: ArrowLeft, area: 'left' },
  { key: 'KeyS', label: 'Walk backward', Icon: ArrowDown, area: 'back' },
  { key: 'ArrowRight', label: 'Turn right', Icon: ArrowRight, area: 'right' },
];

const visualIcons = { shirt: Shirt, cooking: CookingPot, cpu: Cpu, grocery: Wheat, home: Armchair, bag: ShoppingBag };

function ProductVisual({ product, room, large = false }: { product: MarketProduct; room?: MarketRoom; large?: boolean }) {
  const Icon = visualIcons[room?.visual as keyof typeof visualIcons] || Box;
  if (product.image) return <img className={large ? 'market-product-photo' : undefined} src={product.image} alt={large ? product.name : ''} loading="lazy" />;
  return <div className={large ? 'market-product-art' : 'market-product-icon'} style={{ color: room?.color }} aria-hidden="true"><Icon size={large ? 69 : 20} />{large && <span>{product.brand}</span>}</div>;
}



export default function Market() {
  const [params, setParams] = useSearchParams();
  const requestedProduct = params.get('product') || undefined;
  const catalog = useCatalog();
  const { data: store, isPending: busy } = catalog;
  const connection = catalog.error?.message;
  const { data: customer } = useCustomer();
  const basket = useBasket();
  const viewer = useRef<HTMLElement>(null);
  const accountDialog = useRef<HTMLDialogElement>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const panel = useRef<HTMLElement>(null);
  const floor = useRef<ReturnType<typeof openMarketFloor> | null>(null);
  const [flat, setFlat] = useState(false);
  const [fullscreen, setFullscreen] = useState<'native' | 'expanded'>();
  const [zone, setZone] = useState('floor');
  const [aim, setAim] = useState<Aim | null>(null);
  const [selected, setSelected] = useState<string>();
  const [hovered, setHovered] = useState<HoverItem | null>(null);
  const hoverTimer = useRef<number>();
  const cardActive = useRef(false);
  const [announcement, setAnnouncement] = useState('');
  const [counterOpen, setCounterOpen] = useState(false);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [guideVisible, setGuideVisible] = useState(true);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideQuery, setGuideQuery] = useState('');
  const [guideTargetId, setGuideTargetId] = useState(requestedProduct);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [guideStatus, setGuideStatus] = useState<GuideStatus | null>(null);
  const focusedOnTill = useRef(false);
  const displayState = useRef<TillDisplay>();
  const products = store?.products || [];
  const rooms = store?.rooms || [];
  const mallName = store?.name || 'The Market Walk';
  const basketCount = Object.values(basket.units).reduce((total,n) => total+n, 0);
  const selectedProduct = products.find(item => item.id === selected);
  const stageProduct = selectedProduct || products.find(item => item.id === hovered?.id);
  function openAccount() {
    setAccountOpen(true);
    accountDialog.current?.showModal();
  }
  const showSidebar = flat || counterOpen || guideOpen || directoryOpen;
  const guideTarget = products.find(item => item.id === guideTargetId);
  const guideDepartment = rooms.find(room => room.id === guideTarget?.roomId);
  const requestedUnavailable = Boolean(store && requestedProduct && !products.some(item => item.id === requestedProduct));
  const guideTerm = guideQuery.trim().toLocaleLowerCase();
  const guideMatches = guideTerm ? products.filter(item =>
    [item.name,item.brand,item.category].some(value => value.toLocaleLowerCase().includes(guideTerm))).slice(0,7) : [];
  const currentDepartment = rooms.find(room => room.id === (selectedProduct?.roomId || zone));
  const activeFeature = featureIslands.find(feature => feature.id === zone);
  const areaLabel = rooms.find(room => room.id === zone)?.label || activeFeature?.label || (zone === 'billing' ? 'Billing counter' : 'Market floor');
  const searchTerm = search.trim().toLocaleLowerCase();
  const aisle = products.filter(product =>
    (activeFeature ? activeFeature.products.includes(product.id) : !currentDepartment || product.roomId === currentDepartment.id) &&
    [product.name, product.brand].some(value => value.toLocaleLowerCase().includes(searchTerm)));
  const format = (amount: number) => money(amount, store?.currency || 'INR', store?.locale || 'en-IN');
  const load = catalog.refetch;

  useEffect(() => {
    function syncFullscreen() {
      setFullscreen(mode => document.fullscreenElement === viewer.current ? 'native' : mode === 'native' ? undefined : mode);
    }
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  useEffect(() => {
    if (fullscreen !== 'expanded') return;
    function exitExpanded(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) setFullscreen(undefined);
    }
    window.addEventListener('keydown', exitExpanded);
    return () => window.removeEventListener('keydown', exitExpanded);
  }, [fullscreen]);

  async function toggleFullscreen() {
    if (fullscreen === 'native') {
      if (document.fullscreenElement === viewer.current) await document.exitFullscreen();
      return;
    }
    if (fullscreen === 'expanded') {
      setFullscreen(undefined);
      return;
    }
    if (!viewer.current) return;
    try {
      if (viewer.current.requestFullscreen && document.fullscreenEnabled) {
        await viewer.current.requestFullscreen({ navigationUI: 'hide' });
      } else setFullscreen('expanded');
    } catch {
      setFullscreen('expanded');
    }
    canvas.current?.focus({ preventScroll: true });
  }
  const hoverProduct = useCallback((item: HoverItem | null) => {
    window.clearTimeout(hoverTimer.current);
    if (cardActive.current) return;
    if (item) setHovered(item);
    else hoverTimer.current = window.setTimeout(() => setHovered(null), 300);
  }, []);

  const closeProduct = useCallback(() => {
    window.clearTimeout(hoverTimer.current);
    cardActive.current = false;
    setHovered(null);
    setSelected(undefined);
  }, []);

  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  useEffect(() => {
    if (showSidebar && !flat) closeProduct();
  }, [showSidebar, flat, closeProduct]);

  const updateTill = useCallback((state?: TillDisplay) => {
    displayState.current = state;
    floor.current?.updateTill(state);
  }, []);
  const openCounter = useCallback(() => {
    focusedOnTill.current = true;
    setCounterOpen(true);
    setGuideOpen(false);
    setGuideTargetId(undefined);
    setDirectoryOpen(false);
    setSearch('');
    setSelected(undefined);
    setZone('billing');
    floor.current?.travel('billing');
  }, []);
  const interact = useCallback((target: Aim) => {
    if (target.kind === 'counter') openCounter();
    else if (!focusedOnTill.current) {
      if (target.kind === 'directory') {
        setGuideOpen(false);
        setSelected(undefined);
        setDirectoryOpen(true);
        floor.current?.travel('directory');
      } else {
        setGuideOpen(false);
        setDirectoryOpen(false);
        setSelected(target.id);
      }
    }
  }, [openCounter]);
  useEffect(() => {
    if (flat || !store || !canvas.current) return;
    const stageCanvas = canvas.current;
    try {
      const room = openMarketFloor(stageCanvas, store, { zone: setZone, target: setAim, select: interact, hover: hoverProduct, guide: setGuideStatus });
      if (focusedOnTill.current) room.travel('billing');
      room.updateTill(displayState.current);
      floor.current = room;
      const handleContextLoss = (event: Event) => { event.preventDefault(); setFlat(true); };
      stageCanvas.addEventListener('webglcontextlost',handleContextLoss);
      return () => {
        stageCanvas.removeEventListener('webglcontextlost',handleContextLoss);
        room.dispose();
        floor.current = null;
      };
    } catch { setFlat(true); }
  }, [flat, store, interact, hoverProduct]);
  useEffect(() => { floor.current?.setPaused(directoryOpen || guideOpen || accountOpen); }, [directoryOpen, guideOpen, accountOpen, flat, store]);
  useEffect(() => { if (flat && guideDepartment) setZone(guideDepartment.id); }, [flat, guideDepartment]);
  useEffect(() => { floor.current?.showGuide(guideVisible); }, [guideVisible, flat, store]);
  useEffect(() => {
    floor.current?.guideTo(guideVisible ? guideTargetId : undefined);
  }, [guideVisible, guideTargetId, flat, store]);

  useEffect(() => {
    if ((counterOpen || selected || guideOpen) && window.matchMedia('(max-width: 760px)').matches) {
      panel.current?.scrollIntoView({ block: 'start' });
    }
  }, [counterOpen, selected, guideOpen]);

  function toggleDirectory() {
    setGuideOpen(false);
    setDirectoryOpen(open => !open);
    setAim(null);
  }

  function visit(id: string) {
    if (id === 'billing') { openCounter(); return; }
    focusedOnTill.current = false;
    setCounterOpen(false);
    setGuideOpen(false);
    setDirectoryOpen(false);
    closeProduct();
    setSearch('');
    setZone(id);
    floor.current?.travel(id);
    if (!flat) canvas.current?.focus({ preventScroll: true });
  }

  function stopGuidance() {
    setGuideTargetId(undefined);
    if (requestedProduct) setParams({}, { replace: true });
  }

  function findProduct(product: MarketProduct) {
    setGuideOpen(false);
    setDirectoryOpen(false);
    closeProduct();
    setSearch('');
    setGuideVisible(true);
    if (guideVisible && guideTargetId === product.id && !flat) floor.current?.guideTo(product.id);
    setGuideTargetId(product.id);
    if (flat) visit(product.roomId);
    else {
      canvas.current?.scrollIntoView({ block: 'nearest' });
      canvas.current?.focus({ preventScroll: true });
    }
  }

  function productDetails(product: MarketProduct, compact = false) {
    const locked = isPremium(product) && !customer?.premium;
    const count = basket.units[product.id] || 0;
    const limit = Math.min(20, product.stock);
    return <>
      {!compact && <ProductVisual product={product} room={currentDepartment} large />}
      <p className="market-product-kicker">{product.brand} · {product.category}</p>
      <h1>{product.name}</h1>
      <p>{product.description}</p>
      <div className="market-product-bottom"><b>{format(product.price)}</b><span>{product.stock ? product.stock + ' available' : 'Sold out'}</span></div>
      {locked ? customer ? <Link className="market-primary" to="/profile">Unlock Premium</Link>
        : <button type="button" className="market-primary" onClick={openAccount}>Sign in for Premium</button> :
        <button className="market-primary" type="button" disabled={count >= limit} onClick={() => {
          addProduct(product.id, product.stock);
          setAnnouncement(product.name + ' added to basket.');
        }}><Plus size={17} /> {count >= limit && product.stock ? 'Basket limit reached' : 'Add to basket'}{count > 0 && ' (' + count + ')'}</button>}
      {!compact && <button className="market-back market-guide-toggle" type="button" onClick={() => findProduct(product)}>Guide me to this item <ArrowRight size={15} aria-hidden="true" /></button>}
    </>;
  }

  return <main ref={viewer} className="market-shell" data-view-mode={fullscreen}>
    <dialog ref={accountDialog} className="customer-access-dialog" aria-labelledby="mall-account-heading"
      onClose={() => setAccountOpen(false)}>
      <header>
        <h2 id="mall-account-heading">Market Walk account</h2>
        <button type="button" aria-label="Close account panel" onClick={() => accountDialog.current?.close()}><X size={20} /></button>
      </header>
      {accountOpen && <CustomerAccess onAuthenticated={() => accountDialog.current?.close()} />}
    </dialog>
    <header className="market-header">
      <Link to="/mall" className="market-brand" onClick={() => visit('floor')}><span><ShoppingBag size={20} /></span><b>{mallName}</b></Link>
      <ShoppingMode active="mall" />
      <div className="market-header-actions">
        {customer ? <Link to="/profile">Account</Link>
          : <button type="button" className="market-basket-button" onClick={openAccount}><UserRound size={17} /> Sign in</button>}
        <button type="button" onClick={openCounter} className="market-basket-button" aria-label={"Basket, " + basketCount + (basketCount === 1 ? " item" : " items")}><ShoppingBasket size={17} aria-hidden="true" /> <span>Basket</span><b>{basketCount}</b></button>
      </div>
    </header>
    <div className={showSidebar ? 'market-layout' : 'market-layout market-layout-full'}>
      <section className="market-world" aria-label="3D market and navigation">
          <div className="market-view-bar">
            <div><Compass size={17} aria-hidden="true" /><strong>{areaLabel}</strong></div>
            <div>
              <button type="button" onClick={toggleDirectory} aria-expanded={directoryOpen}><Map size={16} aria-hidden="true" /> {directoryOpen ? 'Close map' : 'Floor map'}</button>
              <button type="button" onClick={() => {
                setDirectoryOpen(false);
                setGuideOpen(open => !open);
              }} disabled={counterOpen || !store} aria-expanded={guideOpen}><UserRound size={17} aria-hidden="true" /> Ask Mira</button>
              <button type="button" title="Return to the entrance" aria-label="Return to the entrance" onClick={() => visit('floor')}><RotateCw size={16} aria-hidden="true" /></button>
              <button type="button" onClick={() => void toggleFullscreen()} aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'} disabled={!fullscreen && (flat || !store)}>
                {fullscreen ? <Minimize size={16} aria-hidden="true" /> : <Maximize size={16} aria-hidden="true" />}
                <span className="market-fullscreen-label">{fullscreen ? 'Exit fullscreen' : 'Fullscreen'}</span>
              </button>
            </div>
          </div>
          <div className="market-stage" onKeyDown={event => {
            if (event.key === 'Escape' && stageProduct && !showSidebar) {
              event.preventDefault();
              closeProduct();
              canvas.current?.focus({ preventScroll: true });
            }
          }}>
            {!flat && !busy && store && <canvas ref={canvas} tabIndex={directoryOpen ? -1 : 0} aria-label="The Market Walk. Use W A S D to move, drag to look, and E to interact." />}
            {stageProduct && !showSidebar && <section className="market-hover-product market-panel-inner" aria-label={'Product details for ' + stageProduct.name}
              style={{ '--item-x': hovered && !selected ? hovered.x + '%' : '2%', '--item-y': hovered && !selected ? hovered.y + '%' : '4%' } as CSSProperties}
              onPointerEnter={() => { cardActive.current = true; window.clearTimeout(hoverTimer.current); }}
              onPointerLeave={event => { if (event.currentTarget.querySelector(':focus-visible')) return; cardActive.current = false; hoverProduct(null); }}
              onFocus={() => { cardActive.current = true; window.clearTimeout(hoverTimer.current); }}
              onBlur={event => { if (event.currentTarget.contains(event.relatedTarget)) return; cardActive.current = false; hoverProduct(null); }}>
              <button className="market-hover-close" type="button" aria-label="Close product details" onClick={() => {
                closeProduct(); canvas.current?.focus({ preventScroll: true });
              }}><X size={17} /></button>
              {productDetails(stageProduct,true)}
            </section>}
            {busy && <div className="market-intro"><ShoppingBag size={34} /><h1>Opening the market</h1><p>Loading stock and building the floor.</p></div>}
            {connection && !store && <div className="market-intro"><Box size={34} /><h1>Market unavailable</h1><p>{connection}</p><button type="button" onClick={() => void load()}>Try again</button></div>}
            {flat && !connection && <div className="market-intro"><Compass size={38} /><h1>Browse the market</h1><p>Choose an aisle below and add products from the catalog panel.</p></div>}
            {!flat && !busy && store && !directoryOpen && <>
              <div className="market-reticle" aria-hidden="true" />
              {aim && !counterOpen && !guideOpen && (!stageProduct || aim.kind !== 'product') && <button type="button" className="market-interact" onClick={() => interact(aim)}>
                <kbd>E</kbd> {aim.kind === 'counter' ? 'Open billing' : aim.kind === 'directory' ? 'Open floor directory' : (products.find(product => product.id === aim.id)?.name || 'Inspect product')}
              </button>}
              <div className="market-control-pad" aria-label="On-screen movement">
                {movement.map(({ key, label, Icon, area }) => <button key={key} type="button" style={{ gridArea: area }}
                  aria-label={label} onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); floor.current?.press(key, true); }}
                  onPointerUp={() => floor.current?.press(key, false)}
                  onPointerCancel={() => floor.current?.press(key, false)}
                  onLostPointerCapture={() => floor.current?.press(key, false)}>
                  <Icon size={19} />
                </button>)}
              </div>
            </>}
            {directoryOpen && store && <FloorMap store={store} area={zone} onVisit={visit} onFindProduct={findProduct} />}
          </div>
          {requestedUnavailable && <div className="market-guide-trip"><MapPin size={20} aria-hidden="true" />
            <div><strong>Product no longer available</strong><span>Search the floor map for another item.</span></div>
            <button type="button" className="market-back" onClick={stopGuidance}>Dismiss</button>
          </div>}
          {guideTarget && !counterOpen && <div className="market-guide-trip">
            <MapPin size={20} aria-hidden="true" />
            <div><strong>{guideTarget.name}</strong><span role="status">{flat ? 'Find it in ' + guideTarget.category + '.' :
              guideStatus === 'arrived' ? 'You’re here. Look for the marker above the item.' :
              guideStatus === 'waiting' ? 'Mira is waiting by the display. Follow the floor markers to meet her.' :
              guideStatus === 'unavailable' ? 'Mira couldn’t find an open route. Try the floor map.' :
              'Mira is walking to the display. Follow her or use the green floor markers.'}</span></div>
            <div className="market-guide-actions">
              {guideDepartment && !flat && <button type="button" onClick={() => {
                stopGuidance();
                visit(guideDepartment.id);
              }}>Go to {guideDepartment.label}</button>}
              <Link to={'/product/' + guideTarget.id}>View product</Link>
              <button type="button" className="market-back" onClick={stopGuidance}>Stop guidance</button>
            </div>
          </div>}
          <div className="market-hints">
            {!flat && <button type="button" aria-expanded={controlsOpen} aria-controls="market-controls-help"
              onClick={() => setControlsOpen(open => !open)}>{controlsOpen ? 'Hide controls' : 'How to move'}</button>}
            <button type="button" onClick={() => { setFlat(value => !value); if (!counterOpen) setZone(guideTarget?.roomId ?? 'floor'); closeProduct(); setAim(null); }}>{flat ? 'Open 3D view' : 'Use catalog view'}</button>
            {!flat && controlsOpen && <div id="market-controls-help" className="market-controls-help">
              <span><kbd>W A S D</kbd> Move</span><span>Drag to look</span><span><kbd>E</kbd> Inspect</span>
              <span>On touchscreens, use the arrows to move and tap a product to inspect it.</span>
            </div>}
          </div>

        <nav aria-label="Floor directory" className="market-directory" hidden={directoryOpen}>
          <button type="button" className="market-counter-shortcut" onClick={openCounter}><ScanLine size={16} /> Billing counter</button>
          {rooms.map(area => <button type="button" aria-pressed={currentDepartment?.id === area.id} key={area.id} onClick={() => visit(area.id)}><span style={{background:area.color}} />{area.label}</button>)}
          {featureIslands.map(area => <button type="button" aria-pressed={activeFeature?.id === area.id} key={area.id} onClick={() => visit(area.id)}><span style={{background:area.color}} />{area.label}</button>)}
        </nav>
      </section>
      {showSidebar && <aside className="market-panel" ref={panel} aria-label="Market catalog">
        {counterOpen ? <CounterCheckout showGoogle={!accountOpen} onDisplay={updateTill} onClose={() => visit('floor')} /> : <div className="market-panel-inner">
          {guideOpen ? <>
            <div className="market-panel-heading"><UserRound size={21} aria-hidden="true" /><h1>Find a product with Mira</h1></div>
            <p>{flat ? 'Search for a product to find its department.' : 'Mira stays to your right while you browse. Choose a product and she’ll go to its display first.'}</p>
            <label className="market-guide-field">Product name or department
              <input autoFocus type="search" className="market-shelf-search" value={guideQuery} onChange={event => setGuideQuery(event.target.value)} placeholder="Search clothing, cookware, and more" />
            </label>
            {guideTerm && guideMatches.length === 0 && <p role="status">No matching products.</p>}
            <div className="market-item-list" aria-label="Guide search results">
              {guideMatches.map(product => <button type="button" className="market-item" key={product.id} onClick={() => findProduct(product)}>
                <ProductVisual product={product} />
                <span><b>{product.name}</b><small>{product.category}</small></span><ArrowRight size={15} aria-hidden="true" />
              </button>)}
            </div>
            {!flat && <button className="market-back market-guide-toggle" type="button" onClick={() => {
              if (guideVisible) setGuideTargetId(undefined);
              setGuideVisible(visible => !visible);
            }}>{guideVisible ? 'Hide Mira' : 'Show Mira'}</button>}
          </> : directoryOpen ? <>
            <button className="market-back" type="button" onClick={() => setDirectoryOpen(false)}><ArrowLeft size={15} /> Back to shelves</button>
            <div className="market-panel-heading"><Compass size={19} /><h1>Floor directory</h1></div>
            <p>Choose a department or a display island to go there.</p>
            <div className="market-directory">
              {[...rooms, ...featureIslands].map(area => <button type="button" key={area.id} onClick={() => visit(area.id)}><span style={{background:area.color}} />{area.label}</button>)}
              <button type="button" className="market-counter-shortcut" onClick={openCounter}><ScanLine size={16} /> Billing counter</button>
            </div>
          </> : zone === 'billing' && !selectedProduct ? <>
            <div className="market-panel-heading"><ScanLine size={20} /><h1>Billing counter</h1></div>
            <p>Review your basket and sign in to place your order.</p>
            <button className="market-primary" type="button" onClick={openCounter}>Open checkout <ArrowRight size={16} /></button>
          </> : selectedProduct ? <>
            <button type="button" className="market-back" onClick={() => setSelected(undefined)}><ArrowLeft size={15} /> Back to shelves</button>
            {productDetails(selectedProduct)}
          </> : <>
            <div className="market-panel-heading"><Box size={19} /><h1>{currentDepartment?.label || activeFeature?.label || 'Market shelves'}</h1></div>
            <p>{currentDepartment?.subtitle || (activeFeature ? 'Select an item on the display to see its price and pick it up.' : 'Browse the open floor or jump to a department using the floor directory.')}</p>
            {currentDepartment?.id === 'premium' && !customer?.premium && (customer
              ? <Link to="/profile" className="market-back">See how to unlock Premium</Link>
              : <button type="button" className="market-back" onClick={openAccount}>Sign in for Premium</button>)}
            {store && <input type="search" className="market-shelf-search" aria-label="Find items in this area" value={search} onChange={event => setSearch(event.target.value)} placeholder="Find items in this area" />}
            {store && aisle.length === 0 && <p>No products match this search.</p>}
            <div className="market-item-list">
              {aisle.map(product => <button type="button" className="market-item" key={product.id} onClick={() => setSelected(product.id)}>
                <ProductVisual product={product} room={rooms.find(room => room.id === product.roomId)} />
                <span><b>{product.name}</b><small>{product.stock ? format(product.price) : 'Sold out'}{isPremium(product) ? ' · Premium' : ''}</small></span><ArrowRight size={15} />
              </button>)}
            </div>
          </>}
        </div>}
      </aside>}
      <span className="sr-only" role="status">{announcement}</span>
    </div>
  </main>;
}
