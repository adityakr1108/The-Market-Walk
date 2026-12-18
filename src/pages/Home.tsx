import { Link } from 'react-router-dom';
import { ArrowRight, Armchair, CookingPot, Headphones, Laptop, Shirt, Watch, Wheat } from 'lucide-react';
import { ProductCard } from '@/components/ProductCard';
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
  const availableDepartments = departments.filter(({ name }) => products.some(product => product.category === name));

  return <>
    <section className="market-home-hero" aria-labelledby="market-home-heading">
      <img className="market-home-photo" src="/market-walk-hero.webp" alt="" fetchPriority="high" />
      <div className="store-container market-home-hero-inner">
        <h1 id="market-home-heading">The Market Walk</h1>
        <p>Indian clothing, kitchen essentials, pantry staples and electronics. Order online and collect at the market.</p>
        <div className="market-hero-actions">
          <Link to="/shop" className="market-hero-primary">Shop all products <ArrowRight size={17} aria-hidden="true" /></Link>
          <Link to="/" className="market-hero-secondary">Explore the 3D mall <ArrowRight size={17} aria-hidden="true" /></Link>
        </div>
      </div>
    </section>
    <div className="store-page retail-home">
    {catalog.error && <p role="alert">{catalog.error.message}</p>}
    {catalog.isPending && <p role="status">Loading the catalog…</p>}
    <div className="retail-layout">
      <nav aria-label="Shop by department" className="retail-departments">
        <h2>Departments</h2>
        {availableDepartments.map(({ name, icon: Icon }) => (
          <Link to={departmentLink(name)} key={name}><Icon size={17} aria-hidden="true" /><span>{name}</span><ArrowRight size={14} aria-hidden="true" /></Link>
        ))}
      </nav>
      <section aria-labelledby="retail-selection">
        <h2 id="retail-selection" className="retail-section-title">Featured products</h2>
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
