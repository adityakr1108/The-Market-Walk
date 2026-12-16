import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, MessageSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

export default function Contact() {
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
  }

  return (
    <div className="store-page">
      <header className="store-title">
        <h1>Contact</h1>
        <p>Need help finding a product or checking an order?</p>
      </header>
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_19rem]">
        <section className="theme-card p-5 sm:p-8" aria-labelledby="contact-form-title">
          <h2 id="contact-form-title" className="text-2xl font-bold tracking-tight">Send a message</h2>
          <p className="mt-2 text-sm text-muted-foreground">This is a demo form. Submitting it previews the confirmation without sending your message.</p>
          {submitted ? (
            <div className="mt-6 rounded-xl border border-border bg-muted p-5">
              <p role="status" className="font-semibold">Demo submission complete.</p>
              <Button className="mt-4" variant="outline" onClick={() => setSubmitted(false)}>Start a new message</Button>
            </div>
          ) : (
            <form className="mt-6 space-y-5" onSubmit={handleSubmit}>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2"><Label htmlFor="contact-name">Name</Label><Input id="contact-name" autoComplete="name" required /></div>
                <div className="space-y-2"><Label htmlFor="contact-email">Email</Label><Input id="contact-email" autoComplete="email" type="email" required /></div>
              </div>
              <div className="space-y-2"><Label htmlFor="contact-subject">Subject</Label><Input id="contact-subject" required /></div>
              <div className="space-y-2"><Label htmlFor="contact-message">Message</Label><Textarea id="contact-message" rows={5} required /></div>
              <Button className="rounded-full px-5" type="submit">Submit demo <ArrowRight size={16} /></Button>
            </form>
          )}
        </section>
        <aside className="theme-card self-start p-6">
          <span className="mb-4 grid size-10 place-items-center rounded-xl bg-primary/15 text-primary"><MessageSquare size={21} aria-hidden="true" /></span>
          <h2 className="text-lg font-bold">Quick links</h2>
          <Link to="/orders" className="mt-4 flex items-center justify-between border-b border-border py-2 text-sm">My orders <ArrowRight size={15} /></Link>
          <Link to="/shop" className="flex items-center justify-between py-2 text-sm">Shop the catalog <ArrowRight size={15} /></Link>
        </aside>
      </div>
    </div>
  );
}
