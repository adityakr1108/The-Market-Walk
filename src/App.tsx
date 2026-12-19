import { lazy, Suspense, useEffect } from 'react';
import { Toaster } from '@/components/ui/toaster';
import { Toaster as Sonner } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Outlet, Routes, Route, useLocation } from 'react-router-dom';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { Navbar, StoreFooter } from '@/components/Navbar';
import Home from './pages/Home';
import Shop from './pages/Shop';
import ProductDetail from './pages/ProductDetail';
import Checkout from './market/Checkout';
import { Account } from './market/CustomerAccess';
import Wishlist from './pages/Wishlist';
import About from './pages/About';
import Contact from './pages/Contact';
import PrivacyPolicy from './pages/PrivacyPolicy';
import NotFound from './pages/NotFound';

const queryClient = new QueryClient();
const Market = lazy(() => import('./market/Market'));
const MarketOperator = lazy(() => import('./market/MarketOperator'));

function ShopView() {
  return <Suspense fallback={<p className="p-6" role="status">Opening The Market Walk…</p>}><Market /></Suspense>;
}

function StoreLayout() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  return (
    <div className="store-layout editorial-store">
      <a href="#store-content" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded-md focus:bg-card focus:p-3">Skip to content</a>
      <Navbar />
      <main id="store-content" className="min-w-0 flex-1"><Outlet /></main>
      <StoreFooter />
    </div>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <ThemeProvider>
              <BrowserRouter>
                <Routes>
                  <Route path="/mall" element={<ShopView />} />
                  <Route path="/admin-login" element={<Suspense fallback={<p className="p-6" role="status">Opening market operations…</p>}><MarketOperator /></Suspense>} />
                  <Route path="/market-operator" element={<Suspense fallback={<p className="p-6" role="status">Opening market operations…</p>}><MarketOperator /></Suspense>} />
                  <Route path="/admin/*" element={<Suspense fallback={<p className="p-6" role="status">Opening market operations…</p>}><MarketOperator /></Suspense>} />
                  <Route element={<StoreLayout />}>
                    <Route index element={<Home />} />
                    <Route path="store" element={<Home />} />
                    <Route path="shop" element={<Shop />} />
                    <Route path="product/:id" element={<ProductDetail />} />
                    <Route path="cart" element={<Checkout />} />
                    <Route path="sign-in" element={<Account />} />
                    <Route path="register" element={<Account registration />} />
                    <Route path="profile" element={<Account />} />
                    <Route path="orders" element={<Account />} />
                    <Route path="wishlist" element={<Wishlist />} />
                    <Route path="about" element={<About />} />
                    <Route path="contact" element={<Contact />} />
                    <Route path="privacy" element={<PrivacyPolicy />} />
                    <Route path="*" element={<NotFound />} />
                  </Route>
                </Routes>
              </BrowserRouter>
        </ThemeProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
