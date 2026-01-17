'use client';

import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { formatISTDate } from '@/lib/timezone';

export const dynamic = 'force-dynamic';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || '';
const getApiBaseURL = (): string => {
  if (!API_BASE_URL) return '/api';
  let baseUrl = API_BASE_URL.trim().replace(/\/+$/, '');
  if (baseUrl.endsWith('/api')) baseUrl = baseUrl.slice(0, -4);
  return `${baseUrl}/api`;
};

const API_URL = `${getApiBaseURL()}/public/tasks`;

type TaskStatus = 'OPEN' | 'IN_PROGRESS' | 'IN_REVIEW' | 'COMPLETED' | 'REOPENED';

interface PublicTask {
  task_id: string;
  task_title: string;
  department_name: string;
  status: TaskStatus;
  ticket_state?: 'OPEN' | 'CLOSE';
  created_at: string;
  updated_at: string;
}

interface StatusConfig {
  label: string;
  color: string;
  bgColor: string;
  borderColor: string;
}

const statusConfig: Record<TaskStatus | 'TRASHED', StatusConfig> = {
  COMPLETED: {
    label: 'Completed',
    color: 'text-emerald-700 dark:text-emerald-300',
    bgColor: 'bg-emerald-100 dark:bg-emerald-400/20',
    borderColor: 'border-emerald-300 dark:border-emerald-500/30',
  },
  IN_PROGRESS: {
    label: 'Ongoing',
    color: 'text-amber-700 dark:text-amber-300',
    bgColor: 'bg-amber-100 dark:bg-amber-400/20',
    borderColor: 'border-amber-300 dark:border-amber-500/30',
  },
  REOPENED: {
    label: 'With Issue',
    color: 'text-rose-700 dark:text-rose-300',
    bgColor: 'bg-rose-100 dark:bg-rose-400/20',
    borderColor: 'border-rose-300 dark:border-rose-500/30',
  },
  OPEN: {
    label: 'Scheduled',
    color: 'text-blue-700 dark:text-blue-300',
    bgColor: 'bg-blue-100 dark:bg-blue-400/20',
    borderColor: 'border-blue-300 dark:border-blue-500/30',
  },
  IN_REVIEW: {
    label: 'Ongoing',
    color: 'text-amber-700 dark:text-amber-300',
    bgColor: 'bg-amber-100 dark:bg-amber-400/20',
    borderColor: 'border-amber-300 dark:border-amber-500/30',
  },
  TRASHED: {
    label: 'Trashed',
    color: 'text-slate-700 dark:text-slate-300',
    bgColor: 'bg-slate-100 dark:bg-slate-400/20',
    borderColor: 'border-slate-300 dark:border-slate-500/30',
  },
};

const getStatusConfig = (task: PublicTask): StatusConfig => {
  if (task.ticket_state === 'CLOSE') return statusConfig.TRASHED;
  return statusConfig[task.status] || statusConfig.OPEN;
};

const POLL_INTERVAL = 8000;

