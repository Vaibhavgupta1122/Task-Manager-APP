import axios from 'axios';

// Get API base URL from environment variable
// For Docker builds: Set via --build-arg NEXT_PUBLIC_API_BASE_URL during build
// For local development: Set via export NEXT_PUBLIC_API_BASE_URL=http://localhost:8080
// NOTE: .env files are NOT supported - use environment variables only
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL;

/**
 * Constructs the API base URL with /api prefix.
 * 
 * CRITICAL: Backend routes are ALL registered with /api prefix in main.py:
 * - /api/access-management/status
 * - /api/tickets/board
 * - /api/users
 * - /api/management/status
 * - /api/analytics/dashboard
 * 
 * This function ALWAYS ensures /api is included in the final baseURL.
 * All axios requests use relative paths (e.g., '/tickets/board'),
 * which are appended to this baseURL to form the full URL.
 * 
 * Examples:
 * - API_BASE_URL="http://localhost:8080" → "http://localhost:8080/api"
 * - API_BASE_URL="https://backend.run.app" → "https://backend.run.app/api"
 * - API_BASE_URL="https://backend.run.app/api" → "https://backend.run.app/api" (deduplicated)
 * - API_BASE_URL=undefined → "/api" (relative path for same-origin)
 */
function getApiBaseURL(): string {
  if (!API_BASE_URL) {
    // No base URL set - use relative path with /api prefix
    // This works for same-origin requests (Next.js API routes proxy)
    return '/api';
  }
  
  // Remove trailing slash if present
  let baseUrl = API_BASE_URL.trim().replace(/\/+$/, '');
  
  // Remove /api if already present to avoid duplication
  // This handles cases where env var was set with /api already included
  if (baseUrl.endsWith('/api')) {
    baseUrl = baseUrl.slice(0, -4);
  }
  
  // CRITICAL: Always append /api prefix to match backend route structure
  // This ensures all requests go to /api/... endpoints
  return `${baseUrl}/api`;
}

const resolvedBaseURL = getApiBaseURL();

// Runtime validation: Ensure baseURL always ends with /api
// This prevents 405 errors from missing /api prefix
if (!resolvedBaseURL.endsWith('/api')) {
  const errorMsg = `CRITICAL: API baseURL must end with /api. Got: ${resolvedBaseURL}`;
  console.error('🔴', errorMsg);
  if (typeof window !== 'undefined') {
    throw new Error(errorMsg);
  }
}

// Log API configuration on startup (helps debug deployment issues)
if (typeof window !== 'undefined') {
  console.log('🔧 API Configuration:', {
    API_BASE_URL: API_BASE_URL || 'NOT SET',
    resolvedBaseURL: resolvedBaseURL,
    note: 'All backend routes are prefixed with /api',
    validation: resolvedBaseURL.endsWith('/api') ? '✓ Valid' : '✗ INVALID',
  });
}

// Create axios instance with resolved base URL
// Backend routes are prefixed with /api, so append it here
//
// IMPORTANT for Cloud Run cross-origin authentication:
// - withCredentials: true is REQUIRED for cookies to be sent/received
// - Backend must have matching CORS configuration with allow_credentials=True
// - Cookies are set with SameSite=None and Secure=true for cross-origin HTTPS
const api = axios.create({
  baseURL: resolvedBaseURL,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true, // Required for cross-origin cookie authentication
  timeout: 15000, // 15 second timeout for all requests (reduced to fail faster)
});

// Track if we're currently refreshing the token to prevent multiple refresh attempts
let isRefreshing = false;
let refreshPromise: Promise<string | null> | null = null;

