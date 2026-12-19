import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Eye, Heart, ShoppingBag, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CatalogImage } from '@/components/CatalogImage';
import { database } from '@/lib/database';
import type { Product } from '@/lib/database';
import { addProduct, rupees, useCustomer } from '@/market/commerce';
import { toast } from '@/hooks/use-toast';

interface ProductCardProps {
  product: Product;
  onAddToWishlist?: (productId: string) => void;
  isInWishlist?: boolean;
  eagerImage?: boolean;
  onQuickView?: (button: HTMLButtonElement) => void;
}

export function ProductCard({ product, onAddToWishlist, isInWishlist = false, eagerImage = false, onQuickView }: ProductCardProps) {
  const { data: user } = useCustomer();
  const [, refresh] = useState(0);
  const saved = onAddToWishlist ? isInWishlist : Boolean(user && database.getWishlist(user.id).some(item => item.productId === product.id));
  const soldOut = !product.inStock || product.stock <= 0;
  const premiumLocked = product.isPremiumExclusive && !user?.premium;
  const href = '/product/' + product.id;

  function toggleWishlist() {
    if (!user) {
      toast({ title: 'Sign in to save this item', variant: 'destructive' });
      return;
    }
    if (onAddToWishlist) {
      onAddToWishlist(product.id);
    } else {
      if (saved) database.removeFromWishlist(user.id, product.id);
      else database.addToWishlist(user.id, product.id);
      refresh(value => value + 1);
    }
  }

  function add() {
    if (soldOut || premiumLocked) return;
    addProduct(product.id, product.stock);
    toast({ title: 'Added to cart', description: product.name });
  }

  return (
    <article className="catalog-card">
      <div className="relative">
        <Link to={href} className="catalog-photo" aria-label={'View ' + product.name}>
          <CatalogImage src={product.imageUrl} alt={product.name} loading={eagerImage ? 'eager' : 'lazy'} />
        </Link>
        {(product.isPremiumExclusive || soldOut || product.stock <= 5) && (
          <div className="catalog-photo-label">
            {product.isPremiumExclusive && <span className="catalog-flag catalog-flag-premium">Premium</span>}
            {(soldOut || product.stock <= 5) && <span className="catalog-flag catalog-flag-stock">{soldOut ? 'Sold out' : 'Low stock'}</span>}
          </div>
        )}
        <button type="button" onClick={toggleWishlist} aria-pressed={saved} aria-label={(saved ? 'Remove from wishlist: ' : 'Save to wishlist: ') + product.name} className="catalog-heart">
          <Heart size={17} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>
      </div>
      <div className="catalog-body">
        <div className="catalog-brand">{product.brand || product.category}</div>
        <Link to={href} className="catalog-name line-clamp-2 hover:underline"><h3>{product.name}</h3></Link>
        <div className="catalog-meta">
          <strong>{rupees.format(product.price)}</strong>
          {product.reviewCount > 0 && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" aria-label={product.rating + ' out of 5, ' + product.reviewCount + ' reviews'}>
            <Star size={13} className="fill-amber-400 text-amber-400" aria-hidden="true" />
            {product.rating.toFixed(1)} <span>({product.reviewCount})</span>
          </span>}
        </div>
        {onQuickView && <button type="button" className="catalog-quick-view" aria-label={'Quick view: ' + product.name}
          onClick={event => onQuickView(event.currentTarget)}><Eye size={16} aria-hidden="true" /> Quick view</button>}
        {premiumLocked && !soldOut
          ? <Button asChild variant="outline" className="catalog-buy"><Link to={href}>View details <ArrowUpRight size={14} /></Link></Button>
          : <Button type="button" variant="secondary" className="catalog-buy" disabled={soldOut} onClick={add}><ShoppingBag size={15} /> {soldOut ? 'Sold out' : 'Add to cart'}</Button>}
      </div>
    </article>
  );
}
