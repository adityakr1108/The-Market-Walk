import { Link } from 'react-router-dom';
import { Compass, Store } from 'lucide-react';

export function ShoppingMode({ active }: { active: 'store' | 'mall' }) {
  return active === 'store'
    ? <Link to="/mall" className="shopping-mode"><Compass size={16} aria-hidden="true" /> Visit 3D store</Link>
    : <Link to="/store" className="shopping-mode"><Store size={16} aria-hidden="true" /> Visit classic store</Link>;
}
