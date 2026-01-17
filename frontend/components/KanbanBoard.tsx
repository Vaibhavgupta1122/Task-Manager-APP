'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';

// Helper to conditionally log (only in development)
const isDev = process.env.NODE_ENV === 'development';
const devLog = (...args: any[]) => {
  if (isDev) console.log(...args);
};
const devWarn = (...args: any[]) => {
  if (isDev) console.warn(...args);
};
const devError = (...args: any[]) => {
  // Always log errors, even in production
  console.error(...args);
};
import { motion, AnimatePresence } from 'framer-motion';
import { Ticket, ticketsAPI, projectsAPI, Project } from '@/lib/api';
import TicketCard from './TicketCard';
import CreateTicketModal from './CreateTicketModal';
import CreateRecurringTicketModal from './CreateRecurringTicketModal';
import TicketDetailModal from './TicketDetailModal';
import FilterBar from './FilterBar';
import Navbar from './Navbar';
import Sidebar from './Sidebar';
import AnimatedBackground from './ui/AnimatedBackground';
import Card3D from './ui/Card3D';
import Button3D from './ui/Button3D';
import { ChevronDown, Plus, RefreshCw, Filter, Calendar, Repeat } from 'lucide-react';
import { useAuthStore } from '@/lib/store';

const BOARD_STATS = [
  { label: 'Open Tickets', key: 'OPEN' as const, status: 'OPEN' as const },
  { label: 'In Progress', key: 'IN_PROGRESS' as const, status: 'IN_PROGRESS' as const },
  { label: 'In Review', key: 'IN_REVIEW' as const, status: 'IN_REVIEW' as const },
  { label: 'Completed', key: 'COMPLETED' as const, status: 'COMPLETED' as const },
  { label: 'Forwarded', key: 'FORWARDED' as const, status: 'FORWARDED' as const },
  { label: 'Reopened', key: 'REOPENED' as const, status: 'REOPENED' as const },
];

const STATUS_CONFIG: Record<Ticket['status'], { label: string; icon: string; bgColor: string; color: string; borderColor: string }> = {
  OPEN: { label: 'Open', icon: '📋', bgColor: 'bg-slate-500/10', color: 'text-slate-300', borderColor: 'border-slate-500/30' },
  IN_PROGRESS: { label: 'In Progress', icon: '🔨', bgColor: 'bg-blue-500/10', color: 'text-blue-300', borderColor: 'border-blue-500/30' },
  IN_REVIEW: { label: 'In Review', icon: '👀', bgColor: 'bg-purple-500/10', color: 'text-purple-300', borderColor: 'border-purple-500/30' },
  COMPLETED: { label: 'Completed', icon: '✅', bgColor: 'bg-green-500/10', color: 'text-green-300', borderColor: 'border-green-500/30' },
  REOPENED: { label: 'Reopened', icon: '🔄', bgColor: 'bg-orange-500/10', color: 'text-orange-300', borderColor: 'border-orange-500/30' },
  FORWARDED: { label: 'Forwarded', icon: '➡️', bgColor: 'bg-indigo-500/10', color: 'text-indigo-300', borderColor: 'border-indigo-500/30' },
  RECURRING: { label: 'Recurring', icon: '🔁', bgColor: 'bg-cyan-500/10', color: 'text-cyan-300', borderColor: 'border-cyan-500/30' },
};

const SEVERITY_CONFIG: Record<Ticket['severity'], { label: string; icon: string; bgColor: string; color: string }> = {
  P1: { label: 'Critical', icon: '🔴', bgColor: 'bg-red-500/10', color: 'text-red-400' },
  P2: { label: 'High', icon: '🟠', bgColor: 'bg-orange-500/10', color: 'text-orange-400' },
  P3: { label: 'Medium', icon: '🟡', bgColor: 'bg-yellow-500/10', color: 'text-yellow-400' },
  P4: { label: 'Low', icon: '🟢', bgColor: 'bg-green-500/10', color: 'text-green-400' },
};


