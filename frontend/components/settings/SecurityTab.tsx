'use client';

import SecuritySettings from '@/components/SecuritySettings';

/**
 * Security Tab Component
 * 
 * Displays password change functionality within the Settings page.
 * Reuses the existing SecuritySettings component to maintain backward compatibility
 * and ensure consistent password change behavior across the application.
 */
export default function SecurityTab() {
  return (
    <div className="space-y-6">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-[var(--text-primary)] mb-2">
          Password & Security
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          Update your password to keep your account secure. Make sure to use a strong password with a mix of letters, numbers, and special characters.
        </p>
      </div>
      
      <SecuritySettings />
    </div>
  );
}
