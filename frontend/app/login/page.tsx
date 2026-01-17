'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { authAPI } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { getRoleBasedRedirectPath } from '@/lib/role-utils';
import LoginCarousel from '@/components/auth/LoginCarousel';
import GlassPanel from '@/components/ui/GlassPanel';
import AnimatedBackground from '@/components/ui/AnimatedBackground';
import Logo from '@/components/ui/Logo';
import { Loader2, ArrowLeft } from 'lucide-react';

// Force dynamic rendering for this page (client-side only)
export const dynamic = 'force-dynamic';

export default function LoginPage() {
  const router = useRouter();
  const setAuth = useAuthStore((state) => state.setAuth);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      // CRITICAL FIX: Clear all auth data before new login to prevent stale user data
      console.log('🧹 Clearing previous auth data before new login...');
      useAuthStore.getState().clearAuth();
      localStorage.clear(); // Clear all localStorage to prevent any cached data
      sessionStorage.clear(); // Clear session storage too
      
      // Use Supabase Auth directly (no backend call)
      const { data, error: supabaseError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (supabaseError) {
        // Log failed login attempt
        try {
          await authAPI.loginFailure(email);
        } catch (auditError) {
          // Don't block error handling if audit logging fails
          console.warn('Failed to log login failure:', auditError);
        }
        throw supabaseError;
      }

      if (!data.session?.access_token) {
        setError('Invalid response from authentication server');
        setLoading(false);
        return;
      }

      const accessToken = data.session.access_token;
      
      console.log('✅ Supabase login successful:', { 
        token: accessToken.substring(0, 20) + '...', 
        email: data.user?.email 
      });
      
      // Store access token in localStorage
      if (typeof window !== 'undefined') {
        // Clear any old data first
        localStorage.removeItem('token');
        localStorage.removeItem('access_token');
        localStorage.removeItem('user');
        
        // Store Supabase access token
        localStorage.setItem('access_token', accessToken);
        
        // Verify storage worked
        const verifyToken = localStorage.getItem('access_token');
        
        console.log('📦 Stored access_token in localStorage:', {
          tokenStored: !!verifyToken,
          tokenMatch: verifyToken === accessToken,
          tokenLength: verifyToken?.length,
        });
        
        if (!verifyToken || verifyToken !== accessToken) {
          console.error('❌ CRITICAL: Token was not stored correctly!');
          setError('Failed to save authentication. Please try again.');
          setLoading(false);
          return;
        }
      }
      
      // Fetch user details from backend using the access token
      // Use forceRefresh to ensure work session starts
      try {
        const userResponse = await authAPI.getMe(true);
        let user = userResponse.user || userResponse;
        
        if (!user) {
          setError('Failed to fetch user details');
          setLoading(false);
          return;
        }
        
        console.log('✅ User details fetched:', { email: user.email });
        
        // Store user in localStorage
        if (typeof window !== 'undefined') {
          localStorage.setItem('user', JSON.stringify(user));
        }
        
        // Update Zustand store
        setAuth(user, accessToken);
        
        // Log successful login for audit (non-blocking)
        try {
          await authAPI.loginSuccess();
        } catch (auditError) {
          // Don't block login if audit logging fails
          console.warn('Failed to log login success:', auditError);
        }
        
        // Verify user has role data before redirecting
        if (!user.role || !user.role.name) {
          console.warn('⚠️ User data missing role information:', user);
          console.warn('Attempting to refresh user data...');
          try {
            const refreshedUser = await authAPI.getMe();
            const refreshedUserData = refreshedUser.user || refreshedUser;
            console.log('Refreshed user data:', refreshedUserData);
            if (refreshedUserData && refreshedUserData.role) {
              user = refreshedUserData;
              setAuth(refreshedUserData, accessToken);
              localStorage.setItem('user', JSON.stringify(refreshedUserData));
              console.log('✅ User role data refreshed:', refreshedUserData.role);
            } else {
              console.error('❌ Refreshed user still has no role!', refreshedUserData);
            }
          } catch (refreshErr) {
            console.error('Failed to refresh user role data:', refreshErr);
          }
        } else {
          console.log('✅ User has role data:', {
            role: user.role,
            roleName: user.role.name,
            roleType: typeof user.role.name
          });
        }
        
        // Get role-based redirect path (CEO → /home, everyone else → /board)
        console.log('🎯 About to call getRoleBasedRedirectPath with user:', {
          hasUser: !!user,
          hasRole: !!user?.role,
          roleName: user?.role?.name,
          email: user?.email
        });
        const redirectPath = getRoleBasedRedirectPath(user);
        console.log(`🚀 Redirecting to ${redirectPath} based on role: ${user?.role?.name || 'unknown'}...`);
        
        // Use window.location for full page reload to ensure fresh state
        setTimeout(() => {
          window.location.replace(redirectPath);
        }, 100);
      } catch (userErr: any) {
        console.error('Failed to fetch user details:', userErr);
        setError('Authentication succeeded but failed to fetch user details. Please try again.');
        setLoading(false);
      }
    } catch (err: any) {
      console.error('Login error:', err);
      const errorMessage = err.message || 'Login failed. Please check your credentials and try again.';
      setError(errorMessage);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-gradient-to-br from-slate-50 via-white to-slate-50 dark:from-slate-900 dark:via-slate-800 dark:to-slate-900">
      <AnimatedBackground />
      
      {/* Left side - Carousel */}
      <div className="hidden lg:flex lg:w-1/2 relative z-10">
        <LoginCarousel />
      </div>

      {/* Right side - Login Form */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-8 sm:p-12 lg:p-20 relative z-10">
        <div className="w-full max-w-md">
          {/* Back Button */}
          <button
            onClick={() => router.push('/welcome')}
            className="mb-6 flex items-center gap-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
          >
            <ArrowLeft className="h-5 w-5" />
            <span className="font-medium">Back to Welcome</span>
          </button>

          {/* Logo for mobile */}
          <div className="lg:hidden mb-8 text-center">
            <div>
              <GlassPanel intensity="medium" className="flex items-center justify-center gap-3 px-6 py-4">
                <Logo size={32} animated={true} />
                <span className="text-2xl font-bold bg-gradient-to-r from-primary-600 to-accent-500 bg-clip-text text-transparent">
                  Valtrix
                </span>
              </GlassPanel>
            </div>
          </div>

          <div>
            <GlassPanel intensity="strong" className="p-8">
              <div className="mb-8">
                <h2 className="text-4xl font-bold bg-gradient-to-r from-primary-600 via-primary-500 to-accent-500 bg-clip-text text-transparent mb-2">
                  Welcome back
                </h2>
                <p className="text-gray-600 dark:text-gray-400 mt-2">
                  Sign in to your account to continue
                </p>
              </div>

              {error && (
                <div className="mb-4 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 rounded-2xl text-sm shadow-soft">
                  {error}
                </div>
              )}

              <form className="space-y-6" onSubmit={handleSubmit}>
                <div className="space-y-4">
                  <div>
                    <label htmlFor="email" className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                      Email address
                    </label>
                    <div className="relative">
                      <input
                        id="email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        required
                        className="appearance-none block w-full px-4 py-3.5 rounded-2xl border border-gray-300 dark:border-gray-600 bg-white/80 dark:bg-slate-800/80 backdrop-blur-sm shadow-inner placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-primary-500/50 focus:border-primary-500 transition-colors text-gray-900 dark:text-gray-100"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <label htmlFor="password" className="block text-sm font-semibold text-gray-700 dark:text-gray-300">
                        Password
                      </label>
                      <a href="#" className="text-sm font-medium text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 transition-colors">
                        Forgot password?
                      </a>
                    </div>
                    <div className="relative">
                      <input
                        id="password"
                        name="password"
                        type="password"
                        autoComplete="current-password"
                        required
                        className="appearance-none block w-full px-4 py-3.5 rounded-2xl border border-gray-300 dark:border-gray-600 bg-white/80 dark:bg-slate-800/80 backdrop-blur-sm shadow-inner placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-primary-500/50 focus:border-primary-500 transition-colors text-gray-900 dark:text-gray-100"
                        placeholder="••••••••"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="flex items-center">
                    <input
                      id="remember-me"
                      name="remember-me"
                      type="checkbox"
                      className="h-4 w-4 text-primary-600 focus:ring-primary-500 border-gray-300 dark:border-gray-600 rounded bg-white/80 dark:bg-slate-800/80"
                    />
                    <label htmlFor="remember-me" className="ml-2 block text-sm text-gray-700 dark:text-gray-300">
                      Remember me
                    </label>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-primary-600 to-primary-500 text-white font-semibold shadow-lg hover:from-primary-700 hover:to-primary-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
                >
                  {loading ? (
                    <span className="flex items-center justify-center">
                      <Loader2 className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" />
                      Signing in...
                    </span>
                  ) : 'Sign in'}
                </button>
              </form>

            </GlassPanel>
          </div>
        </div>
      </div>
    </div>
  );
}
