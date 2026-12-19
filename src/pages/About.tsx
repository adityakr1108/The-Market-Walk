import { Link } from 'react-router-dom';
import { ArrowRight, ChevronRight, Compass, ShoppingBag } from 'lucide-react';

export default function About() {
  return <div className="store-page classic-info-page">
    <header className="classic-page-heading">
      <nav className="classic-breadcrumb" aria-label="Breadcrumb"><Link to="/store">Home</Link><ChevronRight size={14} aria-hidden="true" /><span aria-current="page">About</span></nav>
      <h1>About The Market Walk</h1>
      <p>One catalog, two ways to shop, and pickup at the billing counter.</p>
    </header>
    <section className="classic-about-feature" aria-labelledby="about-shopping">
      <img src="/market-walk-hero.webp" alt="Shelves of homewares and folded textiles in a market interior" loading="lazy" />
      <div><h2 id="about-shopping">Two ways to shop</h2>
        <p>Browse Indian clothing, kitchenware, pantry staples and electronics in the online catalog, or walk through the 3D mall and pick items from the displays. Your basket follows you between both views.</p>
        <div className="classic-info-links">
          <Link to="/shop"><ShoppingBag size={17} aria-hidden="true" /> Shop online <ArrowRight size={16} aria-hidden="true" /></Link>
          <Link to="/mall"><Compass size={17} aria-hidden="true" /> Explore the 3D mall <ArrowRight size={16} aria-hidden="true" /></Link>
        </div>
      </div>
    </section>
    <section className="classic-order-guide" aria-labelledby="about-pickup">
      <h2 id="about-pickup">How pickup works</h2>
      <ol>
        <li><h3>Build your basket</h3><p>Choose products in the catalog or as you explore the mall.</p></li>
        <li><h3>Place your order</h3><p>Sign in at checkout, review the total, and save your receipt.</p></li>
        <li><h3>Pay and collect</h3><p>Bring the receipt number to the billing counter to pay and collect your order.</p></li>
      </ol>
      <Link className="retail-secondary" to="/contact">Order and pickup help <ArrowRight size={16} aria-hidden="true" /></Link>
    </section>
  </div>;
}
