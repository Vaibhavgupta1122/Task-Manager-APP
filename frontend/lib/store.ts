import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * User Interface
 * 
 * Represents the authenticated user with role and permission information.
 * 
 * IMPORTANT AUTHORIZATION PRINCIPLES:
 * - Authentication is handled by Supabase (verifies identity)
 * - Authorization is handled by role and permissions (determines access)
 * 
 * Role-Based Access:
 * - role.name: Determines what pages/features the user can access (e.g., 'CEO', 'MANAGER', 'EMPLOYEE')
 * - CEO role: Access to CEO Analytics, Executive Access Control, Audit Logs
 * - MANAGER role: Access to project management features
 * - EMPLOYEE role: Basic access to assigned tasks
 * 
 * Permission-Based Access:
 * - canCreateAccounts: Permission to create new user accounts (independent of role)
 * - Other permissions can be added as needed (e.g., canDeleteTickets, canApproveProjects)
 * 
 * Data Flow:
 * 1. User authenticates via Supabase email/password
 * 2. Backend validates Supabase token and fetches user from database
 * 3. Backend returns user object with role (from roles table) and permissions
 * 4. Frontend stores user in Zustand store and localStorage
 * 5. Frontend ProtectedRoute components check role/permissions before rendering pages
 * 6. Backend routes enforce role/permission checks (UI hiding is NOT sufficient)
 */
export interface User {
  // Identity
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  employeeId: string;
  site: string;
  
  // Role (determines primary access level)
  role?: {
    id: string;
    name: string;  // e.g., 'CEO', 'MANAGER', 'EMPLOYEE', 'SUPER_ADMIN'
  };
  
  // Organization structure
  department?: {
    id: string;
    name: string;
    code: string;
  };
  team?: {
    id: string;
    name: string;
    departmentId: string;
  };
  managerId?: string;
  departmentId?: string;
  teamId?: string;
  
  // Permissions (granular access control independent of role)
  canCreateAccounts?: boolean;  // Can create new user accounts (granted to CEO, SUPER_ADMIN, or specific users)
  // Add more permissions as needed:
  // canDeleteTickets?: boolean;
  // canApproveProjects?: boolean;
  // canViewAnalytics?: boolean;
}

interface AuthState {
  user: User | null;
  token: string | null; // Kept for backward compatibility, but stores access_token
  userLastFetched: number | null; // Timestamp of last user fetch
  isAuthenticated: () => boolean;
  setAuth: (user: User, token: string) => void;
  updateUser: (user: Partial<User>) => void;
  clearAuth: () => void;
  shouldRefreshUser: () => boolean; // Check if user data should be refreshed
}

const USER_REFRESH_INTERVAL = 5 * 60 * 1000; // 5 minutes

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      token: null,
      userLastFetched: null,
      isAuthenticated: () => {
        const state = get();
        // Check both token in state and access_token in localStorage
        if (typeof window !== 'undefined') {
          const accessToken = localStorage.getItem('access_token');
          const hasAuth = !!(accessToken && state.user);
          
          // Additional check: if user is authenticated but missing role, log a warning
          if (hasAuth && state.user && (!state.user.role || !state.user.role.name)) {
            console.warn('⚠️ User is authenticated but missing role data. This might be stale data.', {
              hasUser: !!state.user,
              hasRole: !!state.user.role,
              roleName: state.user.role?.name
            });
          }
          
          return hasAuth;
        }
        return !!(state.token && state.user);
      },
      setAuth: (user: User, token: string) => {
        set({ 
          user, 
          token,
          userLastFetched: Date.now()
        });
        // Store as access_token for Supabase compatibility
        if (typeof window !== 'undefined') {
          localStorage.setItem('access_token', token);
          localStorage.setItem('user', JSON.stringify(user));
          // Remove old token key if it exists
          localStorage.removeItem('token');
        }
      },
      updateUser: (userUpdates: Partial<User>) => {
        const state = get();
        if (state.user) {
          set({ 
            user: { ...state.user, ...userUpdates },
            userLastFetched: Date.now()
          });
          // Update localStorage
          if (typeof window !== 'undefined') {
            const updatedUser = { ...state.user, ...userUpdates };
            localStorage.setItem('user', JSON.stringify(updatedUser));
          }
        }
      },
      shouldRefreshUser: () => {
        const state = get();
        if (!state.userLastFetched) return true;
        return (Date.now() - state.userLastFetched) > USER_REFRESH_INTERVAL;
      },
      clearAuth: () => {
        set({ user: null, token: null, userLastFetched: null });
        // Clear both old and new token keys
        if (typeof window !== 'undefined') {
          localStorage.removeItem('access_token');
          localStorage.removeItem('token');
          localStorage.removeItem('user');
          // Clear API cache
          import('./api-cache').then(({ apiCache, CACHE_KEYS }) => {
            apiCache.invalidate(CACHE_KEYS.USER_ME);
          });
        }
      },
    }),
    {
      name: 'auth-storage',
    }
  )
);


