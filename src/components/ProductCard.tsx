import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Heart, ShoppingBag, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CatalogImage } from '@/components/CatalogImage';
import { database } from '@/lib/database';
import type { Product } from '@/lib/database';
import { useAuth } from '@/contexts/AuthContext';
import { useCart } from '@/contexts/CartContext';
import { toast } from '@/hooks/use-toast';

interface ProductCardProps {
  product: Product;
  onAddToWishlist?: (productId: string) => void;
  isInWishlist?: boolean;
}

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function ProductCard({ product, onAddToWishlist, isInWishlist = false }: ProductCardProps) {
  const { user } = useAuth();
  const { addToCart } = useCart();
  const [, refresh] = useState(0);
  const saved = onAddToWishlist ? isInWishlist : Boolean(user && database.getWishlist(user.id).some(item => item.productId === product.id));
  const soldOut = !product.inStock || product.stock <= 0;
  const premiumLocked = product.isPremiumExclusive && !user?.isPremium;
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
    if (!user) {
      toast({ title: 'Sign in to add items to your cart', variant: 'destructive' });
      return;
    }
    if (soldOut || premiumLocked) return;
    addToCart(product);
    toast({ title: 'Added to cart', description: product.name });
  }

  return (
    <article className="catalog-card">
      <div className="relative">
        <Link to={href} className="catalog-photo" aria-label={'View ' + product.name}>
          <CatalogImage src={product.imageUrl} alt={product.name} />
        </Link>
        {(product.isPremiumExclusive || product.isTrending || soldOut || product.stock <= 5) && (
          <div className="catalog-photo-label">
            {product.isPremiumExclusive && <span className="catalog-flag catalog-flag-premium">Premium</span>}
            {product.isTrending && <span className="catalog-flag">Trending</span>}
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
          <strong>{dollars.format(product.price)}</strong>
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" aria-label={product.rating + ' out of 5, ' + product.reviewCount + ' reviews'}>
            <Star size={13} className="fill-amber-400 text-amber-400" aria-hidden="true" />
            {product.rating.toFixed(1)} <span>({product.reviewCount})</span>
          </span>
        </div>
        {premiumLocked && !soldOut
          ? <Button asChild variant="outline" className="catalog-buy"><Link to={href}>View details <ArrowUpRight size={14} /></Link></Button>
          : <Button type="button" variant="secondary" className="catalog-buy" disabled={soldOut} onClick={add}><ShoppingBag size={15} /> {soldOut ? 'Sold out' : 'Add to cart'}</Button>}
      </div>
    </article>
  );
}
