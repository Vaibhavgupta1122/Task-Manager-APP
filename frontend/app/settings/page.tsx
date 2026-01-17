'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Lock, User } from 'lucide-react';
import ProtectedRoute from '@/components/ProtectedRoute';
import Sidebar from '@/components/Sidebar';
import AnimatedBackground from '@/components/ui/AnimatedBackground';
import GlassPanel from '@/components/ui/GlassPanel';
import SecurityTab from '@/components/settings/SecurityTab';
import ProfileTab from '@/components/settings/ProfileTab';

// Force dynamic rendering for this page (client-side only)
export const dynamic = 'force-dynamic';

type TabId = 'security' | 'profile';

interface Tab {
  id: TabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
}

const TABS: Tab[] = [
  {
    id: 'security',
    label: 'Security',
    icon: Lock,
    description: 'Manage your password and security settings',
  },
  {
    id: 'profile',
    label: 'Profile',
    icon: User,
    description: 'View your employee information',
  },
];

export default function SettingsPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabId>('security');

  const handleBack = () => {
    router.back();
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case 'security':
        return <SecurityTab />;
      case 'profile':
        return <ProfileTab />;
      default:
        return null;
    }
  };

  return (
    <ProtectedRoute>
      <div className="flex min-h-screen w-full bg-[var(--bg-base)] text-[var(--text-primary)] transition-colors">
        <AnimatedBackground />
        <Sidebar />
        <div className="relative z-10 flex flex-1 flex-col">
          <main className="relative flex-1 overflow-x-hidden pb-10">
            <div className="relative z-10 flex flex-col gap-6 px-4 py-8 lg:px-8 max-w-6xl mx-auto">
              {/* Header with Back Button */}
              <motion.div
                initial={{ opacity: 0, y: -20 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex flex-col gap-4 mb-4"
              >
                <motion.button
                  onClick={handleBack}
                  whileHover={{ scale: 1.02, x: -4 }}
                  whileTap={{ scale: 0.98 }}
                  className="flex items-center gap-2 text-sm font-semibold text-[var(--text-secondary)] hover:text-primary-600 dark:hover:text-primary-400 transition-colors w-fit"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </motion.button>
                
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.3em] text-[var(--text-muted)] mb-1">
                    Account Settings
                  </p>
                  <h1 className="text-4xl font-bold bg-gradient-to-r from-primary-600 via-primary-500 to-accent-500 bg-clip-text text-transparent">
                    Settings
                  </h1>
                  <p className="mt-2 text-sm text-[var(--text-secondary)]">
                    Manage your account preferences and security
                  </p>
                </div>
              </motion.div>

              {/* Tabs Navigation */}
              <motion.div
                initial={{ opacity: 0, y: 20, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 300, damping: 25 }}
              >
                <GlassPanel intensity="medium" className="p-2">
                  <div className="flex flex-col md:flex-row gap-2">
                    {TABS.map((tab) => {
                      const Icon = tab.icon;
                      const isActive = activeTab === tab.id;
                      
                      return (
                        <motion.button
                          key={tab.id}
                          onClick={() => setActiveTab(tab.id)}
                          whileHover={{ scale: 1.02 }}
                          whileTap={{ scale: 0.98 }}
                          className={`flex-1 rounded-2xl px-4 py-3 text-left transition-all ${
                            isActive
                              ? 'bg-primary-500/10 border-2 border-primary-500/30 shadow-lg shadow-primary-500/20'
                              : 'border-2 border-transparent hover:bg-white/60 dark:hover:bg-white/5'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <div
                              className={`p-2 rounded-xl ${
                                isActive
                                  ? 'bg-primary-500 text-white'
                                  : 'bg-gray-200 dark:bg-gray-700 text-[var(--text-secondary)]'
                              }`}
                            >
                              <Icon className="w-4 h-4" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p
                                className={`font-semibold text-sm ${
                                  isActive
                                    ? 'text-primary-600 dark:text-primary-400'
                                    : 'text-[var(--text-primary)]'
                                }`}
                              >
                                {tab.label}
                              </p>
                              <p className="text-xs text-[var(--text-secondary)] truncate">
                                {tab.description}
                              </p>
                            </div>
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>
                </GlassPanel>
              </motion.div>

              {/* Tab Content */}
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 20, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -20, scale: 0.95 }}
                transition={{ type: 'spring', stiffness: 300, damping: 25 }}
              >
                <AnimatePresence mode="wait">
                  {renderTabContent()}
                </AnimatePresence>
              </motion.div>
            </div>
          </main>
        </div>
      </div>
    </ProtectedRoute>
  );
}
