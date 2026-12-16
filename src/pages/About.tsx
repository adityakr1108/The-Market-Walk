import { Link } from 'react-router-dom';
import { ArrowRight, Heart, ListFilter, PackageCheck } from 'lucide-react';

const features = [
  { title: 'Find the right fit', body: 'Browse by category, brand, price, and rating.', icon: ListFilter },
  { title: 'Save it for later', body: 'Collect favorite items in your wishlist before deciding.', icon: Heart },
  { title: 'Review your orders', body: 'Check order details and delivery status in your account.', icon: PackageCheck },
];

export default function About() {
  return (
    <div className="store-page">
      <section className="grid overflow-hidden rounded-3xl border border-border bg-card md:grid-cols-2">
        <div className="self-center p-6 sm:p-12">
          <h1 className="text-4xl font-bold tracking-[-.055em] sm:text-6xl">About Galaxy Store</h1>
          <p className="mt-5 max-w-md text-base leading-relaxed text-muted-foreground">Galaxy Store is an e-commerce demo for exploring technology, gaming, audio, and everyday essentials.</p>
          <Link to="/shop" className="mt-7 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-primary-foreground">Browse the catalog <ArrowRight size={17} /></Link>
        </div>
        <img src="/storefront-laptop.webp" alt="Laptop keyboard and display" width={1300} height={1000} className="h-60 w-full object-cover md:h-full" />
      </section>
      <section aria-label="Shopping features" className="mt-7 grid gap-4 sm:grid-cols-3">
        {features.map(({ icon: Icon, title, body }) => (
          <article key={title} className="theme-card p-5 sm:p-6">
            <span className="mb-4 grid size-10 place-items-center rounded-xl bg-primary/15 text-primary"><Icon aria-hidden="true" size={21} /></span>
            <h2 className="text-xl font-bold tracking-tight">{title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
          </article>
        ))}
      </section>
    </div>
  );
}
