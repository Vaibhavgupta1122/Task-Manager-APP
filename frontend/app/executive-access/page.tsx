'use client';

import ProtectedRoute from '@/components/ProtectedRoute';
import ExecutiveAccessControlCenter from '@/components/ExecutiveAccessControlCenter';
import Sidebar from '@/components/Sidebar';
import AnimatedBackground from '@/components/ui/AnimatedBackground';

export const dynamic = 'force-dynamic';

/**
 * Executive Access Control Center
 * 
 * CEO & SUPER_ADMIN PAGE
 * This page provides executive-level access management capabilities.
 * Users with CEO role, SUPER_ADMIN role, or canCreateAccounts permission can access this page.
 */
export default function ExecutiveAccessPage() {
  return (
    <ProtectedRoute requiredRole={['CEO', 'SUPER_ADMIN']}>
      <div className="flex min-h-screen w-full bg-[var(--bg-base)] text-[var(--text-primary)] transition-colors">
        <AnimatedBackground />
        <Sidebar />
        <div className="relative z-10 flex flex-1 flex-col">
          <main className="relative flex-1 overflow-y-auto px-4 py-6 lg:px-8">
            <ExecutiveAccessControlCenter />
          </main>
        </div>
      </div>
    </ProtectedRoute>
  );
}

