'use client';

import React from 'react';
import { Ticket } from '@/lib/api';
import { motion } from 'framer-motion';
import { formatISTDateTimeShort } from '@/lib/timezone';
import { ChevronDown } from 'lucide-react';

interface TicketCardProps {
  ticket: Ticket;
  index?: number;
  onClick?: () => void;
  onStatusChange?: (ticketId: string, newStatus: Ticket['status']) => void;
  showStatusDropdown?: boolean;
  canEditStatus?: boolean; // If false, status dropdown will be hidden even if showStatusDropdown is true
}

const severityAccent: Record<
  Ticket['severity'],
  { badge: string; dot: string; label: string }
> = {
  P1: {
    badge: 'border-rose-200/50 bg-rose-50/80 text-rose-700 dark:bg-rose-500/15 dark:text-rose-100',
    dot: 'bg-rose-500',
    label: 'Critical',
  },
  P2: {
    badge: 'border-amber-200/50 bg-amber-50/80 text-amber-700 dark:bg-amber-500/15 dark:text-amber-100',
    dot: 'bg-amber-400',
    label: 'High',
  },
  P3: {
    badge: 'border-amber-100/50 bg-amber-50/60 text-amber-600 dark:bg-amber-400/10 dark:text-amber-100',
    dot: 'bg-amber-300',
    label: 'Medium',
  },
  P4: {
    badge: 'border-blue-200/50 bg-blue-50/70 text-blue-700 dark:bg-blue-500/10 dark:text-blue-100',
    dot: 'bg-blue-400',
    label: 'Low',
  },
};

const statusAccent: Record<Ticket['status'], { label: string; classes: string }> = {
  OPEN: {
    label: 'Ready',
    classes: 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200',
  },
  IN_PROGRESS: {
    label: 'In build',
    classes: 'bg-amber-100 text-amber-800 dark:bg-amber-400/20 dark:text-amber-100',
  },
  IN_REVIEW: {
    label: 'Review',
    classes: 'bg-blue-100 text-blue-700 dark:bg-blue-400/20 dark:text-blue-100',
  },
  COMPLETED: {
    label: 'Done',
    classes: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-100',
  },
  REOPENED: {
    label: 'Reopened',
    classes: 'bg-purple-100 text-purple-700 dark:bg-purple-400/20 dark:text-purple-100',
  },
  FORWARDED: {
    label: 'Forwarded',
    classes: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-400/20 dark:text-indigo-100',
  },
  RECURRING: {
    label: 'Recurring',
    classes: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-400/20 dark:text-cyan-100',
  },
};

const statusOptions: Array<{ value: Ticket['status']; label: string }> = [
  { value: 'OPEN', label: 'Open' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'IN_REVIEW', label: 'In Review' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'REOPENED', label: 'Reopened' },
] as Array<{ value: Ticket['status']; label: string }>;

// Sort alphabetically by label
statusOptions.sort((a, b) => a.label.localeCompare(b.label));

