import { Compass } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';

export default function NotFound() {
  return <EmptyState icon={Compass} title="Page not found" description="This address doesn’t match a page in Galaxy Store." action="Back to home" to="/" />;
}
