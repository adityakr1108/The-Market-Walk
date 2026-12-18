import { EmptyState } from '@/components/EmptyState';
import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ProductCard } from '@/components/ProductCard';
import { Button } from '@/components/ui/button';
import { database, Product } from '@/lib/database';
import { classicProduct, useCatalog, useCustomer } from '@/market/commerce';
import { Heart } from 'lucide-react';

const Wishlist: React.FC = () => {
  const { data: user } = useCustomer();
  const catalog = useCatalog();
  const [wishlistProducts, setWishlistProducts] = useState<Product[]>([]);
  const [wishlistProductIds, setWishlistProductIds] = useState<string[]>([]);

  useEffect(() => {
    if (user) {
      const wishlist = database.getWishlist(user.id);
      const productIds = wishlist.map(item => item.productId);
      const products = (catalog.data?.products || []).filter(item => productIds.includes(item.id)).map(classicProduct);
      
      setWishlistProducts(products);
      setWishlistProductIds(productIds);
    }
  }, [user, catalog.data]);

  const handleToggleWishlist = (productId: string) => {
    if (!user) return;

    if (wishlistProductIds.includes(productId)) {
      database.removeFromWishlist(user.id, productId);
      setWishlistProducts(prev => prev.filter(p => p.id !== productId));
      setWishlistProductIds(prev => prev.filter(id => id !== productId));
    } else {
      database.addToWishlist(user.id, productId);
      const item = catalog.data?.products.find(value => value.id === productId);
      const product = item && classicProduct(item);
      if (product) {
        setWishlistProducts(prev => [...prev, product]);
        setWishlistProductIds(prev => [...prev, productId]);
      }
    }
  };

  if (!user) {
    return <EmptyState icon={Heart} title="Sign in to view your wishlist" description="Sign in to continue to your account." action="Sign in" to="/sign-in" from="/wishlist" />;
  }

  if (wishlistProducts.length === 0) {
    return (
      <EmptyState icon={Heart} title="Your wishlist is empty" description="Tap the heart on a product to save it for later." />
    );
  }

  return (
    <div className="store-page">
      <header className="store-title">
        <h1>Wishlist</h1>
        <p>Keep track of the products you’ve saved.</p>
      </header>

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-5">
        {wishlistProducts.map((product) => (
          <ProductCard
            key={product.id}
            product={product}
            onAddToWishlist={handleToggleWishlist}
            isInWishlist={wishlistProductIds.includes(product.id)}
          />
        ))}
      </div>

      <div className="mt-12 text-center">
        <Button asChild className="btn-secondary">
          <Link to="/shop">
            <Heart className="w-4 h-4 mr-2" />
            Discover More Products
          </Link>
        </Button>
      </div>
    </div>
  );
};

export default Wishlist;
