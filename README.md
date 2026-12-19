# 🌌 Galaxy Store - E-Commerce Platform

A modern, feature-rich e-commerce platform built with **React 18**, **TypeScript**, and **Tailwind CSS**. Galaxy Store offers a premium shopping experience with advanced features like premium memberships, trending products, wishlist management, and comprehensive admin controls.

## ✨ Features

### 🛍️ Customer Features
- **Product Catalog**: Browse products by categories, brands, and price ranges
- **Premium Products**: Exclusive products for premium members with glossy gold styling
- **Trending Products**: Hot items with glossy red styling and special indicators  
- **Combo Products**: Products that are both premium and trending with unique gradient styling
- **Advanced Search & Filters**: Search by name, filter by category, brand, price, and ratings
- **Shopping Cart**: Add/remove items with quantity management
- **Wishlist**: Save favorite products for later
- **User Authentication**: Secure login/register with profile management
- **Order Management**: Track orders with detailed history
- **Coupon System**: Apply discount codes at checkout (SAVE10, FLAT100, FREESHIP)
- **Multiple Shipping Options**: Choose from various US states with dollar pricing
- **Responsive Design**: Optimized for desktop, tablet, and mobile devices
- **Theme Support**: Built-in dark theme with cosmic styling

### 👨‍💼 Admin Features
- **Dashboard**: Comprehensive analytics and overview with charts
- **Product Management**: Add, edit, delete products with inventory tracking
- **Order Management**: View and update order statuses
- **Coupon Management**: Create and manage discount codes
- **Sales Forecasting**: Analytics with interactive charts (using Recharts)
- **Promo Banner Management**: Create and manage hero section banners

## 🚀 Tech Stack

- **Frontend**: React 18, TypeScript, Tailwind CSS
- **UI Components**: Radix UI + shadcn/ui component system
- **Routing**: React Router DOM v6
- **State Management**: React Context API (AuthContext, CartContext, ThemeContext)
- **Icons**: Lucide React
- **Charts**: Recharts for analytics
- **Forms**: React Hook Form with Zod validation
- **Styling**: Tailwind CSS with custom animations
- **Build Tool**: Vite with SWC
- **Development**: ESLint, TypeScript
- **Package Manager**: npm/bun
- **Storage**: LocalStorage with planned SQLite integration

## 📦 Installation & Setup

1. **Clone the repository**
   ```bash
   git clone https://github.com/Aditya-Kumar-1108/nebula-e-shop-dreams.git
   cd E-Commerce
   ```

2. **Install dependencies**
   ```bash
   npm install
   # or
   bun install
   ```

3. **Start the development server**
   ```bash
   npm run dev
   # Server runs on port 8080 by default
   ```

4. **Build for production**
   ```bash
   npm run build
   npm run preview
   ```

5. **Open your browser**
   Navigate to `http://localhost:8080`

## 🏗️ Project Structure

```
src/
├── components/           # Reusable UI components
│   ├── ui/              # shadcn/ui base components (40+ components)
│   ├── admin/           # Admin panel components
│   │   ├── AdminDashboard.tsx
│   │   ├── AdminProductManagement.tsx
│   │   ├── AdminOrderManagement.tsx
│   │   └── SalesForecast.tsx
│   ├── ProductCard.tsx  # Product display with premium/trending styles
│   ├── Navbar.tsx       # Navigation with auth & cart
│   ├── BannerCarousel.tsx # Hero banners carousel
│   └── AuthModal.tsx    # Login/Register modal
├── pages/               # Page components
│   ├── Home.tsx         # Landing page with carousels
│   ├── Shop.tsx         # Product listing with filters
│   ├── Cart.tsx         # Shopping cart with US shipping
│   ├── Orders.tsx       # Order history
│   ├── Profile.tsx      # User profile management
│   ├── Wishlist.tsx     # Saved products
│   ├── Admin.tsx        # Admin panel
│   ├── About.tsx        # Company information
│   └── Contact.tsx      # Contact form
├── contexts/            # React Context providers
│   ├── AuthContext.tsx  # Authentication state
│   ├── CartContext.tsx  # Shopping cart state  
│   └── ThemeContext.tsx # Theme management
├── lib/                 # Utilities and data
│   ├── database.ts      # LocalStorage data layer
│   ├── productData.ts   # Sample product data
│   ├── expandedProductData.ts # Extended products
│   ├── initializeProducts.ts  # Data initialization
│   └── utils.ts         # Helper functions
└── hooks/               # Custom hooks
    ├── use-mobile.tsx   # Mobile detection
    └── use-toast.ts     # Toast notifications
```

## 🎨 Styling System

The app uses a custom cosmic-themed design system built on Tailwind CSS:

### Product Cards
- **Premium Products**: Gold gradient with glossy effects (`.premium-card`)
- **Trending Products**: Red gradient with glossy effects (`.trending-card`)  
- **Combo Products**: Multi-color gradient for premium + trending (`.combo-card`)

### Button Styles  
- **Premium Buttons**: Gold styling (`.btn-premium`)
- **Trending Buttons**: Red styling (`.btn-trending`)
- **Combo Buttons**: Multi-gradient styling (`.btn-combo`)

### Theme Colors
```css
/* Custom CSS variables defined in index.css */
--galaxy-gradient: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
--premium-gradient: linear-gradient(135deg, #f093fb 0%, #f5576c 100%);
--trending-gradient: linear-gradient(135deg, #4facfe 0%, #00f2fe 100%);
```

## 👤 Default Users and Sample Data

### Test Accounts
- **Customer**: email: `user@galaxy.com`, password: `password123`
- **Admin**: email: `admin@galaxy.com`, password: `admin123`

### Sample Data Included
- **Products**: 50+ products across multiple categories (Electronics, Fashion, Gaming, etc.)
- **Categories**: Electronics, Fashion, Sports & Fitness, Home & Kitchen, Health & Beauty, Books, Gaming, Audio, Wearables, Furniture
- **Brands**: Apple, Samsung, Nike, Adidas, Sony, Herman Miller, CosmicGaming, etc.
- **Coupons**: 
  - `SAVE10` - 10% off entire order
  - `FLAT100` - $100 off orders 
  - `FREESHIP` - Free shipping
- **Shipping**: US states with realistic costs ($50-100, 2-5 days)

## �️ Available Scripts

```bash
npm run dev          # Start development server
npm run build        # Build for production  
npm run build:dev    # Build in development mode
npm run lint         # Run ESLint
npm run preview      # Preview production build
```

## 🎯 Key Features Implemented

### Customer Experience
- ✅ Product browsing with filtering and search
- ✅ Shopping cart with persistent storage
- ✅ User authentication and profiles  
- ✅ Order placement and tracking
- ✅ Wishlist functionality
- ✅ Coupon system
- ✅ Responsive design
- ✅ Premium/trending product styling

### Admin Panel
- ✅ Product management (CRUD operations)
- ✅ Order management and status updates  
- ✅ Coupon management
- ✅ Sales analytics with charts
- ✅ Banner management
- ✅ User management

### Technical
- ✅ TypeScript for type safety
- ✅ Component-based architecture
- ✅ Context API for state management
- ✅ LocalStorage for data persistence
- ✅ Responsive UI with Tailwind CSS
- ✅ Form validation with Zod
- ✅ Toast notifications
- ✅ Error handling

## 🔧 Configuration

### Development Server
The Vite configuration runs the development server on:
- **Host**: `::` (all interfaces)  
- **Port**: `8080`
- **Plugins**: React SWC, Component Tagger (dev mode)

### Path Aliases
```typescript
// Configured in vite.config.ts
"@": path.resolve(__dirname, "./src")
```

### No Environment Variables Required
The app runs completely client-side with no external API dependencies.

## 🚀 Deployment

### Build Commands
```bash
# Production build
npm run build

# Development build  
npm run build:dev

# Preview build locally
npm run preview
```

### Deployment Platforms
- **Vercel**: Connect GitHub repo for automatic deployments
- **Netlify**: Drag & drop the `dist` folder
- **GitHub Pages**: Use GitHub Actions for deployment
- **Any static hosting**: Upload the `dist` folder

## 🔮 Future Enhancements

### Planned Features
- [ ] Backend API integration (Node.js/Express)
- [ ] Real SQLite/PostgreSQL database
- [ ] Payment processing (Stripe integration)
- [ ] Email notifications
- [ ] Product reviews and ratings
- [ ] Real-time inventory updates
- [ ] Advanced search with Elasticsearch
- [ ] PWA capabilities
- [ ] Multi-language support