// Function to refresh Supabase session token
async function refreshSupabaseToken(): Promise<string | null> {
  if (isRefreshing && refreshPromise) {
    return refreshPromise;
  }

  isRefreshing = true;
  refreshPromise = (async () => {
    try {
      if (typeof window === 'undefined') return null;
      
      const { supabase } = await import('./supabase');
      const { data, error } = await supabase.auth.refreshSession();
      
      if (error || !data.session?.access_token) {
        console.error('🔴 Token refresh failed:', error);
        return null;
      }
      
      const newToken = data.session.access_token;
      localStorage.setItem('access_token', newToken);
      
      // Update Zustand store if available
      try {
        const { useAuthStore } = await import('./store');
        const store = useAuthStore.getState();
        if (store.user) {
          store.setAuth(store.user, newToken);
        }
      } catch (e) {
        // Store might not be available, that's okay
      }
      
      console.log('✅ Token refreshed successfully');
      return newToken;
    } catch (err) {
      console.error('🔴 Error refreshing token:', err);
      return null;
    } finally {
      isRefreshing = false;
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

// Function to check and refresh token if needed (proactive refresh)
async function ensureValidToken(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  
  try {
    const token = localStorage.getItem('access_token');
    if (!token) return null;
    
    // Decode JWT to check expiration (simple check without verification)
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      const exp = payload.exp * 1000; // Convert to milliseconds
      const now = Date.now();
      const timeUntilExpiry = exp - now;
      
      // Refresh if token expires in less than 5 minutes (300000 ms)
      if (timeUntilExpiry < 300000) {
        console.log('🔄 Token expiring soon, refreshing proactively...');
        return await refreshSupabaseToken();
      }
    } catch (e) {
      // If we can't decode the token, try to refresh it anyway
      console.warn('⚠️ Could not decode token, attempting refresh...');
      return await refreshSupabaseToken();
    }
    
    return token;
  } catch (err) {
    console.error('Error checking token validity:', err);
    return null;
  }
}

// Add token to requests
api.interceptors.request.use(async (config) => {
  // CLOUD RUN: Runtime validation for API URL (only in browser)
  if (typeof window !== 'undefined' && !API_BASE_URL) {
    console.warn('⚠️ NEXT_PUBLIC_API_BASE_URL is not defined. Using relative /api path.');
    console.warn('   For production, set this during Docker build via --build-arg');
    console.warn(`   Current baseURL: ${resolvedBaseURL}`);
  }
  
  // Only access localStorage in browser environment
  if (typeof window !== 'undefined') {
    // Ensure token is valid (proactive refresh if needed)
    const token = await ensureValidToken() || localStorage.getItem('access_token');
    
    // Debug logging for auth requests
    if (config.url?.includes('/auth/')) {
      console.log('🔐 Auth request interceptor:', {
        url: config.url,
        hasToken: !!token,
        tokenLength: token?.length,
        tokenPreview: token ? `${token.substring(0, 20)}...` : 'NONE',
      });
    }
    
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    } else {
      console.warn('⚠️ No access_token in localStorage for request:', config.url);
    }
  }
  return config;
});

// Handle token expiration and errors
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error.response?.status;
    const url = error.config?.url;
    const originalRequest = error.config;
    
    // ALWAYS log API errors for debugging (including production)
    if (typeof window !== 'undefined') {
      console.error('🔴 API Error:', {
        url: url,
        status: status,
        message: error.message,
        detail: error.response?.data?.detail,
        data: error.response?.data,
      });
    }
    
    // Handle authentication errors
    if (status === 401) {
      // Only handle in browser environment
      if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
        // Check for password change requirement
        if (error.response?.data?.requiresPasswordChange) {
          window.location.href = '/change-password';
          return Promise.reject(error);
        }
        
        // For /auth/me endpoint, let the component handle the 401
        // This prevents immediate redirect and allows proper error handling
        if (url?.includes('/auth/me')) {
          console.error('🔴 Auth check failed - letting component handle redirect');
          return Promise.reject(error);
        }
        
        // Try to refresh the token before logging out
        // Only retry once to prevent infinite loops
        if (!originalRequest._retry) {
          originalRequest._retry = true;
          
          console.log('🔄 Attempting to refresh token...');
          const newToken = await refreshSupabaseToken();
          
          if (newToken && originalRequest.headers) {
            // Update the authorization header with new token
            originalRequest.headers.Authorization = `Bearer ${newToken}`;
            
            // Retry the original request with new token
            console.log('🔄 Retrying request with refreshed token...');
            return api(originalRequest);
          }
        }
        
        // If refresh failed or already retried, clear tokens and redirect
        console.error('🔴 401 on protected endpoint - token refresh failed, clearing auth');
        localStorage.removeItem('access_token');
        localStorage.removeItem('user');
        
        // Use Zustand store to clear auth if available
        try {
          const { useAuthStore } = await import('./store');
          useAuthStore.getState().clearAuth();
        } catch (e) {
          // Store might not be available, that's okay
        }
        
        window.location.href = '/login';
      }
    }
    
    // CLOUD RUN: Handle backend unavailability gracefully
    if (!error.response) {
      if (error.code === 'ERR_NETWORK') {
        console.error('⚠️ Backend API is unreachable. Check NEXT_PUBLIC_API_BASE_URL and backend health.');
        error.message = 'Unable to connect to server. Please check your connection and try again.';
      } else if (error.code === 'ECONNABORTED' || error.message.includes('timeout')) {
        console.error('⚠️ Backend API request timed out.');
        error.message = 'Server is not responding. Please try again later.';
      }
    }
    
    return Promise.reject(error);
  }
);

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  employeeId: string;
  site: string;
  jobTitle?: string;
  managerId?: string;
  departmentId?: string;
  teamId?: string;
  role?: {
    id: string;
    name: string;
  };
  canCreateAccounts?: boolean;
  department?: DepartmentEntity;
  team?: {
    id: string;
    name: string;
  };
}

export interface DepartmentEntity {
  id: string;
  name: string;
  code: string;
}

export interface Team {
  id: string;
  name: string;
  departmentId: string;
}

export interface Attachment {
  id: string;
  ticketId?: string | null;
  uploadedById?: string | null;
  filename: string;
  contentType?: string | null;
  sizeBytes?: number | null;
  storagePath: string;
  createdAt: string;
}

export interface Ticket {
  id: string;
  ticketId?: string;
  title: string;
  taskName?: string;
  taskDescription?: string;
  dailyTaskType?: string;
  description?: string;
  employeeId: string;
  employeeName: string;
  site: string;
  severity: 'P1' | 'P2' | 'P3' | 'P4';
  responseTime?: string;
  resolution?: string;
  ticketState: 'OPEN' | 'CLOSE';
  status: 'OPEN' | 'IN_PROGRESS' | 'IN_REVIEW' | 'COMPLETED' | 'REOPENED' | 'FORWARDED' | 'RECURRING';
  taskOwner: string;
  ipAddress?: string;
  ticketAnalysis?: string;
  createdAt: string;
  createdOn?: string;
  updatedAt: string;
  createdById: string;
  createdBy?: User;
  createdOnBehalfOfId?: string;
  createdOnBehalfOf?: User;
  departmentId?: string;
  department?: DepartmentEntity;
  assignedTeamId?: string;
  assignedTeam?: Team;
  assignedUserId: string;
  assignedUser?: User;
  currentAssigneeId?: string;
  currentAssignee?: User;
  forwardMessage?: string;
  estimatedDays?: number;
  autoDeadline?: string;
  isOverdue?: boolean;
  isReopened?: boolean;
  ownerApprovalPending?: boolean;
  originalAssigneeApproved?: boolean;
  creatorApproved?: boolean;
  projectId?: string;
  project?: {
    id: string;
    name: string;
    description?: string;
  };
  blockedBy?: Array<{
    id: string;
    ticketId?: string;
    title: string;
    status: Ticket['status'];
  }>;
  forwardHistory?: TicketForwardHistory[];
  auditLogs?: AuditLog[];
  attachments?: Attachment[];
  recurringTicketId?: string;
  isRecurringInstance?: boolean;
  isRecurring?: boolean;
  recurrenceType?: string;
  recurrenceInterval?: number;
  nextRunAt?: string;
  occurrenceCount?: number;
  recurringStatus?: string;
}

