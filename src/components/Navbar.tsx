import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Menu, Search, ShoppingBag, User, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ThemeToggle } from './ThemeToggle';
import { ShoppingMode } from './ShoppingMode';
import { useQueryClient } from '@tanstack/react-query';
import { customerKey, useBasket, useCustomer } from '@/market/commerce';
import { marketRequest } from '@/market/marketTypes';
import { toast } from '@/hooks/use-toast';

const links = [
  { label: 'Shop', href: '/shop' },
  { label: 'About', href: '/about' },
  { label: 'Contact', href: '/contact' },
];

export function Navbar() {
  const { data: user } = useCustomer();
  const client = useQueryClient();
  const basket = useBasket();
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const count = Object.values(basket.units).reduce((sum,n) => sum+n, 0);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = query.trim();
    navigate(term ? '/shop?' + new URLSearchParams({ search: term }) : '/shop');
    setMenuOpen(false);
  }

  return (
    <header className="store-header">
      <nav aria-label="Main navigation" className="store-nav">
        <Link className="store-brand" to="/store">
          <span className="store-brand-icon"><ShoppingBag size={20} aria-hidden="true" /></span>
          <span>The Market Walk</span>
        </Link>
        <ShoppingMode active="store" />
        <div className="store-nav-links">
          {links.map(({ label, href }) => (
            <NavLink end={href === '/'} key={href} to={href}>{label}</NavLink>
          ))}
        </div>
        <form role="search" className="store-search" onSubmit={search}>
          <button type="submit" aria-label="Search products"><Search size={17} /></button>
          <input type="search" aria-label="Search products" placeholder="Search products" value={query} onChange={event => setQuery(event.target.value)} />
        </form>
        <div className="flex items-center gap-1 sm:gap-2">
          <div className="hidden sm:block"><ThemeToggle /></div>
          <Link to="/cart" className="store-cart" aria-label={'Cart, ' + count + (count === 1 ? ' item' : ' items')}>
            <ShoppingBag size={19} aria-hidden="true" />
            {count > 0 && <span>{count}</span>}
          </Link>
          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="rounded-full" aria-label="My account"><User size={18} /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem asChild><Link to="/profile">Profile</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link to="/orders">Orders</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link to="/wishlist">Wishlist</Link></DropdownMenuItem>
                <DropdownMenuItem onClick={() => { void marketRequest('customer/logout',{method:'POST'}).then(() => {
                  client.setQueryData(customerKey,null);
                  navigate('/store');
                }).catch(error => toast({title:error.message,variant:'destructive'})); }}>Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Link to="/sign-in" state={{ from: location.pathname + location.search }} className="store-sign-in">Sign in</Link>
          )}
          <Button className="lg:hidden" variant="ghost" size="icon" type="button" aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </Button>
        </div>
      </nav>
      {menuOpen && <div className="store-mobile-menu">
        <form role="search" className="store-search" onSubmit={search}>
          <button type="submit" aria-label="Search products"><Search size={17} /></button>
          <input type="search" aria-label="Search products" placeholder="Search products" value={query} onChange={event => setQuery(event.target.value)} />
        </form>
        <div className="grid grid-cols-2 gap-2">
          {links.map(({ label, href }) => (
            <NavLink end={href === '/'} key={href} to={href} onClick={() => setMenuOpen(false)}>
              <span>{label}</span><ArrowUpRight size={14} aria-hidden="true" />
            </NavLink>
          ))}
        </div>
        <div className="pt-1 sm:hidden"><ThemeToggle /></div>
      </div>}
    </header>
  );
}

export function StoreFooter() {
  return (
    <footer className="store-footer">
      <div className="store-container flex flex-wrap items-center justify-between gap-5 py-8">
        <Link to="/store" className="store-brand"><span className="store-brand-icon"><ShoppingBag size={18} aria-hidden="true" /></span>The Market Walk</Link>
        <nav aria-label="Footer navigation" className="flex flex-wrap gap-5 text-sm text-muted-foreground">
          <Link to="/shop">Shop</Link><Link to="/about">About</Link><Link to="/contact">Contact</Link><Link to="/privacy">Privacy policy</Link><Link to="/admin-login">Admin</Link>
        </nav>
      </div>
    </footer>
  );
}
