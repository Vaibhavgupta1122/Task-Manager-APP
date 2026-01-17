'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * Root page - Redirects to welcome/landing page.
 * 
 * This is the public-facing home page that everyone sees first.
 * Users can navigate to login from the header or tabs.
 * 
 * CLOUD RUN NOTE:
 * This page exists to handle root URL (/) requests.
 * Cloud Run requires all routes to return valid responses.
 */
export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    // Production-safe redirect: Always redirect to welcome page (landing page)
    // This works in both local and deployed environments
    if (typeof window !== 'undefined') {
      router.replace('/welcome');
    }
  }, [router]);

  // Show loading state while redirecting
  // This ensures Cloud Run gets a valid response for root URL
  return (
    <div className="flex items-center justify-center min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-900 dark:to-slate-800">
      <div className="text-center">
        <div className="inline-block animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-primary-600 mb-4"></div>
        <p className="text-slate-600 dark:text-slate-400">Loading...</p>
      </div>
    </div>
  );
}

