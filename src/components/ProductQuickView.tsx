import type { RefObject } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, MapPin, ShoppingBag } from 'lucide-react';
import { CatalogImage } from '@/components/CatalogImage';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { Product } from '@/lib/database';
import { addProduct, mallProductHref, rupees, useBasket, useCustomer } from '@/market/commerce';

export function ProductQuickView({ product, onClose, trigger }: {
  product?: Product;
  onClose: () => void;
  trigger: RefObject<HTMLButtonElement>;
}) {
  const { data: customer } = useCustomer();
  const basket = useBasket();
  const count = product ? basket.units[product.id] ?? 0 : 0;
  const locked = product?.isPremiumExclusive && !customer?.premium;
  const available = product?.inStock ? Math.min(product.stock, 20) : 0;

  return <Dialog open={Boolean(product)} onOpenChange={open => { if (!open) onClose(); }}>
    {product && <DialogContent className="catalog-preview" onCloseAutoFocus={event => {
      event.preventDefault();
      trigger.current?.focus();
    }}>
      <div className="catalog-preview-art"><CatalogImage src={product.imageUrl} alt={product.name} loading="eager" /></div>
      <div className="catalog-preview-body">
        <p className="catalog-brand">{[product.brand, product.category].filter(Boolean).join(' · ')}</p>
        <DialogTitle>{product.name}</DialogTitle>
        <DialogDescription>{product.description || 'View product details for more information.'}</DialogDescription>
        <div className="catalog-preview-price"><strong>{rupees.format(product.price)}</strong>
          <span>{available ? product.stock + ' available' : 'Sold out'}</span>
        </div>
        {locked ? <Button asChild><Link to={'/product/' + product.id}>View Premium details</Link></Button>
          : <Button type="button" disabled={count >= available} onClick={() => addProduct(product.id, product.stock)}>
            <ShoppingBag size={16} aria-hidden="true" /> {!available ? 'Sold out' : count >= available ? 'Cart limit reached' : 'Add to cart'}
          </Button>}
        <span aria-live="polite" className="catalog-preview-count">{count > 0 ? count + ' in your cart' : ''}</span>
        <div className="catalog-preview-links">
          <Link to={'/product/' + product.id}>Full details <ArrowUpRight size={15} aria-hidden="true" /></Link>
          <Link to={mallProductHref(product.id)}><MapPin size={16} aria-hidden="true" /> Find in 3D</Link>
        </div>
      </div>
    </DialogContent>}
  </Dialog>;
}
