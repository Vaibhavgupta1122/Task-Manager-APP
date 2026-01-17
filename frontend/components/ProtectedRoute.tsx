'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { authAPI } from '@/lib/api';
import Card3D from './ui/Card3D';
import GlassPanel from './ui/GlassPanel';
import { ShieldAlert } from 'lucide-react';

/**
 * ProtectedRoute Component
 * 
 * Protects routes that require authentication and optionally specific roles/permissions.
 * Works in conjunction with AuthProvider which handles session restoration.
 * 
 * This component:
 * - Verifies user is authenticated
 * - Optionally checks for required role (e.g., 'CEO', 'MANAGER')
 * - Optionally checks for required permissions (e.g., 'canCreateAccounts')
 * - Attempts to restore session if needed
 * - Redirects to login if authentication fails
 * - Redirects to /board if user lacks required role/permission
 */

interface ProtectedRouteProps {
  children: React.ReactNode;
  requiredRole?: string | string[];  // e.g., 'CEO' or ['CEO', 'MANAGER']
  requiredPermission?: keyof import('@/lib/store').User;  // e.g., 'canCreateAccounts'
  fallbackPath?: string;  // Where to redirect if access denied (default: /board)
}

export default function ProtectedRoute({ 
  children, 
  requiredRole,
  requiredPermission,
  fallbackPath = '/board'
}: ProtectedRouteProps) {
  const router = useRouter();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const setAuth = useAuthStore((state) => state.setAuth);
  const [isChecking, setIsChecking] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);

  // Helper function to extract role name from potentially malformed structure
  const getRoleNameString = (): string => {
    if (!user?.role) return '';
    
    const roleName = user.role.name;
    
    // Correct structure: role.name is a string
    if (typeof roleName === 'string') {
      return roleName;
    }
    
    // Malformed structure: role.name is an object with nested name
    // Use type assertion to handle malformed data from backend
    if (typeof roleName === 'object' && roleName !== null) {
      const roleNameAny = roleName as any;
      if (roleNameAny.name && typeof roleNameAny.name === 'string') {
        console.warn('⚠️ ProtectedRoute: Malformed role structure detected');
        return roleNameAny.name;
      }
    }
    
    return '';
  };

  // Helper function to check if user has required role
  const hasRequiredRole = (): boolean => {
    if (!requiredRole) return true; // No role requirement
    
    const userRoleName = getRoleNameString();
    if (!userRoleName) return false; // User has no role
    
    const normalizedUserRole = userRoleName.toUpperCase().trim();
    
    if (Array.isArray(requiredRole)) {
      return requiredRole.some(role => normalizedUserRole === role.toUpperCase().trim());
    }
    
    return normalizedUserRole === requiredRole.toUpperCase().trim();
  };

  // Helper function to check if user has required permission
  const hasRequiredPermission = (): boolean => {
    if (!requiredPermission) return true; // No permission requirement
    if (!user) return false;
    
    // Check if user has the required permission
    const permissionValue = user[requiredPermission];
    
    // Special case: canCreateAccounts permission
    // CEO always has implicit access to account creation
    // SUPER_ADMIN needs explicit canCreateAccounts = true (can be revoked by CEO)
    if (requiredPermission === 'canCreateAccounts') {
      const userRoleName = getRoleNameString();
      const normalizedRole = userRoleName.toUpperCase().trim();
      const isCEO = normalizedRole === 'CEO';
      const isSuperAdmin = normalizedRole === 'SUPER_ADMIN';
      
      // CEO always has access (implicit)
      if (isCEO) {
        return true;
      }
      
      // SUPER_ADMIN needs explicit permission (can be revoked)
      // If they have the role but permission is false, they were revoked
      if (isSuperAdmin) {
        return permissionValue === true;
      }
      
      // Other users need explicit permission
      return permissionValue === true;
    }
    
    return permissionValue === true;
  };

  useEffect(() => {
    let mounted = true;

    const checkAuth = async () => {
      if (typeof window === 'undefined') {
        if (mounted) setIsChecking(false);
        return;
      }

      // Check if already authenticated in store
      if (isAuthenticated() && user) {
        // Use cached user data first - only fetch fresh if user data is stale or missing role
        const useCachedData = user?.role && user?.role?.name;
        
        if (useCachedData) {
          // User has complete data, check permissions with cached data
          const userRoleName = getRoleNameString();
          const hasRole = hasRequiredRole();
          const hasPermission = hasRequiredPermission();
          
          if (!hasRole || !hasPermission) {
            if (mounted) {
              setAccessDenied(true);
              setIsChecking(false);
              setTimeout(() => router.replace(fallbackPath), 2000);
            }
            return;
          }
          
          if (mounted) setIsChecking(false);
          return;
        }
        
        // User data is incomplete, fetch fresh data (only if needed)
        try {
          const freshUser = await authAPI.getMe(true);
          const freshUserData = freshUser.user || freshUser;
          
          if (freshUserData && mounted) {
            // Update store with fresh data
            setAuth(freshUserData, localStorage.getItem('access_token') || '');
            
            // Check role and permission requirements with fresh data
            const userRoleName = freshUserData?.role?.name || '';
            const normalizedRole = userRoleName.toUpperCase().trim();
            const isCEO = normalizedRole === 'CEO';
            const isSuperAdmin = normalizedRole === 'SUPER_ADMIN';
            
            let hasRole = true;
            if (requiredRole) {
              if (Array.isArray(requiredRole)) {
                hasRole = requiredRole.some(role => normalizedRole === role.toUpperCase().trim());
              } else {
                hasRole = normalizedRole === requiredRole.toUpperCase().trim();
              }
            }
            
            let hasPermission = true;
            if (requiredPermission) {
              if (requiredPermission === 'canCreateAccounts') {
                hasPermission = isCEO || (isSuperAdmin && freshUserData.canCreateAccounts === true) || (!isSuperAdmin && freshUserData.canCreateAccounts === true);
              } else {
                hasPermission = freshUserData[requiredPermission] === true;
              }
            }
            
            if (!hasRole || !hasPermission) {
              console.warn('Access denied - insufficient permissions', {
                userRole: userRoleName,
                requiredRole,
                hasRole,
                requiredPermission,
                hasPermission,
                canCreateAccounts: freshUserData.canCreateAccounts,
              });
              if (mounted) {
                setAccessDenied(true);
                setIsChecking(false);
                setTimeout(() => router.replace(fallbackPath), 2000);
              }
              return;
            }
          }
        } catch (err) {
          console.error('Failed to fetch fresh user data:', err);
          // Fall back to cached data check
          const userRoleName = getRoleNameString();
          const hasRole = hasRequiredRole();
          const hasPermission = hasRequiredPermission();
          
          if (!hasRole || !hasPermission) {
            if (mounted) {
              setAccessDenied(true);
              setIsChecking(false);
              setTimeout(() => router.replace(fallbackPath), 2000);
            }
            return;
          }
        }
        
        if (mounted) setIsChecking(false);
        return;
      }

      // Check localStorage for stored auth
      const token = localStorage.getItem('access_token');
      const userStr = localStorage.getItem('user');
      const hasToken = token && token.trim().length > 0;
      
      // Safely parse user from localStorage
      let parsedUser = null;
      if (userStr && userStr !== 'null' && userStr !== 'undefined' && userStr.trim() !== '') {
        try {
          parsedUser = JSON.parse(userStr);
        } catch (e) {
          console.error('Failed to parse user from localStorage:', e);
          localStorage.removeItem('user');
        }
      }
      
      const hasUser = !!parsedUser;

      // If we have token and user in localStorage, restore to store immediately
      if (hasToken && hasUser) {
        // Restore user from localStorage first, then validate in background
        setAuth(parsedUser, token);
        
        // Check if user data is complete - only fetch fresh if missing role
        if (parsedUser?.role?.name) {
          // User has complete data, check permissions with cached data
          const userRoleName = getRoleNameString();
          const hasRole = hasRequiredRole();
          const hasPermission = hasRequiredPermission();
          
          if (!hasRole || !hasPermission) {
            if (mounted) {
              setAccessDenied(true);
              setIsChecking(false);
              setTimeout(() => router.replace(fallbackPath), 2000);
            }
            return;
          }
          
          if (mounted) setIsChecking(false);
          
          // Validate session in background (don't block UI)
          supabase.auth.getSession().then(({ data: { session }, error }) => {
            if (!mounted) return;
            
            if (error || !session) {
              // Session invalid - try refresh
              supabase.auth.refreshSession().then(({ data: refreshData, error: refreshError }) => {
                if (!mounted) return;
                
                if (refreshError || !refreshData.session) {
                  // Refresh failed - logout
                  console.error('Session refresh failed:', refreshError);
                  localStorage.removeItem('access_token');
                  localStorage.removeItem('user');
                  router.replace('/login');
                } else {
                  // Update token
                  const newToken = refreshData.session.access_token;
                  localStorage.setItem('access_token', newToken);
                  // Refresh user data with new token (only if needed)
                  authAPI.getMe(true).then((freshUser) => {
                    const freshUserData = freshUser.user || freshUser;
                    if (freshUserData) {
                      setAuth(freshUserData, newToken);
                    }
                  }).catch(() => {
                    // Ignore errors in background refresh
                  });
                }
              });
            }
          });
          return;
        }
        
        // User data is incomplete, fetch fresh data
        try {
          const freshUser = await authAPI.getMe(true);
          const freshUserData = freshUser.user || freshUser;
          
          if (freshUserData && mounted) {
            // Update store with fresh data
            setAuth(freshUserData, token);
            
            // Check role and permission requirements with fresh data
            const userRoleName = freshUserData?.role?.name || '';
            const normalizedRole = userRoleName.toUpperCase().trim();
            const isCEO = normalizedRole === 'CEO';
            const isSuperAdmin = normalizedRole === 'SUPER_ADMIN';
            
            let hasRole = true;
            if (requiredRole) {
              if (Array.isArray(requiredRole)) {
                hasRole = requiredRole.some(role => normalizedRole === role.toUpperCase().trim());
              } else {
                hasRole = normalizedRole === requiredRole.toUpperCase().trim();
              }
            }
            
            let hasPermission = true;
            if (requiredPermission) {
              if (requiredPermission === 'canCreateAccounts') {
                hasPermission = isCEO || (isSuperAdmin && freshUserData.canCreateAccounts === true) || (!isSuperAdmin && freshUserData.canCreateAccounts === true);
              } else {
                hasPermission = freshUserData[requiredPermission] === true;
              }
            }
            
            if (!hasRole || !hasPermission) {
              console.warn('Access denied - insufficient permissions', {
                userRole: userRoleName,
                requiredRole,
                hasRole,
                requiredPermission,
                hasPermission,
                canCreateAccounts: freshUserData.canCreateAccounts,
              });
              if (mounted) {
                setAccessDenied(true);
                setIsChecking(false);
                setTimeout(() => router.replace(fallbackPath), 2000);
              }
              return;
            }
          }
        } catch (err) {
          console.error('Failed to fetch fresh user data:', err);
          // Fall back to cached data
          setAuth(parsedUser, token);
          const hasRole = hasRequiredRole();
          const hasPermission = hasRequiredPermission();
          
          if (!hasRole || !hasPermission) {
            if (mounted) {
              setAccessDenied(true);
              setIsChecking(false);
              setTimeout(() => router.replace(fallbackPath), 2000);
            }
            return;
          }
        }
        
        if (mounted) setIsChecking(false);
        
        // Validate session in background (don't block UI)
        supabase.auth.getSession().then(({ data: { session }, error }) => {
          if (!mounted) return;
          
          if (error || !session) {
            // Session invalid - try refresh
            supabase.auth.refreshSession().then(({ data: refreshData, error: refreshError }) => {
              if (!mounted) return;
              
              if (refreshError || !refreshData.session) {
                // Refresh failed - logout
                console.error('Session refresh failed:', refreshError);
                localStorage.removeItem('access_token');
                localStorage.removeItem('user');
                router.replace('/login');
              } else {
                // Update token
                const newToken = refreshData.session.access_token;
                localStorage.setItem('access_token', newToken);
                // Refresh user data with new token
                authAPI.getMe(true).then((freshUser) => {
                  const freshUserData = freshUser.user || freshUser;
                  if (freshUserData) {
                    setAuth(freshUserData, newToken);
                  }
                });
              }
            });
          }
        });
        return;
      }

      // No stored auth data - redirect to login
      if (mounted) {
        router.replace('/login');
      }
    };

    // Initial check with a small delay to allow AuthProvider to initialize
    const timer = setTimeout(checkAuth, 300);
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, []); // Run only once on mount - role checks happen inside checkAuth

  if (accessDenied) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-base)]">
        <Card3D intensity={8}>
          <GlassPanel intensity="medium" className="p-8 text-center max-w-md">
            <ShieldAlert className="w-16 h-16 mx-auto mb-4 text-red-500" />
            <h2 className="text-2xl font-bold text-[var(--text-primary)] mb-2">
              Access Denied
            </h2>
            <p className="text-[var(--text-secondary)] mb-4">
              You don't have the required permissions to access this page.
            </p>
            {requiredRole && (
              <p className="text-sm text-[var(--text-muted)] mb-2">
                Required role: {Array.isArray(requiredRole) ? requiredRole.join(' or ') : requiredRole}
              </p>
            )}
            {requiredPermission && (
              <p className="text-sm text-[var(--text-muted)]">
                Required permission: {requiredPermission}
              </p>
            )}
            <p className="text-xs text-[var(--text-muted)] mt-4">
              Redirecting to board...
            </p>
          </GlassPanel>
        </Card3D>
      </div>
    );
  }

  if (isChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-base)]">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-primary-600 mb-4"></div>
          <p className="text-gray-600 dark:text-gray-400">Verifying authentication...</p>
        </div>
      </div>
    );
  }

  // Only render children if authenticated and authorized
  if (!isAuthenticated() || !user) {
    return null; // Will redirect via useEffect
  }

  return <>{children}</>;
}

