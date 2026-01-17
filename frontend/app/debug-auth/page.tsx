'use client';

import { useEffect, useState } from 'react';
import { useAuthStore } from '@/lib/store';
import { authAPI } from '@/lib/api';
import { isCEO, isSuperAdmin, isProjectManagement, getRoleBasedRedirectPath } from '@/lib/role-utils';

export default function DebugAuthPage() {
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const [freshUser, setFreshUser] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const fetchFreshData = async () => {
    setLoading(true);
    try {
      const response = await authAPI.getMe();
      setFreshUser(response.user || response);
    } catch (err) {
      console.error('Failed to fetch user:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFreshData();
  }, []);

  const clearAndReload = () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('user');
      localStorage.removeItem('access_token');
      window.location.reload();
    }
  };

  const redirectPath = user ? getRoleBasedRedirectPath(user) : '/board';

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <h1 className="text-3xl font-bold">Auth Debug Page</h1>
        
        <div className="bg-white dark:bg-gray-800 p-6 rounded-lg shadow">
          <h2 className="text-xl font-semibold mb-4">Stored User (from Zustand)</h2>
          <pre className="bg-gray-100 dark:bg-gray-900 p-4 rounded overflow-auto text-sm">
            {JSON.stringify(user, null, 2)}
          </pre>
          
          <div className="mt-4 space-y-2">
            <p><strong>Has User:</strong> {user ? 'Yes' : 'No'}</p>
            <p><strong>Has Role:</strong> {user?.role ? 'Yes' : 'No'}</p>
            <p><strong>Role Name:</strong> {user?.role?.name || 'N/A'}</p>
            <p><strong>Role Type:</strong> {typeof user?.role?.name}</p>
            <p><strong>Is CEO:</strong> {isCEO(user) ? 'Yes' : 'No'}</p>
            <p><strong>Is Super Admin:</strong> {isSuperAdmin(user) ? 'Yes' : 'No'}</p>
            <p><strong>Is Project Management:</strong> {isProjectManagement(user) ? 'Yes' : 'No'}</p>
            <p><strong>Redirect Path:</strong> {redirectPath}</p>
            <p><strong>Can Create Accounts:</strong> {user?.canCreateAccounts ? 'Yes' : 'No'}</p>
          </div>
        </div>

        <div className="bg-white dark:bg-gray-800 p-6 rounded-lg shadow">
          <h2 className="text-xl font-semibold mb-4">Fresh User (from API)</h2>
          <button
            onClick={fetchFreshData}
            disabled={loading}
            className="mb-4 px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50"
          >
            {loading ? 'Loading...' : 'Refresh from API'}
          </button>
          <pre className="bg-gray-100 dark:bg-gray-900 p-4 rounded overflow-auto text-sm">
            {JSON.stringify(freshUser, null, 2)}
          </pre>
          
          {freshUser && (
            <div className="mt-4 space-y-2">
              <p><strong>Has Role:</strong> {freshUser?.role ? 'Yes' : 'No'}</p>
              <p><strong>Role Name:</strong> {freshUser?.role?.name || 'N/A'}</p>
              <p><strong>Is CEO:</strong> {isCEO(freshUser) ? 'Yes' : 'No'}</p>
              <p><strong>Is Super Admin:</strong> {isSuperAdmin(freshUser) ? 'Yes' : 'No'}</p>
              <p><strong>Fresh Redirect Path:</strong> {getRoleBasedRedirectPath(freshUser)}</p>
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-gray-800 p-6 rounded-lg shadow">
          <h2 className="text-xl font-semibold mb-4">localStorage</h2>
          <pre className="bg-gray-100 dark:bg-gray-900 p-4 rounded overflow-auto text-sm">
            {typeof window !== 'undefined' && JSON.stringify({
              access_token: localStorage.getItem('access_token')?.substring(0, 50) + '...',
              user: localStorage.getItem('user') ? JSON.parse(localStorage.getItem('user') || '{}') : null
            }, null, 2)}
          </pre>
        </div>

        <div className="bg-red-50 dark:bg-red-900/20 p-6 rounded-lg">
          <h2 className="text-xl font-semibold mb-4 text-red-800 dark:text-red-200">Danger Zone</h2>
          <button
            onClick={clearAndReload}
            className="px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700"
          >
            Clear All Auth Data & Reload
          </button>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
            This will clear all stored auth data and reload the page. You'll need to log in again.
          </p>
        </div>
      </div>
    </div>
  );
}
