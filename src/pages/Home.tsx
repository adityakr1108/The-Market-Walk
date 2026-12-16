import { Link } from 'react-router-dom';
import { ArrowDown, ArrowRight, Armchair, Gamepad2, Headphones, Laptop, Shirt, Watch } from 'lucide-react';
import { BannerCarousel } from '@/components/BannerCarousel';
import { ProductCard } from '@/components/ProductCard';
import { useAuth } from '@/contexts/AuthContext';
import { database } from '@/lib/database';
import type { Product } from '@/lib/database';

const departments = [
  { name: 'Electronics', icon: Laptop },
  { name: 'Gaming', icon: Gamepad2 },
  { name: 'Audio', icon: Headphones },
  { name: 'Fashion', icon: Shirt },
  { name: 'Wearables', icon: Watch },
  { name: 'Home & Kitchen', icon: Armchair },
];

function departmentLink(name: string) {
  return '/shop?' + new URLSearchParams({ category: name });
}

function ProductShelf({ id, title, link, products }: {
  id: string;
  title: string;
  link: string;
  products: Product[];
}) {
  if (products.length === 0) return null;

  return (
    <section id={id} aria-labelledby={id + '-title'} className="scroll-mt-24">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-3">
        <h2 id={id + '-title'} className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{title}</h2>
        <Link to={link} className="inline-flex items-center gap-2 text-sm font-semibold text-foreground hover:underline">
          View all <ArrowRight aria-hidden="true" size={16} />
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {products.map(product => <ProductCard key={product.id} product={product} />)}
      </div>
    </section>
  );
}

export default function Home() {
  const { user } = useAuth();
  const products = database.getProducts().filter(product => product.inStock && product.stock > 0);
  const featured = [...products].sort((left, right) => right.rating - left.rating).slice(0, 8);
  const trending = products.filter(product => product.isTrending).slice(0, 4);
  const premium = user?.isPremium ? products.filter(product => product.isPremiumExclusive).slice(0, 4) : [];
  const availableDepartments = departments.filter(({ name }) => products.some(product => product.category === name));

  return (
    <div className="mx-auto max-w-[1440px] space-y-12 px-4 pb-16 pt-5 sm:px-8 sm:pt-8 lg:space-y-16 lg:px-12">
      <section aria-labelledby="storefront-title" className="overflow-hidden rounded-3xl border border-white/10 bg-[#171b16] text-white shadow-xl">
        <div className="grid lg:grid-cols-[1fr_1fr]">
          <div className="relative isolate flex flex-col items-start justify-center overflow-hidden bg-[radial-gradient(ellipse_at_bottom_left,#2d4028,transparent_70%)] p-6 sm:p-11 lg:min-h-[458px] lg:p-14">
            <span className="mb-5 text-xs font-semibold uppercase tracking-[0.25em] text-[#c7e897]">Galaxy Store</span>
            <h1 id="storefront-title" className="max-w-[14ch] text-4xl font-bold leading-[1.02] tracking-[-0.045em] sm:text-6xl lg:text-[4.25rem]">
              Find your next favorite.
            </h1>
            <p className="mt-5 max-w-[36ch] text-base leading-relaxed text-[#cfdbc9] sm:text-lg">
              Shop tech, gaming gear, fashion, and essentials for home.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link to="/shop" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#d5f6a3] px-5 py-2.5 text-sm font-semibold text-[#192319] transition-colors hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
                Shop all products <ArrowRight aria-hidden="true" size={17} />
              </Link>
              {trending.length > 0 && (
                <a href="#trending" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/30 px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
                  See what’s trending <ArrowDown aria-hidden="true" size={16} />
                </a>
              )}
            </div>
          </div>
          <Link to={departmentLink('Audio')} className="group relative isolate block min-h-[250px] bg-[#524235] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-5px] focus-visible:outline-white sm:min-h-[320px]" aria-label="Shop the Audio collection">
            <img
              src="/storefront-headphones.webp"
              alt=""
              fetchPriority="high"
              width={1200}
              height={1050}
              className="absolute inset-0 h-full w-full object-cover object-center motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-[1.025]"
            />
            <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/80 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-5 sm:p-8">
              <div>
                <span className="text-xs font-semibold uppercase tracking-[0.19em] text-[#e8e3da]">Collection</span>
                <span className="mt-1 block text-2xl font-semibold tracking-tight sm:text-3xl">Audio</span>
              </div>
              <span className="grid size-11 place-items-center rounded-full border border-white/40 bg-black/20 transition-colors group-hover:bg-black/65">
                <ArrowRight aria-hidden="true" size={20} />
              </span>
            </div>
          </Link>
        </div>
      </section>

      {availableDepartments.length > 0 && (
        <section aria-labelledby="departments-title">
          <h2 id="departments-title" className="mb-5 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Shop by category</h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {availableDepartments.map(({ name, icon: Icon }) => (
              <li key={name}>
                <Link to={departmentLink(name)} className="group flex h-full items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-4 text-sm font-semibold text-card-foreground transition-colors hover:border-primary sm:px-4">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/15">
                    <Icon size={17} aria-hidden="true" />
                  </span>
                  {name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ProductShelf id="trending" title="Trending now" link="/shop?trending=true" products={trending} />
      <ProductShelf id="featured" title="Top-rated picks" link="/shop" products={featured} />
      <ProductShelf id="premium" title="Premium exclusives" link="/shop?premium=true" products={premium} />

      <section aria-labelledby="store-updates-title">
        <h2 id="store-updates-title" className="mb-5 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Store updates</h2>
        <BannerCarousel />
      </section>
    </div>
  );
}
