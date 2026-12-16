import { useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/ThemeToggle';
import { toast } from '@/hooks/use-toast';

export default function AdminHeader() {
  const navigate = useNavigate();

  function handleLogout() {
    localStorage.removeItem('galaxy_store_admin_session');
    toast({ title: 'Signed out of Galaxy Admin' });
    navigate('/admin-login');
  }

  return (
    <header className="admin-topbar">
      <span className="text-sm font-semibold text-muted-foreground">Store management</span>
      <div className="flex items-center gap-2">
        <ThemeToggle />
        <Button type="button" variant="outline" size="sm" onClick={handleLogout}>
          <LogOut size={15} aria-hidden="true" /> Sign out
        </Button>
      </div>
    </header>
  );
}
