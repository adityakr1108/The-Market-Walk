import { Link } from 'react-router-dom';
import { ArrowRight, Compass, Armchair, CookingPot, Headphones, Laptop, Shirt, Store, Watch, Wheat } from 'lucide-react';
import { DeliveryCheck } from '@/market/DeliveryCheck';
import { ProductCard } from '@/components/ProductCard';
import { CatalogImage } from '@/components/CatalogImage';
import { classicProduct, useCatalog } from '@/market/commerce';

const departments = [
  { name: 'Electronics', icon: Laptop },
  { name: 'Clothing', icon: Shirt },
  { name: 'Kitchen', icon: CookingPot },
  { name: 'Grocery', icon: Wheat },
  { name: 'Home & Living', icon: Armchair },
  { name: 'Accessories', icon: Watch },
  { name: 'Premium Market', icon: Headphones },
];

function departmentLink(name: string) {
  return '/shop?' + new URLSearchParams({ category: name });
}



const featuredIds = ['in-cotton-kurta', 'in-boat-earbuds', 'in-steel-masala-dabba', 'in-cotton-cushion-covers'];

export default function Home() {
  const catalog = useCatalog();
  const products = (catalog.data?.products || []).filter(product => product.stock > 0);
  const featured = featuredIds.flatMap(id => products.find(product => product.id === id) || []);
  const fallback = products.filter(product => product.roomId !== 'premium' && !featured.some(item => item.id === product.id));
  const selection = [...featured, ...fallback].slice(0, 4);
  const availableDepartments = (catalog.data?.rooms ?? []).flatMap(room => {
    const items = products.filter(product => product.roomId === room.id);
    if (!items.length) return [];
    return [{ name: room.label, icon: departments.find(item => item.name === room.label)?.icon ?? Store,
      count: items.length, photo: items.find(product => product.image)?.image }];
  });

  return <>
    <section className="market-home-hero" aria-labelledby="market-home-heading">
      <div className="market-home-hero-inner">
        <h1 id="market-home-heading">The Market Walk</h1>
        <p>Shop Indian clothing, pantry staples, home essentials, and electronics. Choose pickup or delivery at checkout.</p>
        <div className="market-hero-actions">
          <Link to="/shop" className="market-hero-primary">Shop all products <ArrowRight size={17} aria-hidden="true" /></Link>
          <Link to="/mall" className="market-hero-secondary"><Compass size={17} aria-hidden="true" /> Explore the 3D mall</Link>
        </div>
      </div>
      <img className="market-home-photo" src="/market-walk-hero.webp" alt="" fetchPriority="high" />
    </section>
    <div className="store-page retail-home">
    <DeliveryCheck />
    {catalog.error && <p role="alert">{catalog.error.message}</p>}
    {catalog.isPending && <p role="status">Loading the catalog…</p>}
    {availableDepartments.length > 0 && <section className="retail-department-section" aria-labelledby="retail-department-heading">
      <div className="retail-feature-heading">
        <h2 id="retail-department-heading">Shop by department</h2>
        <Link to="/shop">View full catalog <ArrowRight size={16} aria-hidden="true" /></Link>
      </div>
      <nav aria-label="Shop by department" className="retail-department-grid">
        {availableDepartments.map(({ name, icon: Icon, count, photo }) => (
          <Link to={departmentLink(name)} key={name} className="retail-department-card">
            <div className="retail-department-photo" aria-hidden="true">
              {photo ? <CatalogImage src={photo} alt="" /> : <Icon size={26} />}
            </div>
            <div><strong>{name}</strong><span>{count} in stock</span></div>
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        ))}
      </nav>
    </section>}
    <div className="retail-featured">
      <section aria-labelledby="retail-selection">
        <div className="retail-feature-heading"><h2 id="retail-selection">Featured products</h2>
          <Link to="/shop">Shop all <ArrowRight size={16} aria-hidden="true" /></Link>
        </div>
        {!catalog.isPending && !catalog.error && selection.length === 0 && <p>No products are currently available.</p>}
        <div className="retail-products">
          {selection.map(product => <ProductCard key={product.id} product={classicProduct(product)} eagerImage />)}
        </div>
      </section>
    </div>
    <section className="retail-pickup" aria-label="Order pickup">
      <div><h2>Pickup at The Market Walk</h2><p>Place your order online and pay at the billing counter.</p></div>
      <Link to="/orders">View your orders <ArrowRight size={15} /></Link>
    </section>
    </div>
  </>;
}
