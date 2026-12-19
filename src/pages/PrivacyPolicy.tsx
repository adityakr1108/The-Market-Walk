export default function PrivacyPolicy() {
  return (
    <article className="store-page classic-info-page">
      <header className="classic-page-heading">
        <h1>Privacy policy</h1>
        <p>How The Market Walk handles information when you browse, sign in, or place an order.</p>
      </header>
      <div className="mx-auto max-w-3xl space-y-7 px-4 pb-12 text-muted-foreground">
        <section aria-labelledby="market-privacy-account">
          <h2 id="market-privacy-account" className="mb-2 text-xl font-semibold text-foreground">Your account</h2>
          <p>Email signup collects your name, email address, mobile number, and a password. We store the password as a hash and use your account details to sign you in, keep your order history, and help you recover access.</p>
        </section>
        <section aria-labelledby="market-privacy-google">
          <h2 id="market-privacy-google" className="mb-2 text-xl font-semibold text-foreground">Sign in with Google</h2>
          <p>When you choose Google sign-in, Google sends us an identity token. We verify it and use your name, verified email address, and Google account identifier to create or link your Market Walk account and sign you in again. We store the account identifier with your customer record in our database. We use this Google data for account management and authentication. When account emails are sent, the email delivery provider processes the recipient address.</p>
        </section>
        <section aria-labelledby="market-privacy-orders">
          <h2 id="market-privacy-orders" className="mb-2 text-xl font-semibold text-foreground">Orders and delivery</h2>
          <p>We record order items, totals, receipts, and fulfillment details. For delivery, we use the PIN code and address you enter and a mobile number when one is on your account. Store staff use these details to prepare orders, manage pickup or delivery, and help with order questions.</p>
        </section>
        <section aria-labelledby="market-privacy-browser">
          <h2 id="market-privacy-browser" className="mb-2 text-xl font-semibold text-foreground">Browser storage and analytics</h2>
          <p>We use a sign-in cookie to keep your session active and browser storage to remember shopping preferences, including your basket. The site uses Google Tag Manager and Google Analytics to measure visits and interactions. Hosting providers process request information such as IP addresses to serve and protect the site.</p>
        </section>
        <section aria-labelledby="market-privacy-providers">
          <h2 id="market-privacy-providers" className="mb-2 text-xl font-semibold text-foreground">Service providers</h2>
          <p>Cloudflare and Render run the site and API, Supabase hosts the database, and Resend processes account and order emails. Google handles Google sign-in and website analytics.</p>
        </section>
        <section aria-labelledby="market-privacy-contact">
          <h2 id="market-privacy-contact" className="mb-2 text-xl font-semibold text-foreground">Privacy requests</h2>
          <p>For privacy questions or to request access, correction, or deletion, email <a className="underline underline-offset-4" href="mailto:support@adityakr1108.tech">support@adityakr1108.tech</a>. Include the email address associated with your account.</p>
        </section>
      </div>
    </article>
  );
}
