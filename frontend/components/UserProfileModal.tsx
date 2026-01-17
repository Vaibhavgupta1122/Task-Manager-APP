'use client';

import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Loader2, Ticket as TicketIcon, Calendar, AlertCircle, CheckCircle2, Clock, RotateCcw, ArrowRight, Repeat } from 'lucide-react';
import { ticketsAPI, Ticket, User } from '@/lib/api';
import Modal3D from './ui/Modal3D';
import Card3D from './ui/Card3D';
import GlassPanel from './ui/GlassPanel';
import TicketDetailModal from './TicketDetailModal';
import { formatISTDateTimeShort } from '@/lib/timezone';

interface UserProfileModalProps {
  user: User | null;
  isOpen: boolean;
  onClose: () => void;
}

const statusMeta: Record<Ticket['status'], { label: string; classes: string; icon: any }> = {
  OPEN: {
    label: 'Open',
    classes: 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-white',
    icon: Clock,
  },
  IN_PROGRESS: {
    label: 'In Progress',
    classes: 'bg-amber-100 text-amber-700 dark:bg-amber-400/20 dark:text-amber-200',
    icon: Clock,
  },
  IN_REVIEW: {
    label: 'In Review',
    classes: 'bg-blue-100 text-blue-700 dark:bg-blue-400/20 dark:text-blue-200',
    icon: Clock,
  },
  COMPLETED: {
    label: 'Completed',
    classes: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-200',
    icon: CheckCircle2,
  },
  REOPENED: {
    label: 'Reopened',
    classes: 'bg-purple-100 text-purple-700 dark:bg-purple-400/20 dark:text-purple-200',
    icon: RotateCcw,
  },
  FORWARDED: {
    label: 'Forwarded',
    classes: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-400/20 dark:text-indigo-100',
    icon: ArrowRight,
  },
  RECURRING: {
    label: 'Recurring',
    classes: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-400/20 dark:text-cyan-100',
    icon: Repeat,
  },
};

const severityMeta: Record<Ticket['severity'], { label: string; classes: string }> = {
  P1: {
    label: 'P1',
    classes: 'bg-rose-500/10 text-rose-500 border border-rose-500/30',
  },
  P2: {
    label: 'P2',
    classes: 'bg-orange-500/10 text-orange-500 border border-orange-500/30',
  },
  P3: {
    label: 'P3',
    classes: 'bg-amber-500/10 text-amber-500 border border-amber-500/30',
  },
  P4: {
    label: 'P4',
    classes: 'bg-sky-500/10 text-sky-500 border border-sky-500/30',
  },
};