export interface TicketComment {
  id: string;
  ticketId: string;
  commentText: string;
  actionType: 'FORWARDED' | 'REOPENED';
  fromUserId: string;
  toUserId?: string;
  fromDepartment?: string;
  toDepartment?: string;
  previousStatus?: string;
  createdAt: string;
  fromUser?: {
    id: string;
    firstName?: string;
    lastName?: string;
    email?: string;
  };
  toUser?: {
    id: string;
    firstName?: string;
    lastName?: string;
    email?: string;
  };
}

export interface TicketForwardHistory {
  id: string;
  ticketId: string;
  forwardedBy: string;
  forwardedByUser?: User;
  forwardedTo: string;
  forwardedToUser?: User;
  message?: string;
  createdAt: string;
}

// AuditLog interface moved to line 1553 (new audit logging system)

export interface Candidate {
  id: string;
  fullName: string;
  email?: string;
  phone?: string;
  profileData: Record<string, any>;
  resumeAttachmentId?: string;
  resumeAttachment?: Attachment | null;
  createdBy?: User | null;
  createdAt: string;
}

export type DepartmentEnum = 
  | 'DATABASE_ADMINISTRATOR'
  | 'OPERATIONS'
  | 'DIGITAL_MARKETING'
  | 'AI_DEPARTMENT'
  | 'TRAINING_AND_DEVELOPMENT'
  | 'HR_DEPARTMENT'
  | 'TECHBERRY_SALES'
  | 'TIRONATION_SALES'
  | 'ADMIN';

export interface AccountRequest {
  id: string;
  name: string;
  empCode: string;
  department: DepartmentEnum;
  departmentCode: string;
  designation: string;
  headCount: number;
  reportingToId?: string | null;
  reportingTo?: User | null;
  ipAddress?: string;
  createdById: string;
  createdBy?: User;
  createdAt: string;
  updatedAt: string;
}

export interface AnalyticsDashboard {
  statusCounts: Array<{ status: Ticket['status']; total: number }>;
  severityDistribution: Array<{ site: string | null; severity: Ticket['severity']; total: number }>;
  workflowDurations: Array<{ status: Ticket['status']; avgHours: number }>;
  ticketsPerUser: Array<{ assignee_id: string; total: number }>;
  dailySummary: Array<{ day: string; created_count: number; completed_count: number; p1_count: number }>;
}

// Auth API with caching and deduplication
import { apiCache, CACHE_KEYS } from './api-cache';

export const authAPI = {
  // Note: login is now handled by Supabase directly in login pages
  // This function is kept for backward compatibility but should not be used
  register: async (userData: any) => {
    const { data } = await api.post('/auth/register', userData);
    // Invalidate user cache after registration
    apiCache.invalidate(CACHE_KEYS.USER_ME);
    return data;
  },
  changePassword: async (currentPassword: string, newPassword: string) => {
    const { data } = await api.post('/auth/change-password', {
      currentPassword,
      newPassword,
    });
    // Invalidate user cache after password change
    apiCache.invalidate(CACHE_KEYS.USER_ME);
    return data;
  },
  loginSuccess: async () => {
    // Track successful login for audit logging
    try {
      console.log('📝 Calling login-success endpoint...');
      const response = await api.post('/auth/login-success');
      console.log('✅ Login event logged:', response.data);
    } catch (error: any) {
      // Don't fail login if audit logging fails
      console.error('❌ Failed to log login success:', error);
      console.error('Error response:', error.response?.data);
    }
  },
  loginFailure: async (email?: string) => {
    // Track failed login attempt for audit logging
    try {
      await api.post('/auth/login-failure', email ? { email } : {});
    } catch (error) {
      // Don't fail login if audit logging fails
      console.warn('Failed to log login failure:', error);
    }
  },
  getMe: async (forceRefresh: boolean = false) => {
    // Use cache with 30 second TTL, but allow force refresh
    if (forceRefresh) {
      apiCache.invalidate(CACHE_KEYS.USER_ME);
    }
    
    return apiCache.get(
      CACHE_KEYS.USER_ME,
      async () => {
        const { data } = await api.get('/auth/me');
        return data;
      },
      30000 // 30 second cache
    );
  },
};

