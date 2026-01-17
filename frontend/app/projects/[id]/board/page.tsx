'use client';

// Force dynamic rendering for this page (client-side only)
export const dynamic = 'force-dynamic';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { projectsAPI, ticketsAPI, Ticket, Project } from '@/lib/api';
import CreateTicketModal from '@/components/CreateTicketModal';
import TicketDetailModal from '@/components/TicketDetailModal';
import FilterBar from '@/components/FilterBar';
import ProtectedRoute from '@/components/ProtectedRoute';
import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';
import AnimatedBackground from '@/components/ui/AnimatedBackground';
import { useAuthStore } from '@/lib/store';

const STATUS_CONFIG = {
  OPEN: {
    label: 'Open',
    icon: '○',
    color: 'text-slate-400',
    bgColor: 'bg-slate-500/10',
    borderColor: 'border-slate-500/20',
    hoverColor: 'hover:bg-slate-500/20',
  },
  IN_PROGRESS: {
    label: 'In Progress',
    icon: '◐',
    color: 'text-amber-400',
    bgColor: 'bg-amber-500/10',
    borderColor: 'border-amber-500/20',
    hoverColor: 'hover:bg-amber-500/20',
  },
  IN_REVIEW: {
    label: 'In Review',
    icon: '◕',
    color: 'text-blue-400',
    bgColor: 'bg-blue-500/10',
    borderColor: 'border-blue-500/20',
    hoverColor: 'hover:bg-blue-500/20',
  },
  COMPLETED: {
    label: 'Completed',
    icon: '●',
    color: 'text-emerald-400',
    bgColor: 'bg-emerald-500/10',
    borderColor: 'border-emerald-500/20',
    hoverColor: 'hover:bg-emerald-500/20',
  },
  REOPENED: {
    label: 'Reopened',
    icon: '↻',
    color: 'text-purple-400',
    bgColor: 'bg-purple-500/10',
    borderColor: 'border-purple-500/20',
    hoverColor: 'hover:bg-purple-500/20',
  },
  FORWARDED: {
    label: 'Forwarded',
    icon: '→',
    color: 'text-indigo-400',
    bgColor: 'bg-indigo-500/10',
    borderColor: 'border-indigo-500/20',
    hoverColor: 'hover:bg-indigo-500/20',
  },
  RECURRING: {
    label: 'Recurring',
    icon: '⟲',
    color: 'text-cyan-400',
    bgColor: 'bg-cyan-500/10',
    borderColor: 'border-cyan-500/20',
    hoverColor: 'hover:bg-cyan-500/20',
  },
};

const SEVERITY_CONFIG = {
  P1: { label: 'Critical', color: 'text-red-400', bgColor: 'bg-red-500/20', icon: '🔴' },
  P2: { label: 'High', color: 'text-orange-400', bgColor: 'bg-orange-500/20', icon: '🟠' },
  P3: { label: 'Medium', color: 'text-yellow-400', bgColor: 'bg-yellow-500/20', icon: '🟡' },
  P4: { label: 'Low', color: 'text-green-400', bgColor: 'bg-green-500/20', icon: '🟢' },
};

type TicketGrouping = Record<Ticket['status'], Ticket[]>;

const createEmptyGrouping = (): TicketGrouping => ({
  OPEN: [],
  REOPENED: [],
  IN_PROGRESS: [],
  IN_REVIEW: [],
  COMPLETED: [],
  FORWARDED: [],
  RECURRING: [],
});

const groupTicketsByStatus = (tickets: Ticket[]) => {
  const grouped = createEmptyGrouping();
  tickets.forEach((ticket) => {
    // Only add ticket if status is valid
    if (ticket && ticket.status && grouped[ticket.status]) {
      grouped[ticket.status].push(ticket);
    } else if (ticket) {
      console.warn(`Ticket ${ticket.id} has invalid status: ${ticket.status}`);
    }
  });
  return grouped;
};

