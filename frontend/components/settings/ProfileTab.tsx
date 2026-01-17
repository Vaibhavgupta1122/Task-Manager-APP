'use client';

import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { 
  User, 
  Mail, 
  Building2, 
  Users, 
  Shield, 
  MapPin,
  UserCog,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Loader2,
  Briefcase,
  Hash
} from 'lucide-react';
import { useAuthStore } from '@/lib/store';
import { usersAPI } from '@/lib/api';
import Card3D from '@/components/ui/Card3D';
import GlassPanel from '@/components/ui/GlassPanel';

interface ProfileData {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  employeeId: string;
  site: string;
  jobTitle?: string;
  role?: {
    id: string;
    name: string;
  };
  department?: {
    id: string;
    name: string;
    code: string;
  };
  team?: {
    id: string;
    name: string;
  };
  managerId?: string;
  manager?: {
    firstName: string;
    lastName: string;
    email: string;
    employeeId: string;
  };
  directReports?: Array<{
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    employeeId: string;
    role?: {
      name: string;
    };
  }>;
}

interface InfoItemProps {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string | null | undefined;
  unavailable?: boolean;
}

function InfoItem({ icon: Icon, label, value, unavailable }: InfoItemProps) {
  return (
    <div className="flex items-start gap-3">
      <div className="p-2 rounded-xl bg-primary-100 dark:bg-primary-900/30 mt-0.5">
        <Icon className="w-4 h-4 text-primary-600 dark:text-primary-400" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)]">
          {label}
        </p>
        {unavailable ? (
          <p className="text-sm text-[var(--text-secondary)] italic mt-1">
            Not available
          </p>
        ) : (
          <p className="text-sm font-medium text-[var(--text-primary)] mt-1 break-words">
            {value || 'N/A'}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Profile Tab Component
 * 
 * Displays a read-only, complete employee profile including:
 * - Full name, email, employee ID
 * - Department, role/designation
 * - Reporting manager (who they report to)
 * - Direct reports (employees who report to them)
 * - Any other employee metadata available in DB
 * 
 * Rules:
 * - No new API contracts unless strictly necessary
 * - Prefer existing endpoints/store data
 * - If data is missing, clearly mark as unavailable
 * - Do NOT mock or hardcode
 * - Respect role-based access
 */
export default function ProfileTab() {
  const user = useAuthStore((state) => state.user);
  const [profileData, setProfileData] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showDirectReports, setShowDirectReports] = useState(true);

  useEffect(() => {
    fetchProfileData();
  }, []);

  const fetchProfileData = async () => {
    try {
      setLoading(true);
      setError(null);

      // Fetch user hierarchy to get manager info
      const hierarchyResponse = await usersAPI.getHierarchy();
      const currentUserHierarchy = hierarchyResponse.users.find(
        (u: any) => u.id === user?.id
      );

      // Fetch direct reports
      let directReports = [];
      try {
        const reportsResponse = await usersAPI.getDirectReports();
        directReports = reportsResponse.users || [];
      } catch (err) {
        // User might not have direct reports or permission to see them
        console.log('No direct reports or permission denied:', err);
      }

      // Combine data from store and API
      const profile: ProfileData = {
        id: user?.id || '',
        email: user?.email || '',
        firstName: user?.firstName || '',
        lastName: user?.lastName || '',
        employeeId: user?.employeeId || '',
        site: user?.site || '',
        jobTitle: user?.role?.name,
        role: user?.role,
        department: user?.department,
        team: user?.team,
        managerId: user?.managerId,
        manager: currentUserHierarchy?.manager,
        directReports: directReports,
      };

      setProfileData(profile);
    } catch (err: any) {
      console.error('Error fetching profile data:', err);
      setError('Failed to load complete profile data. Some information may be unavailable.');
      
      // Fallback to user store data
      if (user) {
        setProfileData({
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          employeeId: user.employeeId,
          site: user.site,
          jobTitle: user.role?.name,
          role: user.role,
          department: user.department,
          team: user.team,
          managerId: user.managerId,
        });
      }
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <Card3D intensity={10}>
        <GlassPanel intensity="strong" className="p-8">
          <div className="flex items-center justify-center gap-3 text-[var(--text-secondary)] py-12">
            <Loader2 className="w-6 h-6 animate-spin" />
            <p>Loading profile...</p>
          </div>
        </GlassPanel>
      </Card3D>
    );
  }

  if (!profileData) {
    return (
      <Card3D intensity={10}>
        <GlassPanel intensity="strong" className="p-8">
          <div className="flex items-center justify-center gap-3 text-red-600 dark:text-red-400 py-12">
            <AlertCircle className="w-6 h-6" />
            <p>Failed to load profile data</p>
          </div>
        </GlassPanel>
      </Card3D>
    );
  }

  return (
    <div className="space-y-6">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-[var(--text-primary)] mb-2">
          Employee Profile
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          Your complete employee information and organizational structure
        </p>
      </div>

      {error && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-900/30 border-2 border-amber-200 dark:border-amber-800"
        >
          <div className="flex items-center gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 flex-shrink-0" />
            <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">
              {error}
            </p>
          </div>
        </motion.div>
      )}

      {/* Profile Header */}
      <Card3D intensity={10}>
        <GlassPanel intensity="strong" className="p-8">
          <div className="flex items-center gap-6 mb-6">
            <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-primary-500 to-primary-700 flex items-center justify-center text-white font-bold text-3xl shadow-lg">
              {profileData.firstName[0]}{profileData.lastName[0]}
            </div>
            <div>
              <h3 className="text-2xl font-bold text-[var(--text-primary)]">
                {profileData.firstName} {profileData.lastName}
              </h3>
              <p className="text-sm font-semibold text-primary-600 dark:text-primary-400 mt-1">
                {profileData.jobTitle || profileData.role?.name || 'Employee'}
              </p>
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                ID: {profileData.employeeId}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <InfoItem
              icon={Mail}
              label="Email Address"
              value={profileData.email}
            />
            <InfoItem
              icon={Hash}
              label="Employee ID"
              value={profileData.employeeId}
            />
            <InfoItem
              icon={MapPin}
              label="Site Location"
              value={profileData.site}
            />
            <InfoItem
              icon={Shield}
              label="Role / Designation"
              value={profileData.role?.name}
              unavailable={!profileData.role}
            />
          </div>
        </GlassPanel>
      </Card3D>

      {/* Department & Team Information */}
      <Card3D intensity={8}>
        <GlassPanel intensity="medium" className="p-6">
          <h3 className="text-lg font-bold text-[var(--text-primary)] mb-4 flex items-center gap-2">
            <Building2 className="w-5 h-5 text-primary-600 dark:text-primary-400" />
            Department & Team
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <InfoItem
              icon={Building2}
              label="Department"
              value={profileData.department?.name}
              unavailable={!profileData.department}
            />
            <InfoItem
              icon={Users}
              label="Team"
              value={profileData.team?.name}
              unavailable={!profileData.team}
            />
          </div>
          {profileData.department?.code && (
            <div className="mt-4 pt-4 border-t border-white/10">
              <p className="text-xs text-[var(--text-secondary)]">
                Department Code: <span className="font-mono font-semibold">{profileData.department.code}</span>
              </p>
            </div>
          )}
        </GlassPanel>
      </Card3D>

      {/* Reporting Manager */}
      <Card3D intensity={8}>
        <GlassPanel intensity="medium" className="p-6">
          <h3 className="text-lg font-bold text-[var(--text-primary)] mb-4 flex items-center gap-2">
            <UserCog className="w-5 h-5 text-primary-600 dark:text-primary-400" />
            Reporting Manager
          </h3>
          {profileData.manager ? (
            <div className="flex items-center gap-4 p-4 rounded-2xl bg-white/50 dark:bg-white/5 border border-white/10">
              <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center text-white font-bold text-lg">
                {profileData.manager.firstName[0]}{profileData.manager.lastName[0]}
              </div>
              <div className="flex-1">
                <p className="font-semibold text-[var(--text-primary)]">
                  {profileData.manager.firstName} {profileData.manager.lastName}
                </p>
                <p className="text-sm text-[var(--text-secondary)]">
                  {profileData.manager.email}
                </p>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  ID: {profileData.manager.employeeId}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 p-4 rounded-2xl bg-gray-100 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700">
              <AlertCircle className="w-5 h-5 text-gray-500" />
              <p className="text-sm text-[var(--text-secondary)] italic">
                No reporting manager assigned
              </p>
            </div>
          )}
        </GlassPanel>
      </Card3D>

      {/* Direct Reports */}
      {profileData.directReports && profileData.directReports.length > 0 && (
        <Card3D intensity={8}>
          <GlassPanel intensity="medium" className="p-6">
            <button
              onClick={() => setShowDirectReports(!showDirectReports)}
              className="w-full flex items-center justify-between mb-4 hover:opacity-80 transition-opacity"
            >
              <h3 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
                <Users className="w-5 h-5 text-primary-600 dark:text-primary-400" />
                Direct Reports
                <span className="text-sm font-normal text-[var(--text-secondary)]">
                  ({profileData.directReports.length})
                </span>
              </h3>
              {showDirectReports ? (
                <ChevronUp className="w-5 h-5 text-[var(--text-secondary)]" />
              ) : (
                <ChevronDown className="w-5 h-5 text-[var(--text-secondary)]" />
              )}
            </button>

            {showDirectReports && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="space-y-3"
              >
                {profileData.directReports.map((report, index) => (
                  <motion.div
                    key={report.id}
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: index * 0.05 }}
                    className="flex items-center gap-4 p-4 rounded-2xl bg-white/50 dark:bg-white/5 border border-white/10 hover:border-primary-200 dark:hover:border-primary-800 transition-colors"
                  >
                    <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-emerald-500 to-emerald-700 flex items-center justify-center text-white font-bold">
                      {report.firstName[0]}{report.lastName[0]}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-[var(--text-primary)] truncate">
                        {report.firstName} {report.lastName}
                      </p>
                      <p className="text-sm text-[var(--text-secondary)] truncate">
                        {report.email}
                      </p>
                      <div className="flex items-center gap-3 mt-1">
                        <p className="text-xs text-[var(--text-muted)]">
                          ID: {report.employeeId}
                        </p>
                        {report.role?.name && (
                          <>
                            <span className="text-xs text-[var(--text-muted)]">•</span>
                            <p className="text-xs text-[var(--text-muted)]">
                              {report.role.name}
                            </p>
                          </>
                        )}
                      </div>
                    </div>
                  </motion.div>
                ))}
              </motion.div>
            )}
          </GlassPanel>
        </Card3D>
      )}

      {/* Additional Information Notice */}
      <Card3D intensity={5}>
        <GlassPanel intensity="weak" className="p-6">
          <div className="flex gap-3">
            <AlertCircle className="w-5 h-5 text-blue-500 flex-shrink-0 mt-0.5" />
            <div className="text-sm text-[var(--text-secondary)]">
              <p className="font-semibold text-[var(--text-primary)] mb-2">Profile Information</p>
              <p>
                This profile displays your employee information as stored in the system. 
                If any information appears incorrect or outdated, please contact your HR department 
                or system administrator.
              </p>
            </div>
          </div>
        </GlassPanel>
      </Card3D>
    </div>
  );
}
