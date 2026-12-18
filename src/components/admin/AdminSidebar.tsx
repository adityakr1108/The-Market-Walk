import { Link, NavLink } from 'react-router-dom';
import { ArrowUpRight, LayoutDashboard, Orbit, Package, ShoppingCart, Ticket } from 'lucide-react';

const sections = [
  { name: 'Overview', path: '/admin', icon: LayoutDashboard },
  { name: 'Products', path: '/admin/products', icon: Package },
  { name: 'Orders', path: '/admin/orders', icon: ShoppingCart },
  { name: 'Coupons', path: '/admin/coupons', icon: Ticket },
];

export default function AdminSidebar() {
  return (
    <aside className="admin-nav">
      <Link to="/admin" className="store-brand px-4 py-4 md:px-5 md:py-6">
        <span className="store-brand-icon"><Orbit size={20} aria-hidden="true" /></span>
        Galaxy Admin
      </Link>
      <nav aria-label="Admin navigation" className="admin-nav-links">
        <Link to="/market-operator"><Package size={17} aria-hidden="true" /> 3D market operations</Link>
        {sections.map(({ name, path, icon: Icon }) => (
          <NavLink key={path} to={path} end={path === '/admin'}>
            <Icon size={17} aria-hidden="true" /> {name}
          </NavLink>
        ))}
        <Link to="/"><ArrowUpRight size={17} aria-hidden="true" /> View store</Link>
      </nav>
    </aside>
  );
}
