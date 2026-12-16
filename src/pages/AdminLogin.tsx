
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/hooks/use-toast';
import { Shield, Lock, Mail } from 'lucide-react';

const AdminLogin: React.FC = () => {
  const [credentials, setCredentials] = useState({ email: '', password: '' });
  const [isLoading, setIsLoading] = useState(false);
  const navigate = useNavigate();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      // Validate admin credentials
      if (credentials.email === 'admin@galaxy.com' && credentials.password === 'admin123') {
        // Set admin session
        localStorage.setItem('galaxy_store_admin_session', JSON.stringify({
          isAdmin: true,
          email: credentials.email,
          loginTime: new Date().toISOString()
        }));

        toast({
          title: "Welcome, Admin!",
          description: "You have successfully logged into the admin panel.",
        });

        navigate('/admin');
      } else {
        toast({
          title: "Invalid admin credentials",
          description: "Please check your email and password.",
          variant: "destructive",
        });
      }
    } catch (error) {
      toast({
        title: "Login failed",
        description: "An unexpected error occurred. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <main className="account-page admin-sign-in">
      <div className="account-art">
        <Link to="/" className="store-brand"><span className="store-brand-icon"><Shield size={20} aria-hidden="true" /></span>Galaxy Admin</Link>
        <div className="account-art-caption">Catalog, orders, and promotions.</div>
      </div>
      <section className="account-surface">
        <div className="account-form">
          <Link to="/" className="text-sm text-muted-foreground hover:underline">← Back to store</Link>
          <h1>Admin sign-in</h1>
          <p>Sign in to manage the store.</p>
          <form onSubmit={handleLogin} className="mt-7 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="admin-email" className="text-white">Admin Email</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                <Input
                  id="admin-email"
                  type="email"
                  placeholder="Email address" autoComplete="username"
                  className="cosmic-input pl-10"
                  value={credentials.email}
                  onChange={(e) => setCredentials({ ...credentials, email: e.target.value })}
                  required
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="admin-password" className="text-white">Admin Password</Label>
              <div className="relative">
                <Lock className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                <Input
                  id="admin-password"
                  type="password"
                  placeholder="Enter admin password" autoComplete="current-password"
                  className="cosmic-input pl-10"
                  value={credentials.password}
                  onChange={(e) => setCredentials({ ...credentials, password: e.target.value })}
                  required
                />
              </div>
            </div>
            <Button type="submit" className="btn-primary w-full" disabled={isLoading}>
              {isLoading ? 'Logging in...' : 'Login as Admin'}
            </Button>
          </form>
        </div>
      </section>
    </main>
  );
};

export default AdminLogin;