// Tickets API with caching
export const ticketsAPI = {
  getCreatedByMe: async (projectId?: string) => {
    const params: any = {};
    if (projectId) {
      params.projectId = projectId;
    }
    const cacheKey = CACHE_KEYS.TICKETS(`created-by-me:${projectId || 'all'}`);
    return apiCache.get(
      cacheKey,
      async () => {
        const { data } = await api.get('/tickets/created-by-me', { params });
        return data;
      },
      60000 // 1 minute cache for tickets
    );
  },
  getAll: async (filters?: {
    severity?: string;
    status?: string;
    ownerId?: string;
    search?: string;
    departmentId?: string;
    assignedUserId?: string;
    projectId?: string;
  }) => {
    // Create cache key from filters
    const filterStr = filters ? JSON.stringify(filters) : 'all';
    const cacheKey = CACHE_KEYS.TICKETS(filterStr);
    
    // Don't cache search queries
    if (filters?.search) {
      const { data } = await api.get('/tickets', { params: filters });
      return data;
    }
    
    return apiCache.get(
      cacheKey,
      async () => {
        const { data } = await api.get('/tickets', { params: filters });
        return data;
      },
      60000 // 1 minute cache for tickets
    );
  },
  getById: async (id: string) => {
    const { data } = await api.get(`/tickets/${id}`);
    return data;
  },
  create: async (ticketData: Partial<Ticket>) => {
    const { data } = await api.post('/tickets', ticketData);
    // Invalidate ticket caches after creation
    apiCache.invalidatePattern(/^tickets:/);
    return data;
  },
  update: async (id: string, ticketData: Partial<Ticket>) => {
    const { data } = await api.patch(`/tickets/${id}`, ticketData);
    // Invalidate ticket caches after update
    apiCache.invalidatePattern(/^tickets:/);
    return data;
  },
  updateStatus: async (id: string, status: Ticket['status']) => {
    const { data } = await api.patch(`/tickets/${id}/status`, { status });
    // Invalidate ticket caches after status update
    apiCache.invalidatePattern(/^tickets:/);
    return data;
  },
  forward: async (id: string, assigneeId: string, comment: string, message?: string, estimatedDays?: number) => {
    const { data } = await api.post(`/tickets/${id}/forward`, {
      assigneeId,
      comment,
      message,
      estimatedDays,
    });
    // Invalidate ticket caches after forwarding
    apiCache.invalidatePattern(/^tickets:/);
    return data;
  },
  approveForwarded: async (id: string) => {
    const { data } = await api.post(`/tickets/${id}/approve-forwarded`);
    // Invalidate ticket caches after approval
    apiCache.invalidatePattern(/^tickets:/);
    return data;
  },
  approveFinal: async (id: string) => {
    const { data } = await api.post(`/tickets/${id}/final-approve`);
    return data;
  },
  reopen: async (id: string, comment: string) => {
    const { data } = await api.post(`/tickets/${id}/reopen`, { comment });
    // Invalidate ticket caches after reopen
    apiCache.invalidatePattern(/^tickets:/);
    return data;
  },
  getComments: async (id: string) => {
    const { data } = await api.get(`/tickets/${id}/comments`);
    return data;
  },
  delete: async (id: string) => {
    const { data } = await api.delete(`/tickets/${id}`);
    return data;
  },
  search: async (queryText: string) => {
    const { data } = await api.get('/tickets/search', { params: { q: queryText } });
    return data;
  },
  getUserTickets: async (userId: string) => {
    const { data } = await api.get(`/tickets/user/${userId}`);
    return data;
  },
  getForwardedByMe: async (projectId?: string) => {
    const params = projectId ? { projectId } : {};
    const { data } = await api.get('/tickets/forwarded-by-me', { params });
    return data;
  },
  similarity: async (payload: { vector?: number[]; queryText?: string }) => {
    const { data } = await api.post('/tickets/similarity', payload);
    return data;
  },
  createRecurring: async (recurringTicketData: any) => {
    const { data } = await api.post('/tickets/recurring', recurringTicketData);
    // Invalidate ticket caches after creation
    apiCache.invalidatePattern(/^tickets:/);
    return data;
  },
  getRecurringTickets: async () => {
    const { data } = await api.get('/tickets/recurring');
    return data;
  },
  getRecurringTicket: async (recurringTicketId: string) => {
    const { data } = await api.get(`/tickets/recurring/${recurringTicketId}`);
    return data;
  },
  updateRecurringTicket: async (recurringTicketId: string, updateData: any) => {
    const { data } = await api.patch(`/tickets/recurring/${recurringTicketId}`, updateData);
    // Invalidate ticket caches after update
    apiCache.invalidatePattern(/^tickets:/);
    return data;
  },
  deleteRecurringTicket: async (recurringTicketId: string) => {
    const { data } = await api.delete(`/tickets/recurring/${recurringTicketId}`);
    // Invalidate ticket caches after deletion
    apiCache.invalidatePattern(/^tickets:/);
    return data;
  },
};

// Users API with caching
export const usersAPI = {
  getAll: async () => {
    return apiCache.get(
      CACHE_KEYS.USERS,
      async () => {
        const { data } = await api.get('/users');
        return data;
      },
      180000 // 3 minute cache for users
    );
  },
  getDirectReports: async () => {
    const { data } = await api.get('/users/direct-reports');
    return data;
  },
  getHierarchy: async () => {
    const { data } = await api.get('/users/hierarchy');
    return data;
  },
  delete: async (userId: string) => {
    const { data } = await api.delete(`/access-management/users/${userId}`);
    return data;
  },
};

// Teams API with caching
export const teamsAPI = {
  getAll: async () => {
    return apiCache.get(
      CACHE_KEYS.TEAMS,
      async () => {
        const { data } = await api.get('/teams');
        return data;
      },
      300000 // 5 minute cache for teams (rarely change)
    );
  },
  getByDepartment: async (forceRefresh: boolean = false) => {
    const cacheKey = `${CACHE_KEYS.TEAMS}:by-department`;
    if (forceRefresh) {
      apiCache.invalidate(cacheKey);
    }
    return apiCache.get(
      cacheKey,
      async () => {
        const { data } = await api.get('/teams/by-department');
        return data;
      },
      30000 // 30 second cache for real-time updates
    );
  },
};

export const departmentsAPI = {
  getAll: async () => {
    return apiCache.get(
      CACHE_KEYS.DEPARTMENTS,
      async () => {
        const { data } = await api.get('/departments');
        return data as { departments: DepartmentEntity[] };
      },
      300000 // 5 minute cache for departments (rarely change)
    );
  },
};

export const attachmentsAPI = {
  createUploadUrl: async (payload: {
    filename: string;
    ticketId?: string;
    contentType?: string;
    sizeBytes?: number;
    scope?: 'ticket' | 'candidate';
  }) => {
    const { data } = await api.post('/attachments/upload-url', payload);
    return data;
  },
  register: async (payload: {
    storagePath: string;
    filename: string;
    ticketId?: string;
    contentType?: string;
    sizeBytes?: number;
  }) => {
    const { data } = await api.post('/attachments', payload);
    return data;
  },
  listByTicket: async (ticketId: string) => {
    const { data } = await api.get(`/attachments/ticket/${ticketId}`);
    return data;
  },
  getDownloadUrl: async (attachmentId: string) => {
    const { data } = await api.get(`/attachments/${attachmentId}/download-url`);
    return data;
  },
};

