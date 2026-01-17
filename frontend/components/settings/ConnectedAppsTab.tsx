'use client';

import { useAuthStore } from '@/lib/store';
import Card3D from '@/components/ui/Card3D';
import GlassPanel from '@/components/ui/GlassPanel';
import { AlertCircle } from 'lucide-react';

/**
 * Connected Apps Tab Component
 * 
 * OAuth functionality has been removed.
 * This tab is now a placeholder showing that external account linking is not available.
 */
export default function ConnectedAppsTab() {
  const user = useAuthStore((state) => state.user);

  return (
    <div className="space-y-6">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-[var(--text-primary)] mb-2">
          Connected Apps
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          Manage external account connections.
        </p>
      </div>

      {/* Current User Info */}
      <Card3D intensity={5}>
        <GlassPanel intensity="medium" className="p-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-full bg-gradient-to-br from-primary-500 to-primary-700 flex items-center justify-center text-white font-bold text-lg">
              {user?.firstName?.[0]}{user?.lastName?.[0]}
            </div>
            <div>
              <p className="font-semibold text-[var(--text-primary)]">
                {user?.firstName} {user?.lastName}
              </p>
              <p className="text-sm text-[var(--text-secondary)]">
                {user?.email}
              </p>
            </div>
          </div>
        </GlassPanel>
      </Card3D>

      {/* Info Notice */}
      <Card3D intensity={5}>
        <GlassPanel intensity="weak" className="p-6">
          <div className="flex gap-3">
            <AlertCircle className="w-5 h-5 text-blue-500 flex-shrink-0 mt-0.5" />
            <div className="text-sm text-[var(--text-secondary)] space-y-2">
              <p className="font-semibold text-[var(--text-primary)]">External Account Linking</p>
              <p>
                External account linking (Google, GitHub) is not currently available.
                Please use your email and password to sign in.
              </p>
            </div>
          </div>
        </GlassPanel>
      </Card3D>
    </div>
  );
}