export default function KanbanBoard() {
  const user = useAuthStore((state) => state.user);
  const roleName = user?.role?.name || '';
  const isCEO = typeof roleName === 'string' && roleName.toLowerCase() === 'ceo';
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [forwardedTicketIds, setForwardedTicketIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showRecurringModal, setShowRecurringModal] = useState(false);
  const [showCreateDropdown, setShowCreateDropdown] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<Ticket['status'] | null>(null);
  const [filters, setFilters] = useState<{
    severity?: string;
    status?: string;
    ownerId?: string;
    search?: string;
    departmentId?: string;
    assignedUserId?: string;
    projectId?: string;
  }>({});
  const [projects, setProjects] = useState<Project[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const hasInitialized = useRef(false);
  const filtersRef = useRef(filters);
  const [viewMode, setViewMode] = useState<'detailed' | 'compact'>('detailed');
  const [expandedStatuses, setExpandedStatuses] = useState<Set<Ticket['status']>>(new Set(['OPEN', 'IN_PROGRESS']));

  // Update ref when filters change
  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);

  const fetchTickets = useCallback(async () => {
    try {
      setLoading(true);
      const currentFilters = filtersRef.current;
      devLog('🔄 Fetching tickets with filters:', currentFilters);
      
      // First, fetch forwarded tickets to get their IDs
      let forwardedIds = new Set<string>();
      let forwardedTickets: Ticket[] = [];
      
      try {
        const forwardedResponse = await ticketsAPI.getForwardedByMe(currentFilters.projectId);
        forwardedTickets = forwardedResponse?.tickets || [];
        forwardedIds = new Set(forwardedTickets.map((t: Ticket) => t.id));
        devLog(`📤 Found ${forwardedIds.size} forwarded tickets:`, Array.from(forwardedIds));
      } catch (forwardedError: any) {
        // Only log error if it's not a 500 error (which we'll fix)
        // 500 errors are logged, but we continue gracefully
        if (forwardedError?.response?.status === 500) {
          devError('❌ Server error fetching forwarded tickets:', forwardedError?.response?.data?.detail || forwardedError?.message);
        } else if (forwardedError?.response?.status !== 404) {
          devWarn('⚠️ Failed to fetch forwarded tickets:', forwardedError?.response?.status || forwardedError?.message);
        }
        // Continue even if forwarded tickets fail - set empty arrays
        forwardedTickets = [];
        forwardedIds = new Set();
      }
      
      // Store forwarded ticket IDs for filtering (update state immediately)
      setForwardedTicketIds(forwardedIds);
      
      // Fetch regular tickets
      const response = await ticketsAPI.getAll(currentFilters);
      devLog('📦 API Response:', response);
      let fetchedTickets = response?.tickets || response || [];
      
      devLog(`📋 Regular tickets before filtering: ${fetchedTickets.length}`);
      
      // CRITICAL: Only remove forwarded tickets from regular tickets if current user is the FORWARDER
      // Receivers should see forwarded tickets in their regular columns (OPEN, IN_PROGRESS, etc.)
      // Forwarders should see them in the "Forwarded" column
      // So we only filter out tickets that the current user forwarded (not tickets they received)
      fetchedTickets = fetchedTickets.filter((t: Ticket) => {
        const isForwardedByMe = forwardedIds.has(t.id);
        if (isForwardedByMe) {
          devLog(`🚫 Filtering out ticket I forwarded from regular list: ${t.id} - ${t.title}`);
        }
        return !isForwardedByMe;
      });
      
      devLog(`📋 Regular tickets after filtering: ${fetchedTickets.length}`);
      
      // Add forwarded tickets with FORWARDED status (these are tickets the current user forwarded)
      // These will appear in the "Forwarded" column for the forwarder
      // The receiver will see them in their regular columns via the regular tickets API
      const forwardedTicketsWithStatus = forwardedTickets.map((ticket: Ticket) => ({
        ...ticket,
        status: 'FORWARDED' as const,
      }));
      
      // Combine: regular tickets + forwarded tickets
      // Regular tickets include tickets received by the current user (they'll show in OPEN, IN_PROGRESS, etc.)
      // Forwarded tickets are tickets the current user forwarded (they'll show in FORWARDED column)
      const allTickets = [...fetchedTickets, ...forwardedTicketsWithStatus];
      
      devLog(`✅ Received ${allTickets.length} total tickets (${fetchedTickets.length} regular + ${forwardedTicketsWithStatus.length} forwarded)`);
      
      // Debug: Log tickets by status for troubleshooting
      const ticketsByStatus = {
        OPEN: allTickets.filter((t: Ticket) => t.status === 'OPEN'),
        IN_PROGRESS: allTickets.filter((t: Ticket) => t.status === 'IN_PROGRESS'),
        FORWARDED: allTickets.filter((t: Ticket) => t.status === 'FORWARDED'),
      };
      devLog(`📊 Ticket distribution:`, {
        OPEN: ticketsByStatus.OPEN.length,
        IN_PROGRESS: ticketsByStatus.IN_PROGRESS.length,
        FORWARDED: ticketsByStatus.FORWARDED.length,
      });
      
      // Debug: Log OPEN tickets to see if forwarded tickets are included
      if (ticketsByStatus.OPEN.length > 0) {
        devLog(`📋 OPEN tickets:`, ticketsByStatus.OPEN.map((t: Ticket) => ({
          id: t.id,
          title: t.title,
          currentAssigneeId: t.currentAssigneeId,
          assignedUserId: t.assignedUserId,
          isForwarded: forwardedIds.has(t.id)
        })));
      }
      
      setTickets(allTickets);
      
      // Extract project name from tickets if we have a saved project ID but no name
      const savedProjectId = localStorage.getItem('board_selected_project_id');
      const savedProjectName = localStorage.getItem('board_selected_project_name');
      if (savedProjectId && !savedProjectName) {
        // Look for a ticket with this project ID
        const ticketWithProject = allTickets.find((t: Ticket) => 
          t.project?.id === savedProjectId && t.project?.name
        );
        if (ticketWithProject?.project?.name) {
          console.log('✅ Found project name from ticket:', ticketWithProject.project.name);
          localStorage.setItem('board_selected_project_name', ticketWithProject.project.name);
        }
      }
    } catch (error: any) {
      devError('❌ Failed to fetch tickets:', error);
      if (isDev) {
        devError('Error details:', {
          message: error.message,
          status: error.response?.status,
          data: error.response?.data,
          url: error.config?.url,
        });
      }
      // Show user-friendly error message
      if (error.response?.status === 405) {
        devError('🔴 405 Method Not Allowed - check backend route configuration');
      }
      // Set empty array on error to prevent UI breakage
      setTickets([]);
      setForwardedTicketIds(new Set());
    } finally {
      setLoading(false);
    }
  }, []);


  // Memoize filters to prevent unnecessary re-renders
  const filtersString = useMemo(() => JSON.stringify(filters), [
    filters.severity,
    filters.status,
    filters.ownerId,
    filters.search,
    filters.departmentId,
    filters.assignedUserId,
    filters.projectId,
  ]);

  // Initial load on mount (only once)
  useEffect(() => {
    if (hasInitialized.current) return;
    hasInitialized.current = true;
    
    // Load selected project from localStorage first
    const savedProjectId = localStorage.getItem('board_selected_project_id');
    if (savedProjectId) {
      setSelectedProjectId(savedProjectId);
      setFilters((prev) => {
        if (prev.projectId === savedProjectId) return prev;
        return { ...prev, projectId: savedProjectId };
      });
    }
    
    loadProjects();
    // Initial fetch will happen after projects load via filters useEffect
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounce ticket fetching to prevent constant refreshes
  // Only trigger when filters actually change (using stringified version)
  useEffect(() => {
    // Skip if not initialized yet
    if (!hasInitialized.current) return;
    
    const timeoutId = setTimeout(() => {
      fetchTickets();
    }, 500); // Increased debounce to 500ms

    return () => clearTimeout(timeoutId);
  }, [filtersString, fetchTickets]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowCreateDropdown(false);
      }
    };

    if (showCreateDropdown) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }
  }, [showCreateDropdown]);

  const loadProjects = async () => {
    try {
      setLoadingProjects(true);
      const response = await projectsAPI.getMyProjects();
      const projectsList = response.projects || [];
      console.log('📦 Loaded projects:', projectsList.length, projectsList.map((p: Project) => ({ id: p.id, name: p.name, status: p.status })));
      setProjects(projectsList);
      
      // Only auto-select first project if:
      // 1. No project is currently selected
      // 2. No saved project in localStorage
      // 3. User has projects available
      const savedProjectId = localStorage.getItem('board_selected_project_id');
      if (!selectedProjectId && !savedProjectId && response.projects && response.projects.length > 0) {
        const firstProject = response.projects[0];
        setSelectedProjectId(firstProject.id);
        setFilters((prev) => ({ ...prev, projectId: firstProject.id }));
        localStorage.setItem('board_selected_project_id', firstProject.id);
        if (firstProject.name) {
          localStorage.setItem('board_selected_project_name', firstProject.name);
        }
      } else if (savedProjectId && !selectedProjectId) {
        // Restore saved project if it exists
        setSelectedProjectId(savedProjectId);
        setFilters((prev) => ({ ...prev, projectId: savedProjectId }));
        // Try to restore project name from projects list, or keep existing localStorage value
        const savedProject = response.projects?.find(p => p.id === savedProjectId);
        if (savedProject?.name) {
          localStorage.setItem('board_selected_project_name', savedProject.name);
        } else {
          // If project not in accessible list, try multiple fallback methods
          // Method 1: Try to fetch name directly (might fail with 403, but worth trying)
          projectsAPI.getById(savedProjectId).then(({ project }) => {
            if (project?.name) {
              localStorage.setItem('board_selected_project_name', project.name);
            }
          }).catch(() => {
            // Method 2: If fetch fails, try to get project name from tickets
            // This works even if user doesn't have direct project access
            // The tickets will be loaded later, and we'll check them there
            // For now, just log that we'll try tickets as fallback
            console.log('Project not accessible, will try to get name from tickets if available');
          });
        }
      }
    } catch (error) {
      devError('Failed to load projects:', error);
      setProjects([]);
    } finally {
      setLoadingProjects(false);
    }
  };

  const handleProjectChange = useCallback((projectId: string) => {
    // Only update if projectId actually changed
    if (filtersRef.current.projectId === projectId) return;
    
    // Update state immediately to prevent dropdown from disappearing
    setSelectedProjectId(projectId);
    // Update filters (this will trigger debounced fetch)
    setFilters((prev) => {
      // Only update if projectId actually changed
      if (prev.projectId === projectId) return prev;
      return { ...prev, projectId: projectId || undefined };
    });
    // Save to localStorage (both ID and name if available)
    if (projectId) {
      localStorage.setItem('board_selected_project_id', projectId);
      // Also save project name if we have it in the projects list
      const selectedProject = projects.find(p => p.id === projectId);
      if (selectedProject?.name) {
        localStorage.setItem('board_selected_project_name', selectedProject.name);
      } else {
        // If project name not in list, try to get it from the dropdown option text
        // The dropdown shows project.name, so we can extract it from the DOM if needed
        // But for now, try to fetch it asynchronously
        projectsAPI.getById(projectId).then(({ project }) => {
          if (project?.name) {
            localStorage.setItem('board_selected_project_name', project.name);
          }
        }).catch(() => {
          // If fetch fails (403), keep existing localStorage value or leave empty
          // The modal will handle the fallback
        });
      }
    } else {
      localStorage.removeItem('board_selected_project_id');
      localStorage.removeItem('board_selected_project_name');
    }
  }, [projects]);

  // ENTERPRISE WORKFLOW VALIDATION: Define allowed status transitions
  const isValidStatusTransition = (currentStatus: Ticket['status'], newStatus: Ticket['status']): { valid: boolean; reason?: string } => {
    // FORWARDED column is read-only - cannot change status from FORWARDED
    if (currentStatus === 'FORWARDED') {
      return {
        valid: false,
        reason: 'Forwarded tickets cannot be moved. They are read-only in the Forwarded column.'
      };
    }
    
    // Cannot move tickets TO FORWARDED status (it's set automatically when forwarding)
    if (newStatus === 'FORWARDED') {
      return {
        valid: false,
        reason: 'Cannot manually set ticket status to FORWARDED. This status is set automatically when forwarding tickets.'
      };
    }
    
    const allowedTransitions: Record<Ticket['status'], Ticket['status'][]> = {
      'OPEN': ['IN_PROGRESS', 'REOPENED'],
      'IN_PROGRESS': ['OPEN', 'IN_REVIEW', 'REOPENED'],
      'IN_REVIEW': ['IN_PROGRESS', 'COMPLETED', 'REOPENED'],
      'COMPLETED': ['REOPENED'],
      'REOPENED': ['IN_PROGRESS', 'OPEN'],
      'FORWARDED': [], // No transitions allowed from FORWARDED
      'RECURRING': [] // No transitions allowed from RECURRING
    };

    const allowed = allowedTransitions[currentStatus]?.includes(newStatus) ?? false;
    
    if (!allowed) {
      return {
        valid: false,
        reason: `Invalid workflow transition: ${currentStatus} → ${newStatus}. Allowed transitions: ${allowedTransitions[currentStatus]?.join(', ') || 'none'}`
      };
    }

    // Resolution is optional - checking happens outside the app
    // If resolution is not satisfactory, creator can reopen the ticket

    return { valid: true };
  };

  const handleStatusChange = async (ticketId: string, newStatus: Ticket['status'], ticket?: Ticket) => {
    const ticketToUpdate = ticket || tickets.find((t) => t.id === ticketId);
    if (!ticketToUpdate || ticketToUpdate.status === newStatus) return;

    // Check if user is the assignee
    if (!isTicketAssignee(ticketToUpdate)) {
      alert('⚠️ Access Denied: Only the ticket assignee can change the status.');
      return;
    }

    // ENTERPRISE WORKFLOW VALIDATION: Validate transition before allowing
    const validation = isValidStatusTransition(ticketToUpdate.status, newStatus);
    if (!validation.valid) {
      alert(`❌ ${validation.reason || 'Invalid status transition'}`);
      return;
    }

    // Resolution is optional - checking happens outside the app
    // If resolution is not satisfactory, creator can reopen the ticket
    // No need to check for resolution before completing

    const snapshot = tickets.map((entry) => ({ ...entry }));

    // Optimistic update
    setTickets((current) =>
      current.map((entry) => (entry.id === ticketId ? { ...entry, status: newStatus } : entry))
    );

    // Dispatch event to refresh goal widget when ticket status changes
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ticketStatusChanged', { 
        detail: { ticketId, oldStatus: ticketToUpdate.status, newStatus } 
      }));
    }

    try {
      const { ticket: updatedTicket } = await ticketsAPI.updateStatus(ticketId, newStatus);
      setTickets((current) =>
        current.map((entry) => (entry.id === updatedTicket.id ? { ...entry, ...updatedTicket } : entry))
      );
      
      // Dispatch event to refresh goal widget when ticket status changes
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ticketStatusChanged', { 
          detail: { ticketId, oldStatus: ticketToUpdate.status, newStatus } 
        }));
      }
    } catch (error: any) {
      devError('Failed to update ticket status:', error);
      // Show user-friendly error message
      const errorMsg = error.response?.data?.detail || error.message || 'Failed to update ticket status';
      alert(`❌ ${errorMsg}`);
      setTickets(snapshot);
    }
  };

  const isTicketAssignee = (ticket: Ticket): boolean => {
    if (!user) return false;
    return (
      ticket.currentAssignee?.id === user.id ||
      ticket.assignedUser?.id === user.id ||
      ticket.assignedUserId === user.id ||
      ticket.currentAssigneeId === user.id
    );
  };

  const toggleStatus = (status: Ticket['status']) => {
    setExpandedStatuses((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(status)) {
        newSet.delete(status);
      } else {
        newSet.add(status);
      }
      return newSet;
    });
  };

  const handleStatusFilterClick = (status: Ticket['status']) => {
    if (selectedStatusFilter === status) {
      // If clicking the same filter, deselect it
      setSelectedStatusFilter(null);
    } else {
      setSelectedStatusFilter(status);
    }
  };

  const getFilteredTickets = () => {
    let filtered = tickets;

    // Apply status filter if selected
    if (selectedStatusFilter) {
      if (selectedStatusFilter === 'FORWARDED') {
        filtered = filtered.filter((ticket) => ticket.status === 'FORWARDED');
      } else {
        // For other statuses, exclude tickets that the CURRENT USER forwarded
        filtered = filtered.filter((ticket) => {
          if (forwardedTicketIds.has(ticket.id)) {
            return false;
          }
          return ticket.status === selectedStatusFilter;
        });
      }
    } else {
      // If no status filter, exclude forwarded tickets from regular view
      // (they can be viewed by selecting the FORWARDED filter)
      filtered = filtered.filter((ticket) => {
        // Don't show tickets that the current user forwarded unless viewing all
        return !forwardedTicketIds.has(ticket.id) || ticket.status !== 'FORWARDED';
      });
    }

    return filtered;
  };

  const stats = useMemo(() => {
    const getTicketsByStatus = (status: Ticket['status']) => {
      if (status === 'FORWARDED') {
        // For FORWARDED, show only tickets with FORWARDED status (tickets the current user forwarded)
        return tickets.filter((ticket) => ticket.status === 'FORWARDED');
      }
      // For other statuses, exclude tickets that the CURRENT USER forwarded
      // (they appear in FORWARDED column instead)
      return tickets.filter((ticket) => {
        // If this ticket was forwarded BY the current user, don't count it in regular statuses
        if (forwardedTicketIds.has(ticket.id)) {
          return false;
        }
        // Count tickets matching the status (including tickets forwarded TO the current user)
        return ticket.status === status;
      });
    };

    // Always use local ticket counts (not analytics) to ensure accuracy
    // Analytics might include forwarded tickets in wrong counts
    return BOARD_STATS.map((stat) => ({
      ...stat,
      value: getTicketsByStatus(stat.status).length,
    }));
  }, [tickets, forwardedTicketIds]);

  const boardContent = (
    <div className="relative flex min-h-screen w-full bg-[var(--bg-base)] text-[var(--text-primary)] transition-colors">
      <AnimatedBackground />
      <Sidebar />
      <div className="relative z-10 flex flex-1 flex-col">
        <Navbar
          searchTerm={filters.search || ''}
          onSearchChange={(value) =>
            setFilters((prev) => ({
              ...prev,
              search: value ? value : undefined,
            }))
          }
          onQuickOpen={(ticketId) => {
            console.log('🎫 Quick opening ticket:', ticketId);
            if (!ticketId || ticketId.trim() === '') {
              console.error('❌ Invalid ticket ID for quick open');
              return;
            }
            setSelectedTicket({ id: ticketId } as Ticket);
          }}
        />

        <main className="relative flex-1 overflow-x-hidden pb-10">

          <div className="relative z-10 flex flex-col gap-6">
            <section className="px-4 pb-3 pt-8 lg:px-8">
              <div className="flex flex-wrap items-center justify-between gap-6 mb-8">
                <div className="space-y-3 flex-1">
                  <motion.div
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.1, type: 'spring', stiffness: 200 }}
                    className="flex items-center gap-3"
                  >
                    <div className="h-1 w-12 bg-gradient-to-r from-primary-600 to-accent-500 rounded-full"></div>
                    <motion.p 
                      className="text-xs font-bold uppercase tracking-[0.4em] text-[var(--text-muted)]"
                    >
                      Mission Control
                    </motion.p>
                  </motion.div>
                  <motion.h2 
                    className="text-4xl font-extrabold bg-gradient-to-r from-primary-600 via-primary-500 to-accent-500 bg-clip-text text-transparent lg:text-5xl"
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.15, type: 'spring', stiffness: 200 }}
                  >
                    Operations Board
                  </motion.h2>
                  <motion.p 
                    className="text-base text-[var(--text-secondary)] max-w-2xl leading-relaxed"
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.2, type: 'spring', stiffness: 200 }}
                  >
                    Keep priorities visible and empower teams with live workflow intelligence.
                  </motion.p>
                </div>
                <motion.div 
                  className="flex flex-wrap items-center gap-3"
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.25 }}
                >
                  {/* Project Selector Dropdown */}
                  {!loadingProjects && projects.length > 0 && (
                    <div className="relative">
                      <select
                        value={selectedProjectId || ''}
                        onChange={(e) => {
                          e.stopPropagation(); // Prevent event bubbling
                          const selectedProjectId = e.target.value;
                          // Extract project name from the selected option text
                          const selectedOption = e.target.options[e.target.selectedIndex];
                          const projectNameFromOption = selectedOption?.text || '';
                          // Save project name immediately from dropdown option
                          if (selectedProjectId && projectNameFromOption) {
                            localStorage.setItem('board_selected_project_name', projectNameFromOption);
                          }
                          handleProjectChange(selectedProjectId);
                        }}
                        onFocus={(e) => e.stopPropagation()} // Prevent losing focus
                        className="appearance-none bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl px-4 py-2.5 pr-10 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none cursor-pointer hover:border-primary-400/50 transition-colors z-10"
                        style={{ minWidth: '200px' }}
                        disabled={loadingProjects}
                      >
                        <option value="">All Projects</option>
                        {[...projects].sort((a, b) => a.name.localeCompare(b.name)).map((project) => (
                          <option key={project.id} value={project.id}>
                            {project.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)] pointer-events-none z-0" />
                    </div>
                  )}
                  {loadingProjects && (
                    <div className="px-4 py-2.5 text-sm text-[var(--text-muted)] bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl">
                      Loading projects...
                    </div>
                  )}
                  <div className="relative" ref={dropdownRef}>
                    <Button3D
                      onClick={(e) => {
                        const target = e.target as HTMLElement;
                        const button = e.currentTarget;
                        const rect = button.getBoundingClientRect();
                        const clickX = e.clientX - rect.left;
                        const buttonWidth = rect.width;
                        
                        // Check if click was on the chevron area (right 20% of button)
                        // Or if clicked directly on chevron element
                        const isChevronClick = target.closest('.chevron-area') || 
                                               target.closest('svg')?.parentElement?.classList.contains('chevron-area') ||
                                               clickX > buttonWidth * 0.8;
                        
                        if (isChevronClick) {
                          e.stopPropagation();
                          setShowCreateDropdown(!showCreateDropdown);
                        } else {
                          setShowCreateModal(true);
                        }
                      }}
                      variant="primary"
                      className="group relative"
                    >
                      <div className="flex items-center justify-center">
                        <Plus className="w-4 h-4 mr-2 group-hover:rotate-90 transition-transform duration-300" />
                        <span>Create Ticket</span>
                        <span className="ml-2 pl-2 border-l border-white/30 chevron-area cursor-pointer hover:opacity-80 transition-opacity flex items-center">
                          <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${showCreateDropdown ? 'rotate-180' : ''}`} />
                        </span>
                      </div>
                    </Button3D>
                    <AnimatePresence>
                      {showCreateDropdown && (
                        <motion.div
                          initial={{ opacity: 0, y: -10, scale: 0.95 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -10, scale: 0.95 }}
                          transition={{ duration: 0.15 }}
                          className="absolute top-full right-0 mt-2 w-64 bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl shadow-xl z-50 overflow-hidden backdrop-blur-sm"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setShowRecurringModal(true);
                              setShowCreateDropdown(false);
                            }}
                            className="w-full px-4 py-3.5 text-left hover:bg-[var(--bg-muted)] transition-all duration-150 flex items-center gap-3 group/item"
                          >
                            <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-blue-500/10 group-hover/item:bg-blue-500/20 transition-colors">
                              <Repeat className="w-4 h-4 text-blue-500" />
                            </div>
                            <div className="flex-1">
                              <span className="text-sm font-semibold text-[var(--text-primary)] block">Create Recurring Ticket</span>
                              <span className="text-xs text-[var(--text-secondary)]">Automated task generation</span>
                            </div>
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                  <Button3D
                    onClick={fetchTickets}
                    variant="secondary"
                    className="group"
                  >
                    <RefreshCw className="w-4 h-4 mr-2 group-hover:rotate-180 transition-transform duration-500" />
                    Refresh
                  </Button3D>
                </motion.div>
              </div>

              <div className="mt-10">
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.3 }}
                  className="mb-4"
                >
                  <p className="text-xs font-semibold uppercase tracking-[0.3em] text-[var(--text-muted)] mb-6">
                    Status Overview
                  </p>
                </motion.div>
                <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6 lg:gap-5">
                  {stats.map((stat, index) => {
                    const isActive = selectedStatusFilter === stat.status;
                    return (
                      <motion.div
                        key={stat.label}
                        layout
                        initial={{ opacity: 0, y: 20, scale: 0.9 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{
                          delay: index * 0.06,
                          type: 'spring',
                          stiffness: 400,
                          damping: 30,
                        }}
                        whileHover={{ y: -4 }}
                      >
                        <Card3D intensity={15}>
                          <button
                            onClick={() => handleStatusFilterClick(stat.status)}
                            className={`group relative w-full rounded-2xl border-2 overflow-hidden transition-all duration-300 text-left ${
                              isActive 
                                ? 'border-primary-400/60 bg-gradient-to-br from-primary-500/20 via-primary-500/10 to-transparent shadow-lg shadow-primary-500/20' 
                                : 'border-white/10 bg-gradient-to-br from-[var(--bg-card)]/95 via-[var(--bg-card)]/90 to-[var(--bg-card)]/80 backdrop-blur-xl hover:border-primary-300/40 hover:bg-gradient-to-br hover:from-primary-500/10 hover:via-primary-500/5 hover:to-transparent'
                            }`}
                          >
                            {/* Animated background gradient on hover */}
                            <div className={`absolute inset-0 bg-gradient-to-br from-primary-500/0 via-primary-500/0 to-accent-500/0 transition-all duration-500 group-hover:from-primary-500/10 group-hover:via-primary-500/5 group-hover:to-accent-500/10 ${isActive ? 'from-primary-500/20 via-primary-500/10 to-accent-500/20' : ''}`}></div>
                            
                            <div className="relative p-6">
                              <p className="text-[10px] uppercase tracking-[0.2em] text-[var(--text-muted)] mb-4 font-semibold opacity-80 group-hover:opacity-100 transition-opacity">
                                {stat.label}
                              </p>
                              <motion.div
                                className="flex items-baseline gap-2"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                transition={{ delay: index * 0.06 + 0.2 }}
                              >
                                <motion.p
                                  className="text-4xl font-extrabold bg-gradient-to-r from-primary-600 via-primary-500 to-accent-500 bg-clip-text text-transparent"
                                  animate={isActive ? { scale: [1, 1.05, 1] } : {}}
                                  transition={{ duration: 0.3 }}
                                >
                                  {stat.value}
                                </motion.p>
                                {isActive && (
                                  <motion.div
                                    initial={{ scale: 0, opacity: 0 }}
                                    animate={{ scale: 1, opacity: 1 }}
                                    className="h-2 w-2 rounded-full bg-primary-500"
                                  />
                                )}
                              </motion.div>
                            </div>
                            
                            {/* Active indicator bar */}
                            {isActive && (
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: '100%' }}
                                className="absolute bottom-0 left-0 h-1 bg-gradient-to-r from-primary-500 to-accent-500"
                              />
                            )}
                          </button>
                        </Card3D>
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            </section>

            <FilterBar filters={filters} onFiltersChange={setFilters} />

            <section className="px-4 pb-8 pt-6 lg:px-8">
              <motion.div 
                className="mb-8 flex items-center justify-between"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.4 }}
              >
                <div className="flex items-center gap-4">
                  <div>
                    <h3 className="text-2xl font-bold text-[var(--text-primary)] flex items-center gap-3">
                      {selectedStatusFilter 
                        ? `${BOARD_STATS.find(s => s.status === selectedStatusFilter)?.label || 'Filtered'} Tickets`
                        : 'All Tickets'}
                      {selectedStatusFilter && (
                        <motion.span
                          initial={{ scale: 0 }}
                          animate={{ scale: 1 }}
                          className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-primary-500/20 text-primary-500 text-xs font-bold"
                        >
                          {getFilteredTickets().length}
                        </motion.span>
                      )}
                    </h3>
                    <p className="text-sm text-[var(--text-secondary)] mt-2 flex items-center gap-2">
                      <span className="h-1.5 w-1.5 rounded-full bg-primary-500/60"></span>
                      Showing {getFilteredTickets().length} ticket{getFilteredTickets().length !== 1 ? 's' : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {selectedStatusFilter && (
                    <motion.button
                      initial={{ opacity: 0, x: 10 }}
                      animate={{ opacity: 1, x: 0 }}
                      onClick={() => setSelectedStatusFilter(null)}
                      className="px-4 py-2 rounded-xl text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-muted)]/50 transition-all border border-transparent hover:border-[var(--border-soft)]"
                    >
                      Clear filter
                    </motion.button>
                  )}
                  <motion.div 
                    className="flex items-center gap-2 bg-[var(--bg-card)]/50 border border-[var(--border-soft)] rounded-xl p-1"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.45 }}
                  >
                    <button
                      onClick={() => setViewMode('detailed')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                        viewMode === 'detailed'
                          ? 'bg-primary-500/20 text-primary-400 shadow-sm'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-muted)]/30'
                      }`}
                    >
                      📝 Detailed
                    </button>
                    <button
                      onClick={() => setViewMode('compact')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                        viewMode === 'compact'
                          ? 'bg-primary-500/20 text-primary-400 shadow-sm'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-muted)]/30'
                      }`}
                    >
                      📊 Compact
                    </button>
                  </motion.div>
                </div>
              </motion.div>

              <div className="space-y-4">
                <AnimatePresence mode="wait">
                  {getFilteredTickets().length > 0 ? (
                    selectedStatusFilter ? (
                      // Single status view
                      <div className="space-y-3">
                        {getFilteredTickets().map((ticket, index) => (
                          <motion.div
                            key={ticket.id}
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -10 }}
                            transition={{ delay: index * 0.03 }}
                            className="rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)]/80 backdrop-blur-sm hover:bg-[var(--bg-card)] transition-all cursor-pointer overflow-hidden hover:border-primary-500/30"
                            onClick={() => setSelectedTicket(ticket)}
                          >
                            {viewMode === 'detailed' ? (
                              // Detailed View
                              <div className="p-6">
                                <div className="flex items-start justify-between gap-4 mb-4">
                                  <div className="flex-1">
                                    <h4 className="text-lg font-semibold text-[var(--text-primary)] mb-2 line-clamp-2">
                                      {ticket.title}
                                    </h4>
                                    {ticket.description && (
                                      <p className="text-sm text-[var(--text-secondary)] line-clamp-2 mb-3">
                                        {ticket.description}
                                      </p>
                                    )}
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-3 text-sm">
                                  <div className={`px-3 py-1.5 rounded-lg font-medium ${SEVERITY_CONFIG[ticket.severity]?.bgColor || ''} ${SEVERITY_CONFIG[ticket.severity]?.color || ''}`}>
                                    {SEVERITY_CONFIG[ticket.severity]?.icon || ''} {SEVERITY_CONFIG[ticket.severity]?.label || ticket.severity}
                                  </div>
                                  {ticket.currentAssignee && (
                                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-muted)]/50">
                                      <span className="text-[var(--text-muted)]">Assignee:</span>
                                      <span className="text-[var(--text-primary)] font-medium">
                                        {ticket.currentAssignee.firstName} {ticket.currentAssignee.lastName}
                                      </span>
                                    </div>
                                  )}
                                  {ticket.project && (
                                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-muted)]/50">
                                      <span className="text-[var(--text-muted)]">Project:</span>
                                      <span className="text-[var(--text-primary)] font-medium">{ticket.project.name}</span>
                                    </div>
                                  )}
                                  <div className="ml-auto">
                                    {isTicketAssignee(ticket) ? (
                                      <select
                                        value={ticket.status}
                                        onChange={(e) => {
                                          e.stopPropagation();
                                          handleStatusChange(ticket.id, e.target.value as Ticket['status'], ticket);
                                        }}
                                        onClick={(e) => e.stopPropagation()}
                                        className={`px-3 py-1.5 rounded-lg text-sm font-medium ${STATUS_CONFIG[ticket.status]?.bgColor || ''} ${STATUS_CONFIG[ticket.status]?.color || ''} border ${STATUS_CONFIG[ticket.status]?.borderColor || ''} cursor-pointer hover:opacity-80 transition-opacity`}
                                      >
                                        {Object.entries(STATUS_CONFIG).filter(([key]) => key !== 'RECURRING').map(([status, config]) => (
                                          <option key={status} value={status}>{config.icon} {config.label}</option>
                                        ))}
                                      </select>
                                    ) : (
                                      <div
                                        className={`px-3 py-1.5 rounded-lg text-sm font-medium ${STATUS_CONFIG[ticket.status]?.bgColor || ''} ${STATUS_CONFIG[ticket.status]?.color || ''} border ${STATUS_CONFIG[ticket.status]?.borderColor || ''} cursor-not-allowed opacity-70`}
                                        title="Only the assignee can change status"
                                      >
                                        {STATUS_CONFIG[ticket.status]?.icon || ''} {STATUS_CONFIG[ticket.status]?.label || ticket.status}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            ) : (
                              // Compact View
                              <div className="p-4">
                                <div className="flex items-center justify-between gap-4">
                                  <div className="flex-1 min-w-0">
                                    <h4 className="text-base font-semibold text-[var(--text-primary)] truncate mb-1">
                                      {ticket.title}
                                    </h4>
                                  </div>
                                  <div className="flex items-center gap-3 text-sm flex-shrink-0">
                                    <div className={`px-2.5 py-1 rounded-lg text-xs font-medium ${SEVERITY_CONFIG[ticket.severity]?.bgColor || ''} ${SEVERITY_CONFIG[ticket.severity]?.color || ''}`}>
                                      {SEVERITY_CONFIG[ticket.severity]?.icon || ''} {ticket.severity}
                                    </div>
                                    <span className="text-[var(--text-secondary)] text-xs">
                                      {ticket.currentAssignee?.firstName || 'Unassigned'}
                                    </span>
                                    {isTicketAssignee(ticket) ? (
                                      <select
                                        value={ticket.status}
                                        onChange={(e) => {
                                          e.stopPropagation();
                                          handleStatusChange(ticket.id, e.target.value as Ticket['status'], ticket);
                                        }}
                                        onClick={(e) => e.stopPropagation()}
                                        className={`px-2.5 py-1 rounded-lg text-xs font-medium ${STATUS_CONFIG[ticket.status]?.bgColor || ''} ${STATUS_CONFIG[ticket.status]?.color || ''} border ${STATUS_CONFIG[ticket.status]?.borderColor || ''} cursor-pointer`}
                                      >
                                        {Object.entries(STATUS_CONFIG).filter(([key]) => key !== 'RECURRING').map(([status, config]) => (
                                          <option key={status} value={status}>{config.label}</option>
                                        ))}
                                      </select>
                                    ) : (
                                      <div
                                        className={`px-2.5 py-1 rounded-lg text-xs font-medium ${STATUS_CONFIG[ticket.status]?.bgColor || ''} ${STATUS_CONFIG[ticket.status]?.color || ''} border ${STATUS_CONFIG[ticket.status]?.borderColor || ''} cursor-not-allowed opacity-70`}
                                        title="Only the assignee can change status"
                                      >
                                        {STATUS_CONFIG[ticket.status]?.label || ticket.status}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            )}
                          </motion.div>
                        ))}
                      </div>
                    ) : (
                      // Grouped by status view
                      <div className="space-y-4">
                        {BOARD_STATS.filter(stat => {
                          const ticketsInStatus = getFilteredTickets().filter(t => t.status === stat.status);
                          return ticketsInStatus.length > 0;
                        }).map((stat, statIndex) => {
                          const statusTickets = getFilteredTickets().filter(t => t.status === stat.status);
                          const config = STATUS_CONFIG[stat.status];
                          const isExpanded = expandedStatuses.has(stat.status);

                          return (
                            <motion.div
                              key={stat.status}
                              initial={{ opacity: 0, y: 20 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: statIndex * 0.05 }}
                              className="rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)]/50 backdrop-blur-sm overflow-hidden"
                            >
                              <button
                                onClick={() => toggleStatus(stat.status)}
                                className="w-full px-6 py-4 flex items-center justify-between hover:bg-[var(--bg-muted)]/30 transition-colors"
                              >
                                <div className="flex items-center gap-4">
                                  <span className="text-2xl">{config.icon}</span>
                                  <div className="text-left">
                                    <h4 className="text-lg font-semibold text-[var(--text-primary)]">{config.label}</h4>
                                    <p className="text-sm text-[var(--text-secondary)]">{statusTickets.length} ticket{statusTickets.length !== 1 ? 's' : ''}</p>
                                  </div>
                                </div>
                                <motion.div
                                  animate={{ rotate: isExpanded ? 180 : 0 }}
                                  transition={{ duration: 0.2 }}
                                >
                                  <ChevronDown className="w-5 h-5 text-[var(--text-muted)]" />
                                </motion.div>
                              </button>

                              <AnimatePresence>
                                {isExpanded && (
                                  <motion.div
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{ height: 'auto', opacity: 1 }}
                                    exit={{ height: 0, opacity: 0 }}
                                    transition={{ duration: 0.2 }}
                                    className="border-t border-[var(--border-soft)]"
                                  >
                                    <div className="p-4 space-y-3">
                                      {statusTickets.map((ticket, ticketIndex) => (
                                        <motion.div
                                          key={ticket.id}
                                          initial={{ opacity: 0, x: -20 }}
                                          animate={{ opacity: 1, x: 0 }}
                                          transition={{ delay: ticketIndex * 0.02 }}
                                          className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-base)]/50 hover:bg-[var(--bg-card)] transition-all cursor-pointer overflow-hidden hover:border-primary-500/30"
                                          onClick={() => setSelectedTicket(ticket)}
                                        >
                                          {viewMode === 'detailed' ? (
                                            <div className="p-5">
                                              <div className="flex items-start justify-between gap-4 mb-4">
                                                <div className="flex-1">
                                                  <h5 className="text-base font-semibold text-[var(--text-primary)] mb-2 line-clamp-2">
                                                    {ticket.title}
                                                  </h5>
                                                  {ticket.description && (
                                                    <p className="text-sm text-[var(--text-secondary)] line-clamp-2">
                                                      {ticket.description}
                                                    </p>
                                                  )}
                                                </div>
                                              </div>
                                              <div className="flex flex-wrap items-center gap-3 text-sm">
                                                <div className={`px-3 py-1.5 rounded-lg font-medium ${SEVERITY_CONFIG[ticket.severity]?.bgColor || ''} ${SEVERITY_CONFIG[ticket.severity]?.color || ''}`}>
                                                  {SEVERITY_CONFIG[ticket.severity]?.icon || ''} {SEVERITY_CONFIG[ticket.severity]?.label || ticket.severity}
                                                </div>
                                                {ticket.currentAssignee && (
                                                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-muted)]/50">
                                                    <span className="text-[var(--text-muted)]">👤</span>
                                                    <span className="text-[var(--text-primary)] font-medium">
                                                      {ticket.currentAssignee.firstName} {ticket.currentAssignee.lastName}
                                                    </span>
                                                  </div>
                                                )}
                                                {ticket.project && (
                                                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-muted)]/50">
                                                    <span className="text-[var(--text-muted)]">📁</span>
                                                    <span className="text-[var(--text-primary)] font-medium">{ticket.project.name}</span>
                                                  </div>
                                                )}
                                                <div className="ml-auto">
                                                  {isTicketAssignee(ticket) ? (
                                                    <select
                                                      value={ticket.status}
                                                      onChange={(e) => {
                                                        e.stopPropagation();
                                                        handleStatusChange(ticket.id, e.target.value as Ticket['status'], ticket);
                                                      }}
                                                      onClick={(e) => e.stopPropagation()}
                                                      className={`px-3 py-1.5 rounded-lg text-sm font-medium ${config.bgColor} ${config.color} border ${config.borderColor} cursor-pointer hover:opacity-80 transition-opacity`}
                                                    >
                                                      {Object.entries(STATUS_CONFIG).filter(([key]) => key !== 'RECURRING').map(([s, c]) => (
                                                        <option key={s} value={s}>{c.icon} {c.label}</option>
                                                      ))}
                                                    </select>
                                                  ) : (
                                                    <div
                                                      className={`px-3 py-1.5 rounded-lg text-sm font-medium ${config.bgColor} ${config.color} border ${config.borderColor} cursor-not-allowed opacity-70`}
                                                      title="Only the assignee can change status"
                                                    >
                                                      {config.icon} {config.label}
                                                    </div>
                                                  )}
                                                </div>
                                              </div>
                                            </div>
                                          ) : (
                                            <div className="p-3">
                                              <div className="flex items-center justify-between gap-4">
                                                <div className="flex-1 min-w-0">
                                                  <h5 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                                                    {ticket.title}
                                                  </h5>
                                                </div>
                                                <div className="flex items-center gap-3 text-sm flex-shrink-0">
                                                  <div className={`px-2.5 py-1 rounded-lg text-xs font-medium ${SEVERITY_CONFIG[ticket.severity]?.bgColor || ''} ${SEVERITY_CONFIG[ticket.severity]?.color || ''}`}>
                                                    {SEVERITY_CONFIG[ticket.severity]?.icon || ''} {ticket.severity}
                                                  </div>
                                                  <span className="text-[var(--text-secondary)] text-xs">
                                                    {ticket.currentAssignee?.firstName || 'Unassigned'}
                                                  </span>
                                                  {isTicketAssignee(ticket) ? (
                                                    <select
                                                      value={ticket.status}
                                                      onChange={(e) => {
                                                        e.stopPropagation();
                                                        handleStatusChange(ticket.id, e.target.value as Ticket['status'], ticket);
                                                      }}
                                                      onClick={(e) => e.stopPropagation()}
                                                      className={`px-2.5 py-1 rounded-lg text-xs font-medium ${config.bgColor} ${config.color} border ${config.borderColor} cursor-pointer`}
                                                    >
                                                      {Object.entries(STATUS_CONFIG).filter(([key]) => key !== 'RECURRING').map(([s, c]) => (
                                                        <option key={s} value={s}>{c.label}</option>
                                                      ))}
                                                    </select>
                                                  ) : (
                                                    <div
                                                      className={`px-2.5 py-1 rounded-lg text-xs font-medium ${config.bgColor} ${config.color} border ${config.borderColor} cursor-not-allowed opacity-70`}
                                                      title="Only the assignee can change status"
                                                    >
                                                      {config.label}
                                                    </div>
                                                  )}
                                                </div>
                                              </div>
                                            </div>
                                          )}
                                        </motion.div>
                                      ))}
                                    </div>
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </motion.div>
                          );
                        })}
                      </div>
                    )
                  ) : (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="rounded-3xl border-2 border-dashed border-[var(--border-soft)] bg-gradient-to-br from-[var(--bg-muted)]/30 to-[var(--bg-muted)]/10 backdrop-blur-sm px-8 py-16 text-center"
                    >
                      <div className="max-w-md mx-auto space-y-4">
                        <div className="inline-flex items-center justify-center h-16 w-16 rounded-2xl bg-[var(--bg-muted)]/50 mb-4">
                          <svg className="w-8 h-8 text-[var(--text-muted)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                          </svg>
                        </div>
                        <h4 className="text-lg font-semibold text-[var(--text-primary)]">
                          {selectedStatusFilter 
                            ? `No ${BOARD_STATS.find(s => s.status === selectedStatusFilter)?.label || 'filtered'} tickets`
                            : 'No tickets found'}
                        </h4>
                        <p className="text-sm text-[var(--text-secondary)]">
                          {selectedStatusFilter 
                            ? `There are no tickets with the "${BOARD_STATS.find(s => s.status === selectedStatusFilter)?.label || selectedStatusFilter}" status.`
                            : 'No tickets are currently assigned to you.'}
                        </p>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </section>
          </div>
        </main>
      </div>

      <CreateTicketModal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onSuccess={() => {
          setShowCreateModal(false);
          fetchTickets();
        }}
        projectId={selectedProjectId || ''}
        projectName={
          selectedProjectId 
            ? (projects.find(p => p.id === selectedProjectId)?.name || localStorage.getItem('board_selected_project_name') || undefined)
            : undefined
        }
      />

      {showRecurringModal && (
        <CreateRecurringTicketModal
          isOpen={showRecurringModal}
          onClose={() => setShowRecurringModal(false)}
          onSuccess={() => {
            setShowRecurringModal(false);
            fetchTickets();
          }}
          projectId={selectedProjectId || ''}
          projectName={
            selectedProjectId 
              ? (projects.find(p => p.id === selectedProjectId)?.name || localStorage.getItem('board_selected_project_name') || undefined)
              : undefined
          }
        />
      )}

      {selectedTicket && selectedTicket.id && (
        <TicketDetailModal
          ticketId={selectedTicket.id}
          isOpen={!!selectedTicket}
          onClose={() => {
            console.log('🔒 Closing ticket detail modal');
            setSelectedTicket(null);
          }}
          onUpdate={async () => {
            // Refresh tickets from server - this will fetch forwarded tickets and properly filter
            // The fetchTickets function will:
            // 1. Fetch forwarded tickets first
            // 2. Exclude them from regular tickets
            // 3. Add them with FORWARDED status
            console.log('🔄 Refreshing tickets after update');
            await fetchTickets();
          }}
        />
      )}
    </div>
  );

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-base)]">
        <motion.div 
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="rounded-3xl border-2 border-[var(--border-soft)] bg-gradient-to-br from-[var(--bg-card)]/95 to-[var(--bg-card)]/90 backdrop-blur-xl px-12 py-10 text-center shadow-xl"
        >
          <motion.div 
            className="mx-auto h-12 w-12 rounded-full border-4 border-primary-300/30 border-t-primary-500"
            animate={{ rotate: 360 }}
            transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
          />
          <motion.p 
            className="mt-6 text-sm font-semibold text-[var(--text-primary)]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.2 }}
          >
            Preparing your board...
          </motion.p>
          <motion.p 
            className="mt-2 text-xs text-[var(--text-secondary)]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.3 }}
          >
            Loading tickets and analytics
          </motion.p>
        </motion.div>
      </div>
    );
  }

  return boardContent;
}


