'use client';

import { useState, useEffect } from 'react';
import Modal3D from './ui/Modal3D';
import Button3D from './ui/Button3D';
import { ticketsAPI } from '@/lib/api';
import { Repeat, Calendar, User as UserIcon, Tag, FileText, AlertCircle, Trash2, Edit, X, Clock } from 'lucide-react';
import { formatISTDate } from '@/lib/timezone';
import { useToast } from './ui/Toast';

interface RecurringTicketDetailModalProps {
  recurringTicketId: string;
  isOpen: boolean;
  onClose: () => void;
  onUpdate?: () => void | Promise<void>;
}

export default function RecurringTicketDetailModal({ 
  recurringTicketId, 
  isOpen, 
  onClose, 
  onUpdate 
}: RecurringTicketDetailModalProps) {
  const [recurringTicket, setRecurringTicket] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const { success: showSuccessToast, error: showErrorToast } = useToast();

  useEffect(() => {
    if (isOpen && recurringTicketId) {
      loadRecurringTicket();
    }
  }, [isOpen, recurringTicketId]);

  const loadRecurringTicket = async () => {
    try {
      setLoading(true);
      const response = await ticketsAPI.getRecurringTicket(recurringTicketId);
      setRecurringTicket(response.recurring_ticket || response);
    } catch (error: any) {
      console.error('Failed to load recurring ticket:', error);
      showErrorToast(
        error.response?.data?.detail || 'Failed to load recurring ticket template',
        'Error'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm('Are you sure you want to delete this recurring ticket template? This will not delete tickets that have already been generated.')) {
      return;
    }

    try {
      setDeleting(true);
      await ticketsAPI.deleteRecurringTicket(recurringTicketId);
      showSuccessToast('Recurring ticket template deleted successfully', 'Success');
      if (onUpdate) await onUpdate();
      onClose();
    } catch (error: any) {
      console.error('Failed to delete recurring ticket:', error);
      showErrorToast(
        error.response?.data?.detail || 'Failed to delete recurring ticket template',
        'Error'
      );
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <Modal3D isOpen={isOpen} onClose={onClose} title="Loading..." size="lg">
        <div className="flex items-center justify-center py-12">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary-300 border-t-transparent"></div>
        </div>
      </Modal3D>
    );
  }

  if (!recurringTicket) {
    return (
      <Modal3D isOpen={isOpen} onClose={onClose} title="Error" size="lg">
        <div className="flex flex-col items-center justify-center py-12">
          <AlertCircle className="w-16 h-16 text-red-500 mb-4" />
          <p className="text-[var(--text-primary)] text-lg font-semibold mb-2">
            Recurring ticket template not found
          </p>
          <p className="text-[var(--text-secondary)] text-sm">
            This template may have been deleted or you don't have permission to view it.
          </p>
        </div>
      </Modal3D>
    );
  }

  const getRecurrenceDescription = () => {
    const type = recurringTicket.recurrence_type || recurringTicket.recurrenceType;
    const interval = recurringTicket.recurrence_interval || recurringTicket.recurrenceInterval || 1;

    switch (type) {
      case 'DAILY':
        return interval === 1 ? 'Every day' : `Every ${interval} days`;
      case 'WEEKLY':
        return interval === 1 ? 'Every week' : `Every ${interval} weeks`;
      case 'MONTHLY':
        return interval === 1 ? 'Every month' : `Every ${interval} months`;
      case 'YEARLY':
        return interval === 1 ? 'Every year' : `Every ${interval} years`;
      case 'WEEKDAYS':
        return 'Every weekday (Mon-Fri)';
      case 'CUSTOM':
        return 'Custom schedule';
      default:
        return type || 'Unknown';
    }
  };

  const formatDate = (dateString: string | undefined) => {
    if (!dateString) return 'N/A';
    try {
      return formatISTDate(dateString);
    } catch {
      return dateString;
    }
  };

  const severityColors: Record<string, { bg: string; text: string }> = {
    P1: { bg: 'bg-rose-100 dark:bg-rose-500/20', text: 'text-rose-700 dark:text-rose-100' },
    P2: { bg: 'bg-amber-100 dark:bg-amber-500/20', text: 'text-amber-700 dark:text-amber-100' },
    P3: { bg: 'bg-yellow-100 dark:bg-yellow-500/20', text: 'text-yellow-700 dark:text-yellow-100' },
    P4: { bg: 'bg-blue-100 dark:bg-blue-500/20', text: 'text-blue-700 dark:text-blue-100' },
  };

  const severity = severityColors[recurringTicket.severity] || severityColors.P4;

  return (
    <Modal3D 
      isOpen={isOpen} 
      onClose={onClose} 
      title={recurringTicket.title}
      size="xl" 
      showCloseButton
    >
      <div className="space-y-6">
        {/* Template Badge */}
        <div className="flex items-center gap-2 p-4 bg-cyan-500/10 border border-cyan-500/30 rounded-xl">
          <Repeat className="w-5 h-5 text-cyan-400" />
          <div className="flex-1">
            <p className="text-sm font-semibold text-cyan-400">Recurring Ticket Template</p>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              This is an automated template that generates tickets based on a schedule
            </p>
          </div>
          {recurringTicket.is_active ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full bg-green-500/20 text-green-400 border border-green-500/30">
              <span className="w-2 h-2 rounded-full bg-green-500"></span>
              Active
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full bg-gray-500/20 text-gray-400 border border-gray-500/30">
              <span className="w-2 h-2 rounded-full bg-gray-500"></span>
              Inactive
            </span>
          )}
        </div>

        {/* Header Section */}
        <div className="flex flex-wrap gap-3">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium border ${severity.bg} ${severity.text}`}>
            <Tag className="w-3.5 h-3.5" />
            {recurringTicket.severity}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium border bg-cyan-100 text-cyan-700 dark:bg-cyan-500/20 dark:text-cyan-100">
            <Repeat className="w-3.5 h-3.5" />
            {getRecurrenceDescription()}
          </span>
          {(recurringTicket.recurrence_interval || recurringTicket.recurrenceInterval) > 1 && (
            <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium border bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-100">
              Interval: {recurringTicket.recurrence_interval || recurringTicket.recurrenceInterval}
            </span>
          )}
        </div>

        {/* Description */}
        {recurringTicket.description && (
          <div className="bg-[var(--bg-card)]/50 rounded-xl border border-[var(--border-soft)] p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)] mb-3">
              <FileText className="w-4 h-4 text-primary-500" />
              Description
            </h3>
            <p className="text-sm text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
              {recurringTicket.description}
            </p>
          </div>
        )}

        {/* Schedule Information */}
        <div className="bg-[var(--bg-card)]/50 rounded-xl border border-[var(--border-soft)] p-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)] mb-4">
            <Calendar className="w-4 h-4 text-primary-500" />
            Schedule Configuration
          </h3>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex items-center gap-3 p-3 bg-[var(--bg-muted)]/50 rounded-lg">
              <div className="flex-shrink-0 w-10 h-10 rounded-full bg-cyan-500/20 flex items-center justify-center">
                <Repeat className="w-5 h-5 text-cyan-400" />
              </div>
              <div>
                <p className="text-xs text-[var(--text-muted)] mb-1">Recurrence</p>
                <p className="text-sm font-semibold text-[var(--text-primary)]">{getRecurrenceDescription()}</p>
              </div>
            </div>
            {recurringTicket.next_run_at && (
              <div className="flex items-center gap-3 p-3 bg-[var(--bg-muted)]/50 rounded-lg">
                <div className="flex-shrink-0 w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center">
                  <Calendar className="w-5 h-5 text-blue-400" />
                </div>
                <div>
                  <p className="text-xs text-[var(--text-muted)] mb-1">Next Scheduled</p>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">{formatDate(recurringTicket.next_run_at)}</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Assignment Details */}
        <div className="bg-[var(--bg-card)]/50 rounded-xl border border-[var(--border-soft)] p-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)] mb-4">
            <UserIcon className="w-4 h-4 text-primary-500" />
            Assignment & Organization
          </h3>
          <div className="grid gap-4 md:grid-cols-2">
            {/* Project */}
            {recurringTicket.project && (
              <div className="flex items-start gap-3 p-3 bg-[var(--bg-muted)]/50 rounded-lg">
                <FileText className="w-5 h-5 text-primary-500 mt-0.5" />
                <div>
                  <p className="text-xs text-[var(--text-muted)] mb-1">Project</p>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">{recurringTicket.project.name}</p>
                  {recurringTicket.project.description && (
                    <p className="text-xs text-[var(--text-secondary)] mt-1 line-clamp-2">{recurringTicket.project.description}</p>
                  )}
                </div>
              </div>
            )}

            {/* Assigned User */}
            {recurringTicket.assignedUser && (
              <div className="flex items-start gap-3 p-3 bg-[var(--bg-muted)]/50 rounded-lg">
                <UserIcon className="w-5 h-5 text-green-500 mt-0.5" />
                <div>
                  <p className="text-xs text-[var(--text-muted)] mb-1">Assigned To</p>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {recurringTicket.assignedUser.firstName} {recurringTicket.assignedUser.lastName}
                  </p>
                  {recurringTicket.assignedUser.email && (
                    <p className="text-xs text-[var(--text-secondary)] mt-1">{recurringTicket.assignedUser.email}</p>
                  )}
                </div>
              </div>
            )}

            {/* Department */}
            {recurringTicket.department && (
              <div className="flex items-start gap-3 p-3 bg-[var(--bg-muted)]/50 rounded-lg">
                <div className="w-5 h-5 text-purple-500 mt-0.5">
                  <svg className="w-full h-full" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                  </svg>
                </div>
                <div>
                  <p className="text-xs text-[var(--text-muted)] mb-1">Department</p>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">{recurringTicket.department.name}</p>
                </div>
              </div>
            )}

            {/* Created By */}
            {recurringTicket.createdBy && (
              <div className="flex items-start gap-3 p-3 bg-[var(--bg-muted)]/50 rounded-lg">
                <UserIcon className="w-5 h-5 text-amber-500 mt-0.5" />
                <div>
                  <p className="text-xs text-[var(--text-muted)] mb-1">Created By</p>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {recurringTicket.createdBy.firstName} {recurringTicket.createdBy.lastName}
                  </p>
                  {recurringTicket.created_at && (
                    <p className="text-xs text-[var(--text-secondary)] mt-1">{formatDate(recurringTicket.created_at || recurringTicket.createdAt)}</p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Statistics */}
        <div className="bg-[var(--bg-card)]/50 rounded-xl border border-[var(--border-soft)] p-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)] mb-4">
            <AlertCircle className="w-4 h-4 text-primary-500" />
            Statistics & Status
          </h3>
          <div className="grid gap-4 md:grid-cols-3">
            {/* Tickets Generated */}
            <div className="text-center p-4 bg-[var(--bg-muted)]/50 rounded-lg border border-[var(--border-soft)]">
              <p className="text-3xl font-bold text-primary-500 mb-2">
                {recurringTicket.occurrence_count || 0}
              </p>
              <p className="text-xs text-[var(--text-muted)] uppercase tracking-wider">
                Tickets Generated
              </p>
            </div>

            {/* Severity Level */}
            <div className="text-center p-4 bg-[var(--bg-muted)]/50 rounded-lg border border-[var(--border-soft)]">
              <div className={`inline-flex items-center justify-center w-12 h-12 rounded-full mb-2 ${severity.bg}`}>
                <Tag className={`w-6 h-6 ${severity.text}`} />
              </div>
              <p className="text-xs text-[var(--text-muted)] uppercase tracking-wider">
                {recurringTicket.severity} Priority
              </p>
            </div>

            {/* Template Status */}
            <div className="text-center p-4 bg-[var(--bg-muted)]/50 rounded-lg border border-[var(--border-soft)]">
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-full mb-2 bg-[var(--bg-base)]">
                {recurringTicket.is_active ? (
                  <span className="w-6 h-6 rounded-full bg-green-500"></span>
                ) : (
                  <span className="w-6 h-6 rounded-full bg-gray-500"></span>
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)] uppercase tracking-wider">
                {recurringTicket.is_active ? 'Active' : 'Inactive'}
              </p>
            </div>
          </div>
        </div>

        {/* Custom Days (if weekly recurrence) */}
        {(recurringTicket.recurrence_type === 'WEEKLY' || recurringTicket.recurrenceType === 'WEEKLY') && 
         recurringTicket.days_of_week && recurringTicket.days_of_week.length > 0 && (
          <div className="bg-[var(--bg-card)]/50 rounded-xl border border-[var(--border-soft)] p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)] mb-4">
              <Calendar className="w-4 h-4 text-primary-500" />
              Weekly Schedule - Days of Week
            </h3>
            <div className="flex flex-wrap gap-3">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day, index) => {
                const isSelected = recurringTicket.days_of_week.includes(index + 1);
                return (
                  <div
                    key={day}
                    className={`flex flex-col items-center justify-center w-16 h-16 rounded-xl text-xs font-semibold transition-all ${
                      isSelected
                        ? 'bg-primary-500/20 text-primary-400 border-2 border-primary-500/50 shadow-lg'
                        : 'bg-[var(--bg-muted)]/30 text-[var(--text-muted)] border border-[var(--border-soft)] opacity-50'
                    }`}
                  >
                    <span className="text-lg mb-1">{isSelected ? '✓' : '○'}</span>
                    <span>{day}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Additional Configuration */}
        <div className="bg-[var(--bg-card)]/50 rounded-xl border border-[var(--border-soft)] p-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)] mb-4">
            <Tag className="w-4 h-4 text-primary-500" />
            Template Configuration
          </h3>
          <div className="grid gap-3 md:grid-cols-2">
            {/* Template ID */}
            <div className="flex items-center gap-2 p-3 bg-[var(--bg-muted)]/50 rounded-lg">
              <div className="text-xs text-[var(--text-muted)]">ID:</div>
              <code className="text-xs font-mono text-[var(--text-primary)] bg-[var(--bg-base)] px-2 py-1 rounded">
                {recurringTicket.id || 'N/A'}
              </code>
            </div>

            {/* Estimated Days */}
            {recurringTicket.estimated_days && (
              <div className="flex items-center gap-2 p-3 bg-[var(--bg-muted)]/50 rounded-lg">
                <Clock className="w-4 h-4 text-blue-500" />
                <div>
                  <p className="text-xs text-[var(--text-muted)]">Estimated Duration</p>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {recurringTicket.estimated_days} {recurringTicket.estimated_days === 1 ? 'day' : 'days'}
                  </p>
                </div>
              </div>
            )}

            {/* Last Generated */}
            {recurringTicket.last_run_at && (
              <div className="flex items-center gap-2 p-3 bg-[var(--bg-muted)]/50 rounded-lg">
                <Calendar className="w-4 h-4 text-amber-500" />
                <div>
                  <p className="text-xs text-[var(--text-muted)]">Last Generated</p>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {formatDate(recurringTicket.last_run_at)}
                  </p>
                </div>
              </div>
            )}

            {/* Recurrence Type Detail */}
            <div className="flex items-center gap-2 p-3 bg-[var(--bg-muted)]/50 rounded-lg">
              <Repeat className="w-4 h-4 text-cyan-500" />
              <div>
                <p className="text-xs text-[var(--text-muted)]">Recurrence Type</p>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {String(recurringTicket.recurrence_type || recurringTicket.recurrenceType || 'Unknown').toUpperCase()}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Important Note for Deletion */}
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-amber-500 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-amber-600 dark:text-amber-400 mb-1">
              Template Management
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Deleting this template will stop future ticket generation but won't affect tickets that have already been created. 
              You can deactivate instead of deleting to pause generation temporarily.
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center justify-between gap-3 pt-4 border-t border-[var(--border-soft)]">
          <div className="text-xs text-[var(--text-muted)]">
            <span className="font-semibold">Created:</span> {formatDate(recurringTicket.created_at || recurringTicket.createdAt)}
          </div>
          <div className="flex gap-3">
            <Button3D
              onClick={onClose}
              variant="secondary"
              className="px-6"
            >
              Close
            </Button3D>
            <Button3D
              onClick={handleDelete}
              variant="danger"
              disabled={deleting}
              className="px-6"
            >
              {deleting ? (
                <>
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent mr-2"></div>
                  Deleting...
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete Template
                </>
              )}
            </Button3D>
          </div>
        </div>
      </div>
    </Modal3D>
  );
}

