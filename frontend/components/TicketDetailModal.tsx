'use client';

import { useState, useEffect, useCallback } from 'react';
import Modal3D from './ui/Modal3D';
import Button3D from './ui/Button3D';
import { Ticket, ticketsAPI, usersAPI, User, projectsAPI, ProjectTeamMember, departmentsAPI, DepartmentEntity } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { Forward, Calendar, User as UserIcon, Tag, FileText, Building2, Users, Clock, AlertCircle, CheckCircle2, RotateCcw, MessageSquare, Link2, X } from 'lucide-react';
import { formatISTDate } from '@/lib/timezone';

interface TicketDetailModalProps {
  ticket?: Ticket | null;
  ticketId?: string;
  isOpen: boolean;
  onClose: () => void;
  onUpdate?: () => void | Promise<void>;
}

interface ForwardTicketForm {
  departmentId: string;
  assigneeId: string;
  comment: string;
  estimatedDays: number | null;
}

interface ReopenTicketForm {
  comment: string;
}

const severityColors: Record<string, { bg: string; text: string; border: string }> = {
  P1: { bg: 'bg-rose-50/80 dark:bg-rose-500/15', text: 'text-rose-700 dark:text-rose-100', border: 'border-rose-200 dark:border-rose-500/30' },
  P2: { bg: 'bg-amber-50/80 dark:bg-amber-500/15', text: 'text-amber-700 dark:text-amber-100', border: 'border-amber-200 dark:border-amber-500/30' },
  P3: { bg: 'bg-amber-50/60 dark:bg-amber-400/10', text: 'text-amber-600 dark:text-amber-100', border: 'border-amber-100 dark:border-amber-400/20' },
  P4: { bg: 'bg-blue-50/70 dark:bg-blue-500/10', text: 'text-blue-700 dark:text-blue-100', border: 'border-blue-200 dark:border-blue-500/20' },
};

const statusColors: Record<string, { bg: string; text: string }> = {
  OPEN: { bg: 'bg-slate-100 dark:bg-white/10', text: 'text-slate-700 dark:text-slate-200' },
  IN_PROGRESS: { bg: 'bg-amber-100 dark:bg-amber-400/20', text: 'text-amber-800 dark:text-amber-100' },
  IN_REVIEW: { bg: 'bg-blue-100 dark:bg-blue-400/20', text: 'text-blue-700 dark:text-blue-100' },
  COMPLETED: { bg: 'bg-emerald-100 dark:bg-emerald-400/20', text: 'text-emerald-700 dark:text-emerald-100' },
  REOPENED: { bg: 'bg-purple-100 dark:bg-purple-400/20', text: 'text-purple-700 dark:text-purple-100' },
};

