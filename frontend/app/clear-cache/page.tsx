'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/lib/store';

export default function ClearCachePage() {
  const [status, setStatus] = useState('Clearing cache...');
  const [details, setDetails] = useState<string[]>([]);
  const router = useRouter();
  const clearAuth = useAuthStore((state) => state.clearAuth);

  useEffect(() => {
    const clearEverything = async () => {
      const logs: string[] = [];
      
      try {
        // Clear localStorage
        logs.push('🗑️ Clearing localStorage...');
        setDetails([...logs]);
        
        const keysToRemove = ['user', 'access_token', 'token', 'auth-storage'];
        keysToRemove.forEach(key => {
          if (localStorage.getItem(key)) {
            logs.push(`  ✓ Removed: ${key}`);
            localStorage.removeItem(key);
          }
        });
        
        // Clear Zustand store
        logs.push('🗑️ Clearing Zustand auth store...');
        setDetails([...logs]);
        clearAuth();
        logs.push('  ✓ Auth store cleared');
        
        // Clear sessionStorage
        logs.push('🗑️ Clearing sessionStorage...');
        setDetails([...logs]);
        sessionStorage.clear();
        logs.push('  ✓ SessionStorage cleared');
        
        // Clear service worker caches if available
        if ('caches' in window) {
          logs.push('🗑️ Clearing service worker caches...');
          setDetails([...logs]);
          const cacheNames = await caches.keys();
          await Promise.all(cacheNames.map(name => caches.delete(name)));
          logs.push(`  ✓ Cleared ${cacheNames.length} cache(s)`);
        }
        
        logs.push('');
        logs.push('✅ ALL CACHE CLEARED SUCCESSFULLY!');
        logs.push('');
        logs.push('🔄 Redirecting to login in 3 seconds...');
        setDetails(logs);
        setStatus('Cache cleared!');
        
        // Wait 3 seconds then redirect
        setTimeout(() => {
          window.location.href = '/login';
        }, 3000);
        
      } catch (error) {
        logs.push('');
        logs.push(`❌ Error: ${error}`);
        setDetails(logs);
        setStatus('Error clearing cache');
      }
    };
    
    clearEverything();
  }, [clearAuth]);

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center p-4">
      <div className="max-w-2xl w-full bg-white dark:bg-gray-800 rounded-lg shadow-xl p-8">
        <h1 className="text-3xl font-bold mb-6 text-center">{status}</h1>
        
        <div className="bg-gray-100 dark:bg-gray-900 p-6 rounded-lg font-mono text-sm">
          {details.map((line, i) => (
            <div key={i} className="mb-1">
              {line}
            </div>
          ))}
          {details.length === 0 && (
            <div className="text-center text-gray-500">Working...</div>
          )}
        </div>
        
        <div className="mt-6 text-center text-sm text-gray-600 dark:text-gray-400">
          <p>This will clear all cached data and force a fresh login.</p>
          <p className="mt-2">You will be redirected to the login page automatically.</p>
        </div>
      </div>
    </div>
  );
}