export default function ProjectBoardPage() {
  const params = useParams();
  const router = useRouter();
  const projectId = params.id as string;
  const { user } = useAuthStore();
  
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [project, setProject] = useState<Project | null>(null);
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    OPEN: true,
    IN_PROGRESS: true,
    IN_REVIEW: true,
    COMPLETED: false,
    REOPENED: true,
    FORWARDED: true,
    RECURRING: false,
  });
  const [viewMode, setViewMode] = useState<'compact' | 'detailed'>('detailed');
  const [filters, setFilters] = useState<{
    severity?: string;
    search?: string;
    status?: string;
    ownerId?: string;
    [key: string]: any;
  }>({
    severity: '',
    search: '',
  });

  useEffect(() => {
    if (projectId) {
      loadTickets();
    }
  }, [projectId]);

  const loadTickets = async () => {
    try {
      setLoading(true);
      setError(null);
      const [ticketsRes, projectRes] = await Promise.all([
        projectsAPI.getTickets(projectId),
        projectsAPI.getById(projectId).catch(() => null) // Try to get project, but don't fail if 403
      ]);
      setTickets(ticketsRes.tickets || []);
      if (projectRes?.project) {
        setProject(projectRes.project);
      }
    } catch (error: any) {
      console.error('Error loading tickets:', error);
      const errorMessage = error.response?.data?.detail || error.message || 'Failed to load project tickets';
      setError(errorMessage);
      setTickets([]);
    } finally {
      setLoading(false);
    }
  };

  const filteredTickets = tickets.filter((ticket) => {
    if (filters.severity && ticket.severity !== filters.severity) return false;
    if (filters.search) {
      const searchLower = filters.search.toLowerCase();
      return (
        ticket.title.toLowerCase().includes(searchLower) ||
        ticket.description?.toLowerCase().includes(searchLower) ||
        ticket.employeeName.toLowerCase().includes(searchLower)
      );
    }
    return true;
  });

  const groupedTickets = groupTicketsByStatus(filteredTickets);

  const toggleSection = (status: string) => {
    setExpandedSections((prev) => ({
      ...prev,
      [status]: !prev[status],
    }));
  };

  // Check if current user is the assignee of a ticket
  const isTicketAssignee = (ticket: Ticket): boolean => {
    if (!user) return false;
    
    // Check if user is the current assignee
    if (ticket.currentAssignee?.id === user.id) return true;
    
    // Check if user is the assigned user
    if (ticket.assignedUser?.id === user.id) return true;
    
    // Check by assignedUserId
    if (ticket.assignedUserId === user.id) return true;
    
    // Check by currentAssigneeId
    if (ticket.currentAssigneeId === user.id) return true;
    
    return false;
  };

  const handleStatusChange = async (ticketId: string, newStatus: string, ticket: Ticket) => {
    // Only allow assignee to change status
    if (!isTicketAssignee(ticket)) {
      alert('⚠️ Access Denied: Only the ticket assignee can change the status.');
      return;
    }

    try {
      await ticketsAPI.updateStatus(ticketId, newStatus as any);
      setTickets((prev) =>
        prev.map((t) => (t.id === ticketId ? { ...t, status: newStatus as any } : t))
      );
    } catch (error: any) {
      const errorMsg = error.response?.data?.detail || error.message || 'Failed to update ticket status';
      alert(`Error: ${errorMsg}`);
      console.error('Error updating ticket status:', error);
    }
  };

  const handleCreateTicket = async (ticketData: any) => {
    try {
      await ticketsAPI.create({
        ...ticketData,
        projectId,
      });
      setShowCreateModal(false);
      await loadTickets();
    } catch (error) {
      console.error('Error creating ticket:', error);
    }
  };

  if (loading) {
    return (
      <ProtectedRoute>
        <div className="flex min-h-screen w-full bg-[var(--bg-base)] text-[var(--text-primary)] transition-colors">
          <AnimatedBackground />
          <Sidebar />
          <div className="relative z-10 flex flex-1 flex-col">
            <Navbar searchTerm="" onSearchChange={() => {}} />
            <main className="relative flex-1 overflow-y-auto px-4 py-6 lg:px-8 flex items-center justify-center">
              <div className="text-lg">Loading project board...</div>
            </main>
          </div>
        </div>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute>
      <div className="flex min-h-screen w-full bg-[var(--bg-base)] text-[var(--text-primary)] transition-colors">
        <AnimatedBackground />
        <Sidebar />
        <div className="relative z-10 flex flex-1 flex-col">
          <Navbar searchTerm="" onSearchChange={() => {}} />
          <main className="relative flex-1 overflow-y-auto px-4 py-6 lg:px-8">
            <div className="max-w-7xl mx-auto">
              {/* Header */}
              <div className="mb-8">
                <button
                  onClick={() => router.push(`/projects/${projectId}`)}
                  className="text-blue-400 hover:text-blue-300 mb-3 flex items-center gap-2 transition-colors"
                >
                  <span className="text-xl">←</span>
                  <span className="font-medium">Back to Project</span>
                </button>
                
                <div className="flex justify-between items-start">
                  <div>
                    <h1 className="text-4xl font-bold mb-2 bg-gradient-to-r from-blue-400 to-cyan-400 bg-clip-text text-transparent">
                      {project?.name || 'Project'} Board
                    </h1>
                    <p className="text-[var(--text-secondary)]">
                      Manage and track all tickets in one place
                    </p>
                  </div>
                  
                  <div className="flex gap-3">
                    <button
                      onClick={() => setViewMode(viewMode === 'compact' ? 'detailed' : 'compact')}
                      className="px-4 py-2 bg-[var(--bg-card)] border border-white/10 rounded-lg hover:bg-white/5 transition-all"
                    >
                      {viewMode === 'compact' ? '📋 Detailed' : '📄 Compact'}
                    </button>
                    <button
                      onClick={() => setShowCreateModal(true)}
                      className="px-6 py-2 bg-gradient-to-r from-blue-600 to-cyan-600 text-white rounded-lg hover:from-blue-700 hover:to-cyan-700 transition-all shadow-lg shadow-blue-500/20 font-medium"
                    >
                      ✨ Create Ticket
                    </button>
                  </div>
                </div>
              </div>

              {error && (
                <div className="mb-6 p-4 bg-red-500/10 border border-red-500/30 rounded-xl backdrop-blur-sm">
                  <p className="text-red-400 font-semibold mb-2 flex items-center gap-2">
                    <span className="text-xl">⚠️</span>
                    Error Loading Tickets
                  </p>
                  <p className="text-sm text-red-300/80 mb-3">{error}</p>
                  <button
                    onClick={() => loadTickets()}
                    className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors text-sm font-medium"
                  >
                    Try Again
                  </button>
                </div>
              )}

              <FilterBar filters={filters} onFiltersChange={setFilters} />

              {/* Summary Stats */}
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-4 mb-8 mt-6">
                {Object.entries(STATUS_CONFIG).map(([status, config]) => {
                  const count = groupedTickets[status as keyof typeof groupedTickets]?.length || 0;
                  return (
                    <div
                      key={status}
                      className={`p-4 rounded-xl ${config.bgColor} border ${config.borderColor} backdrop-blur-sm cursor-pointer transition-all hover:scale-105`}
                      onClick={() => toggleSection(status)}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className={`text-2xl ${config.color}`}>{config.icon}</span>
                        <span className={`text-3xl font-bold ${config.color}`}>{count}</span>
                      </div>
                      <div className={`text-sm font-medium ${config.color}`}>{config.label}</div>
                    </div>
                  );
                })}
              </div>

              {/* Ticket List by Status */}
              <div className="space-y-6">
                {Object.entries(STATUS_CONFIG).map(([status, config]) => {
                  const statusTickets = groupedTickets[status as keyof typeof groupedTickets] || [];
                  if (statusTickets.length === 0) return null;

                  return (
                    <div key={status} className="bg-[var(--bg-card)] border border-white/10 rounded-xl overflow-hidden backdrop-blur-sm">
                      {/* Section Header */}
                      <button
                        onClick={() => toggleSection(status)}
                        className={`w-full px-6 py-4 flex items-center justify-between ${config.hoverColor} transition-colors`}
                      >
                        <div className="flex items-center gap-4">
                          <span className={`text-3xl ${config.color}`}>{config.icon}</span>
                          <div className="text-left">
                            <h2 className={`text-xl font-bold ${config.color}`}>{config.label}</h2>
                            <p className="text-sm text-[var(--text-secondary)]">
                              {statusTickets.length} {statusTickets.length === 1 ? 'ticket' : 'tickets'}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className={`px-3 py-1 rounded-full ${config.bgColor} ${config.color} text-sm font-bold`}>
                            {statusTickets.length}
                          </div>
                          <span className={`text-2xl transition-transform ${expandedSections[status] ? 'rotate-180' : ''}`}>
                            ▼
                          </span>
                        </div>
                      </button>

                      {/* Ticket List */}
                      {expandedSections[status] && (
                        <div className="divide-y divide-white/5">
                          {statusTickets.map((ticket) => (
                            <div
                              key={ticket.id}
                              onClick={() => setSelectedTicket(ticket)}
                              className="p-6 hover:bg-white/5 cursor-pointer transition-all group"
                            >
                              {viewMode === 'detailed' ? (
                                /* Detailed View */
                                <div className="space-y-4">
                                  <div className="flex items-start justify-between gap-4">
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center gap-3 mb-2">
                                        <span className={`px-3 py-1 rounded-lg text-xs font-bold ${SEVERITY_CONFIG[ticket.severity]?.bgColor} ${SEVERITY_CONFIG[ticket.severity]?.color}`}>
                                          {SEVERITY_CONFIG[ticket.severity]?.icon} {ticket.severity}
                                        </span>
                                        <span className="text-xs text-[var(--text-muted)]">#{ticket.ticketId || ticket.id.slice(0, 8)}</span>
                                      </div>
                                      <h3 className="text-lg font-semibold text-[var(--text-primary)] group-hover:text-blue-400 transition-colors mb-2">
                                        {ticket.title}
                                      </h3>
                                      {ticket.description && (
                                        <p className="text-sm text-[var(--text-secondary)] line-clamp-2 mb-3">
                                          {ticket.description}
                                        </p>
                                      )}
                                      
                                      <div className="flex flex-wrap items-center gap-4 text-sm">
                                        <div className="flex items-center gap-2">
                                          <span className="text-[var(--text-muted)]">👤</span>
                                          <span className="text-[var(--text-secondary)]">
                                            {ticket.currentAssignee?.firstName && ticket.currentAssignee?.lastName
                                              ? `${ticket.currentAssignee.firstName} ${ticket.currentAssignee.lastName}`
                                              : ticket.assignedUser?.firstName && ticket.assignedUser?.lastName
                                              ? `${ticket.assignedUser.firstName} ${ticket.assignedUser.lastName}`
                                              : ticket.employeeName}
                                          </span>
                                        </div>
                                        
                                        <div className="flex items-center gap-2">
                                          <span className="text-[var(--text-muted)]">📅</span>
                                          <span className="text-[var(--text-secondary)]">
                                            {new Date(ticket.createdAt).toLocaleDateString()}
                                          </span>
                                        </div>

                                        {ticket.taskOwner && (
                                          <div className="flex items-center gap-2">
                                            <span className="text-[var(--text-muted)]">🎯</span>
                                            <span className="text-[var(--text-secondary)]">{ticket.taskOwner}</span>
                                          </div>
                                        )}
                                      </div>
                                    </div>

                                    {/* Quick Actions */}
                                    <div className="flex flex-col gap-2">
                                      {isTicketAssignee(ticket) ? (
                                        <select
                                          value={ticket.status}
                                          onChange={(e) => {
                                            e.stopPropagation();
                                            handleStatusChange(ticket.id, e.target.value, ticket);
                                          }}
                                          onClick={(e) => e.stopPropagation()}
                                          className={`px-3 py-2 rounded-lg text-sm font-medium ${config.bgColor} ${config.color} border ${config.borderColor} cursor-pointer hover:opacity-80 transition-opacity`}
                                        >
                                          {Object.entries(STATUS_CONFIG).map(([s, c]) => (
                                            <option key={s} value={s}>{c.icon} {c.label}</option>
                                          ))}
                                        </select>
                                      ) : (
                                        <div
                                          className={`px-3 py-2 rounded-lg text-sm font-medium ${config.bgColor} ${config.color} border ${config.borderColor} cursor-not-allowed opacity-70`}
                                          title="Only the assignee can change status"
                                        >
                                          {config.icon} {config.label}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                /* Compact View */
                                <div className="flex items-center justify-between gap-4">
                                  <div className="flex items-center gap-4 flex-1 min-w-0">
                                    <span className={`text-xl ${config.color}`}>{config.icon}</span>
                                    <span className={`px-2 py-1 rounded text-xs font-bold ${SEVERITY_CONFIG[ticket.severity]?.bgColor} ${SEVERITY_CONFIG[ticket.severity]?.color}`}>
                                      {ticket.severity}
                                    </span>
                                    <span className="font-semibold text-[var(--text-primary)] truncate flex-1 group-hover:text-blue-400 transition-colors">
                                      {ticket.title}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-4 text-sm">
                                    <span className="text-[var(--text-secondary)]">
                                      {ticket.currentAssignee?.firstName || ticket.assignedUser?.firstName || ticket.employeeName}
                                    </span>
                                    {isTicketAssignee(ticket) ? (
                                      <select
                                        value={ticket.status}
                                        onChange={(e) => {
                                          e.stopPropagation();
                                          handleStatusChange(ticket.id, e.target.value, ticket);
                                        }}
                                        onClick={(e) => e.stopPropagation()}
                                        className={`px-3 py-1 rounded-lg text-sm font-medium ${config.bgColor} ${config.color} border ${config.borderColor} cursor-pointer`}
                                      >
                                        {Object.entries(STATUS_CONFIG).map(([s, c]) => (
                                          <option key={s} value={s}>{c.label}</option>
                                        ))}
                                      </select>
                                    ) : (
                                      <div
                                        className={`px-3 py-1 rounded-lg text-sm font-medium ${config.bgColor} ${config.color} border ${config.borderColor} cursor-not-allowed opacity-70`}
                                        title="Only the assignee can change status"
                                      >
                                        {config.label}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {filteredTickets.length === 0 && !loading && (
                <div className="text-center py-20">
                  <div className="text-6xl mb-4">🎯</div>
                  <h3 className="text-2xl font-bold mb-2 text-[var(--text-primary)]">No Tickets Found</h3>
                  <p className="text-[var(--text-secondary)] mb-6">
                    {filters.search || filters.severity
                      ? 'Try adjusting your filters to see more tickets'
                      : 'Create your first ticket to get started'}
                  </p>
                  {!filters.search && !filters.severity && (
                    <button
                      onClick={() => setShowCreateModal(true)}
                      className="px-6 py-3 bg-gradient-to-r from-blue-600 to-cyan-600 text-white rounded-lg hover:from-blue-700 hover:to-cyan-700 transition-all shadow-lg shadow-blue-500/20 font-medium"
                    >
                      ✨ Create Your First Ticket
                    </button>
                  )}
                </div>
              )}

              {showCreateModal && (
                <CreateTicketModal
                  isOpen={showCreateModal}
                  onClose={() => setShowCreateModal(false)}
                  onSubmit={handleCreateTicket}
                  projectId={projectId}
                  projectName={project?.name}
                />
              )}

              {selectedTicket && selectedTicket.id && (
                <TicketDetailModal
                  ticketId={selectedTicket.id}
                  isOpen={!!selectedTicket}
                  onClose={() => setSelectedTicket(null)}
                  onUpdate={async () => {
                    await loadTickets();
                  }}
                />
              )}
            </div>
          </main>
        </div>
      </div>
    </ProtectedRoute>
  );
}

