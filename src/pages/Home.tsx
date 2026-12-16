import { Link } from 'react-router-dom';
import { ArrowRight, Armchair, Gamepad2, Headphones, Laptop, Shirt, Watch } from 'lucide-react';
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
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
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
    <div className="store-page space-y-12 lg:space-y-16">
      <section aria-labelledby="storefront-title" className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="relative isolate grid min-h-[26rem] overflow-hidden rounded-[1.4rem] border border-white/10 bg-[#20204e] text-[#f9f7ff] lg:min-h-[31rem]">
          <img src="/storefront-laptop.webp" alt="" fetchPriority="high" width={1300} height={1000} className="absolute inset-0 -z-20 h-full w-full object-cover object-[60%_45%]" />
          <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#191735] via-[#24214be8] to-[#19173545]" />
          <div className="relative flex max-w-xl flex-col items-start justify-center p-6 sm:p-10 lg:p-12">
            <h1 id="storefront-title" className="max-w-[12ch] text-[2.8rem] font-bold leading-[.98] tracking-[-0.065em] sm:text-6xl lg:text-7xl">Gear for work and play.</h1>
            <p className="mt-5 max-w-[32ch] text-base leading-relaxed text-[#e1def1] sm:text-lg">Discover electronics, gaming gear, audio, and essentials for everyday life.</p>
            <Link to="/shop" className="mt-7 inline-flex min-h-11 items-center gap-3 rounded-full bg-[#d5c9ff] px-5 py-2.5 text-sm font-bold text-[#221745] transition-colors hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
              Shop the catalog <ArrowRight aria-hidden="true" size={18} />
            </Link>
          </div>
        </div>
        <div className="grid min-w-0 grid-cols-2 gap-4 lg:grid-cols-1">
          <Link to={departmentLink('Audio')} className="group relative isolate flex min-h-36 items-end justify-between gap-2 overflow-hidden rounded-[1.2rem] bg-[#393149] p-4 text-[#f9f7ff] sm:p-6">
            <img src="/storefront-headphones.webp" alt="" width={1200} height={1050} className="absolute inset-0 -z-20 h-full w-full object-cover motion-safe:transition-transform motion-safe:group-hover:scale-105" />
            <div className="absolute inset-0 -z-10 bg-gradient-to-t from-[#1d1631] via-[#1b14273b] to-transparent" />
            <span className="text-lg font-bold tracking-tight sm:text-2xl">Shop audio</span><ArrowRight className="shrink-0" size={19} aria-hidden="true" />
          </Link>
          <Link to="/shop?trending=true" className="flex min-h-36 flex-col justify-between gap-5 rounded-[1.2rem] bg-[#d5c9ff] p-4 text-[#241844] transition-colors hover:bg-[#e6dcff] sm:p-6">
            <span className="max-w-[9ch] text-xl font-bold leading-tight tracking-[-.05em] sm:text-3xl">Trending picks</span>
            <span className="inline-flex items-center gap-2 text-sm font-bold">Explore <ArrowRight aria-hidden="true" size={16} /></span>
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