export const candidatesAPI = {
  list: async () => {
    const { data } = await api.get('/candidates');
    return data;
  },
  getById: async (id: string) => {
    const { data } = await api.get(`/candidates/${id}`);
    return data;
  },
  create: async (payload: {
    fullName: string;
    email?: string;
    phone?: string;
    resumeAttachmentId?: string;
    profileData?: Record<string, any>;
  }) => {
    const { data } = await api.post('/candidates', payload);
    return data;
  },
};

export const accountRequestsAPI = {
  list: async () => {
    const { data } = await api.get('/account-requests');
    return data as { accountRequests: AccountRequest[] };
  },
  getById: async (id: string) => {
    const { data } = await api.get(`/account-requests/${id}`);
    return data as { accountRequest: AccountRequest };
  },
  previewDepartmentCode: async (department: DepartmentEnum) => {
    const { data } = await api.get(`/account-requests/preview-code/${department}`);
    return data as { departmentCode: string };
  },
  create: async (payload: {
    name: string;
    empCode: string;
    department: DepartmentEnum;
    designation: string;
    headCount: number;
    reportingToId?: string;
  }) => {
    const { data } = await api.post('/account-requests', payload);
    return data as { accountRequest: AccountRequest };
  },
  update: async (id: string, payload: Partial<{
    name: string;
    designation: string;
    headCount: number;
    reportingToId: string;
  }>) => {
    const { data } = await api.patch(`/account-requests/${id}`, payload);
    return data as { accountRequest: AccountRequest };
  },
  delete: async (id: string) => {
    const { data } = await api.delete(`/account-requests/${id}`);
    return data;
  },
};

export interface UserGoal {
  completionPercentage: number;
  totalAssigned: number;
  completed: number;
}

export const analyticsAPI = {
  getDashboard: async () => {
    return apiCache.get(
      CACHE_KEYS.ANALYTICS,
      async () => {
        const { data } = await api.get('/analytics/dashboard');
        return data as { data: AnalyticsDashboard };
      },
      120000 // 2 minute cache for analytics
    );
  },
  refresh: async (reason?: string) => {
    const { data } = await api.post('/analytics/refresh', { reason });
    return data;
  },
  getGoal: async () => {
    // Shorter cache for goal (30 seconds) to keep it more real-time
    return apiCache.get(
      'analytics:goal',
      async () => {
        const { data } = await api.get('/analytics/goal');
        return data as UserGoal;
      },
      30000 // 30 second cache for goal
    );
  },
};

export interface HomeAnalytics {
  tickets: {
    assigned: number;
    completed: number;
    overdue: number;
    total: number;
    byStatus: Array<{ status: string; total: number }>;
    bySeverity: Array<{ severity: string; total: number }>;
  };
  workload: {
    distribution: Array<{ userId: string; name: string; ticketCount: number }>;
    trends: any[];
  };
  attendance: {
    today: {
      clockedIn: boolean;
      clockedOut: boolean;
      clockIn: string | null;
      clockOut: string | null;
      status: string | null;
      hoursWorked: number;
    } | null;
    monthly: {
      presentDays: number;
      absentDays: number;
      totalHours: number;
    };
  };
  timeTrends: {
    weekly: Array<{ day: string; created: number; completed: number }>;
    monthly: Array<{ week: string; created: number; completed: number }>;
  };
  role: string;
  timestamp: string;
}

export interface AIInsights {
  chips: {
    riskLevel: {
      value: string;
      label: string;
      explanation: string;
    };
    trendDirection: {
      value: string;
      label: string;
      explanation: string;
    };
    workloadBalance: {
      value: string;
      label: string;
      explanation: string;
    };
    slaHealth: {
      value: string;
      label: string;
      explanation: string;
    };
  };
  graphs: {
    completionTrend: {
      type: string;
      data: Array<{ period: string; created: number; completed: number }>;
      title: string;
    };
    statusDistribution: {
      type: string;
      data: Array<{ status: string; total: number }>;
      title: string;
    };
    workloadDistribution: {
      type: string;
      data: Array<{ userId: string; name: string; ticketCount: number }>;
      title: string;
    };
  };
  graphExplanations?: {
    completionTrend?: string;
    statusDistribution?: string;
    workloadDistribution?: string;
  };
  risks: Array<{
    severity: string;
    metric: string;
    value: string;
    threshold: string;
    explanation: string;
  }>;
  recommendation: {
    title: string;
    description: string;
    priority: string;
  };
  cached: boolean;
  timestamp: string;
}

export const homeAPI = {
  getAnalytics: async () => {
    return apiCache.get(
      `${CACHE_KEYS.ANALYTICS}:home`,
      async () => {
        const { data } = await api.get('/analytics/home');
        return data as HomeAnalytics;
      },
      120000 // 2 minute cache
    );
  },
  getAIInsights: async (forceRefresh: boolean = false) => {
    const cacheKey = `${CACHE_KEYS.ANALYTICS}:ai-insights`;
    if (forceRefresh) {
      apiCache.invalidate(cacheKey);
    }
    
    return apiCache.get(
      cacheKey,
      async () => {
        const { data } = await api.get('/analytics/ai-insights', {
          params: { force_refresh: forceRefresh }
        });
        return data as AIInsights;
      },
      21600000 // 6 hours cache (matches backend)
    );
  },
};

