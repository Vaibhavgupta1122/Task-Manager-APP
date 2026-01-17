'use client';

import ProtectedRoute from '@/components/ProtectedRoute';
import Sidebar from '@/components/Sidebar';
import Navbar from '@/components/Navbar';
import AnimatedBackground from '@/components/ui/AnimatedBackground';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { auditLogsAPI, AuditLog, AuditLogsFilters } from '@/lib/api';
import { useAuthStore } from '@/lib/store';

// Force dynamic rendering for this page (client-side only)
export const dynamic = 'force-dynamic';

/**
 * Audit Logs Page
 * 
 * CEO-ONLY PAGE
 * This page provides comprehensive audit log viewing capabilities.
 * Only users with the CEO role can access this page.
 */
export default function AuditLogsPage() {
  const router = useRouter();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [filters, setFilters] = useState<AuditLogsFilters>({
    page: 1,
    limit: 50,
  });
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: 50,
    totalPages: 0,
    hasNext: false,
    hasPrev: false,
  });

  // Load logs when filters change (ProtectedRoute handles auth check)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    loadLogs();
  }, [filters]);

  const loadLogs = async () => {
    try {
      setLoading(true);
      setError(null);
      console.log('Loading audit logs with filters:', filters);
      const response = await auditLogsAPI.getLogs(filters);
      console.log('Audit logs response:', response);
      setLogs(response.logs);
      setPagination(response.pagination);
    } catch (err: any) {
      console.error('Error loading audit logs:', err);
      console.error('Error details:', err.response);
      setError(err.response?.data?.detail || 'Failed to load audit logs');
      if (err.response?.status === 403) {
        router.replace('/board');
      }
    } finally {
      setLoading(false);
    }
  };

  const toggleRow = (logId: string) => {
    const newExpanded = new Set(expandedRows);
    if (newExpanded.has(logId)) {
      newExpanded.delete(logId);
    } else {
      newExpanded.add(logId);
    }
    setExpandedRows(newExpanded);
  };

  const handleFilterChange = (key: keyof AuditLogsFilters, value: any) => {
    setFilters((prev) => ({
      ...prev,
      [key]: value,
      page: 1, // Reset to first page when filters change
    }));
  };

  const handlePageChange = (newPage: number) => {
    setFilters((prev) => ({ ...prev, page: newPage }));
  };

  const formatDate = (dateString: string) => {
    try {
      const date = new Date(dateString);
      return date.toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return dateString;
    }
  };

  const downloadLogs = async (format: 'csv' | 'json' = 'csv') => {
    try {
      setError(null);
      setLoading(true);
      // Use the export endpoint which handles all logs without pagination
      await auditLogsAPI.exportLogs(format, filters);
      // Success - no error message needed
    } catch (err: any) {
      console.error('Error downloading logs:', err);
      const errorMessage = err?.message || err?.response?.data?.detail || 'Failed to download audit logs. Please try again.';
      setError(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const renderDetails = (log: AuditLog) => {
    const before = log.details?.before || log.before;
    const after = log.details?.after || log.after;
    const metadata = log.details?.metadata || log.metadata;

    return (
      <div className="space-y-4">
        {/* Summary (always visible when expanded) */}
        <div>
          <div className="text-sm font-semibold text-blue-400 mb-2">Description:</div>
          <div className="bg-blue-900/20 border border-blue-500/30 rounded p-3 text-sm">
            {log.actionDescription || log.summary || `${log.actionType} on ${log.entityType}`}
          </div>
        </div>

        {/* Before/After State Changes */}
        {(before || after) && (
          <div className="space-y-3">
            <div className="text-sm font-semibold">State Changes:</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {before && (
                <div>
                  <div className="text-xs font-semibold text-red-400 mb-2">Before:</div>
                  <pre className="bg-red-900/20 border border-red-500/30 rounded p-3 text-xs overflow-x-auto max-h-64 overflow-y-auto">
                    {JSON.stringify(before, null, 2)}
                  </pre>
                </div>
              )}
              {after && (
                <div>
                  <div className="text-xs font-semibold text-green-400 mb-2">After:</div>
                  <pre className="bg-green-900/20 border border-green-500/30 rounded p-3 text-xs overflow-x-auto max-h-64 overflow-y-auto">
                    {JSON.stringify(after, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Additional Metadata */}
        {metadata && Object.keys(metadata).length > 0 && (
          <div>
            <div className="text-sm font-semibold mb-2">Additional Metadata:</div>
            <pre className="bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded p-3 text-xs overflow-x-auto max-h-48 overflow-y-auto">
              {JSON.stringify(metadata, null, 2)}
            </pre>
          </div>
        )}

        {/* User Agent */}
        {log.userAgent && (
          <div className="text-sm">
            <span className="font-semibold">User Agent:</span>{' '}
            <span className="text-[var(--text-secondary)] text-xs">{log.userAgent}</span>
          </div>
        )}
      </div>
    );
  };

  if (loading && logs.length === 0) {
    return (
      <ProtectedRoute>
        <div className="flex min-h-screen w-full bg-[var(--bg-base)] text-[var(--text-primary)] transition-colors">
          <AnimatedBackground />
          <Sidebar />
          <div className="relative z-10 flex flex-1 flex-col">
            <Navbar searchTerm="" onSearchChange={() => {}} />
            <main className="relative flex-1 overflow-y-auto px-4 py-6 lg:px-8 flex items-center justify-center">
              <div className="text-lg">Loading audit logs...</div>
            </main>
          </div>
        </div>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute requiredRole="CEO">
      <div className="flex min-h-screen w-full bg-[var(--bg-base)] text-[var(--text-primary)] transition-colors">
        <AnimatedBackground />
        <Sidebar />
        <div className="relative z-10 flex flex-1 flex-col">
          <Navbar searchTerm="" onSearchChange={() => {}} />
          <main className="relative flex-1 overflow-y-auto px-4 py-6 lg:px-8">
            <div className="max-w-7xl mx-auto">
              <div className="mb-6 flex items-center justify-between">
                <div>
                  <h1 className="text-3xl font-bold mb-2">Audit Logs</h1>
                  <p className="text-[var(--text-secondary)]">
                    Complete audit trail of all system events. Logs are immutable and append-only.
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => downloadLogs('csv')}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors flex items-center gap-2 text-sm font-medium"
                    title="Download as CSV"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    Download CSV
                  </button>
                  <button
                    onClick={() => downloadLogs('json')}
                    className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded-lg transition-colors flex items-center gap-2 text-sm font-medium"
                    title="Download as JSON"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    Download JSON
                  </button>
                </div>
              </div>

              {error && (
                <div className="mb-4 p-4 bg-red-900/20 border border-red-500/30 rounded text-red-400">
                  {error}
                </div>
              )}

              {/* Filters */}
              <div className="mb-6 p-4 bg-[var(--bg-secondary)] rounded-lg border border-[var(--border-color)]">
                <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">Action</label>
                    <input
                      type="text"
                      value={filters.action || ''}
                      onChange={(e) => handleFilterChange('action', e.target.value || undefined)}
                      placeholder="Filter by action"
                      className="w-full px-3 py-2 bg-[var(--bg-base)] border border-[var(--border-color)] rounded text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Entity Type</label>
                    <select
                      value={filters.entity_type || ''}
                      onChange={(e) => handleFilterChange('entity_type', e.target.value || undefined)}
                      className="w-full px-3 py-2 bg-[var(--bg-base)] border border-[var(--border-color)] rounded text-sm"
                    >
                      <option value="">All</option>
                      <option value="USER">USER</option>
                      <option value="TASK">TASK</option>
                      <option value="PROJECT">PROJECT</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Actor Role</label>
                    <input
                      type="text"
                      value={filters.actor_role || ''}
                      onChange={(e) => handleFilterChange('actor_role', e.target.value || undefined)}
                      placeholder="Filter by role"
                      className="w-full px-3 py-2 bg-[var(--bg-base)] border border-[var(--border-color)] rounded text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Start Date</label>
                    <input
                      type="date"
                      value={filters.start_date || ''}
                      onChange={(e) => handleFilterChange('start_date', e.target.value || undefined)}
                      className="w-full px-3 py-2 bg-[var(--bg-base)] border border-[var(--border-color)] rounded text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">End Date</label>
                    <input
                      type="date"
                      value={filters.end_date || ''}
                      onChange={(e) => handleFilterChange('end_date', e.target.value || undefined)}
                      className="w-full px-3 py-2 bg-[var(--bg-base)] border border-[var(--border-color)] rounded text-sm"
                    />
                  </div>
                </div>
                <div className="mt-4 flex gap-2">
                  <button
                    onClick={() => setFilters({ page: 1, limit: 50 })}
                    className="px-4 py-2 bg-[var(--bg-base)] border border-[var(--border-color)] rounded hover:bg-[var(--bg-tertiary)] transition-colors text-sm"
                  >
                    Clear Filters
                  </button>
                </div>
              </div>

              {/* Pagination Info */}
              <div className="mb-4 flex items-center justify-between">
                <div className="text-sm text-[var(--text-secondary)]">
                  Showing <span className="font-semibold text-[var(--text-primary)]">{logs.length}</span> of{' '}
                  <span className="font-semibold text-[var(--text-primary)]">{pagination.total}</span> logs
                  {pagination.totalPages > 1 && (
                    <> (Page <span className="font-semibold text-[var(--text-primary)]">{pagination.page}</span> of{' '}
                    <span className="font-semibold text-[var(--text-primary)]">{pagination.totalPages}</span>)</>
                  )}
                </div>
                {pagination.total > 0 && (
                  <div className="text-xs text-[var(--text-secondary)]">
                    All logs are permanently stored and cannot be deleted
                  </div>
                )}
              </div>

              {/* Logs Table */}
              <div className="bg-[var(--bg-secondary)] rounded-lg border border-[var(--border-color)] overflow-hidden shadow-lg">
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-gradient-to-r from-[var(--bg-tertiary)] to-[var(--bg-secondary)] border-b-2 border-[var(--border-color)]">
                      <tr>
                        <th className="px-4 py-4 text-left text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">Timestamp</th>
                        <th className="px-4 py-4 text-left text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">Summary</th>
                        <th className="px-4 py-4 text-left text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">Actor</th>
                        <th className="px-4 py-4 text-left text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">Entity</th>
                        <th className="px-4 py-4 text-left text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {logs.map((log) => (
                        <>
                          <tr
                            key={log.id}
                            className="border-b border-[var(--border-color)]/50 hover:bg-[var(--bg-tertiary)]/50 cursor-pointer transition-all duration-150 group"
                            onClick={() => toggleRow(log.id)}
                          >
                            <td className="px-4 py-3 text-sm whitespace-nowrap">
                              {formatDate(log.timestamp || log.createdAt)}
                            </td>
                            <td className="px-4 py-3 text-sm">
                              <div className="max-w-md">
                                <div className="font-medium text-[var(--text-primary)] mb-1.5 line-clamp-2" title={log.actionDescription || log.summary}>
                                  {log.actionDescription || log.summary || `${log.actionType || log.action} on ${log.entityType}`}
                                </div>
                                <div className="text-xs">
                                  <span className={`px-2 py-1 rounded-md text-xs font-medium ${
                                    (log.actionType || log.action)?.includes('CREATE') ? 'bg-green-900/30 text-green-300' :
                                    (log.actionType || log.action)?.includes('UPDATE') || (log.actionType || log.action)?.includes('CHANGE') ? 'bg-yellow-900/30 text-yellow-300' :
                                    (log.actionType || log.action)?.includes('DELETE') || (log.actionType || log.action)?.includes('REMOVE') ? 'bg-red-900/30 text-red-300' :
                                    (log.actionType || log.action)?.includes('LOGIN') || (log.actionType || log.action)?.includes('SUCCESS') ? 'bg-blue-900/30 text-blue-300' :
                                    'bg-gray-900/30 text-gray-300'
                                  }`}>
                                    {log.actionType || log.action}
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-sm">
                              <div className="flex items-center gap-2">
                                <div className="w-8 h-8 rounded-full bg-blue-600/20 flex items-center justify-center flex-shrink-0">
                                  <span className="text-blue-400 text-xs font-semibold">
                                    {log.actorEmail ? log.actorEmail.charAt(0).toUpperCase() : 'S'}
                                  </span>
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="font-medium text-[var(--text-primary)] truncate" title={log.actorEmail || 'System'}>
                                    {log.actorEmail || 'System'}
                                  </div>
                                  {log.actorRole && (
                                    <div className="text-xs text-[var(--text-secondary)]">
                                      <span className="px-1.5 py-0.5 bg-purple-900/30 text-purple-300 rounded text-[10px] font-medium">
                                        {log.actorRole}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-sm">
                              <div className="flex items-start gap-2">
                                <div className={`w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0 ${
                                  log.entityType === 'TASK' ? 'bg-yellow-400' :
                                  log.entityType === 'USER' ? 'bg-blue-400' :
                                  log.entityType === 'PROJECT' ? 'bg-green-400' : 'bg-gray-400'
                                }`} />
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-1">
                                    {log.entityType}
                                  </div>
                                  {(() => {
                                    // Show meaningful entity information based on type
                                    if (log.entityType === 'TASK') {
                                      const taskTitle = log.details?.after?.title || 
                                                       log.details?.after?.ticket_title ||
                                                       log.after?.title ||
                                                       log.after?.ticket_title;
                                      if (taskTitle) {
                                        return (
                                          <div className="text-sm font-medium text-[var(--text-primary)] truncate max-w-[250px]" title={taskTitle}>
                                            {taskTitle}
                                          </div>
                                        );
                                      }
                                    } else if (log.entityType === 'USER') {
                                      // For USER entities, show different info than actor
                                      const userEmail = log.entityName || 
                                                       log.details?.after?.email || 
                                                       log.after?.email;
                                      // Only show if different from actor email
                                      if (userEmail && userEmail !== log.actorEmail) {
                                        return (
                                          <div className="text-sm font-medium text-[var(--text-primary)] truncate max-w-[250px]" title={userEmail}>
                                            {userEmail}
                                          </div>
                                        );
                                      } else if (log.entityId) {
                                        return (
                                          <div className="text-xs text-[var(--text-secondary)] italic">
                                            User Account
                                          </div>
                                        );
                                      }
                                    } else if (log.entityType === 'PROJECT') {
                                      const projectName = log.entityName ||
                                                         log.details?.after?.name || 
                                                         log.details?.after?.project_name ||
                                                         log.after?.name ||
                                                         log.after?.project_name;
                                      if (projectName) {
                                        return (
                                          <div className="text-sm font-medium text-[var(--text-primary)] truncate max-w-[250px]" title={projectName}>
                                            {projectName}
                                          </div>
                                        );
                                      }
                                    }
                                    
                                    // Use entityName if available
                                    if (log.entityName) {
                                      return (
                                        <div className="text-sm font-medium text-[var(--text-primary)] truncate max-w-[250px]" title={log.entityName}>
                                          {log.entityName}
                                        </div>
                                      );
                                    }
                                    
                                    // Fallback: Show entity ID if no meaningful name found
                                    if (log.entityId) {
                                      return (
                                        <div className="text-xs text-[var(--text-secondary)] font-mono" title={log.entityId}>
                                          {log.entityId.substring(0, 12)}...
                                        </div>
                                      );
                                    }
                                    return (
                                      <div className="text-xs text-[var(--text-secondary)] italic">
                                        N/A
                                      </div>
                                    );
                                  })()}
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-sm">
                              <button className="text-blue-400 hover:text-blue-300 flex items-center gap-2 px-3 py-1.5 rounded-md hover:bg-blue-900/20 transition-colors group-hover:bg-blue-900/10">
                                <span className="text-xs">{expandedRows.has(log.id) ? '▼' : '▶'}</span>
                                <span className="text-xs font-medium">{expandedRows.has(log.id) ? 'Hide' : 'Show'} Details</span>
                              </button>
                            </td>
                          </tr>
                          {expandedRows.has(log.id) && (
                            <tr key={`${log.id}-details`}>
                              <td colSpan={5} className="px-4 py-4 bg-[var(--bg-base)]">
                                {renderDetails(log)}
                              </td>
                            </tr>
                          )}
                        </>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Pagination Controls */}
              {pagination.totalPages > 1 && (
                <div className="mt-6 flex items-center justify-between">
                  <button
                    onClick={() => handlePageChange(pagination.page - 1)}
                    disabled={!pagination.hasPrev}
                    className="px-4 py-2 bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded hover:bg-[var(--bg-tertiary)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    Previous
                  </button>
                  <span className="text-sm text-[var(--text-secondary)]">
                    Page {pagination.page} of {pagination.totalPages}
                  </span>
                  <button
                    onClick={() => handlePageChange(pagination.page + 1)}
                    disabled={!pagination.hasNext}
                    className="px-4 py-2 bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded hover:bg-[var(--bg-tertiary)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    Next
                  </button>
                </div>
              )}

              {logs.length === 0 && !loading && (
                <div className="text-center py-12 text-[var(--text-secondary)]">
                  No audit logs found matching your filters.
                </div>
              )}
            </div>
          </main>
        </div>
      </div>
    </ProtectedRoute>
  );
}