export default function TicketCard({ ticket, onClick, index = 0, onStatusChange, showStatusDropdown = true, canEditStatus = true }: TicketCardProps) {
  const severity = severityAccent[ticket.severity] ?? severityAccent.P4;
  const status = statusAccent[ticket.status];
  const assigneeInitials = ticket.currentAssignee
    ? `${ticket.currentAssignee.firstName[0] ?? ''}${ticket.currentAssignee.lastName[0] ?? ''}`
    : 'NA';

  const handleStatusChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    e.stopPropagation(); // Prevent card click
    const newStatus = e.target.value as Ticket['status'];
    if (newStatus !== ticket.status && onStatusChange) {
      onStatusChange(ticket.id, newStatus);
    }
  };

  return (
    <motion.article
      onClick={onClick}
      layout
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{
        opacity: 1,
        y: 0,
        scale: 1,
      }}
      transition={{
        delay: Math.min(index * 0.02, 0.12),
        type: 'spring',
        stiffness: 400,
        damping: 30,
      }}
      whileHover={{
        y: -2,
        transition: { duration: 0.15, type: 'spring', stiffness: 400 },
      }}
      className="group relative w-full cursor-pointer rounded-xl border border-white/10 bg-[var(--bg-card)]/95 backdrop-blur-sm p-4 text-left shadow-sm ring-1 ring-white/5 transition-all duration-200 hover:border-primary-300/40 hover:shadow-md hover:shadow-primary-500/5 hover:bg-[var(--bg-card)]"
      aria-label={`Ticket ${ticket.title}`}
    >
      <div className="relative flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5 flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <div className="h-1 w-1 rounded-full bg-primary-500/50"></div>
              <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
                {ticket.ticketState}
              </p>
            </div>
            <h4 className="text-base font-semibold leading-snug text-[var(--text-primary)] group-hover:text-primary-400 transition-colors line-clamp-2">
              {ticket.title}
            </h4>
          </div>
          {showStatusDropdown && onStatusChange && canEditStatus ? (
            <div className="relative flex-shrink-0" onClick={(e) => e.stopPropagation()}>
              <select
                value={ticket.status}
                onChange={handleStatusChange}
                className="appearance-none bg-[var(--bg-card)] border border-[var(--border-soft)] rounded-lg px-3 py-1.5 pr-8 text-xs font-medium text-[var(--text-primary)] focus:border-primary-400 focus:outline-none focus:ring-1 focus:ring-primary-500/20 cursor-pointer hover:border-primary-300/50 transition-all duration-150 min-w-[130px]"
              >
                {statusOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--text-muted)] pointer-events-none" />
            </div>
          ) : (
            <motion.span
              key={ticket.status}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className={`rounded-lg px-2.5 py-1 text-[10px] font-semibold ${status?.classes ?? ''}`}
            >
              {status?.label ?? ticket.status.replace('_', ' ')}
            </motion.span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10px] font-medium text-[var(--text-secondary)]">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 ${severity.badge}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${severity.dot}`} aria-hidden />
            <span className="font-semibold">{ticket.severity}</span>
            <span className="opacity-60">·</span>
            <span>{severity.label}</span>
          </span>
          {ticket.dailyTaskType && (
            <span className="inline-flex items-center rounded-md bg-[var(--bg-muted)]/60 px-2 py-0.5 text-[var(--text-secondary)]">
              {ticket.dailyTaskType}
            </span>
          )}
          {ticket.isOverdue && (
            <span className="inline-flex items-center rounded-md bg-rose-50/80 px-2 py-0.5 text-[10px] font-semibold text-rose-600 dark:bg-rose-500/15 dark:text-rose-100">
              ⚠️ Overdue
            </span>
          )}
          {ticket.blockedBy && ticket.blockedBy.length > 0 && (
            <span className="inline-flex items-center rounded-md bg-orange-50/80 px-2 py-0.5 text-[10px] font-semibold text-orange-600 dark:bg-orange-500/15 dark:text-orange-100">
              🔒 Blocked
            </span>
          )}
          {ticket.isReopened && (
            <span className="inline-flex items-center rounded-md bg-purple-50/80 px-2 py-0.5 text-[10px] font-semibold text-purple-600 dark:bg-purple-500/15 dark:text-purple-100">
              🔄 Reopened
            </span>
          )}
          {ticket.ownerApprovalPending && (
            <span className="inline-flex items-center rounded-md bg-amber-50/80 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:bg-amber-500/15 dark:text-amber-100">
              Approval pending
            </span>
          )}
          {ticket.isRecurringInstance && (
            <span className="inline-flex items-center gap-1 rounded-md bg-blue-50/80 px-2 py-0.5 text-[10px] font-semibold text-blue-600 dark:bg-blue-500/15 dark:text-blue-100">
              <span>🔁</span>
              <span>Recurring</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary-500/15 to-accent-500/15 text-xs font-semibold text-[var(--text-primary)] ring-1 ring-white/10">
              {assigneeInitials}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                {ticket.currentAssignee
                  ? `${ticket.currentAssignee.firstName} ${ticket.currentAssignee.lastName}`
                  : 'Unassigned'}
              </p>
              <p className="truncate text-[10px] text-[var(--text-secondary)] flex items-center gap-1">
                <span className="h-0.5 w-0.5 rounded-full bg-[var(--text-muted)]/40"></span>
                {ticket.employeeName} • {ticket.site}
              </p>
            </div>
          </div>
          {ticket.estimatedDays && (
            <div className="text-right px-2.5 py-1.5 rounded-lg bg-[var(--bg-muted)]/40 border border-white/5">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {ticket.estimatedDays}
              </p>
              <p className="text-[9px] uppercase tracking-[0.15em] text-[var(--text-muted)]">Days</p>
            </div>
          )}
        </div>

        {ticket.forwardMessage && (
          <motion.div 
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            className="rounded-lg border border-dashed border-primary-300/20 bg-primary-500/5 p-2.5 text-xs text-[var(--text-secondary)]"
          >
            <div className="flex items-start gap-1.5">
              <span className="text-primary-500 text-xs">💬</span>
              <p className="flex-1 leading-snug">{ticket.forwardMessage}</p>
            </div>
          </motion.div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1.5 border-t border-white/5 text-[9px] uppercase tracking-[0.2em] text-[var(--text-muted)]">
          <div className="flex items-center gap-1">
            <span className="h-0.5 w-0.5 rounded-full bg-[var(--text-muted)]/40"></span>
            <span>Created by {ticket.createdBy ? `${ticket.createdBy.firstName}` : 'System'}</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="h-0.5 w-0.5 rounded-full bg-[var(--text-muted)]/40"></span>
            <span>{formatISTDateTimeShort(ticket.createdAt)}</span>
          </div>
        </div>
      </div>
    </motion.article>
  );
}