// CEO Analytics API (CEO-only)
export interface CEODashboardData {
  systemPulse: {
    totalTickets: number;
    openTickets: number;
    closedTickets: number;
    overdueCount: number;
    slaHealthScore: number;
    workloadBalanceIndex: number;
    completionRate: number;
    overdueRatio: number;
  };
  departmentIntelligence: Array<{
    departmentId: string;
    departmentName: string;
    activeTicketCount: number;
    completedTicketCount: number;
    overdueTicketCount: number;
    totalTicketCount: number;
    averageResolutionHours: number;
    activeAssignees: number;
    backlogTrend: {
      createdThisWeek: number;
      completedThisWeek: number;
      netChange: number;
    };
    completionRate: number;
    overdueRatio: number;
  }>;
  peopleIntelligence: {
    overloaded: Array<{
      userId: string;
      name: string;
      email: string;
      departmentName: string;
      activeTicketCount: number;
      overdueTicketCount: number;
      totalTicketCount: number;
      completedTicketCount: number;
      averageResolutionHours: number;
      workloadRatio: number;
      severity: string;
    }>;
    underutilized: Array<{
      userId: string;
      name: string;
      email: string;
      departmentName: string;
      activeTicketCount: number;
      overdueTicketCount: number;
      totalTicketCount: number;
      completedTicketCount: number;
      averageResolutionHours: number;
      workloadRatio: number;
    }>;
    silentOverloads: Array<{
      userId: string;
      name: string;
      email: string;
      departmentName: string;
      activeTicketCount: number;
      overdueTicketCount: number;
      totalTicketCount: number;
      completedTicketCount: number;
      averageResolutionHours: number;
      workloadRatio: number;
      reason: string;
    }>;
    workloadDistribution: Array<{
      userId: string;
      name: string;
      departmentName: string;
      activeTicketCount: number;
      totalTicketCount: number;
    }>;
    statistics: {
      averageActiveTickets: number;
      maxActiveTickets: number;
      totalUsersWithTickets: number;
    };
  };
  predictiveInsights: {
    slaBreachProbability: number;
    capacityRisk: string;
    workloadSpikePrediction: string;
    predictedSpikeDays: number | null;
    trends: {
      creationRateChange: number;
      completionRateChange: number;
      netFlow: number;
      recentCreated: number;
      recentCompleted: number;
    };
  };
  timestamp: string;
}

export interface CEOInsights {
  executiveSummary: string;
  keyRisks: Array<{
    title: string;
    severity: string;
    description: string;
    impact: string;
  }>;
  recommendedActions: Array<{
    title: string;
    priority: string;
    description: string;
    department?: string;
  }>;
  departmentInsights: Record<string, {
    bottleneckReason: string;
    healthStatus: string;
    recommendation: string;
  }>;
  peopleInsights: {
    overloadedExplanation: string;
    underutilizedExplanation: string;
    rebalancingSuggestions: string;
  };
  cached: boolean;
  timestamp: string;
}

export const ceoAnalyticsAPI = {
  getDashboard: async () => {
    return apiCache.get(
      `${CACHE_KEYS.ANALYTICS}:ceo-dashboard`,
      async () => {
        const { data } = await api.get('/analytics/ceo-dashboard');
        return (data as { data: CEODashboardData }).data;
      },
      120000 // 2 minute cache
    );
  },
  getInsights: async (forceRefresh: boolean = false) => {
    const cacheKey = `${CACHE_KEYS.ANALYTICS}:ceo-insights`;
    if (forceRefresh) {
      apiCache.invalidate(cacheKey);
    }
    
    return apiCache.get(
      cacheKey,
      async () => {
        const { data } = await api.get('/analytics/ceo-insights', {
          params: { force_refresh: forceRefresh }
        });
        return data as CEOInsights;
      },
      21600000 // 6 hours cache (matches backend)
    );
  },
};



// Access Management API (CEO and SUPER_ADMIN)
export const accessManagementAPI = {
  getUsers: async () => {
    const { data } = await api.get('/access-management/users');
    return data;
  },
  createUser: async (userData: any) => {
    const { data } = await api.post('/access-management/create-user', userData);
    return data;
  },
  toggleAccountCreation: async (userId: string) => {
    const { data } = await api.patch(`/access-management/toggle-account-creation/${userId}`);
    return data;
  },
  getStatus: async () => {
    const { data } = await api.get('/access-management/status');
    return data;
  },
  revokePermissions: async (userId: string) => {
    const { data } = await api.post(`/access-management/revoke-permissions/${userId}`);
    return data;
  },
  grantPermissions: async (userId: string) => {
    const { data } = await api.post(`/access-management/grant-permissions/${userId}`);
    return data;
  },
  grantHeadOfOperations: async (userId: string) => {
    const { data } = await api.post(`/access-management/grant-head-of-operations/${userId}`);
    return data;
  },
  revokeHeadOfOperations: async (userId: string) => {
    const { data } = await api.post(`/access-management/revoke-head-of-operations/${userId}`);
    return data;
  },
  cleanupAllTickets: async () => {
    const { data } = await api.post('/access-management/cleanup-tickets');
    return data;
  },
  migrateEmployeeIds: async () => {
    const { data } = await api.post('/access-management/migrate-employee-ids');
    return data;
  },
  deleteUser: async (userId: string) => {
    const { data } = await api.delete(`/access-management/users/${userId}`);
    return data;
  },
};

export interface Notification {
  id: string;
  userId: string;
  ticketId?: string;
  type: 
    | 'TICKET_CREATED'
    | 'TICKET_ALLOCATED'
    | 'TICKET_REOPENED'
    | 'TICKET_UPDATED'
    | 'STATUS_CHANGED'
    | 'SEVERITY_ESCALATED'
    | 'COMMENT_ADDED'
    | 'TICKET_CLOSED'
    | 'TICKET_COMPLETED'
    | 'PASSWORD_EXPIRY_WARNING';
  title: string;
  message: string;
  isRead: boolean;
  emailSent: boolean;
  createdAt: string;
  readAt?: string;
  ticketTitle?: string;
  ticketDisplayId?: string;
}

export const notificationsAPI = {
  getAll: async (unreadOnly?: boolean, limit?: number) => {
    const params = new URLSearchParams();
    if (unreadOnly) params.append('unreadOnly', 'true');
    if (limit) params.append('limit', limit.toString());
    const { data } = await api.get(`/notifications?${params.toString()}`);
    return data as { notifications: Notification[]; unreadCount: number };
  },
  markAsRead: async (notificationId: string) => {
    const { data } = await api.patch(`/notifications/${notificationId}/read`);
    return data;
  },
  markAllAsRead: async () => {
    const { data } = await api.patch('/notifications/read-all');
    return data;
  },
};