export default function TasksBoardPage() {
  const [tasks, setTasks] = useState<PublicTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const fetchTasks = useCallback(async () => {
    try {
      const response = await axios.get<{ tasks: PublicTask[]; count: number }>(API_URL, { timeout: 10000 });
      // Filter out COMPLETED tickets - only show IN_PROGRESS and OPEN (Scheduled) tickets
      const filteredTasks = (response.data.tasks || []).filter(
        (task) => task.status !== 'COMPLETED'
      );
      setTasks(filteredTasks);
      setError(null);
      // Use local time instead of API call to reduce requests
      const now = new Date();
      const istTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
      setLastUpdated(istTime);
    } catch (err: any) {
      console.error('Failed to fetch tasks:', err);
      setError(err.response?.data?.detail || err.message || 'Failed to load tasks');
      setLastUpdated(new Date());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTasks();
    const interval = setInterval(fetchTasks, POLL_INTERVAL);
    return () => clearInterval(interval);
  }, [fetchTasks]);

  // Smooth continuous auto-scroll
  useEffect(() => {
    if (loading || tasks.length === 0) return;

    console.log('🔄 Auto-scroll enabled - smooth continuous scrolling');
    
    let scrollDirection: 'down' | 'up' = 'down';
    let isPaused = false;
    
    const scroll = () => {
      if (isPaused) return;

      const scrollHeight = document.documentElement.scrollHeight;
      const clientHeight = document.documentElement.clientHeight;
      const currentScroll = window.pageYOffset;
      
      if (scrollHeight <= clientHeight) {
        console.log('⚠️ Content fits in viewport, no scrolling needed');
        return;
      }

      const scrollSpeed = 0.5; // Very slow: 0.5 pixels per 50ms = 10px/second
      
      if (scrollDirection === 'down') {
        if (currentScroll + clientHeight >= scrollHeight - 10) {
          // Reached bottom, pause then go up
          isPaused = true;
          console.log('⬇️ Bottom reached, pausing...');
          setTimeout(() => {
            scrollDirection = 'up';
            isPaused = false;
            console.log('⬆️ Scrolling up');
          }, 3000);
        } else {
          window.scrollBy({ top: scrollSpeed, behavior: 'auto' });
        }
      } else {
        if (currentScroll <= 10) {
          // Reached top, pause then go down
          isPaused = true;
          console.log('⬆️ Top reached, pausing...');
          setTimeout(() => {
            scrollDirection = 'down';
            isPaused = false;
            console.log('⬇️ Scrolling down');
          }, 3000);
        } else {
          window.scrollBy({ top: -scrollSpeed, behavior: 'auto' });
        }
      }
    };

    const intervalId = setInterval(scroll, 50);

    return () => {
      console.log('🛑 Auto-scroll stopped');
      clearInterval(intervalId);
    };
  }, [loading, tasks.length]);

  const formatDate = (dateString: string) => formatISTDate(dateString);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-900 dark:to-slate-800 p-4">
      <div className="container mx-auto max-w-6xl">
        {/* Header */}
        <div className="mb-6">
          <h1 className="text-4xl font-bold text-slate-900 dark:text-white mb-2">
            📋 Company Task Board
          </h1>
          <p className="text-lg text-slate-600 dark:text-slate-400">
            Live Display • Auto-scrolling • Updates every {POLL_INTERVAL / 1000}s
            {lastUpdated && (
              <span className="ml-3">• Last updated: {formatDate(lastUpdated.toISOString())}</span>
            )}
          </p>
        </div>

        {/* Error */}
        {error && (
          <div className="mb-4 p-4 bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 rounded-lg">
            <p className="text-rose-700 dark:text-rose-300">{error}</p>
          </div>
        )}

        {/* Loading */}
        {loading && tasks.length === 0 ? (
          <div className="flex items-center justify-center py-20">
            <div className="text-center">
              <div className="inline-block animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-600 mb-4"></div>
              <p className="text-xl text-slate-600 dark:text-slate-400">Loading tasks...</p>
            </div>
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-800 rounded-lg shadow-xl overflow-hidden">
            <table className="w-full">
              <thead className="bg-slate-100 dark:bg-slate-900/50 border-b-2 border-slate-200 dark:border-slate-700 sticky top-0">
                <tr>
                  <th className="px-6 py-4 text-left text-sm font-bold text-slate-800 dark:text-slate-200 uppercase">Task Name</th>
                  <th className="px-6 py-4 text-left text-sm font-bold text-slate-800 dark:text-slate-200 uppercase">Department</th>
                  <th className="px-6 py-4 text-left text-sm font-bold text-slate-800 dark:text-slate-200 uppercase">Status</th>
                  <th className="px-6 py-4 text-left text-sm font-bold text-slate-800 dark:text-slate-200 uppercase">Created</th>
                  <th className="px-6 py-4 text-left text-sm font-bold text-slate-800 dark:text-slate-200 uppercase">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {tasks.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-12 text-center text-slate-500 dark:text-slate-400">
                      No tasks found
                    </td>
                  </tr>
                ) : (
                  tasks.map((task, index) => {
                    const status = getStatusConfig(task);
                    return (
                      <tr
                        key={task.task_id}
                        className={`${
                          index % 2 === 0 ? 'bg-white dark:bg-slate-800' : 'bg-slate-50 dark:bg-slate-800/50'
                        }`}
                      >
                        <td className="px-6 py-4">
                          <div className="text-base font-semibold text-slate-900 dark:text-white">
                            {task.task_title || 'Untitled Task'}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <div className="text-base text-slate-700 dark:text-slate-300">
                            {task.department_name}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-bold border ${status.color} ${status.bgColor} ${status.borderColor}`}
                          >
                            {status.label}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <div className="text-sm text-slate-600 dark:text-slate-400">
                            {formatDate(task.created_at)}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <div className="text-sm text-slate-600 dark:text-slate-400">
                            {formatDate(task.updated_at)}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Footer - Add padding so content can scroll */}
        <div className="mt-6 pb-screen text-center text-sm text-slate-500 dark:text-slate-400">
          <p>Total tasks: {tasks.length} • Auto-scrolling • Updates every {POLL_INTERVAL / 1000}s</p>
        </div>
      </div>
    </div>
  );
}
