'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { 
  ShieldCheck, 
  UserPlus, 
  Loader2, 
  AlertCircle, 
  CheckCircle2, 
  AlertTriangle,
  Lock,
  Unlock,
  Crown,
  Users,
  Ban,
  KeyRound,
  XCircle,
  RefreshCw
} from 'lucide-react';
import { accessManagementAPI, usersAPI, authAPI } from '@/lib/api';
import { useAuthStore, User } from '@/lib/store';
import { getRoleBasedRedirectPath } from '@/lib/role-utils';
import { DEPARTMENTS as STANDARD_DEPARTMENTS } from '@/lib/departments';
import GlassPanel from './ui/GlassPanel';
import { useToast } from './ui/Toast';

interface SuperAdminStatus {
  superAdminCreated: boolean;
  superAdminUserId: string | null;
  createdByCeoAt: string | null;
  superAdminUser: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    employeeId: string;
    jobTitle?: string;
    createdAt: string;
  } | null;
}

interface UserWithPermissions {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  employeeId: string;
  canCreateAccounts: boolean;
  jobTitle?: string;
  role: {
    id: string;
    name: string;
  } | null;
}

export default function ExecutiveAccessControlCenter() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const setAuth = useAuthStore((state) => state.setAuth);
  const [status, setStatus] = useState<SuperAdminStatus | null>(null);
  const [users, setUsers] = useState<UserWithPermissions[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [revokingUserId, setRevokingUserId] = useState<string | null>(null);
  const { success: showSuccessToast, error: showErrorToast, info: showInfoToast } = useToast();
  const [showForm, setShowForm] = useState(false);
  const [userDataRefreshed, setUserDataRefreshed] = useState(false);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [freshUserData, setFreshUserData] = useState<User | null>(null);
  // Use standardized department list
  const departments = STANDARD_DEPARTMENTS.map(dept => ({ name: dept.label, code: dept.code }));

  const [form, setForm] = useState({
    email: '',
    password: '',
    firstName: '',
    lastName: '',
    employeeCode: '',
    department: '',
    departmentCode: '',
    jobTitle: '',
    primaryReportingToId: '',  // Required - primary reporting manager
    secondaryReportingToId: '',  // Optional - secondary reporting manager
    reportingToId: '',  // Legacy field for backward compatibility
  });

  // CRITICAL: Use fresh user data if available, otherwise fall back to store user
  // This ensures we always check the latest permissions from the database
  const currentUserForPermissions = freshUserData || user;
  
  // Check if user is CEO (role name is stored as 'ceo' in lowercase)
  const isCEO = currentUserForPermissions?.role?.name?.toLowerCase() === 'ceo';
  // Check if user is SUPER_ADMIN
  // The /executive-access page allows SUPER_ADMIN role via ProtectedRoute
  // SUPER_ADMIN can view the page, but need canCreateAccounts = true to create accounts
  const userIsSuperAdmin = currentUserForPermissions?.role?.name?.toUpperCase() === 'SUPER_ADMIN';
  // Allow access if CEO, SUPER_ADMIN (can view page), or has canCreateAccounts permission
  const hasAccountCreationAccess = isCEO || userIsSuperAdmin || currentUserForPermissions?.canCreateAccounts === true;

  // Define helper functions BEFORE they're used to avoid hoisting issues
  // Memoize with useCallback to prevent unnecessary re-renders
  const isHeadOfOperations = useCallback((userId: string) => {
    const targetUser = users.find(u => u.id === userId);
    if (!targetUser || !targetUser.role) return false;
    const roleName = targetUser.role.name?.toUpperCase() || '';
    // Check for Project Management role (including old "Head of Operations" for backward compatibility)
    return roleName === 'PROJECT MANAGEMENT' || 
           roleName === 'PROJECT_MANAGEMENT' ||
           roleName === 'HEAD OF OPERATIONS' || 
           roleName === 'HEAD_OF_OPERATIONS' ||
           roleName === 'OPERATIONS_HEAD' ||
           roleName.includes('PROJECT MANAGEMENT') ||
           roleName.includes('PROJECT_MANAGEMENT') ||
           roleName.includes('HEAD OF OPERATIONS') ||
           roleName.includes('HEAD_OF_OPERATIONS');
  }, [users]);

  const isSuperAdmin = useCallback((userId: string) => {
    const targetUser = users.find(u => u.id === userId);
    return targetUser?.role?.name?.toUpperCase() === 'SUPER_ADMIN';
  }, [users]);

  // Define loadStatus and loadUsers BEFORE useEffect to avoid "Cannot access before initialization" error
  // These must be defined before the useEffect that uses them
  const loadStatus = useCallback(async () => {
    try {
      setLoading(true);
      const data = await accessManagementAPI.getStatus();
      setStatus(data);
    } catch (err: any) {
      const errorMsg = err.response?.data?.error || err.response?.data?.detail || 'Failed to load status';
      if (err.response?.status === 405) {
        console.error('🔴 405 Method Not Allowed on /access-management/status - check backend route');
        showErrorToast('API method mismatch: Status endpoint not accessible. Please contact support.', 'Error');
      } else {
        showErrorToast(errorMsg, 'Error');
      }
      console.error('Error loading status:', err);
      // Set default status on error
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, [showErrorToast]);

  const loadUsers = useCallback(async () => {
    try {
      setLoadingUsers(true);
      setLoading(true);
      
      // For CEO: Use accessManagementAPI to get full user data with permissions
      // For SUPER_ADMIN: Use usersAPI for faster loading (only need basic info for dropdown)
      if (isCEO) {
        const response = await accessManagementAPI.getUsers();
        const usersData = response.users || [];
        // Filter out users with GEN employee IDs (legacy/duplicate accounts)
        const filteredUsers = usersData.filter((u: any) => {
          const empId = u.employeeId || '';
          return !empId.toUpperCase().includes('GEN');
        });
        // Ensure all users have the correct structure with role and canCreateAccounts
        const normalizedUsers = filteredUsers.map((u: any) => ({
          id: u.id,
          email: u.email,
          firstName: u.firstName,
          lastName: u.lastName,
          employeeId: u.employeeId,
          jobTitle: u.jobTitle || '',
          canCreateAccounts: u.canCreateAccounts || false,
          role: u.role || null, // Ensure role object is preserved
        }));
        // Set users first so helper functions can use them
        setUsers(normalizedUsers);
        
        // Log after users are set (use inline check for logging)
        console.log('📊 Loaded users for CEO:', {
          total: normalizedUsers.length,
          withPermissions: normalizedUsers.filter((u: any) => {
            const hasCanCreate = u.canCreateAccounts === true;
            const isSA = u.role?.name?.toUpperCase() === 'SUPER_ADMIN';
            const roleName = u.role?.name?.toUpperCase() || '';
            const isHeadOps = roleName === 'PROJECT MANAGEMENT' || 
                             roleName === 'PROJECT_MANAGEMENT' ||
                             roleName === 'HEAD OF OPERATIONS' || 
                             roleName === 'HEAD_OF_OPERATIONS' ||
                             roleName === 'OPERATIONS_HEAD' ||
                             roleName.includes('PROJECT MANAGEMENT') ||
                             roleName.includes('PROJECT_MANAGEMENT') ||
                             roleName.includes('HEAD OF OPERATIONS') ||
                             roleName.includes('HEAD_OF_OPERATIONS');
            return hasCanCreate || isSA || isHeadOps;
          }).length,
          superAdmins: normalizedUsers.filter((u: any) => u.role?.name?.toUpperCase() === 'SUPER_ADMIN').map((u: any) => `${u.firstName} ${u.lastName}`),
        });
      } else {
        // For SUPER_ADMIN: Use accessManagementAPI to get full user data with permissions
        // This ensures we get the correct canCreateAccounts status
        try {
          const response = await accessManagementAPI.getUsers();
          const usersData = response.users || response || [];
          // Filter out users with GEN employee IDs (legacy/duplicate accounts)
          const filteredUsers = usersData.filter((u: any) => {
            const empId = u.employeeId || '';
            return !empId.toUpperCase().includes('GEN');
          });
          // Ensure all users have the correct structure with role and canCreateAccounts
          const normalizedUsers = filteredUsers.map((u: any) => ({
            id: u.id,
            email: u.email,
            firstName: u.firstName,
            lastName: u.lastName,
            employeeId: u.employeeId,
            jobTitle: u.jobTitle || '',
            canCreateAccounts: u.canCreateAccounts || false,
            role: u.role || null, // Ensure role object is preserved
          }));
          setUsers(normalizedUsers);
        } catch (err) {
          console.error('Error loading users for SUPER_ADMIN:', err);
          setUsers([]);
        }
      }
    } catch (err: any) {
      console.error('Error loading users:', err);
      // Fallback to accessManagementAPI if primary method fails
      try {
        const response = await accessManagementAPI.getUsers();
        const usersData = response.users || [];
        // Filter out users with GEN employee IDs (legacy/duplicate accounts)
        const filteredUsers = usersData.filter((u: any) => {
          const empId = u.employeeId || '';
          return !empId.toUpperCase().includes('GEN');
        });
        // Normalize the data structure
        const normalizedUsers = filteredUsers.map((u: any) => ({
          id: u.id,
          email: u.email,
          firstName: u.firstName,
          lastName: u.lastName,
          employeeId: u.employeeId,
          jobTitle: u.jobTitle || '',
          canCreateAccounts: u.canCreateAccounts || false,
          role: u.role || null,
        }));
        setUsers(normalizedUsers);
      } catch (fallbackErr: any) {
        console.error('Fallback API also failed:', fallbackErr);
        setUsers([]);
      }
    } finally {
      setLoadingUsers(false);
      setLoading(false);
    }
  }, [isCEO, showErrorToast]);
  
  useEffect(() => {
    // Only run once on mount
    if (dataLoaded) return;
    
    let mounted = true;
    
    // Fetch fresh user data on mount to get latest permissions
    const refreshUserData = async () => {
      try {
        // Only fetch if user exists but we haven't loaded fresh data yet
        if (!user) {
          // Wait a bit for user to load from store
          const timer = setTimeout(() => {
            if (!user && mounted) {
              setDataLoaded(true);
            }
          }, 1000);
          return () => clearTimeout(timer);
        }
        
        // Use cached user data first, only fetch fresh if needed
        const currentUser = user;
        
        // Check if user has role data - if not, fetch fresh
        if (!currentUser?.role) {
          const freshUser = await authAPI.getMe(true);
          if (freshUser && mounted) {
            const userData = freshUser.user || freshUser;
            setAuth(userData, localStorage.getItem('access_token') || '');
            setFreshUserData(userData);
            setUserDataRefreshed(true);
            setDataLoaded(true);
            return;
          }
        } else {
          // User has role data, use it
          setFreshUserData(currentUser);
          setUserDataRefreshed(true);
          setDataLoaded(true);
        }
        
        // Load users and status (only if user has access)
        const currentIsCEO = currentUser?.role?.name?.toLowerCase() === 'ceo';
        const currentIsSuperAdmin = currentUser?.role?.name?.toUpperCase() === 'SUPER_ADMIN';
        const currentHasAccess = currentIsCEO || currentIsSuperAdmin || currentUser?.canCreateAccounts === true;
        
        if (currentHasAccess && mounted) {
          loadUsers();
          if (currentIsCEO) {
            loadStatus();
          }
          setLoading(false);
        }
      } catch (err) {
        console.error('Failed to refresh user data:', err);
        if (mounted) {
          setDataLoaded(true);
        }
      }
    };
    
    refreshUserData();
    
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Only run once on mount
    
  // Separate effect to check access and redirect if needed
  useEffect(() => {
    if (!dataLoaded) return;
    
    const currentUser = freshUserData || user;
    if (!currentUser) return;
    
    // Recalculate access check with fresh user data
    const currentIsCEO = currentUser?.role?.name?.toLowerCase() === 'ceo';
    const currentIsSuperAdmin = currentUser?.role?.name?.toUpperCase() === 'SUPER_ADMIN';
    const currentHasAccess = currentIsCEO || currentIsSuperAdmin || currentUser?.canCreateAccounts === true;
    
    // Check access with detailed logging for debugging
    if (!currentHasAccess) {
      console.log('❌ Access denied:', {
        isCEO: currentIsCEO,
        userIsSuperAdmin: currentIsSuperAdmin,
        canCreateAccounts: currentUser?.canCreateAccounts,
        roleName: currentUser?.role?.name,
        hasAccountCreationAccess: currentHasAccess,
      });
      setLoading(false);
      // Redirect to appropriate page based on user's role
      setTimeout(() => {
        const redirectPath = getRoleBasedRedirectPath(currentUser);
        router.push(redirectPath);
      }, 0);
      return;
    }
    
    // User has access, ensure data is loaded
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataLoaded, freshUserData, user?.id]); // Only re-check when dataLoaded or user changes

  // Log when fresh user data changes for debugging
  useEffect(() => {
    if (freshUserData) {
      console.log('🔄 Fresh user data updated in ExecutiveAccessControlCenter:', {
        email: freshUserData.email,
        role: freshUserData.role?.name,
        canCreateAccounts: freshUserData.canCreateAccounts,
        isSuperAdmin: freshUserData.role?.name?.toUpperCase() === 'SUPER_ADMIN'
      });
    }
  }, [freshUserData]);

  // Periodically refresh user data to catch permission revocations
  // Use refs to avoid recreating interval when dependencies change
  const userRef = useRef(user?.id);
  const hasAccessRef = useRef(hasAccountCreationAccess);
  
  // Update refs when values change
  useEffect(() => {
    userRef.current = user?.id;
    hasAccessRef.current = hasAccountCreationAccess;
  }, [user?.id, hasAccountCreationAccess]);
  
  useEffect(() => {
    if (!user?.id || !hasAccountCreationAccess) return;
    
    // Refresh user data every 60 seconds (reduced from 30 to minimize API calls)
    // Only check if page is visible to avoid unnecessary calls when tab is inactive
    const refreshInterval = setInterval(async () => {
      // Skip if page is not visible
      if (document.visibilityState !== 'visible') return;
      
      // Double-check access before making API call
      if (!userRef.current || !hasAccessRef.current) {
        return;
      }
      
      try {
        const freshUser = await authAPI.getMe(true); // Force refresh to bypass cache
        const userData = freshUser.user || freshUser;
        
        // Update fresh user data state
        setFreshUserData(userData);
        
        // Check if user lost access
        const isCEO = userData?.role?.name?.toLowerCase() === 'ceo';
        const isSuperAdmin = userData?.role?.name?.toUpperCase() === 'SUPER_ADMIN';
        const hasRole = !!userData?.role;
        const stillHasAccess = isCEO || (isSuperAdmin && userData?.canCreateAccounts === true) || (!isSuperAdmin && userData?.canCreateAccounts === true);
        
        // If user lost their role entirely (revoked), redirect
        if (userIsSuperAdmin && !hasRole) {
          console.log('⚠️ User lost SUPER_ADMIN role, redirecting...');
          router.push('/board');
          return;
        }
        
        // Update user data in store
        setAuth(userData, localStorage.getItem('access_token') || '');
        
        // If user lost access, redirect them
        if (!stillHasAccess) {
          console.log('⚠️ User lost access to account creation page, redirecting...');
          router.push('/board');
        }
      } catch (err) {
        console.error('Failed to refresh user data:', err);
      }
    }, 60000); // Check every 60 seconds (reduced frequency)
    
    return () => clearInterval(refreshInterval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Only run once on mount - use refs for current values

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validation
    if (!form.email || !form.password || !form.firstName || !form.lastName || !form.jobTitle) {
      showErrorToast('Name, email, password, and job title are required', 'Validation Error');
      return;
    }

    // DUAL REPORTING: Primary reporting is required
    const primaryReportingId = form.primaryReportingToId || form.reportingToId;
    if (!primaryReportingId) {
      showErrorToast('Primary reporting manager is required', 'Validation Error');
      return;
    }

    // Ensure secondary is different from primary if both are provided (shouldn't happen due to auto-clear, but double-check)
    if (form.secondaryReportingToId && form.secondaryReportingToId === primaryReportingId) {
      // Auto-clear secondary if it matches primary
      setForm({ ...form, secondaryReportingToId: '' });
      showInfoToast('Secondary reporting manager cannot be the same as primary. Secondary has been cleared.');
      return;
    }

    if (form.password.length < 8) {
      showErrorToast('Password must be at least 8 characters long', 'Validation Error');
      return;
    }

    if (!form.email.includes('@')) {
      showErrorToast('Please enter a valid email address', 'Validation Error');
      return;
    }

    // Check permissions before attempting to create account
    // CEO can always create, SUPER_ADMIN needs explicit permission
    // Use fresh user data for permission check
    const currentUserForCheck = freshUserData || user;
    if (userIsSuperAdmin && !isCEO && !currentUserForCheck?.canCreateAccounts) {
      showErrorToast('You do not have permission to create accounts. Please contact the CEO to grant permissions.', 'Permission Denied');
      return;
    }

    try {
      setSubmitting(true);
      // DUAL REPORTING: Primary is required, secondary is optional
      const primaryReportingId = form.primaryReportingToId || form.reportingToId; // Support legacy field
      if (!primaryReportingId) {
        showErrorToast('Primary reporting manager is required', 'Validation Error');
        return;
      }

      const result = await accessManagementAPI.createUser({
        email: form.email,
        password: form.password,
        firstName: form.firstName,
        lastName: form.lastName,
        employeeCode: form.employeeCode,
        department: form.department,
        departmentCode: form.departmentCode,
        jobTitle: form.jobTitle,
        designation: form.jobTitle, // Alias for backend
        primaryReportingToId: primaryReportingId,
        secondaryReportingToId: form.secondaryReportingToId || undefined,
        reportingToId: primaryReportingId, // Legacy field for backward compatibility
      });
      
      // Backend automatically updates the manager's head count (+1) when reportingToId is set
      const primaryManager = users.find(u => u.id === primaryReportingId);
      const primaryManagerName = primaryManager 
        ? `${primaryManager.firstName} ${primaryManager.lastName}'s`
        : 'Primary Manager\'s';
      
      const secondaryManager = form.secondaryReportingToId ? users.find(u => u.id === form.secondaryReportingToId) : null;
      const secondaryManagerName = secondaryManager 
        ? `${secondaryManager.firstName} ${secondaryManager.lastName}'s`
        : '';
      
      let successMsg = `User account created successfully! ${primaryManagerName} head count has been updated (+1).`;
      if (secondaryManager) {
        successMsg += ` Secondary reporting to ${secondaryManagerName} has been set.`;
      }
      
      showSuccessToast(successMsg, 'Success');
      setForm({ 
        email: '', 
        password: '', 
        firstName: '', 
        lastName: '',
        employeeCode: '',
        department: '',
        departmentCode: '',
        jobTitle: '',
        primaryReportingToId: '',
        secondaryReportingToId: '',
        reportingToId: '',
      });
      // Reload users list immediately to include the newly created user
      await loadUsers();
    } catch (err: any) {
      const errorMsg = err.response?.data?.error || err.response?.data?.detail || 'Failed to create user';
      showErrorToast(errorMsg, 'Error');
      console.error('Error creating user:', err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokePermissions = async (userId: string, userName: string) => {
    if (!confirm(`Are you sure you want to revoke account creation permissions from ${userName}?`)) {
      return;
    }

    try {
      setRevokingUserId(userId);
      const result = await accessManagementAPI.revokePermissions(userId);
      showSuccessToast(result.message || `Permissions revoked from ${userName}`, 'Success');
      await loadUsers();
      await loadStatus();
      
      // CRITICAL: Always refresh current user's data to get latest permissions
      // This ensures if CEO permissions were restored, it's reflected immediately
      try {
        const freshUser = await authAPI.getMe(true); // Force refresh, bypass cache
        const updatedUserData = freshUser.user || freshUser;
        if (updatedUserData) {
          setAuth(updatedUserData, localStorage.getItem('access_token') || '');
          // Update fresh user data state
          setFreshUserData(updatedUserData);
        }
      } catch (refreshErr) {
        console.error('Failed to refresh user data after revoking permissions:', refreshErr);
      }
      
      // If the revoked user is the current user, redirect them away from restricted pages
      if (userId === user?.id) {
        showInfoToast('Your permissions have been revoked. Redirecting...', 'Permissions Revoked');
        // Redirect to board after a short delay
        setTimeout(() => {
          router.push('/board');
        }, 1500);
      }
    } catch (err: any) {
      showErrorToast(err.response?.data?.error || 'Failed to revoke permissions', 'Error');
      console.error('Error revoking permissions:', err);
    } finally {
      setRevokingUserId(null);
    }
  };

  const handleGrantPermissions = async (userId: string, userName: string) => {
    if (!confirm(`Grant account creation permissions to ${userName}?`)) {
      return;
    }

    try {
      setRevokingUserId(userId);
      const result = await accessManagementAPI.grantPermissions(userId);
      showSuccessToast(result.message || `Super Admin permissions granted to ${userName}`, 'Success');
      await loadUsers();
      await loadStatus();
      
      // CRITICAL: Always refresh current user's data to get latest permissions
      // This ensures if CEO permissions were revoked, it's reflected immediately
      try {
        const freshUser = await authAPI.getMe(true); // Force refresh, bypass cache
        const freshUserData = freshUser.user || freshUser;
        if (freshUserData) {
          setAuth(freshUserData, localStorage.getItem('access_token') || '');
        }
      } catch (refreshErr) {
        console.error('Failed to refresh user data after granting permissions:', refreshErr);
      }
      
      // If the granted user is the current user, force refresh their session
      if (userId === user?.id) {
        try {
          // Force refresh user data to get updated permissions
          const freshUser = await authAPI.getMe(true); // Force refresh, bypass cache
          const updatedUserData = freshUser.user || freshUser;
          if (updatedUserData) {
            setAuth(updatedUserData, localStorage.getItem('access_token') || '');
            // Update fresh user data state
            setFreshUserData(updatedUserData);
            showSuccessToast('Your permissions have been updated! You can now create accounts.', 'Permissions Updated');
            // Reload the page after a short delay to ensure all components refresh
            setTimeout(() => {
              window.location.reload();
            }, 1000);
          }
        } catch (refreshErr) {
          console.error('Failed to refresh current user data after granting permissions:', refreshErr);
          showInfoToast('Your permissions have been updated. Please refresh the page if you don\'t see the changes.', 'Permissions Updated');
        }
      }
    } catch (err: any) {
      const errorMessage = err.response?.data?.detail || err.response?.data?.error || err.message || 'Failed to grant permissions';
      showErrorToast(errorMessage, 'Error');
      console.error('❌ Error granting permissions:', {
        error: err,
        response: err.response?.data,
        status: err.response?.status,
        message: errorMessage
      });
      
      // If it's a database error, suggest retrying
      if (errorMessage.includes('Database update') || errorMessage.includes('did not persist')) {
        showErrorToast('Database update failed. Please try again. If the issue persists, contact support.', 'Database Error');
      }
    } finally {
      setRevokingUserId(null);
    }
  };

  const handleGrantHeadOfOperations = async (userId: string, userName: string) => {
    if (!confirm(`Grant Project Management role to ${userName}? This will allow them to create and manage projects.`)) {
      return;
    }

    try {
      setRevokingUserId(userId);
      const result = await accessManagementAPI.grantHeadOfOperations(userId);
      showSuccessToast(result.message || `Project Management role granted to ${userName}`, 'Success');
      await loadUsers();
      await loadStatus();
      
      // If the granted user is the current user, refresh their data
      if (userId === user?.id) {
        try {
          const freshUser = await authAPI.getMe(true); // Force refresh, bypass cache
          const updatedUserData = freshUser.user || freshUser;
          if (updatedUserData) {
            setAuth(updatedUserData, localStorage.getItem('access_token') || '');
            // Update fresh user data state
            setFreshUserData(updatedUserData);
            showInfoToast('Your role has been updated. Please refresh the page if you don\'t see the changes.', 'Role Updated');
          }
        } catch (refreshErr) {
          console.error('Failed to refresh user data after granting role:', refreshErr);
        }
      }
    } catch (err: any) {
      showErrorToast(err.response?.data?.error || err.response?.data?.detail || 'Failed to grant Project Management role', 'Error');
      console.error('Error granting Project Management role:', err);
    } finally {
      setRevokingUserId(null);
    }
  };

  const handleRevokeHeadOfOperations = async (userId: string, userName: string) => {
    if (!confirm(`Revoke Project Management role from ${userName}? They will no longer be able to create or manage projects.`)) {
      return;
    }

    try {
      setRevokingUserId(userId);
      const result = await accessManagementAPI.revokeHeadOfOperations(userId);
      showSuccessToast(result.message || `Project Management role revoked from ${userName}`, 'Success');
      await loadUsers();
      await loadStatus();
      
      // If the revoked user is the current user, refresh their data and redirect
      if (userId === user?.id) {
        try {
          const freshUser = await authAPI.getMe(true); // Force refresh, bypass cache
          const updatedUserData = freshUser.user || freshUser;
          if (updatedUserData) {
            setAuth(updatedUserData, localStorage.getItem('access_token') || '');
            // Update fresh user data state
            setFreshUserData(updatedUserData);
            showInfoToast('Your role has been revoked. Redirecting...', 'Role Revoked');
            // Redirect to board after a short delay
            setTimeout(() => {
              router.push('/board');
            }, 1500);
          }
        } catch (refreshErr) {
          console.error('Failed to refresh user data after revoking role:', refreshErr);
        }
      }
    } catch (err: any) {
      showErrorToast(err.response?.data?.error || err.response?.data?.detail || 'Failed to revoke Project Management role', 'Error');
      console.error('Error revoking Project Management role:', err);
    } finally {
      setRevokingUserId(null);
    }
  };


  // Show loading if user data is not yet loaded or if we're checking access
  // Also wait for fresh user data to be loaded to ensure accurate permission checks
  if (loading || !user || (!freshUserData && !userDataRefreshed)) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center">
          <Loader2 className="w-8 h-8 animate-spin text-[var(--accent)] mx-auto mb-4" />
          <p className="text-[var(--text-secondary)]">Loading executive dashboard...</p>
        </div>
      </div>
    );
  }
  
  // Double-check access before rendering (in case user data changed)
  // Use fresh user data for accurate permission check
  const finalUserForAccess = freshUserData || user;
  const finalIsCEO = finalUserForAccess?.role?.name?.toLowerCase() === 'ceo';
  const finalIsSuperAdmin = finalUserForAccess?.role?.name?.toUpperCase() === 'SUPER_ADMIN';
  const finalHasAccess = finalIsCEO || finalIsSuperAdmin || finalUserForAccess?.canCreateAccounts === true;
  
  if (!finalHasAccess) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center">
          <Lock className="w-12 h-12 text-gray-400 mx-auto mb-4" />
          <p className="text-[var(--text-primary)] text-lg mb-2">Access Denied</p>
          <p className="text-[var(--text-secondary)] mb-4">
            You don't have permission to access this page.
          </p>
          <p className="text-xs text-[var(--text-secondary)] mb-4">
            Required: CEO role or SUPER_ADMIN with account creation permissions
          </p>
          <button
            onClick={() => router.push('/board')}
            className="px-4 py-2 bg-primary-500 text-white rounded-lg hover:bg-primary-600 transition-colors"
          >
            Go to Board
          </button>
        </div>
      </div>
    );
  }


  const isSuperAdminCreated = status?.superAdminCreated || false;
  // Filter users with permissions: canCreateAccounts, Head of Operations, or SUPER_ADMIN role
  const usersWithPermissions = users.filter((u: any) => {
    const hasCanCreate = u.canCreateAccounts === true;
    const isHeadOps = isHeadOfOperations(u.id);
    const isSA = isSuperAdmin(u.id);
    const hasPermission = hasCanCreate || isHeadOps || isSA;
    
    // Debug logging for users with SUPER_ADMIN role
    if (isCEO && u.role?.name?.toUpperCase() === 'SUPER_ADMIN') {
      console.log(`🔍 User ${u.firstName} ${u.lastName}:`, {
        canCreateAccounts: u.canCreateAccounts,
        role: u.role,
        isHeadOfOperations: isHeadOps,
        isSuperAdmin: isSA,
        hasPermission,
      });
    }
    
    return hasPermission;
  });
  
  // Debug logging for permission filtering (only for CEO view)
  if (isCEO && users.length > 0) {
    const superAdmins = users.filter((u: any) => u.role?.name?.toUpperCase() === 'SUPER_ADMIN');
    const usersWithoutPerms = users.filter((u: any) => 
      !u.canCreateAccounts && 
      !isHeadOfOperations(u.id) && 
      !isSuperAdmin(u.id) && 
      u.id !== user?.id
    );
    console.log('📊 Permission Filter Summary:', {
      totalUsers: users.length,
      usersWithPermissions: usersWithPermissions.length,
      usersWithoutPermissions: usersWithoutPerms.length,
      superAdmins: superAdmins.map((u: any) => `${u.firstName} ${u.lastName} (${u.role?.name})`),
      superAdminsInWithPerms: usersWithPermissions.filter((u: any) => u.role?.name?.toUpperCase() === 'SUPER_ADMIN').map((u: any) => `${u.firstName} ${u.lastName}`),
      superAdminsInWithoutPerms: usersWithoutPerms.filter((u: any) => u.role?.name?.toUpperCase() === 'SUPER_ADMIN').map((u: any) => `${u.firstName} ${u.lastName}`),
    });
  }

  // For SUPER_ADMIN: Show only the form (simplified view)
  // For CEO: Show full Executive Access Control Center with all panels
  if (userIsSuperAdmin && !isCEO) {
    return (
      <div className="max-w-7xl mx-auto space-y-6 pb-12">
        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-4xl font-bold bg-gradient-to-r from-[var(--accent)] via-purple-500 to-pink-500 bg-clip-text text-transparent flex items-center gap-3">
              <UserPlus className="w-10 h-10 text-[var(--accent)]" />
              Create User Account
            </h1>
            <p className="text-[var(--text-secondary)] mt-3 text-lg">
              Create a new user account with all required details
            </p>
            {!currentUserForPermissions?.canCreateAccounts && (
              <div className="mt-4 p-4 bg-yellow-500/10 border border-yellow-500/30 rounded-lg">
                <p className="text-yellow-400 text-sm flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" />
                  <span>You don't have permission to create accounts. Please contact the CEO to grant account creation permissions.</span>
                </p>
              </div>
            )}
          </div>
        </div>


        {/* User Creation Form - SUPER_ADMIN View */}
        <div>
          <GlassPanel className="p-8">
            <form onSubmit={handleSubmit} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                      First Name *
                    </label>
                    <input
                      type="text"
                      value={form.firstName}
                      onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                      className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                      Last Name *
                    </label>
                    <input
                      type="text"
                      value={form.lastName}
                      onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                      className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                    Email Address *
                  </label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                    autoComplete="new-password"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                    Password *
                  </label>
                  <input
                    type="password"
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                    required
                    minLength={8}
                  />
                  <p className="text-xs text-[var(--text-secondary)] mt-2">
                    Password must be at least 8 characters long
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                    Employee Code
                  </label>
                  <input
                    type="text"
                    value={form.employeeCode}
                    onChange={(e) => setForm({ ...form, employeeCode: e.target.value })}
                    placeholder="Leave blank to auto-generate"
                    className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                  />
                  <p className="text-xs text-[var(--text-secondary)] mt-2">
                    Employee code will be automatically generated if left blank
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                      Department *
                    </label>
                    <select
                      value={form.department}
                      onChange={(e) => {
                        const selectedDept = e.target.value;
                        const deptObj = departments.find(d => d.name === selectedDept);
                        setForm({ 
                          ...form, 
                          department: selectedDept,
                          departmentCode: deptObj ? deptObj.code : ''
                        });
                      }}
                      className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                      required
                    >
                      <option value="">Select a department</option>
                      {[...departments].sort((a, b) => a.name.localeCompare(b.name)).map((dept) => (
                        <option key={dept.name} value={dept.name}>
                          {dept.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                      Department Code *
                    </label>
                    <input
                      type="text"
                      value={form.departmentCode}
                      readOnly
                      className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] cursor-not-allowed"
                      placeholder="Auto-generated"
                    />
                    <p className="text-xs text-[var(--text-secondary)] mt-2">
                      Automatically generated based on selected department
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                    Designation (Job Title) *
                  </label>
                  <input
                    type="text"
                    value={form.jobTitle}
                    onChange={(e) => setForm({ ...form, jobTitle: e.target.value })}
                    placeholder="e.g., Project Manager, Senior Developer, Manager"
                    className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                    required
                  />
                  <p className="text-xs text-[var(--text-secondary)] mt-2">
                    This will be displayed as the user's job title (e.g., "Project Manager (Super Admin)" when granted permissions)
                  </p>
                </div>

                {/* DUAL REPORTING: Primary (Required) and Secondary (Optional) */}
                <div>
                  <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                    Primary Reporting Manager *
                  </label>
                  {loadingUsers ? (
                    <div className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--text-secondary)]" />
                      <span className="text-sm text-[var(--text-secondary)]">Loading users...</span>
                    </div>
                  ) : (
                    <select
                      value={form.primaryReportingToId || form.reportingToId}
                      onChange={(e) => {
                        const newPrimaryId = e.target.value;
                        // If secondary matches the new primary, clear it
                        const newSecondaryId = (form.secondaryReportingToId === newPrimaryId) ? '' : form.secondaryReportingToId;
                        setForm({ 
                          ...form, 
                          primaryReportingToId: newPrimaryId, 
                          reportingToId: newPrimaryId,
                          secondaryReportingToId: newSecondaryId
                        });
                      }}
                      className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                      required
                    >
                      <option value="">Select primary reporting manager *</option>
                      {loadingUsers ? (
                        <option value="" disabled>Loading users...</option>
                      ) : users.length === 0 ? (
                        <option value="" disabled>No users found</option>
                      ) : (
                        users
                          // Show all users - sorted alphabetically for easy selection
                          .sort((a, b) => {
                            const nameA = `${a.firstName} ${a.lastName}`.toLowerCase();
                            const nameB = `${b.firstName} ${b.lastName}`.toLowerCase();
                            return nameA.localeCompare(nameB);
                          })
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.firstName} {u.lastName} 
                              {u.jobTitle ? ` - ${u.jobTitle}` : ''} 
                              {u.employeeId ? ` (${u.employeeId})` : ''}
                              {u.id === user?.id ? ' (You)' : ''}
                            </option>
                          ))
                      )}
                    </select>
                  )}
                  <p className="text-xs text-[var(--text-secondary)] mt-2">
                    Primary reporting manager is required. All tickets and activities from this user will be visible to their primary manager.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                    Secondary Reporting Manager (Optional)
                  </label>
                  {loadingUsers ? (
                    <div className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--text-secondary)]" />
                      <span className="text-sm text-[var(--text-secondary)]">Loading users...</span>
                    </div>
                  ) : (
                    <select
                      value={form.secondaryReportingToId}
                      onChange={(e) => {
                        const selectedId = e.target.value;
                        const primaryId = form.primaryReportingToId || form.reportingToId;
                        
                        // If user selects the same manager as primary, clear secondary (keep only primary)
                        if (selectedId && selectedId === primaryId) {
                          setForm({ ...form, secondaryReportingToId: '' });
                          showInfoToast('Secondary reporting manager cannot be the same as primary. Secondary has been cleared.');
                        } else {
                          setForm({ ...form, secondaryReportingToId: selectedId });
                        }
                      }}
                      className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                    >
                      <option value="">None (No secondary reporting manager)</option>
                      {loadingUsers ? (
                        <option value="" disabled>Loading users...</option>
                      ) : users.length === 0 ? (
                        <option value="" disabled>No users found</option>
                      ) : (
                        users
                          // Filter out primary reporting manager from secondary dropdown
                          .filter((u) => u.id !== (form.primaryReportingToId || form.reportingToId))
                          // Show all users - sorted alphabetically for easy selection
                          .sort((a, b) => {
                            const nameA = `${a.firstName} ${a.lastName}`.toLowerCase();
                            const nameB = `${b.firstName} ${b.lastName}`.toLowerCase();
                            return nameA.localeCompare(nameB);
                          })
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.firstName} {u.lastName} 
                              {u.jobTitle ? ` - ${u.jobTitle}` : ''} 
                              {u.employeeId ? ` (${u.employeeId})` : ''}
                              {u.id === user?.id ? ' (You)' : ''}
                            </option>
                          ))
                      )}
                    </select>
                  )}
                  <p className="text-xs text-[var(--text-secondary)] mt-2">
                    Optional: Select a secondary reporting manager for dual reporting scenarios. Must be different from primary manager. Select "None" to clear.
                  </p>
                </div>

                <div>
                  <button
                    type="submit"
                    disabled={submitting || (userIsSuperAdmin && !isCEO && !currentUserForPermissions?.canCreateAccounts)}
                    className="w-full py-4 px-6 text-lg font-semibold rounded-xl bg-gradient-to-r from-primary-500 to-primary-600 text-white hover:from-primary-600 hover:to-primary-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-6 h-6 mr-2 animate-spin" />
                        Creating...
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-6 h-6 mr-2" />
                        Create User
                      </>
                    )}
                  </button>
                </div>
              </form>
        </GlassPanel>
      </div>
    </div>
  );
}

  // For CEO: Show full Executive Access Control Center with all panels
  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-4xl font-bold bg-gradient-to-r from-[var(--accent)] via-purple-500 to-pink-500 bg-clip-text text-transparent flex items-center gap-3">
            <Crown className="w-10 h-10 text-[var(--accent)]" />
            Executive Access Control Center
          </h1>
          <p className="text-[var(--text-secondary)] mt-3 text-lg">
            Strategic access management and user account creation
          </p>
        </div>
      </div>


      {/* Status Card - Enhanced */}
      <div>
        <GlassPanel className="p-8">
          <div className="flex items-start gap-6">
            <div className={`p-4 rounded-2xl shadow-lg ${
              isSuperAdminCreated 
                ? 'bg-gradient-to-br from-green-500/30 to-emerald-600/20 text-green-400' 
                : 'bg-gradient-to-br from-yellow-500/30 to-amber-600/20 text-yellow-400'
            }`}>
              {isSuperAdminCreated ? (
                <CheckCircle2 className="w-8 h-8" />
              ) : (
                <AlertTriangle className="w-8 h-8" />
              )}
            </div>
            <div className="flex-1">
              <h2 className="text-2xl font-bold text-[var(--text-primary)] mb-3 flex items-center gap-2">
                System Status
              </h2>
              {isSuperAdminCreated ? (
                <div className="space-y-4">
                  <p className="text-[var(--text-secondary)] text-lg">
                    {status?.superAdminUser?.jobTitle 
                      ? `A Super Admin account exists (${status.superAdminUser.jobTitle}). User management rights have been delegated for operational purposes.`
                      : 'A Super Admin account exists. User management rights have been delegated for operational purposes.'}
                    {' '}You can revoke their permissions at any time to regain full control.
                  </p>
                  {status?.superAdminUser && (
                    <div className="mt-4 p-4 bg-[var(--bg-card)]/40 rounded-lg border border-[var(--border-soft)]">
                      <p className="text-sm text-[var(--text-secondary)] mb-2">Super Admin Details:</p>
                      <p className="text-[var(--text-primary)] font-medium">
                        {status.superAdminUser.firstName} {status.superAdminUser.lastName}
                        {status.superAdminUser.jobTitle && (
                          <span className="text-amber-300 ml-2">
                            ({status.superAdminUser.jobTitle})
                          </span>
                        )}
                      </p>
                      <p className="text-sm text-[var(--text-secondary)] mt-1">
                        {status.superAdminUser.email} • {status.superAdminUser.employeeId}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <p className="text-[var(--text-secondary)] text-lg">
                    No Super Admin account exists yet. Create a user account below and grant them Super Admin permissions when ready.
                  </p>
                </div>
              )}
            </div>
          </div>
        </GlassPanel>
      </div>

      {/* CEO Permissions Card - Enhanced */}
      <div>
        <GlassPanel className="p-8">
          <div className="flex items-start gap-6">
            <div className={`p-4 rounded-2xl shadow-lg ${
              (user?.canCreateAccounts || isCEO)
                ? 'bg-gradient-to-br from-blue-500/30 to-cyan-600/20 text-blue-400' 
                : 'bg-gradient-to-br from-gray-500/30 to-slate-600/20 text-gray-400'
            }`}>
              {(user?.canCreateAccounts || isCEO) ? (
                <Unlock className="w-8 h-8" />
              ) : (
                <Lock className="w-8 h-8" />
              )}
            </div>
            <div className="flex-1">
              <h2 className="text-2xl font-bold text-[var(--text-primary)] mb-4 flex items-center gap-2">
                Your Current Permissions
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-3">
                  <div className="flex items-center gap-3 p-3 bg-[var(--bg-card)]/50 rounded-lg">
                    <CheckCircle2 className="w-5 h-5 text-green-400 flex-shrink-0" />
                    <span className="text-[var(--text-secondary)]">View all dashboards and reports</span>
                  </div>
                  <div className="flex items-center gap-3 p-3 bg-[var(--bg-card)]/50 rounded-lg">
                    <CheckCircle2 className="w-5 h-5 text-green-400 flex-shrink-0" />
                    <span className="text-[var(--text-secondary)]">Approve high-level workflows</span>
                  </div>
                  <div className="flex items-center gap-3 p-3 bg-[var(--bg-card)]/50 rounded-lg">
                    <CheckCircle2 className="w-5 h-5 text-green-400 flex-shrink-0" />
                    <span className="text-[var(--text-secondary)]">Access all organizational data (read-only)</span>
                  </div>
                </div>
                <div className="space-y-3">
                  {(user?.canCreateAccounts || isCEO) ? (
                    <>
                      <div className="flex items-center gap-3 p-3 bg-gradient-to-r from-blue-500/20 to-cyan-500/10 rounded-lg border border-blue-500/30">
                        <ShieldCheck className="w-5 h-5 text-blue-400 flex-shrink-0" />
                        <span className="font-semibold text-blue-300">Can create and manage user accounts</span>
                      </div>
                      <div className="flex items-center gap-3 p-3 bg-gradient-to-r from-blue-500/20 to-cyan-500/10 rounded-lg border border-blue-500/30">
                        <ShieldCheck className="w-5 h-5 text-blue-400 flex-shrink-0" />
                        <span className="font-semibold text-blue-300">Can assign roles and permissions</span>
                      </div>
                      <div className="flex items-center gap-3 p-3 bg-gradient-to-r from-purple-500/20 to-pink-500/10 rounded-lg border border-purple-500/30 mt-4">
                        <Crown className="w-5 h-5 text-purple-400 flex-shrink-0" />
                        <span className="font-semibold text-purple-300">CEO Override: Can revoke permissions from any user and regain access when needed</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-3 p-3 bg-gray-500/10 rounded-lg border border-gray-500/20">
                        <Lock className="w-5 h-5 text-gray-400 flex-shrink-0" />
                        <span className="text-gray-400">Cannot create or manage user accounts (transferred to Super Admin)</span>
                      </div>
                      <div className="flex items-center gap-3 p-3 bg-gray-500/10 rounded-lg border border-gray-500/20">
                        <Lock className="w-5 h-5 text-gray-400 flex-shrink-0" />
                        <span className="text-gray-400">Cannot assign roles or permissions (transferred to Super Admin)</span>
                      </div>
                      <div className="flex items-center gap-3 p-3 bg-gradient-to-r from-purple-500/20 to-pink-500/10 rounded-lg border border-purple-500/30 mt-4">
                        <Crown className="w-5 h-5 text-purple-400 flex-shrink-0" />
                        <span className="font-semibold text-purple-300">CEO Override: Can revoke permissions from any user and regain access when needed</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </GlassPanel>
      </div>

      {/* Permission Management Section */}
      <div>
        <GlassPanel className="p-8">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-4">
              <div className="p-3 bg-gradient-to-br from-purple-500/30 to-pink-500/20 rounded-xl">
                <KeyRound className="w-7 h-7 text-purple-400" />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-[var(--text-primary)]">
                  Permission Management
                </h2>
                <p className="text-[var(--text-secondary)] mt-1">
                  CEO Override: Manage account creation permissions for any user
                </p>
              </div>
            </div>
            <button
              onClick={loadUsers}
              disabled={loadingUsers}
              className="p-2 hover:bg-[var(--bg-card)] rounded-lg transition-colors"
              title="Refresh users list"
            >
              <RefreshCw className={`w-5 h-5 text-[var(--text-secondary)] ${loadingUsers ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {loadingUsers ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--accent)]" />
            </div>
          ) : usersWithPermissions.filter(u => u.id !== user?.id).length === 0 ? (
            <div className="text-center py-12">
              <Lock className="w-12 h-12 text-gray-400 mx-auto mb-3" />
              <p className="text-[var(--text-secondary)]">No other users currently have special permissions or roles</p>
            </div>
          ) : (
            <div className="space-y-3">
              {usersWithPermissions.filter(u => u.id !== user?.id).map((targetUser) => (
                <div
                  key={targetUser.id}
                  className="flex items-center justify-between p-5 bg-gradient-to-r from-[var(--bg-card)]/80 to-[var(--bg-card)]/40 rounded-xl border border-[var(--border-soft)] hover:border-[var(--accent)]/30 transition-all"
                >
                  <div className="flex items-center gap-4 flex-1">
                    <div className={`p-3 rounded-lg ${
                      isSuperAdmin(targetUser.id)
                        ? 'bg-gradient-to-br from-amber-500/30 to-orange-500/20'
                        : isHeadOfOperations(targetUser.id)
                        ? 'bg-gradient-to-br from-blue-500/30 to-cyan-500/20'
                        : 'bg-gradient-to-br from-purple-500/30 to-pink-500/20'
                    }`}>
                      {isSuperAdmin(targetUser.id) ? (
                        <Crown className="w-5 h-5 text-amber-400" />
                      ) : isHeadOfOperations(targetUser.id) ? (
                        <KeyRound className="w-5 h-5 text-blue-400" />
                      ) : (
                        <ShieldCheck className="w-5 h-5 text-purple-400" />
                      )}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-1">
                        <span className="font-bold text-[var(--text-primary)] text-lg">
                          {targetUser.firstName} {targetUser.lastName}
                        </span>
                        {isSuperAdmin(targetUser.id) && (
                          <span className="px-2 py-1 bg-amber-500/20 text-amber-300 text-xs font-semibold rounded-md border border-amber-500/30">
                            {targetUser.jobTitle ? `${targetUser.jobTitle} (Super Admin)` : 'Super Admin'}
                          </span>
                        )}
                        {isHeadOfOperations(targetUser.id) && (
                          <span className="px-2 py-1 bg-blue-500/20 text-blue-300 text-xs font-semibold rounded-md border border-blue-500/30">
                            {targetUser.jobTitle ? `${targetUser.jobTitle} (Project Management)` : 'Project Management'}
                          </span>
                        )}
                        {!isSuperAdmin(targetUser.id) && !isHeadOfOperations(targetUser.id) && targetUser.jobTitle && (
                          <span className="px-2 py-1 bg-purple-500/20 text-purple-300 text-xs font-semibold rounded-md border border-purple-500/30">
                            {targetUser.jobTitle}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-4 text-sm text-[var(--text-secondary)]">
                        <span>{targetUser.email}</span>
                        <span className="text-[var(--text-secondary)]/60">•</span>
                        <span>{targetUser.employeeId}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {isHeadOfOperations(targetUser.id) && (
                      <button
                        onClick={() => handleRevokeHeadOfOperations(targetUser.id, `${targetUser.firstName} ${targetUser.lastName}`)}
                        disabled={revokingUserId === targetUser.id}
                        className="px-4 py-2 bg-red-500/20 hover:bg-red-500/30 text-red-300 border border-red-500/30 rounded-lg font-semibold transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Revoke Project Management role"
                      >
                        {revokingUserId === targetUser.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Ban className="w-4 h-4" />
                        )}
                        Revoke Project Management
                      </button>
                    )}
                    {isSuperAdmin(targetUser.id) && (
                      <>
                        {targetUser.canCreateAccounts ? (
                          <button
                            onClick={() => handleRevokePermissions(targetUser.id, `${targetUser.firstName} ${targetUser.lastName}`)}
                            disabled={revokingUserId === targetUser.id}
                            className="px-4 py-2 bg-red-500/20 hover:bg-red-500/30 text-red-300 border border-red-500/30 rounded-lg font-semibold transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                            title="Revoke Super Admin permissions"
                          >
                            {revokingUserId === targetUser.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Ban className="w-4 h-4" />
                            )}
                            Revoke Permissions
                          </button>
                        ) : (
                          <button
                            onClick={() => handleGrantPermissions(targetUser.id, `${targetUser.firstName} ${targetUser.lastName}`)}
                            disabled={revokingUserId === targetUser.id}
                            className="px-4 py-2 bg-yellow-500/20 hover:bg-yellow-500/30 text-yellow-300 border border-yellow-500/30 rounded-lg font-semibold transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                            title="Grant account creation permissions (user has SUPER_ADMIN role but missing canCreateAccounts permission)"
                          >
                            {revokingUserId === targetUser.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <KeyRound className="w-4 h-4" />
                            )}
                            Grant Account Creation
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Users without permissions (collapsible) */}
          {users.filter(u => !u.canCreateAccounts && !isHeadOfOperations(u.id) && !isSuperAdmin(u.id) && u.id !== user?.id).length > 0 && (
            <details className="mt-6">
              <summary className="cursor-pointer text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium mb-3">
                Users Without Permissions ({users.filter(u => !u.canCreateAccounts && !isHeadOfOperations(u.id) && !isSuperAdmin(u.id) && u.id !== user?.id).length})
              </summary>
              <div className="space-y-2 mt-3">
                {users.filter(u => !u.canCreateAccounts && !isHeadOfOperations(u.id) && !isSuperAdmin(u.id) && u.id !== user?.id).map((targetUser) => (
                  <div
                    key={targetUser.id}
                    className="flex items-center justify-between p-4 bg-[var(--bg-card)]/40 rounded-lg border border-[var(--border-soft)]"
                  >
                    <div className="flex items-center gap-3">
                      <Lock className="w-4 h-4 text-gray-400" />
                      <div>
                        <span className="font-medium text-[var(--text-primary)]">
                          {targetUser.firstName} {targetUser.lastName}
                        </span>
                        {isSuperAdmin(targetUser.id) && (
                          <span className="text-sm text-amber-300 ml-2 font-medium">
                            {targetUser.jobTitle ? `(${targetUser.jobTitle} - Super Admin)` : '(Super Admin)'}
                          </span>
                        )}
                        {isHeadOfOperations(targetUser.id) && (
                          <span className="text-sm text-blue-300 ml-2 font-medium">
                            {targetUser.jobTitle ? `(${targetUser.jobTitle} - Project Management)` : '(Project Management)'}
                          </span>
                        )}
                        {!isSuperAdmin(targetUser.id) && !isHeadOfOperations(targetUser.id) && targetUser.jobTitle && (
                          <span className="text-sm text-purple-300 ml-2 font-medium">
                            ({targetUser.jobTitle})
                          </span>
                        )}
                        <span className="text-sm text-[var(--text-secondary)] ml-3">
                          {targetUser.email}
                        </span>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      {!isHeadOfOperations(targetUser.id) && (
                        <button
                          onClick={() => handleGrantHeadOfOperations(targetUser.id, `${targetUser.firstName} ${targetUser.lastName}`)}
                          disabled={revokingUserId === targetUser.id}
                          className="px-3 py-1.5 bg-green-500/20 hover:bg-green-500/30 text-green-300 border border-green-500/30 rounded-lg text-sm font-medium transition-all flex items-center gap-2 disabled:opacity-50"
                          title="Grant Project Management role (can create and manage projects)"
                        >
                          {revokingUserId === targetUser.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <KeyRound className="w-3 h-3" />
                          )}
                          Grant Project Management
                        </button>
                      )}
                      {!isSuperAdmin(targetUser.id) && (
                        <button
                          onClick={() => handleGrantPermissions(targetUser.id, `${targetUser.firstName} ${targetUser.lastName}`)}
                          disabled={revokingUserId === targetUser.id}
                          className="px-3 py-1.5 bg-green-500/20 hover:bg-green-500/30 text-green-300 border border-green-500/30 rounded-lg text-sm font-medium transition-all flex items-center gap-2 disabled:opacity-50"
                          title="Grant Super Admin permissions (can create and manage user accounts)"
                        >
                          {revokingUserId === targetUser.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <KeyRound className="w-3 h-3" />
                          )}
                          Grant Super Admin
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </details>
          )}
        </GlassPanel>
      </div>

      {/* User Creation Form - CEO View */}
      {(user?.canCreateAccounts || isCEO) && (
        <div>
          <GlassPanel className="p-8">
            <div className="flex items-start gap-6 mb-6">
              <div className="p-4 rounded-2xl bg-gradient-to-br from-[var(--accent)]/30 to-purple-500/20 shadow-lg">
                <UserPlus className="w-8 h-8 text-[var(--accent)]" />
              </div>
              <div className="flex-1">
                <h2 className="text-2xl font-bold text-[var(--text-primary)] mb-2">
                  Create User Account
                </h2>
                <p className="text-[var(--text-secondary)] text-lg">
                  Create a user account. You can grant Super Admin permissions to any user after creation.
                </p>
              </div>
            </div>

            {!showForm ? (
              <button
                onClick={async () => {
                  // Reset form to empty state when opening
                  setForm({
                    email: '',
                    password: '',
                    firstName: '',
                    lastName: '',
                    employeeCode: '',
                    department: '',
                    departmentCode: '',
                    jobTitle: '',
                    primaryReportingToId: '',
                    secondaryReportingToId: '',
                    reportingToId: '',
                  });
                  setShowForm(true);
                  // Pre-load users immediately when form opens for fast dropdown population
                  loadUsers();
                }}
                className="w-full py-4 px-6 text-lg font-semibold rounded-xl bg-gradient-to-r from-primary-500 to-primary-600 text-white hover:from-primary-600 hover:to-primary-700 transition-colors flex items-center justify-center"
              >
                <UserPlus className="w-6 h-6 mr-2" />
                Create User Account
              </button>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                      First Name *
                    </label>
                    <input
                      type="text"
                      value={form.firstName}
                      onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                      className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                      Last Name *
                    </label>
                    <input
                      type="text"
                      value={form.lastName}
                      onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                      className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                    Email Address *
                  </label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                    autoComplete="new-password"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                    Password *
                  </label>
                  <input
                    type="password"
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                    required
                    minLength={8}
                  />
                  <p className="text-xs text-[var(--text-secondary)] mt-2">
                    Password must be at least 8 characters long
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                    Employee Code
                  </label>
                  <input
                    type="text"
                    value={form.employeeCode}
                    onChange={(e) => setForm({ ...form, employeeCode: e.target.value })}
                    placeholder="Leave blank to auto-generate"
                    className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                  />
                  <p className="text-xs text-[var(--text-secondary)] mt-2">
                    Employee code will be automatically generated if left blank
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                      Department *
                    </label>
                    <select
                      value={form.department}
                      onChange={(e) => {
                        const selectedDept = e.target.value;
                        const deptObj = departments.find(d => d.name === selectedDept);
                        setForm({ 
                          ...form, 
                          department: selectedDept,
                          departmentCode: deptObj ? deptObj.code : ''
                        });
                      }}
                      className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                      required
                    >
                      <option value="">Select a department</option>
                      {[...departments].sort((a, b) => a.name.localeCompare(b.name)).map((dept) => (
                        <option key={dept.name} value={dept.name}>
                          {dept.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                      Department Code *
                    </label>
                    <input
                      type="text"
                      value={form.departmentCode}
                      readOnly
                      className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] cursor-not-allowed"
                      placeholder="Auto-generated"
                    />
                    <p className="text-xs text-[var(--text-secondary)] mt-2">
                      Automatically generated based on selected department
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                    Designation (Job Title) *
                  </label>
                  <input
                    type="text"
                    value={form.jobTitle}
                    onChange={(e) => setForm({ ...form, jobTitle: e.target.value })}
                    placeholder="e.g., Project Manager, Senior Developer, Manager"
                    className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                    required
                  />
                  <p className="text-xs text-[var(--text-secondary)] mt-2">
                    This will be displayed as the user's job title (e.g., "Project Manager (Super Admin)" when granted permissions)
                  </p>
                </div>

                {/* DUAL REPORTING: Primary (Required) and Secondary (Optional) */}
                <div>
                  <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                    Primary Reporting Manager *
                  </label>
                  {loadingUsers ? (
                    <div className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--text-secondary)]" />
                      <span className="text-sm text-[var(--text-secondary)]">Loading users...</span>
                    </div>
                  ) : (
                    <select
                      value={form.primaryReportingToId || form.reportingToId}
                      onChange={(e) => {
                        const newPrimaryId = e.target.value;
                        // If secondary matches the new primary, clear it
                        const newSecondaryId = (form.secondaryReportingToId === newPrimaryId) ? '' : form.secondaryReportingToId;
                        setForm({ 
                          ...form, 
                          primaryReportingToId: newPrimaryId, 
                          reportingToId: newPrimaryId,
                          secondaryReportingToId: newSecondaryId
                        });
                      }}
                      className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                      required
                    >
                      <option value="">Select primary reporting manager *</option>
                      {loadingUsers ? (
                        <option value="" disabled>Loading users...</option>
                      ) : users.length === 0 ? (
                        <option value="" disabled>No users found</option>
                      ) : (
                        users
                          .sort((a, b) => {
                            const nameA = `${a.firstName} ${a.lastName}`.toLowerCase();
                            const nameB = `${b.firstName} ${b.lastName}`.toLowerCase();
                            return nameA.localeCompare(nameB);
                          })
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.firstName} {u.lastName} 
                              {u.jobTitle ? ` - ${u.jobTitle}` : ''} 
                              {u.employeeId ? ` (${u.employeeId})` : ''}
                              {u.id === user?.id ? ' (You)' : ''}
                            </option>
                          ))
                      )}
                    </select>
                  )}
                  <p className="text-xs text-[var(--text-secondary)] mt-2">
                    Primary reporting manager is required. All tickets and activities from this user will be visible to their primary manager.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text-primary)] mb-2">
                    Secondary Reporting Manager (Optional)
                  </label>
                  {loadingUsers ? (
                    <div className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--text-secondary)]" />
                      <span className="text-sm text-[var(--text-secondary)]">Loading users...</span>
                    </div>
                  ) : (
                    <select
                      value={form.secondaryReportingToId}
                      onChange={(e) => {
                        const selectedId = e.target.value;
                        const primaryId = form.primaryReportingToId || form.reportingToId;
                        
                        // If user selects the same manager as primary, clear secondary (keep only primary)
                        if (selectedId && selectedId === primaryId) {
                          setForm({ ...form, secondaryReportingToId: '' });
                          showInfoToast('Secondary reporting manager cannot be the same as primary. Secondary has been cleared.');
                        } else {
                          setForm({ ...form, secondaryReportingToId: selectedId });
                        }
                      }}
                      className="w-full px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-all"
                    >
                      <option value="">None (No secondary reporting manager)</option>
                      {loadingUsers ? (
                        <option value="" disabled>Loading users...</option>
                      ) : users.length === 0 ? (
                        <option value="" disabled>No users found</option>
                      ) : (
                        users
                          // Filter out primary reporting manager from secondary dropdown
                          .filter((u) => u.id !== (form.primaryReportingToId || form.reportingToId))
                          .sort((a, b) => {
                            const nameA = `${a.firstName} ${a.lastName}`.toLowerCase();
                            const nameB = `${b.firstName} ${b.lastName}`.toLowerCase();
                            return nameA.localeCompare(nameB);
                          })
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.firstName} {u.lastName} 
                              {u.jobTitle ? ` - ${u.jobTitle}` : ''} 
                              {u.employeeId ? ` (${u.employeeId})` : ''}
                              {u.id === user?.id ? ' (You)' : ''}
                            </option>
                          ))
                      )}
                    </select>
                  )}
                  <p className="text-xs text-[var(--text-secondary)] mt-2">
                    Optional: Select a secondary reporting manager for dual reporting scenarios. Must be different from primary manager. Select "None" to clear.
                  </p>
                </div>

                <div className="flex gap-3">
                  <button
                    type="submit"
                    disabled={submitting || (userIsSuperAdmin && !isCEO && !currentUserForPermissions?.canCreateAccounts)}
                    className="flex-1 py-4 px-6 text-lg font-semibold rounded-xl bg-gradient-to-r from-primary-500 to-primary-600 text-white hover:from-primary-600 hover:to-primary-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-6 h-6 mr-2 animate-spin" />
                        Creating...
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-6 h-6 mr-2" />
                        Create User
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowForm(false)}
                    className="px-6 py-4 text-lg font-semibold rounded-xl border border-[var(--border-soft)] text-[var(--text-primary)] hover:bg-[var(--bg-card)] transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </GlassPanel>
        </div>
      )}

      {/* About Super Admin & CEO Override Panel */}
      <div>
        <GlassPanel className="p-8">
          <h2 className="text-2xl font-bold text-[var(--text-primary)] mb-6 flex items-center gap-3">
            <ShieldCheck className="w-7 h-7 text-[var(--accent)]" />
            About Super Admin & CEO Override
          </h2>
          <div className="space-y-4 text-[var(--text-secondary)]">
            <div>
              <p className="font-semibold text-[var(--text-primary)] mb-2">Super Admin Capabilities:</p>
              <p className="mb-3">
                The Super Admin is a special account with full operational administration capabilities:
              </p>
              <ul className="list-disc list-inside space-y-2 ml-4">
                <li>Create, edit, and delete user accounts</li>
                <li>Assign roles and manage permissions</li>
                <li>Manage teams and project assignments</li>
                <li>Configure system settings and workflows</li>
                <li>Manage integrations and automations</li>
                <li>View and manage audit logs</li>
              </ul>
            </div>
            <div className="mt-6 pt-6 border-t border-[var(--border-soft)]">
              <p className="font-semibold text-[var(--text-primary)] mb-2">CEO Override Authority:</p>
              <p className="mb-3">
                As CEO, you maintain ultimate control over the system. Even after transferring operational user management 
                to the Super Admin, you retain the exclusive ability to:
              </p>
              <ul className="list-disc list-inside space-y-2 ml-4">
                <li><strong className="text-[var(--text-primary)]">Revoke permissions</strong> from any user, including the Super Admin, at any time. <span className="text-green-400">When you revoke permissions from the Super Admin, your own user management capabilities are automatically restored.</span></li>
                <li><strong className="text-[var(--text-primary)]">Grant permissions</strong> to any user when needed, including re-granting them to the Super Admin</li>
                <li><strong className="text-[var(--text-primary)]">Full visibility</strong> into all organizational data and operations</li>
                <li><strong className="text-[var(--text-primary)]">Approval authority</strong> over high-level workflows and strategic decisions</li>
              </ul>
            </div>
            <div className="mt-6 pt-6 border-t border-[var(--border-soft)] bg-purple-500/5 p-4 rounded-lg">
              <p>
                <strong className="text-[var(--text-primary)]">Key Point:</strong> Transferring permissions to the Super Admin is <strong>not permanent</strong>. 
                It's a delegation of operational control that you can reverse at any time by revoking their permissions. This ensures that operational 
                efficiency is maintained through the Super Admin while preserving your strategic oversight and emergency control capabilities as CEO.
              </p>
            </div>
          </div>
        </GlassPanel>
      </div>
    </div>
  );
}