export interface Project {
  id: string;
  name: string;
  description?: string;
  departmentId: string;
  createdById: string;
  status: 'PENDING_APPROVAL' | 'ACTIVE' | 'ARCHIVED';
  createdAt: string;
  updatedAt: string;
  department?: DepartmentEntity;
  createdBy?: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  };
  managers?: Array<{
    id: string;
    managerId: string;
    approvalStatus: string;
    approvedAt?: string;
    firstName: string;
    lastName: string;
    email: string;
    employeeId: string;
  }>;
}

export interface ProjectTeamMember {
  id: string;
  userId: string;
  managerId: string;
  email: string;
  firstName: string;
  lastName: string;
  employeeId: string;
  site?: string;
  departmentId?: string;
  teamId?: string;
}

export const projectsAPI = {
  create: async (projectData: {
    name: string;
    description?: string;
    departmentId: string;
    managerId: string;
  }) => {
    const { data } = await api.post('/projects', projectData);
    return data;
  },
  getAll: async () => {
    const { data } = await api.get('/projects');
    return data as { projects: Project[] };
  },
  getMyProjects: async () => {
    const { data } = await api.get('/projects/my-projects');
    return data as { projects: Project[] };
  },
  getById: async (projectId: string) => {
    const { data } = await api.get(`/projects/${projectId}`);
    return data as { project: Project & { managers?: Array<{
      id: string;
      managerId: string;
      approvalStatus: string;
      approvedAt?: string;
      firstName: string;
      lastName: string;
      email: string;
      employeeId: string;
    }> } };
  },
  update: async (projectId: string, projectData: {
    name?: string;
    description?: string;
    status?: 'ACTIVE' | 'ARCHIVED' | 'PENDING_APPROVAL';
  }) => {
    const { data } = await api.patch(`/projects/${projectId}`, projectData);
    return data;
  },
  assignManager: async (projectId: string, managerId: string) => {
    const { data } = await api.patch(`/projects/${projectId}/assign-manager`, {
      managerId,
    });
    return data;
  },
  getPendingApprovals: async () => {
    const { data } = await api.get('/projects/pending-approvals');
    return data as { projects: Project[] };
  },
  approve: async (projectId: string, approved: boolean, remarks?: string) => {
    const { data } = await api.post(`/projects/${projectId}/approve`, {
      approved,
      remarks,
    });
    return data;
  },
  getTeam: async (projectId: string) => {
    const { data } = await api.get(`/projects/${projectId}/team`);
    return data as { team: ProjectTeamMember[] };
  },
  addTeamMember: async (projectId: string, userId: string) => {
    const { data } = await api.post(`/projects/${projectId}/team`, {
      userId,
    });
    return data;
  },
  removeTeamMember: async (projectId: string, userId: string) => {
    const { data } = await api.delete(`/projects/${projectId}/team/${userId}`);
    return data;
  },
  approveTeamMember: async (projectId: string, userId: string, approved: boolean, remarks?: string) => {
    const { data } = await api.post(`/projects/${projectId}/team/${userId}/approve`, {
      approved,
      remarks,
    });
    return data;
  },
  getPendingTeamRequests: async () => {
    const { data } = await api.get('/projects/team/pending-requests');
    return data as { requests: Array<{
      id: string;
      projectId: string;
      projectName: string;
      projectDescription?: string;
      projectStatus: string;
      managerId: string;
      managerName: string;
      managerEmail: string;
      approvalStatus: string;
      createdAt: string;
    }> };
  },
  getTickets: async (projectId: string) => {
    const { data } = await api.get(`/projects/${projectId}/tickets`);
    return data as { tickets: Ticket[] };
  },
  getSubordinates: async (projectId: string) => {
    const { data } = await api.get(`/projects/${projectId}/subordinates`);
    return data as { subordinates: User[] };
  },
  getManagers: async (projectId: string) => {
    const { data } = await api.get(`/projects/${projectId}/managers`);
    return data as { managers: User[] };
  },
  getManagersByDepartment: async (departmentId: string) => {
    const { data } = await api.get(`/projects/managers-by-department/${departmentId}`);
    return data as { managers: User[] };
  },
};

export interface AuditLog {
  id: string;
  timestamp: string;
  actionType: string;
  actionDescription?: string;  // New field: human-readable description
  entityType: string;
  entityId: string | null;
  entityName?: string | null;  // New field: name/title of entity
  summary: string;  // For backward compatibility (maps to actionDescription)
  details: {
    before: any;
    after: any;
    metadata: any;
  };
  actorId: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  actorName?: string | null;  // New field: name of actor
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  // Legacy fields (maintained for backward compatibility)
  action: string;
  actorUserId?: string;
  before?: any;
  after?: any;
  metadata?: any;
  // Deprecated: environment field removed - unified audit logging across all deployments
  environment?: string;
}

