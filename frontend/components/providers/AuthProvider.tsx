'use client';

import { useEffect, useState, useCallback, ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/lib/store';
import { authAPI } from '@/lib/api';
import { useIdleDetection } from '@/hooks/useIdleDetection';

interface AuthProviderProps {
  children: ReactNode;
}

/**
 * AuthProvider Component
 * 
 * Handles:
 * - Session restoration on app boot/page refresh
 * - Automatic token refresh
 * - Idle detection with auto-logout after 8 hours (matches backend timeout)
 * - Persistent authentication across page refreshes and browser restarts
 */
export function AuthProvider({ children }: AuthProviderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [isInitializing, setIsInitializing] = useState(true);
  const [isRestoring, setIsRestoring] = useState(false);
  
  const { user, setAuth, clearAuth, isAuthenticated } = useAuthStore();

  // Check if current path is a public route (doesn't require auth)
  const isPublicRoute = useCallback((path: string): boolean => {
    const publicRoutes = ['/login', '/welcome', '/', '/tasks-board'];
    return publicRoutes.includes(path) || path.startsWith('/api/');
  }, []);

  // Restore session from Supabase
  const restoreSession = useCallback(async (): Promise<boolean> => {
    if (typeof window === 'undefined') return false;
    
    try {
      setIsRestoring(true);
      console.log('🔄 Restoring session...');

      // Check if Supabase has a session
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      
      if (sessionError) {
        console.error('🔴 Session error:', sessionError);
        return false;
      }

      if (!session?.access_token) {
        console.log('ℹ️ No Supabase session found');
        return false;
      }

      // Check if we have stored user data
      const storedUser = localStorage.getItem('user');
      const storedToken = localStorage.getItem('access_token');

      // If we have a Supabase session but no stored user, fetch user data
      if (session.access_token && (!storedUser || !storedToken)) {
        console.log('📥 Fetching user data from backend...');
        try {
          // Update localStorage with Supabase token
          localStorage.setItem('access_token', session.access_token);
          
          // Fetch user details from backend with timeout protection
          // Use a timeout to prevent hanging if backend is down
          const userResponse = await Promise.race([
            authAPI.getMe(),
            new Promise((_, reject) => 
              setTimeout(() => reject(new Error('API call timeout')), 10000)
            )
          ]) as any;
          const userData = userResponse.user || userResponse;
          
          if (userData) {
            localStorage.setItem('user', JSON.stringify(userData));
            setAuth(userData, session.access_token);
            console.log('✅ Session restored successfully');
            return true;
          }
        } catch (error: any) {
          console.error('🔴 Failed to fetch user data:', error);
          // If timeout or network error, don't clear auth - just return false
          if (error.message === 'API call timeout' || error.code === 'ECONNABORTED' || error.message?.includes('timeout')) {
            console.warn('⚠️ API call timed out - backend may be unavailable. Using cached data if available.');
            // Don't clear auth on timeout - preserve existing session
            return false;
          }
          // If token is invalid, clear everything
          if (error.response?.status === 401) {
            await supabase.auth.signOut();
            localStorage.removeItem('access_token');
            localStorage.removeItem('user');
            return false;
          }
          return false;
        }
      }

      // If we have both session and stored data, verify token is still valid
      if (session.access_token && storedUser && storedToken) {
        // Token matches, restore auth state
        if (storedToken === session.access_token) {
          try {
            const userData = JSON.parse(storedUser);
            
            // CRITICAL: Check if role.name is malformed (nested object instead of string)
            // This indicates stale data from before the backend fix
            const roleName = userData?.role?.name;
            const isRoleNameMalformed = roleName && typeof roleName === 'object';
            const isMissingRole = !userData || !userData.role || !userData.role.name;
            
            if (isRoleNameMalformed || isMissingRole) {
              console.warn('⚠️ Detected stale/malformed user data in cache!', {
                isRoleNameMalformed,
                isMissingRole,
                roleName,
                roleNameType: typeof roleName
              });
              console.warn('🔄 Forcing fresh data fetch from API...');
              
              try {
                // Add timeout to prevent hanging
                const userResponse = await Promise.race([
                  authAPI.getMe(),
                  new Promise((_, reject) => 
                    setTimeout(() => reject(new Error('API call timeout')), 10000)
                  )
                ]) as any;
                const freshUserData = userResponse.user || userResponse;
                
                // Verify the fresh data has proper structure
                const freshRoleName = freshUserData?.role?.name;
                if (freshUserData && freshUserData.role && typeof freshRoleName === 'string') {
                  localStorage.setItem('user', JSON.stringify(freshUserData));
                  setAuth(freshUserData, session.access_token);
                  console.log('✅ User data refreshed with valid role:', {
                    roleName: freshRoleName,
                    roleType: typeof freshRoleName
                  });
                  return true;
                } else {
                  console.error('❌ Fresh data from API is STILL malformed!', freshUserData);
                }
              } catch (refreshErr: any) {
                if (refreshErr.message === 'API call timeout' || refreshErr.code === 'ECONNABORTED') {
                  console.warn('⚠️ User data refresh timed out - using cached data');
                } else {
                  console.error('Failed to refresh user data:', refreshErr);
                }
              }
            }
            
            setAuth(userData, session.access_token);
            console.log('✅ Session restored from storage');
            
            // CRITICAL: Always call /auth/me when restoring session to ensure productivity work session starts
            // This ensures work time tracking begins automatically, even if user data is cached
            // Use forceRefresh to bypass cache and ensure backend is called
            // Add timeout to prevent blocking if backend is down
            setTimeout(async () => {
              try {
                console.log('🕐 Ensuring productivity work session is active...');
                await Promise.race([
                  authAPI.getMe(true), // forceRefresh=true to bypass cache and ensure backend call
                  new Promise((_, reject) => 
                    setTimeout(() => reject(new Error('API call timeout')), 8000)
                  )
                ]);
                console.log('✅ Productivity work session check completed');
              } catch (err: any) {
                if (err.message === 'API call timeout' || err.code === 'ECONNABORTED') {
                  console.warn('⚠️ Work session check timed out (non-blocking) - backend may be unavailable');
                } else {
                  console.warn('⚠️ Failed to ensure work session (non-blocking):', err.message || err);
                }
              }
            }, 500); // Small delay to not block UI
            
            return true;
          } catch (parseError) {
            console.error('🔴 Failed to parse stored user:', parseError);
            return false;
          }
        } else {
          // Token mismatch, refresh
          console.log('🔄 Token mismatch, refreshing...');
          const { data: refreshData, error: refreshError } = await supabase.auth.refreshSession();
          
          if (refreshError || !refreshData.session?.access_token) {
            console.error('🔴 Token refresh failed:', refreshError);
            return false;
          }

          const newToken = refreshData.session.access_token;
          localStorage.setItem('access_token', newToken);
          
          // Fetch fresh user data with timeout protection
          try {
            const userResponse = await Promise.race([
              authAPI.getMe(),
              new Promise((_, reject) => 
                setTimeout(() => reject(new Error('API call timeout')), 10000)
              )
            ]) as any;
            const userData = userResponse.user || userResponse;
            if (userData) {
              localStorage.setItem('user', JSON.stringify(userData));
              setAuth(userData, newToken);
              console.log('✅ Session refreshed and restored');
              return true;
            }
          } catch (error: any) {
            // Handle timeout gracefully - don't clear auth
            if (error.message === 'API call timeout' || error.code === 'ECONNABORTED' || error.message?.includes('timeout')) {
              console.warn('⚠️ User fetch timed out after token refresh - backend may be unavailable');
              return false; // Don't clear auth on timeout
            }
            console.error('🔴 Failed to fetch user after refresh:', error);
            if (error.response?.status === 401) {
              await supabase.auth.signOut();
              localStorage.removeItem('access_token');
              localStorage.removeItem('user');
            }
            return false;
          }
        }
      }

      return false;
    } catch (error) {
      console.error('🔴 Session restoration error:', error);
      return false;
    } finally {
      setIsRestoring(false);
    }
  }, [setAuth]);

  // Handle logout
  const handleLogout = useCallback(async () => {
    console.log('🚪 Logging out...');
    
    try {
      // CRITICAL: Call backend logout endpoint FIRST (while token is still valid)
      // This ensures work session is properly ended and break time starts calculating
      const { default: api } = await import('@/lib/api');
      await api.post('/auth/logout').catch((err) => {
        // Ignore errors - we'll clear local state anyway
        console.warn('Backend logout call failed (non-blocking):', err);
      });
    } catch (error) {
      // Ignore logout API errors - proceed with logout anyway
      console.warn('Error calling backend logout:', error);
    }
    
    try {
      // Clear Supabase session
      await supabase.auth.signOut();
    } catch (error) {
      console.error('Error signing out from Supabase:', error);
    }

    // Clear local storage and state
    clearAuth();
    
    // Redirect to login (only if not already there)
    if (pathname !== '/login') {
      router.push('/login');
    }
  }, [clearAuth, router, pathname]);

  // Idle detection - auto logout after 8 hours of inactivity (matches backend SESSION_TIMEOUT_MINUTES)
  useIdleDetection(
    handleLogout,
    480 * 60 * 1000, // 480 minutes (8 hours) - matches backend SESSION_TIMEOUT_MINUTES
    470 * 60 * 1000, // 470 minutes (10 minutes before timeout)
    () => {
      // Optional: Show warning at 470 minutes
      console.log('⚠️ You will be logged out due to inactivity in 10 minutes');
    }
  );

  // Initialize auth on mount
  useEffect(() => {
    let mounted = true;
    let timeoutId: NodeJS.Timeout;

    const initializeAuth = async () => {
      if (typeof window === 'undefined') {
        if (mounted) setIsInitializing(false);
        return;
      }

      // Skip restoration for public routes
      if (isPublicRoute(pathname)) {
        if (mounted) setIsInitializing(false);
        return;
      }

      // Check if we're already authenticated
      if (isAuthenticated() && user) {
        console.log('✅ Already authenticated');
        if (mounted) setIsInitializing(false);
        return;
      }

      // Set a maximum timeout for auth initialization to prevent infinite loading
      // If auth takes too long, allow the app to render anyway
      timeoutId = setTimeout(() => {
        if (mounted) {
          console.warn('⚠️ Auth initialization timeout - allowing app to render');
          setIsInitializing(false);
        }
      }, 8000); // 8 second max wait

      try {
        // Try to restore session with timeout protection
        const restored = await Promise.race([
          restoreSession(),
          new Promise<boolean>((resolve) => 
            setTimeout(() => {
              console.warn('⚠️ Session restoration timeout - proceeding without auth');
              resolve(false);
            }, 7000) // 7 second timeout for restore
          )
        ]);
        
        clearTimeout(timeoutId);
        
        if (!mounted) return;
        
        if (!restored && !isPublicRoute(pathname)) {
          // If restoration failed and we're on a protected route, redirect to login
          console.log('🔴 Session restoration failed, redirecting to login');
          router.push('/login');
        }

        setIsInitializing(false);
      } catch (error: any) {
        clearTimeout(timeoutId);
        console.error('Auth initialization error:', error);
        if (mounted) {
          setIsInitializing(false);
          // If on protected route and auth failed, redirect to login
          if (!isPublicRoute(pathname)) {
            router.push('/login');
          }
        }
      }
    };

    initializeAuth();

    return () => {
      mounted = false;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, []); // Only run on mount

  // Listen for Supabase auth state changes
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      console.log('🔐 Auth state changed:', event, session ? 'has session' : 'no session');

      if (event === 'SIGNED_OUT') {
        // User was signed out (e.g., from another tab)
        clearAuth();
        if (!isPublicRoute(pathname)) {
          router.push('/login');
        }
      } else if (event === 'TOKEN_REFRESHED' && session?.access_token) {
        // Token was refreshed, update storage
        console.log('🔄 Token refreshed by Supabase');
        localStorage.setItem('access_token', session.access_token);
        
        // Update Zustand store if we have user data
        const storedUser = localStorage.getItem('user');
        if (storedUser) {
          try {
            const userData = JSON.parse(storedUser);
            setAuth(userData, session.access_token);
          } catch (error) {
            console.error('Failed to update auth after token refresh:', error);
          }
        }
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [pathname, router, setAuth, clearAuth, isPublicRoute]);

  // Show loading state during initialization (only for protected routes)
  if (isInitializing && !isPublicRoute(pathname)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-primary-600 mb-4"></div>
          <p className="text-gray-600 dark:text-gray-400">Restoring session...</p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