export default function TicketDetailModal({ ticket: ticketProp, ticketId, isOpen, onClose, onUpdate }: TicketDetailModalProps) {
  const [ticket, setTicket] = useState<Ticket | null>(ticketProp || null);
  const [loading, setLoading] = useState(false);
  const [showForwardForm, setShowForwardForm] = useState(false);
  const [forwarding, setForwarding] = useState(false);
  const [approving, setApproving] = useState(false);
  const [users, setUsers] = useState<User[]>([]);
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [departments, setDepartments] = useState<DepartmentEntity[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [loadingDepartments, setLoadingDepartments] = useState(false);
  const [forwardForm, setForwardForm] = useState<ForwardTicketForm>({
    departmentId: '',
    assigneeId: '',
    comment: '',
    estimatedDays: null,
  });
  const [showReopenForm, setShowReopenForm] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [reopenForm, setReopenForm] = useState<ReopenTicketForm>({
    comment: '',
  });
  const [comments, setComments] = useState<any[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [showDependenciesForm, setShowDependenciesForm] = useState(false);
  const [updatingDependencies, setUpdatingDependencies] = useState(false);
  const [availableTickets, setAvailableTickets] = useState<any[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [selectedDependencyIds, setSelectedDependencyIds] = useState<string[]>([]);
  const currentUser = useAuthStore((state) => state.user);

  // Define loadTicket before useEffect that uses it
  const loadTicket = useCallback(async () => {
    if (!ticketId || ticketId.trim() === '') {
      console.warn('⚠️ loadTicket called with empty ticketId');
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      console.log('📥 Loading ticket:', ticketId);
      const response = await ticketsAPI.getById(ticketId);
      console.log('✅ Ticket loaded:', response);
      
      // Handle both response.ticket and direct ticket response
      const ticketData = response.ticket || response;
      
      // Validate ticket data
      if (!ticketData || !ticketData.id) {
        console.error('❌ Invalid ticket data received:', ticketData);
        alert('Failed to load ticket: Invalid data received from server');
        onClose();
        return;
      }
      
      setTicket(ticketData as any);
    } catch (error: any) {
      console.error('❌ Failed to load ticket:', error);
      console.error('Error details:', {
        message: error.message,
        status: error.response?.status,
        detail: error.response?.data?.detail,
        ticketId: ticketId
      });
      
      // Provide more specific error messages
      let errorMessage = 'Unknown error';
      if (error.response?.status === 403) {
        errorMessage = 'Access denied: You do not have permission to view this ticket';
      } else if (error.response?.status === 404) {
        errorMessage = 'Ticket not found';
      } else if (error.response?.data?.detail) {
        errorMessage = error.response.data.detail;
      } else if (error.message) {
        errorMessage = error.message;
      }
      
      alert(`Failed to load ticket: ${errorMessage}`);
      onClose(); // Close modal on error
    } finally {
      setLoading(false);
    }
  }, [ticketId, onClose]);

  // Load comments for the ticket
  const loadComments = useCallback(async () => {
    if (!ticketId || ticketId.trim() === '') {
      console.warn('⚠️ loadComments called with empty ticketId');
      return;
    }
    try {
      setLoadingComments(true);
      console.log('💬 Loading comments for ticket:', ticketId);
      const response = await ticketsAPI.getComments(ticketId);
      console.log('✅ Comments loaded:', response.comments?.length || 0);
      setComments(response.comments || []);
    } catch (error: any) {
      console.error('❌ Failed to load comments:', error);
      console.error('Error details:', {
        message: error.message,
        status: error.response?.status,
        detail: error.response?.data?.detail
      });
      // Don't show alert for comments errors, just log them
      setComments([]);
    } finally {
      setLoadingComments(false);
    }
  }, [ticketId]);

  // Load departments for the dropdown
  const loadDepartments = useCallback(async () => {
    try {
      setLoadingDepartments(true);
      const response = await departmentsAPI.getAll();
      const depts = response?.departments || [];
      // Sort departments alphabetically
      const sortedDepts = [...depts].sort((a, b) => a.name.localeCompare(b.name));
      setDepartments(sortedDepts);
    } catch (error) {
      console.error('Failed to load departments:', error);
      setDepartments([]);
    } finally {
      setLoadingDepartments(false);
    }
  }, []);

  // Load all users (will be filtered by department)
  const loadAllUsers = useCallback(async () => {
    try {
      setLoadingUsers(true);
      
      console.log('🔍 Loading all users for forward ticket (no project restriction)');
      
      // Load ALL users - forwarding is not restricted by project membership
      // This allows tickets to be forwarded to any user in the system
      const response = await usersAPI.getAll();
      console.log('✅ Users API response:', response);
      
      const usersList = response?.users || response || [];
      console.log('👥 Total users found:', usersList.length);
      
      if (!Array.isArray(usersList)) {
        console.error('❌ Users API returned non-array:', response);
        setAllUsers([]);
        setUsers([]);
        return;
      }
      
      // Sort users alphabetically by name
      const sortedUsers = [...usersList].sort((a, b) => {
        const nameA = `${a.firstName || ''} ${a.lastName || ''}`.trim().toLowerCase();
        const nameB = `${b.firstName || ''} ${b.lastName || ''}`.trim().toLowerCase();
        return nameA.localeCompare(nameB);
      });
      
      console.log('✅ Setting all users list with', sortedUsers.length, 'users (sorted alphabetically)');
      setAllUsers(sortedUsers);
      
      // Filter by selected department if any
      if (forwardForm.departmentId) {
        filterUsersByDepartment(sortedUsers, forwardForm.departmentId);
      } else {
        setUsers(sortedUsers);
      }
    } catch (error: any) {
      console.error('❌ Failed to load users:', error);
      console.error('Error details:', {
        message: error.message,
        response: error.response?.data,
        status: error.response?.status
      });
      
      const errorMsg = error.response?.data?.detail || error.message || 'Failed to load users';
      alert(`Error loading users: ${errorMsg}`);
      setAllUsers([]);
      setUsers([]);
    } finally {
      setLoadingUsers(false);
    }
  }, [forwardForm.departmentId]);

  // Filter users by department
  const filterUsersByDepartment = useCallback((usersList: User[], departmentId: string) => {
    if (!departmentId) {
      setUsers(usersList);
      return;
    }
    
    const filtered = usersList.filter(user => {
      const userDeptId = user.department?.id || user.departmentId;
      return userDeptId === departmentId;
    });
    
    setUsers(filtered);
  }, []);

  useEffect(() => {
    if (ticketProp) {
      setTicket(ticketProp);
      // Load comments for prop-provided ticket
      if (ticketId) {
        loadComments();
      }
    } else if (ticketId && isOpen) {
      loadTicket();
    }
    // Reset forward form when modal opens/closes
    if (!isOpen) {
      setShowForwardForm(false);
      setForwardForm({ departmentId: '', assigneeId: '', comment: '', estimatedDays: null });
      setUsers([]); // Clear users when modal closes
      setAllUsers([]);
      setTicket(null); // Clear ticket when modal closes
      setComments([]); // Clear comments when modal closes
    }
  }, [ticketProp, ticketId, isOpen, loadTicket, loadComments]);

  // Load comments when ticket changes
  useEffect(() => {
    if (ticket && ticket.id && !ticketProp) {
      loadComments();
    }
  }, [ticket, ticketProp, loadComments]);

  // Load departments and users when forward form is shown
  useEffect(() => {
    if (showForwardForm && ticket) {
      if (departments.length === 0 && !loadingDepartments) {
        loadDepartments();
      }
      if (allUsers.length === 0 && !loadingUsers) {
        loadAllUsers();
      }
    }
  }, [showForwardForm, ticket, departments.length, loadingDepartments, allUsers.length, loadingUsers, loadDepartments, loadAllUsers]);

  // Filter users when department changes
  useEffect(() => {
    if (allUsers.length > 0) {
      if (forwardForm.departmentId) {
        filterUsersByDepartment(allUsers, forwardForm.departmentId);
      } else {
        setUsers(allUsers);
      }
      // Reset assignee when department changes
      if (forwardForm.assigneeId) {
        const selectedUser = allUsers.find(u => u.id === forwardForm.assigneeId);
        const userDeptId = selectedUser?.department?.id || selectedUser?.departmentId;
        if (forwardForm.departmentId && userDeptId !== forwardForm.departmentId) {
          setForwardForm(prev => ({ ...prev, assigneeId: '' }));
        }
      }
    }
  }, [forwardForm.departmentId, allUsers, filterUsersByDepartment]);

  const handleForwardClick = () => {
    if (!showForwardForm) {
      setShowForwardForm(true);
      // Users will be loaded via useEffect when showForwardForm becomes true
      return;
    }
    handleForwardSubmit();
  };

  const handleForwardSubmit = async () => {
    if (!ticket || !forwardForm.assigneeId) {
      alert('Please select an assignee');
      return;
    }

    // Validate comment is provided
    if (!forwardForm.comment || !forwardForm.comment.trim()) {
      alert('Comment is required when forwarding a ticket. Please explain why the ticket is being forwarded and any instructions for the next owner.');
      return;
    }

    try {
      setForwarding(true);
      await ticketsAPI.forward(
        ticket.id,
        forwardForm.assigneeId,
        forwardForm.comment.trim(),
        undefined, // message parameter (not used anymore, kept for API compatibility)
        forwardForm.estimatedDays || undefined
      );
      
      // Reset form but keep modal open for potential multiple forwards
      setShowForwardForm(false);
      setForwardForm({ departmentId: '', assigneeId: '', comment: '', estimatedDays: null });
      // Reload comments to show the new forward comment
      await loadComments();
      // Don't clear users list - keep it loaded for next forward
      
      // Refresh ticket data to show updated assignee
      if (ticketId) {
        await loadTicket();
      } else if (ticketProp) {
        // If ticket was passed as prop, reload it
        await loadTicket();
      }
      
      // Dispatch event to refresh goal widget when ticket is forwarded
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ticketUpdated', { 
          detail: { ticketId: ticket.id, action: 'forwarded' } 
        }));
      }
      
      // Call onUpdate callback to refresh the board (this will fetch tickets and update forwarded list)
      if (onUpdate) {
        await onUpdate();
      }
      
      // Don't close modal - allow multiple forwards
      alert('Ticket forwarded successfully! You can forward it again if needed.');
    } catch (error: any) {
      console.error('Failed to forward ticket:', error);
      const errorMsg = error.response?.data?.detail || error.message || 'Failed to forward ticket';
      alert(`Error: ${errorMsg}`);
    } finally {
      setForwarding(false);
    }
  };

  const canForward = () => {
    if (!ticket || !currentUser) return false;
    // Allow forwarding if user is the current assignee, creator, or has manager permissions
    return (
      ticket.currentAssigneeId === currentUser.id ||
      ticket.createdById === currentUser.id ||
      currentUser.role?.name === 'MANAGER' ||
      currentUser.role?.name === 'CEO'
    );
  };

  const canReopen = () => {
    if (!ticket || !currentUser) return false;
    // Allow reopening if ticket is completed and user has update permissions
    return ticket.status === 'COMPLETED' && (
      ticket.currentAssigneeId === currentUser.id ||
      ticket.createdById === currentUser.id ||
      currentUser.role?.name === 'MANAGER' ||
      currentUser.role?.name === 'CEO'
    );
  };

  const handleReopenSubmit = async () => {
    if (!ticket) return;

    // Validate comment is provided
    if (!reopenForm.comment || !reopenForm.comment.trim()) {
      alert('Please explain why this ticket is being reopened.');
      return;
    }

    try {
      setReopening(true);
      await ticketsAPI.reopen(ticket.id, reopenForm.comment.trim());
      
      // Reset form
      setShowReopenForm(false);
      setReopenForm({ comment: '' });
      
      // Reload ticket and comments
      await loadTicket();
      
      // Call onUpdate callback to refresh the board
      if (onUpdate) {
        await onUpdate();
      }
      
      alert('Ticket reopened successfully!');
    } catch (error: any) {
      console.error('Failed to reopen ticket:', error);
      const errorMsg = error.response?.data?.detail || error.message || 'Failed to reopen ticket';
      alert(`Error: ${errorMsg}`);
    } finally {
      setReopening(false);
    }
  };

  // Check if ticket has been forwarded (current assignee is different from original assignee)
  const isTicketForwarded = () => {
    if (!ticket) return false;
    // Check if ticket has forward history
    const hasForwardHistory = ticket.forwardHistory && ticket.forwardHistory.length > 0;
    // Check if current assignee is different from original assignee
    const hasDifferentAssignee = ticket.currentAssignee && ticket.assignedUser && 
                                 ticket.currentAssignee.id !== ticket.assignedUser.id;
    // Check if currentAssigneeId is different from assignedUserId
    const hasDifferentAssigneeId = ticket.currentAssigneeId && ticket.assignedUserId &&
                                   ticket.currentAssigneeId !== ticket.assignedUserId;
    return hasForwardHistory || hasDifferentAssignee || hasDifferentAssigneeId;
  };

  // Check if ticket is forwarded and in IN_REVIEW (requires dual approval)
  const isForwardedTicketInReview = () => {
    if (!ticket) return false;
    // Check if ticket has forward history and is in IN_REVIEW
    const hasForwardHistory = ticket.forwardHistory && ticket.forwardHistory.length > 0;
    return hasForwardHistory && ticket.status === 'IN_REVIEW';
  };

  // Check if current user can manage dependencies (must be assignee)
  const canManageDependencies = () => {
    if (!ticket || !currentUser) return false;
    // Only the current assignee can add/remove dependencies
    return ticket.currentAssigneeId === currentUser.id;
  };

  // Load available tickets for dependencies (exclude completed and current ticket)
  const loadAvailableTickets = useCallback(async () => {
    try {
      setLoadingTickets(true);
      const response = await ticketsAPI.getAll();
      const allTickets = response?.tickets || response || [];
      const filtered = allTickets
        .filter((t: any) => t.id !== ticket?.id && t.status !== 'COMPLETED')
        .map((t: any) => ({
          id: t.id,
          ticketId: t.ticketId,
          title: t.title,
          status: t.status,
        }));
      setAvailableTickets(filtered);
    } catch (error) {
      console.error('Failed to load tickets:', error);
      setAvailableTickets([]);
    } finally {
      setLoadingTickets(false);
    }
  }, [ticket?.id]);

  // Initialize selected dependencies from ticket
  useEffect(() => {
    if (ticket?.blockedBy) {
      setSelectedDependencyIds(ticket.blockedBy.map((dep: any) => dep.id));
    } else {
      setSelectedDependencyIds([]);
    }
  }, [ticket]);

  // Load tickets when dependencies form is shown
  useEffect(() => {
    if (showDependenciesForm && canManageDependencies()) {
      loadAvailableTickets();
    }
  }, [showDependenciesForm, canManageDependencies, loadAvailableTickets]);

  // Handle dependencies update
  const handleUpdateDependencies = async () => {
    if (!ticket) return;

    try {
      setUpdatingDependencies(true);
      await ticketsAPI.update(ticket.id, {
        dependencyIds: selectedDependencyIds,
      } as any);
      
      // Reload ticket to show updated dependencies
      await loadTicket();
      
      // Call onUpdate callback to refresh the board
      if (onUpdate) {
        await onUpdate();
      }
      
      setShowDependenciesForm(false);
      alert('Dependencies updated successfully!');
    } catch (error: any) {
      console.error('Failed to update dependencies:', error);
      const errorMsg = error.response?.data?.detail || error.message || 'Failed to update dependencies';
      alert(`Error: ${errorMsg}`);
    } finally {
      setUpdatingDependencies(false);
    }
  };

  // Check if current user can approve (original assignee or creator)
  const canApprove = () => {
    if (!ticket || !currentUser || !isForwardedTicketInReview()) return false;
    
    // Get the original assignee (forwarder) from forward history
    const latestForward = ticket.forwardHistory?.[ticket.forwardHistory.length - 1];
    const originalAssigneeId = latestForward?.forwardedBy;
    
    // User can approve if they are the original assignee (forwarder) or the ticket creator
    return originalAssigneeId === currentUser.id || ticket.createdById === currentUser.id;
  };

  // Check if user has already approved
  const hasUserApproved = () => {
    if (!ticket || !currentUser || !isForwardedTicketInReview()) return false;
    
    const latestForward = ticket.forwardHistory?.[ticket.forwardHistory.length - 1];
    const originalAssigneeId = latestForward?.forwardedBy;
    
    // Check if user is original assignee and has approved
    if (originalAssigneeId === currentUser.id) {
      return ticket.originalAssigneeApproved || false;
    }
    
    // Check if user is creator and has approved
    if (ticket.createdById === currentUser.id) {
      return ticket.creatorApproved || false;
    }
    
    return false;
  };

  const handleApprove = async () => {
    if (!ticket || !ticket.id || approving) return;
    
    try {
      setApproving(true);
      await ticketsAPI.approveForwarded(ticket.id);
      
      // Refresh ticket data
      if (ticketId) {
        await loadTicket();
      }
      
      // Dispatch event to refresh goal widget
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ticketUpdated', { 
          detail: { ticketId: ticket.id, action: 'approved' } 
        }));
      }
      
      // Call onUpdate callback to refresh the board
      if (onUpdate) {
        await onUpdate();
      }
      
      alert('Ticket approved successfully!');
    } catch (error: any) {
      console.error('Failed to approve ticket:', error);
      const errorMsg = error.response?.data?.detail || error.message || 'Failed to approve ticket';
      alert(`Error: ${errorMsg}`);
    } finally {
      setApproving(false);
    }
  };

  if (!ticket && !ticketId) return null;
  
  if (loading) {
    return (
      <Modal3D isOpen={isOpen} onClose={onClose} title="Loading..." size="lg">
        <div className="flex items-center justify-center py-12">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary-300 border-t-transparent"></div>
        </div>
      </Modal3D>
    );
  }
  
  if (!ticket) return null;

  const severity = severityColors[ticket.severity] || severityColors.P4;
  const status = statusColors[ticket.status] || statusColors.OPEN;

  const formatDate = (dateString: string | undefined) => {
    if (!dateString) return 'N/A';
    try {
      return formatISTDate(dateString);
    } catch {
      return dateString;
    }
  };

  return (
    <Modal3D isOpen={isOpen} onClose={onClose} title={ticket.title} size="xl" showCloseButton>
      <div className="ticket-detail space-y-6">
        {/* Header Section */}
        <div className="flex flex-wrap items-center gap-3">
          <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${severity.bg} ${severity.text} ${severity.border}`}>
            <Tag className="h-3.5 w-3.5" />
            {ticket.severity} - {ticket.severity === 'P1' ? 'Critical' : ticket.severity === 'P2' ? 'High' : ticket.severity === 'P3' ? 'Medium' : 'Low'}
          </span>
          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${status.bg} ${status.text}`}>
            {ticket.status.replace('_', ' ')}
          </span>
          {ticket.isOverdue && (
            <span className="inline-flex items-center gap-2 rounded-full bg-rose-50/80 px-3 py-1.5 text-xs font-semibold text-rose-600 dark:bg-rose-500/15 dark:text-rose-100">
              <AlertCircle className="h-3.5 w-3.5" />
              Overdue
            </span>
          )}
        </div>

        {/* Description Section */}
        <div className="rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-muted)]/50 p-5">
          <div className="flex items-start gap-3">
            <FileText className="h-5 w-5 text-[var(--text-muted)] mt-0.5" />
            <div className="flex-1">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">Description</h3>
              <p className="text-[var(--text-primary)] whitespace-pre-wrap">{ticket.description || 'No description provided'}</p>
            </div>
          </div>
        </div>

        {/* Details Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Created By */}
          <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)]/50 p-4">
            <div className="flex items-start gap-3">
              <UserIcon className="h-4 w-4 text-[var(--text-muted)] mt-1" />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">Created By</p>
                <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                  {ticket.createdBy 
                    ? `${ticket.createdBy.firstName} ${ticket.createdBy.lastName}`
                    : ticket.createdById || 'Unknown'}
                </p>
                {ticket.createdBy?.email && (
                  <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">{ticket.createdBy.email}</p>
                )}
              </div>
            </div>
          </div>

          {/* Created On Behalf Of */}
          {(ticket as any).createdOnBehalfOf && (
            <div className="rounded-xl border border-amber-200/50 bg-amber-50/30 dark:border-amber-500/30 dark:bg-amber-500/10 p-4">
              <div className="flex items-start gap-3">
                <UserIcon className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-1" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400 mb-1">Created On Behalf Of</p>
                  <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                    {`${(ticket as any).createdOnBehalfOf.firstName} ${(ticket as any).createdOnBehalfOf.lastName}`}
                  </p>
                  {(ticket as any).createdOnBehalfOf.email && (
                    <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">{(ticket as any).createdOnBehalfOf.email}</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Ticket Owners - Multi-owner support */}
          {(ticket as any).owners && (ticket as any).owners.length > 0 && (
            <div className="md:col-span-2 rounded-xl border border-purple-200/50 bg-purple-50/30 dark:border-purple-500/30 dark:bg-purple-500/10 p-4">
              <div className="flex items-start gap-3">
                <Users className="h-4 w-4 text-purple-600 dark:text-purple-400 mt-1" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-purple-600 dark:text-purple-400 mb-2">
                    {(ticket as any).owners.length === 1 ? 'Owner' : 'Owners'} ({(ticket as any).owners.length})
                  </p>
                  <div className="space-y-2">
                    {(ticket as any).owners.map((owner: any, index: number) => (
                      <div key={owner.userId || index} className="flex items-center gap-2 bg-[var(--bg-card)] p-2 rounded-lg border border-[var(--border-soft)]">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                            {owner.user 
                              ? `${owner.user.firstName} ${owner.user.lastName}`
                              : 'Unknown User'}
                            {owner.isPrimary && (
                              <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300">
                                Primary
                              </span>
                            )}
                          </p>
                          {owner.user?.email && (
                            <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">{owner.user.email}</p>
                          )}
                          {owner.user?.employeeId && (
                            <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">ID: {owner.user.employeeId}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Created Date */}
          <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)]/50 p-4">
            <div className="flex items-start gap-3">
              <Calendar className="h-4 w-4 text-[var(--text-muted)] mt-1" />
              <div className="flex-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">Created On</p>
                <p className="text-sm font-medium text-[var(--text-primary)]">{formatDate(ticket.createdAt)}</p>
              </div>
            </div>
          </div>

          {/* Original Assignee */}
          {ticket.assignedUser && (
            <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)]/50 p-4">
              <div className="flex items-start gap-3">
                <UserIcon className="h-4 w-4 text-[var(--text-muted)] mt-1" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">Original Assignee</p>
                  <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                    {`${ticket.assignedUser.firstName} ${ticket.assignedUser.lastName}`}
                  </p>
                  {ticket.assignedUser.email && (
                    <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">{ticket.assignedUser.email}</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Current Assignee - Only show if ticket has been forwarded */}
          {isTicketForwarded() && (
            <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)]/50 p-4">
              <div className="flex items-start gap-3">
                <Users className="h-4 w-4 text-[var(--text-muted)] mt-1" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">Current Assignee</p>
                  <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                    {ticket.currentAssignee
                      ? `${ticket.currentAssignee.firstName} ${ticket.currentAssignee.lastName}`
                      : ticket.assignedUser
                      ? `${ticket.assignedUser.firstName} ${ticket.assignedUser.lastName}`
                      : 'Unassigned'}
                  </p>
                  {ticket.currentAssignee?.email && (
                    <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">{ticket.currentAssignee.email}</p>
                  )}
                  <p className="text-xs text-amber-600 dark:text-amber-400 mt-1 font-medium">Forwarded</p>
                </div>
              </div>
            </div>
          )}

          {/* Updated Date */}
          <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)]/50 p-4">
            <div className="flex items-start gap-3">
              <Clock className="h-4 w-4 text-[var(--text-muted)] mt-1" />
              <div className="flex-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">Last Updated</p>
                <p className="text-sm font-medium text-[var(--text-primary)]">{formatDate(ticket.updatedAt)}</p>
              </div>
            </div>
          </div>

          {/* Department */}
          {ticket.department && (
            <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)]/50 p-4">
              <div className="flex items-start gap-3">
                <Building2 className="h-4 w-4 text-[var(--text-muted)] mt-1" />
                <div className="flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">Department</p>
                  <p className="text-sm font-medium text-[var(--text-primary)]">{ticket.department.name}</p>
                </div>
              </div>
            </div>
          )}

          {/* Project */}
          {ticket.project && (
            <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)]/50 p-4">
              <div className="flex items-start gap-3">
                <FileText className="h-4 w-4 text-[var(--text-muted)] mt-1" />
                <div className="flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">Project</p>
                  <p className="text-sm font-medium text-[var(--text-primary)]">{ticket.project.name}</p>
                </div>
              </div>
            </div>
          )}

          {/* Estimated Days */}
          {ticket.estimatedDays && (
            <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)]/50 p-4">
              <div className="flex items-start gap-3">
                <Clock className="h-4 w-4 text-[var(--text-muted)] mt-1" />
                <div className="flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">Estimated Days</p>
                  <p className="text-sm font-medium text-[var(--text-primary)]">{ticket.estimatedDays} days</p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Forward Message */}
        {ticket.forwardMessage && (
          <div className="rounded-2xl border border-dashed border-[var(--border-soft)] bg-[var(--bg-muted)]/60 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">Forward Message</p>
            <p className="text-sm text-[var(--text-secondary)] whitespace-pre-wrap">{ticket.forwardMessage}</p>
          </div>
        )}

        {/* Resolution */}
        {ticket.resolution && (
          <div className="rounded-2xl border border-[var(--border-soft)] bg-emerald-50/50 dark:bg-emerald-500/10 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-100 mb-2">Resolution</p>
            <p className="text-sm text-emerald-800 dark:text-emerald-100 whitespace-pre-wrap">{ticket.resolution}</p>
          </div>
        )}

        {/* Dependencies Section - Only for assignees */}
        {canManageDependencies() && (
          <div className="rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)]/50 p-5">
            {!showDependenciesForm ? (
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1 flex items-center gap-2">
                    <Link2 className="h-4 w-4" />
                    Dependencies (Blocking Tickets)
                  </h3>
                  {ticket.blockedBy && ticket.blockedBy.length > 0 ? (
                    <div className="mt-2 space-y-1">
                      {ticket.blockedBy.map((dep: any) => (
                        <div key={dep.id} className="text-xs text-[var(--text-secondary)] p-2 rounded-lg bg-[var(--bg-muted)]/30">
                          {dep.ticketId || dep.id.substring(0, 8)} - {dep.title} ({dep.status})
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--text-muted)] mt-2">No dependencies</p>
                  )}
                  <p className="text-xs text-[var(--text-muted)] mt-2">
                    This ticket cannot move to IN_PROGRESS until all dependencies are completed.
                  </p>
                </div>
                <Button3D
                  onClick={() => setShowDependenciesForm(true)}
                  variant="secondary"
                  className="flex items-center gap-2 ml-4"
                >
                  <Link2 className="h-4 w-4" />
                  {ticket.blockedBy && ticket.blockedBy.length > 0 ? 'Edit' : 'Add'} Dependencies
                </Button3D>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">Manage Dependencies</h3>
                  <button
                    onClick={() => {
                      setShowDependenciesForm(false);
                      // Reset to current dependencies
                      if (ticket?.blockedBy) {
                        setSelectedDependencyIds(ticket.blockedBy.map((dep: any) => dep.id));
                      } else {
                        setSelectedDependencyIds([]);
                      }
                    }}
                    className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    Cancel
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                    Select Blocking Tickets
                  </label>
                  <select
                    multiple
                    value={selectedDependencyIds}
                    onChange={(e) =>
                      setSelectedDependencyIds(
                        Array.from(e.target.selectedOptions, (option) => option.value)
                      )
                    }
                    className="w-full rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-2.5 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none min-h-[150px]"
                    disabled={loadingTickets || updatingDependencies}
                  >
                    {loadingTickets ? (
                      <option value="" disabled>Loading tickets...</option>
                    ) : availableTickets.length === 0 ? (
                      <option value="" disabled>No tickets available</option>
                    ) : (
                      [...availableTickets].sort((a, b) => {
                        const titleA = a.title.toLowerCase();
                        const titleB = b.title.toLowerCase();
                        return titleA.localeCompare(titleB);
                      }).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.ticketId || t.id.substring(0, 8)} - {t.title} ({t.status})
                        </option>
                      ))
                    )}
                  </select>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Hold Ctrl/Cmd to select multiple. This ticket cannot move to IN_PROGRESS until dependencies are completed.
                  </p>
                </div>

                <Button3D
                  onClick={handleUpdateDependencies}
                  variant="primary"
                  className="w-full flex items-center justify-center gap-2"
                  disabled={updatingDependencies || loadingTickets}
                >
                  {updatingDependencies ? (
                    <>
                      <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
                      Updating...
                    </>
                  ) : (
                    <>
                      <Link2 className="h-4 w-4" />
                      Update Dependencies
                    </>
                  )}
                </Button3D>
              </div>
            )}
          </div>
        )}

        {/* Approval Section for Forwarded Tickets in Review */}
        {isForwardedTicketInReview() && (
          <div className="rounded-2xl border-2 border-blue-200 dark:border-blue-500/30 bg-blue-50/50 dark:bg-blue-500/10 p-5">
            <div className="flex items-start gap-3 mb-4">
              <CheckCircle2 className="h-5 w-5 text-blue-600 dark:text-blue-400 mt-0.5" />
              <div className="flex-1">
                <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-100 mb-1">
                  Forwarded Ticket Approval Required
                </h3>
                <p className="text-xs text-blue-700 dark:text-blue-200 mb-3">
                  This ticket was forwarded and is now in review. Both the original assignee and ticket creator must approve before it can be completed.
                </p>
                
                {/* Approval Status */}
                <div className="grid grid-cols-2 gap-3 mb-4">
                  <div className="rounded-lg border border-blue-200 dark:border-blue-500/30 bg-white/50 dark:bg-blue-500/5 p-3">
                    <p className="text-xs font-semibold text-blue-800 dark:text-blue-200 mb-1">Original Assignee</p>
                    <div className="flex items-center gap-2">
                      {ticket.originalAssigneeApproved ? (
                        <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approved
                        </span>
                      ) : (
                        <span className="text-xs text-amber-600 dark:text-amber-400 font-medium">Pending</span>
                      )}
                    </div>
                  </div>
                  <div className="rounded-lg border border-blue-200 dark:border-blue-500/30 bg-white/50 dark:bg-blue-500/5 p-3">
                    <p className="text-xs font-semibold text-blue-800 dark:text-blue-200 mb-1">Ticket Creator</p>
                    <div className="flex items-center gap-2">
                      {ticket.creatorApproved ? (
                        <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approved
                        </span>
                      ) : (
                        <span className="text-xs text-amber-600 dark:text-amber-400 font-medium">Pending</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Approval Button */}
                {canApprove() && !hasUserApproved() && (
                  <Button3D
                    onClick={handleApprove}
                    variant="primary"
                    className="w-full flex items-center justify-center gap-2"
                    disabled={approving}
                  >
                    {approving ? (
                      <>
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
                        Approving...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        Approve Ticket
                      </>
                    )}
                  </Button3D>
                )}
                
                {canApprove() && hasUserApproved() && (
                  <div className="rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-500/10 p-3">
                    <p className="text-xs text-emerald-700 dark:text-emerald-300 font-medium flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4" />
                      You have approved this ticket
                    </p>
                  </div>
                )}
                
                {!canApprove() && (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-500/30 bg-slate-50/50 dark:bg-slate-500/10 p-3">
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Only the original assignee or ticket creator can approve this ticket.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Forward Ticket Section */}
        {canForward() && (
          <div className="rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)]/50 p-5">
            {!showForwardForm ? (
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1">Forward Ticket</h3>
                  <p className="text-xs text-[var(--text-secondary)]">Assign this ticket to another team member</p>
                </div>
                <Button3D
                  onClick={handleForwardClick}
                  variant="secondary"
                  className="flex items-center gap-2"
                >
                  <Forward className="h-4 w-4" />
                  Forward Ticket
                </Button3D>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">Forward Ticket</h3>
                  <button
                    onClick={() => {
                      setShowForwardForm(false);
                      setForwardForm({ departmentId: '', assigneeId: '', comment: '', estimatedDays: null });
                    }}
                    className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    Cancel
                  </button>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                      Department (Optional)
                    </label>
                    <select
                      value={forwardForm.departmentId}
                      onChange={(e) => setForwardForm({ ...forwardForm, departmentId: e.target.value, assigneeId: '' })}
                      className="w-full rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-2.5 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none"
                      disabled={loadingDepartments || forwarding}
                    >
                      <option value="">All Departments</option>
                      {departments.map((dept) => (
                        <option key={dept.id} value={dept.id}>
                          {dept.name}
                        </option>
                      ))}
                    </select>
                    {loadingDepartments && (
                      <p className="mt-1 text-xs text-[var(--text-muted)]">Loading departments...</p>
                    )}
                    {!loadingDepartments && forwardForm.departmentId && (
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        Showing users from selected department
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                      Assign To <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={forwardForm.assigneeId}
                      onChange={(e) => setForwardForm({ ...forwardForm, assigneeId: e.target.value })}
                      className="w-full rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-2.5 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none"
                      disabled={loadingUsers || forwarding}
                    >
                      <option value="">Select an employee...</option>
                      {Array.isArray(users) && users.length > 0
                        ? users
                            .filter((user) => user && user.id && user.id !== ticket.currentAssigneeId)
                            .map((user) => (
                              <option key={user.id} value={user.id}>
                                {user.firstName} {user.lastName} {user.email ? `(${user.email})` : ''}
                              </option>
                            ))
                        : !loadingUsers && (
                            <option value="" disabled>
                              {forwardForm.departmentId ? 'No users found in selected department' : 'No users available'}
                            </option>
                          )}
                    </select>
                    {loadingUsers && (
                      <p className="mt-1 text-xs text-[var(--text-muted)]">Loading users...</p>
                    )}
                    {!loadingUsers && forwardForm.departmentId && users.length > 0 && (
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        {users.length} user{users.length !== 1 ? 's' : ''} in selected department
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                      Comment <span className="text-red-500">*</span>
                    </label>
                    <textarea
                      value={forwardForm.comment}
                      onChange={(e) => setForwardForm({ ...forwardForm, comment: e.target.value })}
                      placeholder="Please explain why the ticket is being forwarded and any instructions for the next owner..."
                      rows={4}
                      className="w-full rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-2.5 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none resize-none"
                      disabled={forwarding}
                      required
                    />
                    {!forwardForm.comment.trim() && (
                      <p className="mt-1 text-xs text-red-500">Comment is required when forwarding a ticket</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                      Estimated Days (Optional)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={forwardForm.estimatedDays || ''}
                      onChange={(e) =>
                        setForwardForm({
                          ...forwardForm,
                          estimatedDays: e.target.value ? parseInt(e.target.value) : null,
                        })
                      }
                      placeholder="e.g., 5"
                      className="w-full rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-2.5 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none"
                      disabled={forwarding}
                    />
                  </div>

                  <Button3D
                    onClick={handleForwardSubmit}
                    variant="primary"
                    className="w-full flex items-center justify-center gap-2"
                    disabled={!forwardForm.assigneeId || !forwardForm.comment.trim() || forwarding}
                  >
                    {forwarding ? (
                      <>
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
                        Forwarding...
                      </>
                    ) : (
                      <>
                        <Forward className="h-4 w-4" />
                        Forward Ticket
                      </>
                    )}
                  </Button3D>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Reopen Ticket Section */}
        {canReopen() && (
          <div className="rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)]/50 p-5">
            {!showReopenForm ? (
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1">Reopen Ticket</h3>
                  <p className="text-xs text-[var(--text-secondary)]">Reopen this completed ticket if something is incomplete or incorrect</p>
                </div>
                <Button3D
                  onClick={() => setShowReopenForm(true)}
                  variant="secondary"
                  className="flex items-center gap-2"
                >
                  <RotateCcw className="h-4 w-4" />
                  Reopen Ticket
                </Button3D>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">Reopen Ticket</h3>
                  <button
                    onClick={() => {
                      setShowReopenForm(false);
                      setReopenForm({ comment: '' });
                    }}
                    className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    Cancel
                  </button>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                      Comment <span className="text-red-500">*</span>
                    </label>
                    <textarea
                      value={reopenForm.comment}
                      onChange={(e) => setReopenForm({ ...reopenForm, comment: e.target.value })}
                      placeholder="Please explain why this ticket is being reopened. What is incomplete or incorrect?"
                      rows={4}
                      className="w-full rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)] px-4 py-2.5 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none resize-none"
                      disabled={reopening}
                      required
                    />
                    {!reopenForm.comment.trim() && (
                      <p className="mt-1 text-xs text-red-500">Please explain why this ticket is being reopened</p>
                    )}
                  </div>

                  <Button3D
                    onClick={handleReopenSubmit}
                    variant="primary"
                    className="w-full flex items-center justify-center gap-2"
                    disabled={!reopenForm.comment.trim() || reopening}
                  >
                    {reopening ? (
                      <>
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
                        Reopening...
                      </>
                    ) : (
                      <>
                        <RotateCcw className="h-4 w-4" />
                        Reopen Ticket
                      </>
                    )}
                  </Button3D>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Comments / History Section */}
        <div className="rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)]/50 p-5">
          <div className="flex items-center gap-2 mb-4">
            <MessageSquare className="h-5 w-5 text-[var(--text-primary)]" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Comments & History</h3>
          </div>
          
          {loadingComments ? (
            <div className="text-center py-4">
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent mx-auto"></div>
              <p className="text-xs text-[var(--text-muted)] mt-2">Loading history...</p>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Initial Assignment */}
              <div className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)]/30 p-4">
                <div className="flex items-start justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold px-2 py-1 rounded bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-100">
                      Created
                    </span>
                    {ticket.createdBy && (
                      <span className="text-xs text-[var(--text-secondary)]">
                        by {ticket.createdBy.firstName} {ticket.createdBy.lastName}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-[var(--text-muted)]">
                    {ticket.createdAt ? formatISTDate(ticket.createdAt) : ''}
                  </span>
                </div>
                
                <p className="text-sm text-[var(--text-primary)] mb-2">
                  Ticket created and assigned
                </p>
                
                <div className="text-xs text-[var(--text-secondary)] mt-2 pt-2 border-t border-[var(--border-soft)]">
                  <span className="flex items-center gap-1">
                    <UserIcon className="h-3 w-3" />
                    Original Assignee: {ticket.assignedUser ? `${ticket.assignedUser.firstName} ${ticket.assignedUser.lastName}` : 'Unknown'}
                  </span>
                  {ticket.department && (
                    <span className="flex items-center gap-1 mt-1">
                      <Building2 className="h-3 w-3" />
                      Department: {ticket.department.name || 'Unknown'}
                    </span>
                  )}
                </div>
              </div>

              {/* Forward/Reopen History */}
              {comments.length === 0 ? (
                <div className="text-center py-4">
                  <p className="text-xs text-[var(--text-muted)]">No additional activity yet. Forwarding or reopening this ticket will appear here.</p>
                </div>
              ) : (
                comments.map((comment) => (
                  <div
                    key={comment.id}
                    className="rounded-xl border border-[var(--border-soft)] bg-[var(--bg-card)]/30 p-4"
                  >
                    <div className="flex items-start justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-semibold px-2 py-1 rounded ${
                          comment.actionType === 'FORWARDED'
                            ? 'bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-100'
                            : 'bg-purple-100 dark:bg-purple-500/20 text-purple-700 dark:text-purple-100'
                        }`}>
                          {comment.actionType === 'FORWARDED' ? 'Forwarded' : 'Reopened'}
                        </span>
                        {comment.fromUser && (
                          <span className="text-xs text-[var(--text-secondary)]">
                            by {comment.fromUser.firstName} {comment.fromUser.lastName}
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-[var(--text-muted)]">
                        {comment.createdAt ? formatISTDate(comment.createdAt) : ''}
                      </span>
                    </div>
                    
                    <p className="text-sm text-[var(--text-primary)] mb-2 whitespace-pre-wrap">
                      {comment.commentText}
                    </p>
                    
                    {comment.actionType === 'FORWARDED' && comment.toUser && (
                      <div className="text-xs text-[var(--text-secondary)] mt-2 pt-2 border-t border-[var(--border-soft)]">
                        <span className="flex items-center gap-1">
                          <UserIcon className="h-3 w-3" />
                          Forwarded to: {comment.toUser.firstName} {comment.toUser.lastName}
                        </span>
                        {comment.fromDepartment && comment.toDepartment && comment.fromDepartment !== comment.toDepartment && (
                          <span className="flex items-center gap-1 mt-1">
                            <Building2 className="h-3 w-3" />
                            Department: {comment.fromDepartment} → {comment.toDepartment}
                          </span>
                        )}
                      </div>
                    )}
                    
                    {comment.actionType === 'REOPENED' && comment.previousStatus && (
                      <div className="text-xs text-[var(--text-secondary)] mt-2 pt-2 border-t border-[var(--border-soft)]">
                        <span>Previous status: {comment.previousStatus}</span>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </Modal3D>
  );
}
