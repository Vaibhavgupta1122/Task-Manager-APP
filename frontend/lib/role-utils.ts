/**
 * Role-based routing utilities
 * 
 * Centralized functions for role checks and route determination.
 * This ensures consistent role handling across the entire application.
 */

export interface User {
  role?: {
    id?: string;
    name?: string;
  } | null;
  [key: string]: any;
}

/**
 * Check if user has CEO role
 * Handles case-insensitive role name matching
 */
export function isCEO(user: User | null | undefined): boolean {
  if (!user?.role?.name) {
    console.log('🔍 isCEO: No role name found', { user: user, role: user?.role });
    return false;
  }
  // Defensive check: ensure role.name is a string before calling toLowerCase
  const roleName = typeof user.role.name === 'string' ? user.role.name : String(user.role.name || '');
  const result = roleName.toLowerCase() === 'ceo';
  console.log('🔍 isCEO check:', {
    roleName,
    roleNameLower: roleName.toLowerCase(),
    isCEO: result
  });
  return result;
}

/**
 * Check if user has Super Admin role
 * Handles case-insensitive role name matching with underscore variations
 */
export function isSuperAdmin(user: User | null | undefined): boolean {
  if (!user?.role?.name) {
    console.log('🔍 isSuperAdmin: No role name found');
    return false;
  }
  // Defensive check: ensure role.name is a string before calling toUpperCase
  const roleName = typeof user.role.name === 'string' ? user.role.name : String(user.role.name || '');
  const roleNameUpper = roleName.toUpperCase();
  const result = roleNameUpper === 'SUPER_ADMIN' || roleNameUpper === 'SUPER ADMIN';
  console.log('🔍 isSuperAdmin check:', {
    roleName,
    roleNameUpper,
    isSuperAdmin: result
  });
  return result;
}

/**
 * Check if user has Project Management role
 * Handles multiple role name variations for backward compatibility
 */
export function isProjectManagement(user: User | null | undefined): boolean {
  if (!user?.role?.name) return false;
  // Defensive check: ensure role.name is a string before calling toUpperCase
  const roleName = typeof user.role.name === 'string' ? user.role.name : String(user.role.name || '');
  const upperRoleName = roleName.toUpperCase();
  return (
    upperRoleName === 'PROJECT MANAGEMENT' ||
    upperRoleName === 'PROJECT_MANAGEMENT' ||
    upperRoleName === 'HEAD OF OPERATIONS' ||
    upperRoleName === 'HEAD_OF_OPERATIONS' ||
    upperRoleName === 'OPERATIONS_HEAD' ||
    upperRoleName.includes('PROJECT MANAGEMENT') ||
    upperRoleName.includes('PROJECT_MANAGEMENT') ||
    upperRoleName.includes('HEAD OF OPERATIONS') ||
    upperRoleName.includes('HEAD_OF_OPERATIONS')
  );
}

/**
 * Get the default redirect path for a user based on their role
 * 
 * Role-based routing:
 * - CEO → /home (analytics dashboard)
 * - Everyone else (including Super Admin and Project Management) → /board (tickets board)
 * 
 * Note: Super Admin and Project Management users can navigate to their respective pages
 * (/executive-access and /project-management) from the sidebar after logging in.
 * 
 * @param user - User object with role information
 * @returns The appropriate redirect path for the user's role
 */
export function getRoleBasedRedirectPath(user: User | null | undefined): string {
  if (!user) {
    console.log('🔍 getRoleBasedRedirectPath: No user provided, redirecting to /board');
    return '/board';
  }

  const roleName = user?.role?.name;
  const roleNameStr = typeof roleName === 'string' ? roleName : String(roleName || '');
  
  console.log('🔍 getRoleBasedRedirectPath:', {
    hasUser: !!user,
    hasRole: !!user?.role,
    roleName: roleName,
    roleNameStr: roleNameStr,
    roleType: typeof roleName
  });

  // Only CEO gets redirected to /home (analytics)
  // Everyone else (Super Admin, Project Management, regular employees) goes to /board
  if (isCEO(user)) {
    console.log('✅ CEO detected, redirecting to /home');
    return '/home';
  }

  // All other users (Super Admin, Project Management, regular employees) → /board
  console.log('ℹ️ Non-CEO user detected, redirecting to /board');
  return '/board';
}