export default function UserProfileModal({ user, isOpen, onClose }: UserProfileModalProps) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [showTicketDetail, setShowTicketDetail] = useState(false);

  useEffect(() => {
    if (isOpen && user) {
      loadUserTickets();
    } else {
      setTickets([]);
      setSelectedTicket(null);
      setShowTicketDetail(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, user?.id]);

  const loadUserTickets = async () => {
    if (!user) return;
    try {
      setLoading(true);
      setError('');
      const { tickets: userTickets } = await ticketsAPI.getUserTickets(user.id);
      setTickets(userTickets || []);
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to load tickets');
      console.error('Failed to load user tickets:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleTicketClick = (ticket: Ticket) => {
    console.log('🎫 Opening ticket from user profile:', ticket.id, ticket.title);
    if (!ticket.id) {
      console.error('❌ Ticket has no ID:', ticket);
      return;
    }
    setSelectedTicket(ticket);
    setShowTicketDetail(true);
  };

  const handleTicketDetailClose = () => {
    setShowTicketDetail(false);
    setSelectedTicket(null);
    loadUserTickets(); // Refresh tickets after any updates
  };

  const getInitials = (firstName: string, lastName: string) => {
    return `${firstName?.[0] || ''}${lastName?.[0] || ''}`.toUpperCase();
  };

  const getStatusCounts = () => {
    const counts = {
      OPEN: 0,
      IN_PROGRESS: 0,
      IN_REVIEW: 0,
      COMPLETED: 0,
      REOPENED: 0,
      FORWARDED: 0,
      RECURRING: 0,
    };
    tickets.forEach((ticket) => {
      counts[ticket.status] = (counts[ticket.status] || 0) + 1;
    });
    return counts;
  };

  const statusCounts = getStatusCounts();

  if (!user) return null;

  return (
    <>
      <Modal3D
        isOpen={isOpen}
        onClose={onClose}
        title={`${user.firstName} ${user.lastName}`}
        subtitle={user.employeeId}
        size="xl"
        showCloseButton={true}
      >
        <div className="space-y-6">
          {/* User Info */}
          <Card3D intensity={5}>
            <GlassPanel intensity="light" className="rounded-2xl p-6">
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-500 to-primary-600 text-white font-bold text-xl shadow-glow">
                  {getInitials(user.firstName, user.lastName)}
                </div>
                <div className="flex-1">
                  <h3 className="text-xl font-bold text-[var(--text-primary)]">
                    {user.firstName} {user.lastName}
                  </h3>
                  <p className="text-sm text-[var(--text-secondary)]">{user.email}</p>
                  {user.department && (
                    <p className="text-xs text-[var(--text-muted)] mt-1">
                      {user.department.name}
                      {user.team && ` • ${user.team.name}`}
                    </p>
                  )}
                </div>
              </div>
            </GlassPanel>
          </Card3D>

          {/* Status Summary */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {Object.entries(statusMeta).map(([status, meta]) => {
              const count = statusCounts[status as Ticket['status']] || 0;
              const Icon = meta.icon;
              return (
                <Card3D key={status} intensity={5}>
                  <GlassPanel intensity="light" className="rounded-xl p-4 text-center">
                    <Icon className="h-5 w-5 mx-auto mb-2 text-[var(--text-muted)]" />
                    <p className="text-2xl font-bold text-[var(--text-primary)]">{count}</p>
                    <p className="text-xs text-[var(--text-muted)] mt-1">{meta.label}</p>
                  </GlassPanel>
                </Card3D>
              );
            })}
          </div>

          {/* Tickets List */}
          <div>
            <h4 className="text-lg font-semibold text-[var(--text-primary)] mb-4 flex items-center gap-2">
              <TicketIcon className="h-5 w-5 text-primary-500" />
              All Tickets ({tickets.length})
            </h4>

            {loading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-8 h-8 animate-spin text-primary-500" />
              </div>
            ) : error ? (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-500">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-5 w-5" />
                  <p>{error}</p>
                </div>
              </div>
            ) : tickets.length === 0 ? (
              <div className="text-center py-12 rounded-xl border border-dashed border-[var(--border-soft)]">
                <TicketIcon className="h-12 w-12 mx-auto text-[var(--text-muted)] mb-4" />
                <p className="text-lg text-[var(--text-secondary)] mb-2">No tickets found</p>
                <p className="text-sm text-[var(--text-muted)]">This user has no tickets yet</p>
              </div>
            ) : (
              <div className="space-y-3 max-h-[500px] overflow-y-auto">
                {tickets.map((ticket) => {
                  const status = statusMeta[ticket.status];
                  const severity = severityMeta[ticket.severity];
                  const StatusIcon = status.icon;
                  return (
                    <motion.div
                      key={ticket.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      whileHover={{ scale: 1.01 }}
                      className="cursor-pointer"
                      onClick={() => handleTicketClick(ticket)}
                    >
                      <Card3D intensity={5}>
                        <GlassPanel intensity="light" className="rounded-xl p-4 hover:border-primary-400/50 transition-colors">
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-2">
                                <span className={`text-xs font-semibold px-2 py-1 rounded-full ${severity.classes}`}>
                                  {severity.label}
                                </span>
                                <span className={`text-xs font-semibold px-2 py-1 rounded-full ${status.classes} flex items-center gap-1`}>
                                  <StatusIcon className="h-3 w-3" />
                                  {status.label}
                                </span>
                                {ticket.ticketState === 'CLOSE' && (
                                  <span className="text-xs font-semibold px-2 py-1 rounded-full bg-slate-500/10 text-slate-500 border border-slate-500/30">
                                    Closed
                                  </span>
                                )}
                                {ticket.isReopened && (
                                  <span className="text-xs font-semibold px-2 py-1 rounded-full bg-purple-500/10 text-purple-500 border border-purple-500/30">
                                    Reopened
                                  </span>
                                )}
                              </div>
                              <h5 className="font-semibold text-[var(--text-primary)] mb-1 truncate">
                                {ticket.title}
                              </h5>
                              {ticket.description && (
                                <p className="text-sm text-[var(--text-secondary)] line-clamp-2 mb-2">
                                  {ticket.description}
                                </p>
                              )}
                              <div className="flex items-center gap-4 text-xs text-[var(--text-muted)]">
                                <span className="flex items-center gap-1">
                                  <Calendar className="h-3 w-3" />
                                  {formatISTDateTimeShort(ticket.createdAt)}
                                </span>
                                {ticket.assignedUser && (
                                  <span>
                                    Assigned: {ticket.assignedUser.firstName} {ticket.assignedUser.lastName}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </GlassPanel>
                      </Card3D>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </Modal3D>

      {/* Ticket Detail Modal */}
      {selectedTicket && selectedTicket.id && (
        <TicketDetailModal
          ticketId={selectedTicket.id}
          isOpen={showTicketDetail}
          onClose={() => {
            console.log('🔒 Closing ticket detail modal from user profile');
            handleTicketDetailClose();
          }}
          onUpdate={async () => {
            console.log('🔄 Refreshing tickets after update from user profile');
            await loadUserTickets();
          }}
        />
      )}
    </>
  );
}

