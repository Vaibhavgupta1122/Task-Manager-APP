'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import ProtectedRoute from '@/components/ProtectedRoute';

// Force dynamic rendering for this page (client-side only)
export const dynamic = 'force-dynamic';

/**
 * Security Page - Backward Compatibility Route
 * 
 * This route is maintained for backward compatibility.
 * All security functionality has been moved to /settings page.
 * 
 * This page automatically redirects to /settings with the security tab active.
 */
export default function SecurityPage() {
  const router = useRouter();

  useEffect(() => {
    // Redirect to Settings page (security tab is default)
    router.replace('/settings');
  }, [router]);

  return (
    <ProtectedRoute>
      <div className="flex min-h-screen w-full items-center justify-center bg-[var(--bg-base)]">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-primary-600 mb-4"></div>
          <p className="text-gray-600 dark:text-gray-400">Redirecting to Settings...</p>
        </div>
      </div>
    </ProtectedRoute>
  );
}

