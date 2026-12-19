import { Link } from 'react-router-dom';
import { ArrowRight, ChevronRight, MapPin, ReceiptText, UserRound } from 'lucide-react';

const questions = [
  { question: 'Where do I find my receipt?', answer: 'Sign in and open Your orders. Select the order to see its receipt number, items, total, and payment status.' },
  { question: 'Where do I pay and collect my order?', answer: 'Bring your receipt number to The Market Walk billing counter. Staff confirm payment when you collect your order.' },
  { question: 'What is the receipt QR code for?', answer: 'It identifies your order at the counter. Payment is handled by staff at pickup.' },
];

export default function Contact() {
  return <div className="store-page classic-info-page">
    <header className="classic-page-heading">
      <nav className="classic-breadcrumb" aria-label="Breadcrumb"><Link to="/store">Home</Link><ChevronRight size={14} aria-hidden="true" /><span aria-current="page">Contact</span></nav>
      <h1>Customer support</h1>
      <p>Find your receipt, check payment status, or get help at the billing counter.</p>
    </header>
    <div className="classic-support-layout">
      <section className="classic-help-card" aria-labelledby="contact-order-help">
        <h2 id="contact-order-help">Order and pickup help</h2>
        <p>For help with an existing order, speak to staff at the billing counter and have your receipt number ready.</p>
        <div className="classic-help-questions">
          {questions.map(({ question, answer }) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
        </div>
      </section>
      <aside className="classic-contact-links" aria-labelledby="contact-quick-links">
        <h2 id="contact-quick-links">Quick links</h2>
        <div className="classic-info-links">
          <Link to="/orders"><ReceiptText size={17} aria-hidden="true" /> Your orders <ArrowRight size={16} aria-hidden="true" /></Link>
          <Link to="/profile"><UserRound size={17} aria-hidden="true" /> Your account <ArrowRight size={16} aria-hidden="true" /></Link>
          <Link to="/mall"><MapPin size={17} aria-hidden="true" /> 3D mall <ArrowRight size={16} aria-hidden="true" /></Link>
        </div>
      </aside>
    </div>
  </div>;
}