export interface AuditLogsResponse {
  logs: AuditLog[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}

export interface AuditLogsFilters {
  page?: number;
  limit?: number;
  actor_user_id?: string;
  action?: string;
  entity_type?: string;
  entity_id?: string;
  start_date?: string;
  end_date?: string;
  actor_role?: string;
}

export const auditLogsAPI = {
  getLogs: async (filters: AuditLogsFilters = {}) => {
    const params = new URLSearchParams();
    if (filters.page) params.append('page', filters.page.toString());
    if (filters.limit) params.append('limit', filters.limit.toString());
    if (filters.actor_user_id) params.append('actor_user_id', filters.actor_user_id);
    if (filters.action) params.append('action', filters.action);
    if (filters.entity_type) params.append('entity_type', filters.entity_type);
    if (filters.entity_id) params.append('entity_id', filters.entity_id);
    if (filters.start_date) params.append('start_date', filters.start_date);
    if (filters.end_date) params.append('end_date', filters.end_date);
    if (filters.actor_role) params.append('actor_role', filters.actor_role);
    
    const { data } = await api.get(`/audit-logs?${params.toString()}`);
    return data as AuditLogsResponse;
  },
  exportLogs: async (format: 'csv' | 'json', filters: AuditLogsFilters = {}) => {
    try {
      const params = new URLSearchParams();
      params.append('format', format);
      if (filters.actor_user_id) params.append('actor_user_id', filters.actor_user_id);
      if (filters.action) params.append('action', filters.action);
      if (filters.entity_type) params.append('entity_type', filters.entity_type);
      if (filters.entity_id) params.append('entity_id', filters.entity_id);
      if (filters.start_date) params.append('start_date', filters.start_date);
      if (filters.end_date) params.append('end_date', filters.end_date);
      if (filters.actor_role) params.append('actor_role', filters.actor_role);
      
      // Build full URL using the same base URL as axios instance
      const baseURL = resolvedBaseURL || '/api';
      const url = `${baseURL}/audit-logs/export?${params.toString()}`;
      
      // Get auth token the same way axios does
      let token: string | null = null;
      if (typeof window !== 'undefined') {
        token = localStorage.getItem('access_token');
      }
      
      // Use fetch for better blob handling with same auth as axios
      const headers: HeadersInit = {
        'Accept': format === 'csv' ? 'text/csv' : 'application/json',
      };
      
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      
      const response = await fetch(url, {
        method: 'GET',
        headers,
        credentials: 'include', // Same as axios withCredentials: true
      });
      
      if (!response.ok) {
        const errorText = await response.text();
        let errorMessage = 'Failed to download audit logs';
        try {
          const errorJson = JSON.parse(errorText);
          errorMessage = errorJson.detail || errorMessage;
        } catch {
          errorMessage = errorText || errorMessage;
        }
        throw new Error(errorMessage);
      }
      
      // Get blob from response
      const blob = await response.blob();
      
      // Get filename from Content-Disposition header or use default
      const contentDisposition = response.headers.get('content-disposition');
      let filename = `audit-logs-${new Date().toISOString().split('T')[0]}.${format}`;
      if (contentDisposition) {
        const filenameMatch = contentDisposition.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
        if (filenameMatch && filenameMatch[1]) {
          filename = filenameMatch[1].replace(/['"]/g, '');
        }
      }
      
      // Create download link
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(downloadUrl);
    } catch (error: any) {
      console.error('Export error:', error);
      throw error;
    }
  },
};

// Attendance API
export interface AttendanceStatus {
  clockedIn: boolean;
  clockedOut: boolean;
  clockIn: string | null;
  clockOut: string | null;
  status: string | null;
  hoursWorked: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  shift: {
    name: string;
    startTime: string;
    endTime: string;
  } | null;
}

export interface MonthlyAttendanceResponse {
  monthlyData: Array<{
    date: string;
    clockIn: string | null;
    clockOut: string | null;
    status: string;
    hoursWorked: number;
    lateMinutes: number;
    earlyLeaveMinutes: number;
  }>;
  summary: {
    totalDays: number;
    presentDays: number;
    absentDays: number;
    lateDays: number;
    totalHoursWorked: number;
  };
}

export interface RegularizationRequest {
  id: string;
  userId: string;
  date: string;
  requestedClockIn: string | null;
  requestedClockOut: string | null;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  remarks: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

// Productivity API
export interface DailyProductivity {
  date: string;
  firstLoginTime: string | null;
  lastLogoutTime: string | null;
  totalWorkSeconds: number;
  totalBreakSeconds: number;
  breakCount: number;
  totalWorkHours: number;
  totalBreakHours: number;
  currentState: 'WORKING' | 'ON_BREAK' | 'IDLE';
}

export const productivityAPI = {
  getDaily: async (targetDate?: string): Promise<DailyProductivity> => {
    const params = targetDate ? `?target_date=${targetDate}` : '';
    const { data } = await api.get(`/productivity/daily${params}`);
    // Backend returns { success: true, data: {...} }
    return data.data as DailyProductivity;
  },
  ensureWorkSessionActive: async () => {
    const { data } = await api.post('/productivity/session/ensure-active');
    return data;
  },
  getSessionStatus: async () => {
    const { data } = await api.get('/productivity/session/status');
    return data;
  },
};

export const attendanceAPI = {
  getToday: async () => {
    const { data } = await api.get('/attendance/today');
    return data as AttendanceStatus;
  },
  getMonthly: async (year: number, month: number) => {
    const { data } = await api.get(`/attendance/monthly?year=${year}&month=${month}`);
    return data as MonthlyAttendanceResponse;
  },
  checkIn: async () => {
    const { data } = await api.post('/attendance/check-in');
    return data;
  },
  checkOut: async () => {
    const { data } = await api.post('/attendance/check-out');
    return data;
  },
  getApprovals: async () => {
    const { data } = await api.get('/attendance/approvals');
    return data as { requests: RegularizationRequest[]; count: number };
  },
  requestRegularization: async (payload: {
    date: string;
    requestedClockIn?: string;
    requestedClockOut?: string;
    reason: string;
  }) => {
    const { data } = await api.post('/attendance/regularization', payload);
    return data;
  },
  approveRequest: async (requestId: string) => {
    const { data } = await api.post(`/attendance/regularization/${requestId}/approve`);
    return data;
  },
  rejectRequest: async (requestId: string, remarks: string) => {
    const { data } = await api.post(`/attendance/regularization/${requestId}/reject`, { remarks });
    return data;
  },
  getLeaveBalances: async () => {
    const { data } = await api.get('/attendance/leave-balances');
    return data as { leaveBalances: Array<{ type: string; balance: number; used: number }> };
  },
  createLeaveRequest: async (payload: {
    leaveType: string;
    startDate: string;
    endDate: string;
    reason: string;
  }) => {
    const { data } = await api.post('/attendance/leave-requests', payload);
    return data;
  },
};

export default api;

