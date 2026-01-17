'use client';

import ProtectedRoute from '@/components/ProtectedRoute';
import ExecutiveAccessControlCenter from '@/components/ExecutiveAccessControlCenter';
import Sidebar from '@/components/Sidebar';
import AnimatedBackground from '@/components/ui/AnimatedBackground';

export const dynamic = 'force-dynamic';

/**
 * Account Creation Page
 * 
 * PERMISSION-RESTRICTED PAGE
 * This page provides access management capabilities for creating new accounts.
 * Only users with the canCreateAccounts permission (or CEO/SUPER_ADMIN roles) can access this page.
 */
export default function AccountCreationPage() {
  return (
    <ProtectedRoute requiredPermission="canCreateAccounts">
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

