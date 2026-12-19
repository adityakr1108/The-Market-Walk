import { DeliveryCheck } from '@/market/DeliveryCheck';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronRight, ListFilter, Search, X } from 'lucide-react';
import { ProductCard } from '@/components/ProductCard';
import { ProductQuickView } from '@/components/ProductQuickView';
import { classicProduct, useCatalog } from '@/market/commerce';

const sortOptions = [
  { value: 'name', label: 'Name A–Z' },
  { value: 'price-low', label: 'Price: low to high' },
  { value: 'price-high', label: 'Price: high to low' },
  { value: 'stock', label: 'Most in stock' },
  { value: 'rating', label: 'Highest rated' },
];

export default function Shop() {
  const catalog = useCatalog();
  const [params, setParams] = useSearchParams();
  const query = params.get('search') ?? '';
  const [search, setSearch] = useState(query);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [previewId, setPreviewId] = useState<string>();
  const previewTrigger = useRef<HTMLButtonElement>(null);
  const category = params.get('category') ?? '';
  const brand = params.get('brand') ?? '';
  const minimum = params.get('min') ?? '';
  const maximum = params.get('max') ?? '';
  const stockOnly = params.get('stock') === 'true';
  const premiumOnly = params.get('premium') === 'true';
  const featuredOnly = params.get('trending') === 'true';
  const rating = Number(params.get('rating') ?? 0);
  const sort = params.get('sort') || 'name';

  useEffect(() => { setSearch(query); }, [query]);

  function updateFilter(name: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name,value);
    else next.delete(name);
    setParams(next, { replace: true });
  }

  function resetFilters() {
    setSearch('');
    setParams({}, { replace: true });
  }

  function searchCatalog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    updateFilter('search',search.trim());
  }

  const products = (catalog.data?.products ?? []).map(classicProduct);
  const departments = catalog.data?.rooms ?? [];
  const brands = [...new Set(products.map(product => product.brand).filter(Boolean))].sort();
  const queryText = search.trim().toLocaleLowerCase();
  const floorPrice = Math.max(0, Number(minimum) || 0);
  const ceilingPrice = maximum && Number.isFinite(Number(maximum)) ? Math.max(0, Number(maximum)) : Infinity;
  const hasReviews = products.some(product => product.reviewCount > 0);
  const hasPremium = products.some(product => product.isPremiumExclusive);
  const invalidRange = floorPrice > ceilingPrice;
  const results = products.filter(product =>
    (!category || category === product.category) &&
    (!brand || brand === product.brand) &&
    (!queryText || [product.name, product.description, product.brand, ...product.tags].some(value => value.toLocaleLowerCase().includes(queryText))) &&
    (!stockOnly || product.inStock) && (!premiumOnly || product.isPremiumExclusive) &&
    (!featuredOnly || product.isTrending) && (!hasReviews || product.rating >= rating) &&
    product.price >= floorPrice && product.price <= ceilingPrice,
  ).sort((a,b) => {
    switch (sort) {
      case 'price-low': return a.price - b.price;
      case 'price-high': return b.price - a.price;
      case 'stock': return b.stock - a.stock;
      case 'rating': return b.rating - a.rating;
      case 'newest': return b.id.localeCompare(a.id);
      default: return a.name.localeCompare(b.name);
    }
  });
  const previewProduct = products.find(product => product.id === previewId);
  const activeFilters = [
    ['search', query && 'Search: ' + query], ['category', category], ['brand', brand],
    ['min', minimum && 'From ₹' + minimum], ['max', maximum && 'Up to ₹' + maximum],
    ['stock', stockOnly && 'In stock'], ['premium', premiumOnly && 'Premium'],
    ['trending', featuredOnly && 'Featured'], ['rating', rating > 0 && rating + '+ stars'],
  ] as const;
  const activeCount = activeFilters.filter(([, label]) => label).length;
  const title = category || (premiumOnly ? 'Premium products' : featuredOnly ? 'Featured products' : 'Shop the catalog');

  return <div className="store-page classic-catalog">
    <header className="classic-page-heading">
      <nav className="classic-breadcrumb" aria-label="Breadcrumb"><Link to="/store">Home</Link><ChevronRight size={14} aria-hidden="true" />{category ? <><Link to="/shop">Shop</Link><ChevronRight size={14} aria-hidden="true" /><span aria-current="page">{category}</span></> : <span aria-current="page">Shop</span>}</nav>
      <h1>{title}</h1>
      <p>{departments.find(room => room.label === category)?.subtitle || 'Browse clothing, homewares, electronics and pantry essentials.'}</p>
    </header>
    <nav aria-label="Catalog departments" className="classic-category-tabs">
      <button type="button" aria-pressed={!category} onClick={() => updateFilter('category','')}>All products</button>
      {departments.map(room => <button type="button" key={room.id} aria-pressed={category === room.label} onClick={() => updateFilter('category',room.label)}>{room.label}</button>)}
    </nav>
    <DeliveryCheck />
    <div className="classic-catalog-layout">
      <aside className="classic-filters">
        <button className="classic-filters-toggle" type="button" aria-expanded={filtersOpen} aria-controls="catalog-filters" onClick={() => setFiltersOpen(open => !open)}><ListFilter size={17} aria-hidden="true" /> Filters{activeCount ? ' (' + activeCount + ')' : ''}</button>
        <div id="catalog-filters" className={'classic-filter-box' + (filtersOpen ? ' is-open' : '')}>
          <div className="classic-filter-heading"><h2>Filters</h2><button type="button" onClick={resetFilters}>Clear all</button></div>
          <form onSubmit={searchCatalog} className="classic-catalog-search">
            <label htmlFor="catalog-search">Search this catalog</label>
            <div><input id="catalog-search" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Product or brand" />
              <button type="submit" aria-label="Search this catalog"><Search size={17} aria-hidden="true" /></button></div>
          </form>
          <label>Brand<select value={brand} onChange={event => updateFilter('brand',event.target.value)}>
            <option value="">All brands</option>
            {brands.map(value => <option key={value}>{value}</option>)}
          </select></label>
          <fieldset>
            <legend>Price range (₹)</legend>
            <div className="classic-number-range">
              <label>Min<input type="number" min="0" value={minimum} onChange={event => updateFilter('min',event.target.value)} placeholder="0" /></label>
              <label>Max<input type="number" min="0" value={maximum} onChange={event => updateFilter('max',event.target.value)} placeholder="Any" /></label>
            </div>
            {invalidRange && <small role="alert">Maximum must be at least the minimum.</small>}
          </fieldset>
          {hasReviews && <label>Minimum rating<select value={rating} onChange={event => updateFilter('rating',event.target.value === '0' ? '' : event.target.value)}>
            <option value="0">Any rating</option>
            {[1,2,3,4,5].map(value => <option key={value} value={value}>{value} stars or more</option>)}
          </select></label>}
          <fieldset className="classic-checks">
            <legend>Availability and offers</legend>
            <label><input type="checkbox" checked={stockOnly} onChange={event => updateFilter('stock',event.target.checked ? 'true' : '')} /> In stock only</label>
            <label><input type="checkbox" checked={featuredOnly} onChange={event => updateFilter('trending',event.target.checked ? 'true' : '')} /> Featured only</label>
            {hasPremium && <label><input type="checkbox" checked={premiumOnly} onChange={event => updateFilter('premium',event.target.checked ? 'true' : '')} /> Premium only</label>}
          </fieldset>
        </div>
      </aside>
      <section aria-label="Catalog results" className="classic-results">
        <div className="classic-results-bar">
          <p role="status">{catalog.isPending ? 'Loading products…' : `${results.length} of ${products.length} products`}</p>
          <label>Sort by <select value={sort} onChange={event => updateFilter('sort',event.target.value === 'name' ? '' : event.target.value)}>
            {sortOptions.filter(option => option.value !== 'rating' || hasReviews || sort === 'rating').map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            {sort === 'newest' && <option value="newest">Newest</option>}
          </select></label>
        </div>
        {activeCount > 0 && <ul className="classic-active-filters" aria-label="Active filters">
          {activeFilters.map(([key, label]) => label && <li key={key}>
            <button type="button" aria-label={'Remove filter: ' + label} onClick={() => updateFilter(key, '')}>{label}<X size={14} aria-hidden="true" /></button>
          </li>)}
          <li><button type="button" onClick={resetFilters}>Clear all filters</button></li>
        </ul>}
        {catalog.error && <p className="classic-results-empty" role="alert">{catalog.error.message} <button type="button" onClick={() => void catalog.refetch()}>Try again</button></p>}
        {!catalog.isPending && !catalog.error && !results.length && <div className="classic-results-empty"><h2>No products found</h2><p>Try another search or clear your filters.</p><button type="button" onClick={resetFilters}>Clear filters</button></div>}
        <div className="classic-product-grid">
          {results.map((product,index) => <ProductCard key={product.id} product={product} eagerImage={index < 3} onQuickView={button => {
            previewTrigger.current = button;
            setPreviewId(product.id);
          }} />)}
        </div>
      </section>
    </div>
    <ProductQuickView product={previewProduct} onClose={() => setPreviewId(undefined)} trigger={previewTrigger} />
  </div>;
}
