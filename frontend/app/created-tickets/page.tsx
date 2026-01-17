'use client';

import ProtectedRoute from '@/components/ProtectedRoute';
import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';
import AnimatedBackground from '@/components/ui/AnimatedBackground';
import { useState, useEffect } from 'react';
import { ticketsAPI, Ticket, projectsAPI, Project } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { motion } from 'framer-motion';
import { FileText, Loader2, CheckCircle2, Clock, AlertCircle, XCircle, RotateCcw, Check, X, Repeat } from 'lucide-react';
import Card3D from '@/components/ui/Card3D';
import GlassPanel from '@/components/ui/GlassPanel';
import TicketDetailModal from '@/components/TicketDetailModal';
import RecurringTicketDetailModal from '@/components/RecurringTicketDetailModal';
import Button3D from '@/components/ui/Button3D';
import { useToast } from '@/components/ui/Toast';
import { formatISTDateTimeShort } from '@/lib/timezone';

// Force dynamic rendering for this page (client-side only)
export const dynamic = 'force-dynamic';

export default function CreatedTicketsPage() {
  const user = useAuthStore((state) => state.user);
  const { success: showSuccessToast, error: showErrorToast } = useToast();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [processingTicketId, setProcessingTicketId] = useState<string | null>(null);

  useEffect(() => {
    loadProjects();
  }, []);

  useEffect(() => {
    loadTickets();
  }, [selectedProjectId]);

  const loadProjects = async () => {
    try {
      const response = await projectsAPI.getMyProjects();
      setProjects(response.projects || []);
    } catch (error) {
      console.error('Failed to load projects:', error);
    }
  };

  const loadTickets = async () => {
    try {
      setLoading(true);
      const response = await ticketsAPI.getCreatedByMe(selectedProjectId || undefined);
      // Handle both response structure and ensure tickets array exists
      if (response && typeof response === 'object') {
        if (Array.isArray(response)) {
          // If response is directly an array
          setTickets(response);
        } else if (response.tickets && Array.isArray(response.tickets)) {
          // If response has tickets property
          setTickets(response.tickets);
        } else {
          // Fallback: empty array
          console.warn('Unexpected response structure:', response);
          setTickets([]);
        }
      } else {
        console.warn('Invalid response:', response);
        setTickets([]);
      }
    } catch (error) {
      console.error('Failed to load created tickets:', error);
      setTickets([]);
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async (ticketId: string, e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent opening ticket detail modal
    try {
      setProcessingTicketId(ticketId);
      await ticketsAPI.approveFinal(ticketId);
      showSuccessToast('Ticket approved successfully!', 'Success');
      await loadTickets();
    } catch (error: any) {
      const errorMessage = error.response?.data?.detail || error.message || 'Failed to approve ticket';
      showErrorToast(errorMessage, 'Error');
    } finally {
      setProcessingTicketId(null);
    }
  };

  const handleReopen = async (ticketId: string, e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent opening ticket detail modal
    // Note: Reopen now requires a comment, so it should be done through the TicketDetailModal
    // This function is kept for backward compatibility but will show an error
    showErrorToast('Please use the ticket detail modal to reopen tickets. A comment is required when reopening.', 'Info');
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'COMPLETED':
        return <CheckCircle2 className="w-5 h-5 text-green-500" />;
      case 'IN_PROGRESS':
        return <Clock className="w-5 h-5 text-blue-500" />;
      case 'IN_REVIEW':
        return <AlertCircle className="w-5 h-5 text-yellow-500" />;
      case 'REOPENED':
        return <RotateCcw className="w-5 h-5 text-purple-500" />;
      case 'RECURRING':
        return <RotateCcw className="w-5 h-5 text-cyan-500" />;
      case 'OPEN':
        return <FileText className="w-5 h-5 text-gray-500" />;
      default:
        return <FileText className="w-5 h-5 text-gray-500" />;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'COMPLETED':
        return 'bg-green-500/20 text-green-400 border-green-500/30';
      case 'IN_PROGRESS':
        return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
      case 'IN_REVIEW':
        return 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30';
      case 'REOPENED':
        return 'bg-purple-500/20 text-purple-400 border-purple-500/30';
      case 'RECURRING':
        return 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30';
      case 'OPEN':
        return 'bg-gray-500/20 text-gray-400 border-gray-500/30';
      default:
        return 'bg-gray-500/20 text-gray-400 border-gray-500/30';
    }
  };

  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'P1':
        return 'bg-red-500/20 text-red-400 border-red-500/30';
      case 'P2':
        return 'bg-orange-500/20 text-orange-400 border-orange-500/30';
      case 'P3':
        return 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30';
      case 'P4':
        return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
      default:
        return 'bg-gray-500/20 text-gray-400 border-gray-500/30';
    }
  };

  const groupedTickets = tickets.reduce((acc, ticket) => {
    const status = ticket.status || 'OPEN';
    if (!acc[status]) {
      acc[status] = [];
    }
    acc[status].push(ticket);
    return acc;
  }, {} as Record<string, Ticket[]>);

  const statusOrder = ['RECURRING', 'OPEN', 'IN_PROGRESS', 'IN_REVIEW', 'COMPLETED', 'REOPENED'];
  const orderedStatuses = statusOrder.filter(status => groupedTickets[status]?.length > 0);

  return (
    <ProtectedRoute>
      <div className="flex min-h-screen w-full bg-[var(--bg-base)] text-[var(--text-primary)] transition-colors">
        <AnimatedBackground />
        <Sidebar />
        <div className="relative z-10 flex flex-1 flex-col">
          <Navbar searchTerm="" onSearchChange={() => {}} />
          <main className="relative flex-1 overflow-y-auto px-4 py-6 lg:px-8">
            <div className="container mx-auto">
              {/* Header */}
              <motion.div
                initial={{ opacity: 0, y: -20 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex flex-wrap justify-between items-center gap-4 mb-6"
              >
                <div>
                  <h1 className="text-3xl font-bold">Created Tickets</h1>
                  <p className="text-[var(--text-secondary)] mt-2">
                    View all tickets you have created
                  </p>
                </div>
                <div className="flex gap-3">
                  {/* Project Filter */}
                  {projects.length > 0 && (
                    <select
                      value={selectedProjectId}
                      onChange={(e) => setSelectedProjectId(e.target.value)}
                      className="appearance-none bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-xl px-4 py-2.5 pr-10 text-sm text-[var(--text-primary)] focus:border-primary-300 focus:outline-none cursor-pointer hover:border-primary-400/50 transition-colors"
                    >
                      <option value="">All Projects</option>
                      {projects.map((project) => (
                        <option key={project.id} value={project.id}>
                          {project.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </motion.div>

              {/* Stats */}
              <div className="grid gap-4 md:grid-cols-5 mb-6">
                {statusOrder.map((status) => {
                  const count = groupedTickets[status]?.length || 0;
                  return (
                    <motion.div
                      key={status}
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ delay: 0.1 }}
                    >
                      <Card3D intensity={8}>
                        <GlassPanel intensity="medium" className="p-4">
                          <div className="flex items-center justify-between">
                            <div>
                              <p className="text-xs text-[var(--text-muted)] mb-1">{status}</p>
                              <p className="text-2xl font-bold text-[var(--text-primary)]">{count}</p>
                            </div>
                            {getStatusIcon(status)}
                          </div>
                        </GlassPanel>
                      </Card3D>
                    </motion.div>
                  );
                })}
              </div>

              {/* Tickets List */}
              {loading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-8 h-8 animate-spin text-primary-500" />
                </div>
              ) : tickets.length === 0 ? (
                <div className="text-center py-16">
                  <div className="inline-block p-6 bg-[var(--bg-card)] rounded-2xl border border-white/10">
                    <FileText className="w-16 h-16 mx-auto text-[var(--text-muted)] mb-4" />
                    <p className="text-xl text-[var(--text-secondary)] mb-2">
                      No tickets created yet
                    </p>
                    <p className="text-sm text-[var(--text-muted)]">
                      Tickets you create will appear here
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  {orderedStatuses.map((status) => (
                    <motion.div
                      key={status}
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.2 }}
                    >
                      <Card3D intensity={10}>
                        <GlassPanel intensity="strong" className="overflow-hidden">
                          <div className="px-6 py-4 border-b border-white/10">
                            <h3 className="text-lg font-semibold text-[var(--text-primary)] flex items-center gap-2">
                              {getStatusIcon(status)}
                              {status} ({groupedTickets[status].length})
                            </h3>
                          </div>
                          <div className="p-6">
                            <div className="grid gap-4">
                              {groupedTickets[status].map((ticket) => (
                                <motion.div
                                  key={ticket.id}
                                  initial={{ opacity: 0, scale: 0.95 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  whileHover={{ scale: 1.02 }}
                                >
                                  <Card3D intensity={5}>
                                    <GlassPanel intensity="medium" className="p-4 hover:border-primary-400/50 transition-colors">
                                      <div className="flex items-start justify-between gap-4">
                                        <div 
                                          className="flex-1 min-w-0 cursor-pointer"
                                          onClick={() => {
                                            console.log('🎫 Opening ticket:', ticket.id, ticket.title, 'isRecurring:', ticket.isRecurring);
                                            if (!ticket.id) {
                                              console.error('❌ Ticket has no ID:', ticket);
                                              showErrorToast('Cannot open ticket: Invalid ticket data', 'Error');
                                              return;
                                            }
                                            setSelectedTicket(ticket);
                                          }}
                                        >
                                          <div className="flex items-center gap-2 mb-2">
                                            <h4 className="text-lg font-semibold text-[var(--text-primary)] truncate">
                                              {ticket.title}
                                            </h4>
                                            {ticket.isRecurring && (
                                              <span 
                                                className="px-2 py-1 rounded-full text-xs font-medium border bg-cyan-500/20 text-cyan-400 border-cyan-500/30 flex items-center gap-1"
                                                title="Recurring ticket template - Click to view details"
                                              >
                                                <Repeat className="w-3 h-3" />
                                                Recurring
                                              </span>
                                            )}
                                            <span className={`px-2 py-1 rounded-full text-xs font-medium border ${getSeverityColor(ticket.severity)}`}>
                                              {ticket.severity}
                                            </span>
                                          </div>
                                          {ticket.description && (
                                            <p className="text-sm text-[var(--text-secondary)] mb-3 line-clamp-2">
                                              {ticket.description}
                                            </p>
                                          )}
                                          <div className="flex flex-wrap gap-4 text-xs text-[var(--text-muted)]">
                                            {ticket.project && (
                                              <span>
                                                <span className="font-medium">Project:</span> {ticket.project.name}
                                              </span>
                                            )}
                                            {ticket.assignedUser && (
                                              <span>
                                                <span className="font-medium">Assigned to:</span> {ticket.assignedUser.firstName} {ticket.assignedUser.lastName}
                                              </span>
                                            )}
                                            <span>
                                              <span className="font-medium">Created:</span> {formatISTDateTimeShort(ticket.createdAt)}
                                            </span>
                                            {ticket.isRecurring && ticket.recurrenceType && (
                                              <span>
                                                <span className="font-medium">Recurrence:</span> {ticket.recurrenceType}
                                                {ticket.recurrenceInterval && ticket.recurrenceInterval > 1 && ` (Every ${ticket.recurrenceInterval})`}
                                                {ticket.occurrenceCount !== undefined && ` • ${ticket.occurrenceCount} generated`}
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                        <div className="flex-shrink-0 flex flex-col items-end gap-2">
                                          <span className={`px-3 py-1 rounded-full text-xs font-medium border ${getStatusColor(ticket.status)}`}>
                                            {ticket.status}
                                          </span>
                                          {/* Approval and Reopen buttons - Don't show for recurring ticket configurations */}
                                          {!ticket.isRecurring && ticket.status === 'COMPLETED' && (
                                            <div className="flex gap-2">
                                              {!ticket.ownerApprovalPending && (
                                                <button
                                                  onClick={(e) => handleApprove(ticket.id, e)}
                                                  disabled={processingTicketId === ticket.id}
                                                  className="px-3 py-1.5 bg-green-600 hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-medium rounded-lg transition-colors flex items-center gap-1"
                                                  title="Approve completion"
                                                >
                                                  <Check className="w-3 h-3" />
                                                  Approve
                                                </button>
                                              )}
                                              <button
                                                onClick={(e) => handleReopen(ticket.id, e)}
                                                disabled={processingTicketId === ticket.id}
                                                className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-medium rounded-lg transition-colors flex items-center gap-1"
                                                title="Reopen if not satisfied"
                                              >
                                                <RotateCcw className="w-3 h-3" />
                                                Reopen
                                              </button>
                                            </div>
                                          )}
                                          {!ticket.isRecurring && ticket.status === 'IN_REVIEW' && ticket.ownerApprovalPending && (
                                            <button
                                              onClick={(e) => handleApprove(ticket.id, e)}
                                              disabled={processingTicketId === ticket.id}
                                              className="px-3 py-1.5 bg-green-600 hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-medium rounded-lg transition-colors flex items-center gap-1"
                                              title="Approve completion"
                                            >
                                              <Check className="w-3 h-3" />
                                              Approve
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    </GlassPanel>
                                  </Card3D>
                                </motion.div>
                              ))}
                            </div>
                          </div>
                        </GlassPanel>
                      </Card3D>
                    </motion.div>
                  ))}
                </div>
              )}
            </div>
          </main>
        </div>
      </div>

      {/* Ticket Detail Modal for Regular Tickets */}
      {selectedTicket && selectedTicket.id && !selectedTicket.isRecurring && (
        <TicketDetailModal
          ticketId={selectedTicket.id}
          isOpen={!!selectedTicket}
          onClose={() => {
            console.log('🔒 Closing ticket detail modal');
            setSelectedTicket(null);
          }}
          onUpdate={async () => {
            console.log('🔄 Refreshing tickets after update');
            await loadTickets();
          }}
        />
      )}

      {/* Recurring Ticket Detail Modal for Templates */}
      {selectedTicket && selectedTicket.id && selectedTicket.isRecurring && (
        <RecurringTicketDetailModal
          recurringTicketId={selectedTicket.id}
          isOpen={!!selectedTicket}
          onClose={() => {
            console.log('🔒 Closing recurring ticket modal');
            setSelectedTicket(null);
          }}
          onUpdate={async () => {
            console.log('🔄 Refreshing tickets after update');
            await loadTickets();
          }}
        />
      )}
    </ProtectedRoute>
  );
}