### Database Integration Ready
The codebase includes infrastructure for SQLite integration:
- Database abstraction layer in `lib/database.ts`
- SQLite emulator in `lib/sqliteDatabase.ts`  
- Migration-ready data models

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/amazing-feature`
3. Commit changes: `git commit -m 'Add amazing feature'`
4. Push to branch: `git push origin feature/amazing-feature`
5. Open a Pull Request

## 📄 License

This project is licensed under the MIT License.

## 📧 Contact & Support

- **Repository**: [nebula-e-shop-dreams](https://github.com/Aditya-Kumar-1108/nebula-e-shop-dreams)
- **Issues**: Create an issue on GitHub
- **Developer**: Aditya Kumar

---

**✨ Built with passion using React, TypeScript, and the power of the cosmos! 🌌**
## Walkable 3D market

The Market Walk opens on the home route. Explore the Clothing, Electronics, Kitchen, Grocery, Home & Living, and Accessories departments on one open floor. Walk with W A S D, drag to look around, and click a product display or press E to inspect it. Use the floor directory to jump to a department. **Use catalog view** provides a shopping option without WebGL. The clothing rack rotates when reduced motion is off. See [photo credits](docs/mall-photo-credits.md) for image sources.

Run the market from the repository root with Node.js 24, npm, and Go 1.26.4 or newer.

```powershell
npm ci
npm run build
npm run market:server
```

Open http://127.0.0.1:4070 for the 3D mall or `/store` for the classic storefront. Both views share the catalog, basket, customer accounts and order API. The 3D billing counter has a cashier who scans the basket and displays the amount due and an order-reference QR on the customer monitor. The classic storefront keeps its separate cart and order summary. For development, run `npm run market:server` in one terminal and `npm run dev` in another. Vite forwards market API requests to port 4070.

The Go server seeds the catalog and floor layout from `market-server/catalog.json`. Seed prices use integer paise and display in INR. SQLite stores product prices, stock, and receipts at `market-data/galaxy.sqlite` by default. For deployment, set `MARKET_DATABASE` to a path on a persistent disk, `HOST` to `0.0.0.0`, and `PORT` to the host's assigned port. The 3D shopping flow requires the Go service and its database.

For separate frontend and backend hosting with no Render disk, follow the [Cloudflare Pages, Render, and Supabase deployment guide](docs/market-deployment.md). Set `DATABASE_URL` to use PostgreSQL. The Go application keeps its customer authentication and checkout API.

| Endpoint | Purpose |
| --- | --- |
| GET /market-api/health | Check the server and database. |
| GET /market-api/products | Read live catalog prices and stock. |
| GET /market-api/store | Read currency, floor layout, and the product catalog. |
| POST /market-api/quote | Price the basket from the current server catalog without changing stock. |
| POST /market-api/orders | Validate the quote, record billing, assign a receipt number, and deduct stock in one transaction. Retrying the same basket with the same checkout key returns the original receipt. |
| GET /market-api/orders/:id | Read a receipt owned by the signed-in customer. |

Set `MARKET_ADMIN_USERNAME` and a unique `MARKET_ADMIN_PASSWORD` of at least 16 characters in the server environment. Open `/admin-login` to sign in, manage products, confirm payments, and review receipts. Existing scripts can use the optional `MARKET_OPERATOR_TOKEN` as a bearer credential. Keep the staff password and any token out of the frontend build and source control. Product photos can be uploaded as JPEG or PNG up to 8 MB and 16 megapixels.

Checkout collects a customer's name, email, and Indian mobile number on first use. Save the randomly generated password when it is shown. Customers return with their email and password. For an HTTPS deployment behind a reverse proxy, set `MARKET_PUBLIC_ORIGIN` to the final public origin, such as `https://store.example.com`. This allows the server to check browser writes against the public origin and enables Secure session cookies and HSTS. Keep the frontend and API on that origin.

Both checkouts issue a printable receipt and offer counter pickup or cash on delivery in configured areas. In **Admin → Delivery & discounts**, add active delivery zones using three- to six-digit Indian PIN prefixes, with a fee and estimated number of days. The longest active matching prefix determines the rate. Create fixed or percentage coupon codes with an optional minimum merchandise subtotal. Customers can use one coupon per order.

In **Admin → Orders**, staff mark a delivery packed and out for delivery. After receiving cash, staff confirm payment and mark the order delivered. Customers can see the status in their account. Two confirmed payments on the customer's most recent orders unlock Premium. Customers can also request a one-time ₹99 Premium payment and pay at the counter.

### Resend customer emails

To send password resets, new-account welcomes, and order confirmations through Resend, verify a sending domain and add these environment variables to the Render backend:

- `MARKET_RESEND_API_KEY` — a Resend key with Sending access.
- `MARKET_RESEND_FROM` — a verified sender, such as `The Market Walk <market@mail.example.com>`.
- `MARKET_PUBLIC_ORIGIN` — the canonical HTTPS storefront origin with no path. The backend uses it for email links and to validate browser writes.

The Resend settings take precedence over the Google Apps Script relay when both Resend values are present. The old `MARKET_RECOVERY_FROM` fallback still supports reset-only delivery when no relay is configured. The app sends through only one provider per event. Failures appear in the Render logs and do not retry automatically.

After deploying with these settings, request a password reset for an existing test account, register a fresh test account, and place a signed-in test order. Check their status in Resend under **Emails**.
