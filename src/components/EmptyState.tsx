import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';

export function EmptyState({ icon: Icon, title, description, action = 'Browse the catalog', to = '/shop', from }: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: string;
  to?: string;
  from?: string;
}) {
  return (
    <div className="store-page">
      <section className="store-empty">
        <span className="store-empty-icon"><Icon size={26} aria-hidden="true" /></span>
        <h1 className="mb-3 text-3xl font-bold tracking-tight">{title}</h1>
        <p className="mx-auto mb-6 max-w-sm text-muted-foreground">{description}</p>
        <Button asChild className="rounded-full px-5"><Link to={to} state={from ? { from } : undefined}>{action}</Link></Button>
      </section>
    </div>
  );
}
