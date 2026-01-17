'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Lock, 
  Eye, 
  EyeOff, 
  CheckCircle2, 
  XCircle, 
  AlertCircle,
  Shield,
  KeyRound,
  Circle
} from 'lucide-react';
import { authAPI } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { useRouter } from 'next/navigation';
import Card3D from './ui/Card3D';
import GlassPanel from './ui/GlassPanel';
import Button3D from './ui/Button3D';

interface PasswordStrength {
  score: number; // 0-4
  feedback: string[];
  meetsRequirements: {
    length: boolean;
    uppercase: boolean;
    lowercase: boolean;
    number: boolean;
    special: boolean;
  };
}

export default function SecuritySettings() {
  const router = useRouter();
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const [formData, setFormData] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [showPasswords, setShowPasswords] = useState({
    current: false,
    new: false,
    confirm: false,
  });
  const [passwordStrength, setPasswordStrength] = useState<PasswordStrength>({
    score: 0,
    feedback: [],
    meetsRequirements: {
      length: false,
      uppercase: false,
      lowercase: false,
      number: false,
      special: false,
    },
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Calculate password strength
  useEffect(() => {
    if (!formData.newPassword) {
      setPasswordStrength({
        score: 0,
        feedback: [],
        meetsRequirements: {
          length: false,
          uppercase: false,
          lowercase: false,
          number: false,
          special: false,
        },
      });
      return;
    }

    const password = formData.newPassword;
    const requirements = {
      length: password.length >= 8,
      uppercase: /[A-Z]/.test(password),
      lowercase: /[a-z]/.test(password),
      number: /[0-9]/.test(password),
      special: /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password),
    };

    let score = 0;
    const feedback: string[] = [];

    if (requirements.length) score++;
    else feedback.push('At least 8 characters');

    if (requirements.uppercase) score++;
    else feedback.push('One uppercase letter');

    if (requirements.lowercase) score++;
    else feedback.push('One lowercase letter');

    if (requirements.number) score++;
    else feedback.push('One number');

    if (requirements.special) score++;
    else feedback.push('One special character');

    // Bonus for length
    if (password.length >= 12) score = Math.min(4, score + 1);
    if (password.length >= 16) score = Math.min(4, score + 1);

    setPasswordStrength({
      score,
      feedback,
      meetsRequirements: requirements,
    });
  }, [formData.newPassword]);

  // Validate form
  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!formData.currentPassword) {
      newErrors.currentPassword = 'Current password is required';
    }

    if (!formData.newPassword) {
      newErrors.newPassword = 'New password is required';
    } else {
      const reqs = passwordStrength.meetsRequirements;
      if (!reqs.length || !reqs.uppercase || !reqs.lowercase || !reqs.number || !reqs.special) {
        newErrors.newPassword = 'Password does not meet all requirements';
      }
    }

    if (!formData.confirmPassword) {
      newErrors.confirmPassword = 'Please confirm your new password';
    } else if (formData.newPassword !== formData.confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match';
    }

    // Check if new password matches current password
    if (formData.currentPassword && formData.newPassword && 
        formData.currentPassword === formData.newPassword) {
      newErrors.newPassword = 'New password must be different from current password';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});
    setSuccess(false);

    if (!validateForm()) {
      return;
    }

    setIsSubmitting(true);
    setLoading(true);

    try {
      await authAPI.changePassword(formData.currentPassword, formData.newPassword);
      
      setSuccess(true);
      
      // Clear form
      setFormData({
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
      });
      setPasswordStrength({
        score: 0,
        feedback: [],
        meetsRequirements: {
          length: false,
          uppercase: false,
          lowercase: false,
          number: false,
          special: false,
        },
      });

      // Optionally force re-login after password change
      setTimeout(() => {
        clearAuth();
        router.push('/login?message=Password changed successfully. Please login again.');
      }, 2000);
    } catch (err: any) {
      const errorMessage = err.response?.data?.detail || 
                          err.response?.data?.error || 
                          'Failed to change password. Please try again.';
      
      // Don't reveal specific error details for security
      if (err.response?.status === 401) {
        setErrors({ currentPassword: 'Current password is incorrect' });
      } else {
        setErrors({ submit: 'An error occurred. Please try again later.' });
      }
    } finally {
      setLoading(false);
      setIsSubmitting(false);
    }
  };

  const getStrengthColor = () => {
    if (passwordStrength.score === 0) return 'bg-gray-300 dark:bg-gray-700';
    if (passwordStrength.score === 1) return 'bg-red-500';
    if (passwordStrength.score === 2) return 'bg-orange-500';
    if (passwordStrength.score === 3) return 'bg-yellow-500';
    return 'bg-emerald-500';
  };

  const getStrengthLabel = () => {
    if (passwordStrength.score === 0) return 'Very Weak';
    if (passwordStrength.score === 1) return 'Weak';
    if (passwordStrength.score === 2) return 'Fair';
    if (passwordStrength.score === 3) return 'Good';
    return 'Strong';
  };

  return (
    <Card3D intensity={10}>
      <GlassPanel intensity="strong" className="overflow-hidden">
        <div className="p-8">
          <AnimatePresence>
            {success && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="mb-6 p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-900/30 border-2 border-emerald-200 dark:border-emerald-800"
              >
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                  <div>
                    <p className="font-semibold text-emerald-800 dark:text-emerald-200">
                      Password changed successfully!
                    </p>
                    <p className="text-sm text-emerald-700 dark:text-emerald-300 mt-1">
                      You will be redirected to login in a moment...
                    </p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {errors.submit && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-6 p-4 rounded-2xl bg-red-50 dark:bg-red-900/30 border-2 border-red-200 dark:border-red-800"
            >
              <div className="flex items-center gap-3">
                <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 flex-shrink-0" />
                <p className="text-sm font-semibold text-red-800 dark:text-red-200">
                  {errors.submit}
                </p>
              </div>
            </motion.div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Current Password */}
            <div>
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)] mb-2 block flex items-center gap-2">
                <Lock className="w-4 h-4" />
                Current Password *
              </label>
              <div className="relative">
                <input
                  type={showPasswords.current ? 'text' : 'password'}
                  value={formData.currentPassword}
                  onChange={(e) => {
                    setFormData({ ...formData, currentPassword: e.target.value });
                    if (errors.currentPassword) {
                      setErrors({ ...errors, currentPassword: '' });
                    }
                  }}
                  className={`w-full rounded-2xl border-2 ${
                    errors.currentPassword
                      ? 'border-red-300 dark:border-red-700'
                      : 'border-white/10 focus:border-primary-300'
                  } bg-[var(--bg-card)] px-4 py-3 pr-12 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-primary-200 transition-all`}
                  placeholder="Enter your current password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPasswords({ ...showPasswords, current: !showPasswords.current })}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                >
                  {showPasswords.current ? (
                    <EyeOff className="w-5 h-5" />
                  ) : (
                    <Eye className="w-5 h-5" />
                  )}
                </button>
              </div>
              {errors.currentPassword && (
                <p className="mt-2 text-xs text-red-600 dark:text-red-400 flex items-center gap-1">
                  <XCircle className="w-3 h-3" />
                  {errors.currentPassword}
                </p>
              )}
            </div>

            {/* New Password */}
            <div>
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)] mb-2 block flex items-center gap-2">
                <KeyRound className="w-4 h-4" />
                New Password *
              </label>
              <div className="relative">
                <input
                  type={showPasswords.new ? 'text' : 'password'}
                  value={formData.newPassword}
                  onChange={(e) => {
                    setFormData({ ...formData, newPassword: e.target.value });
                    if (errors.newPassword) {
                      setErrors({ ...errors, newPassword: '' });
                    }
                  }}
                  className={`w-full rounded-2xl border-2 ${
                    errors.newPassword
                      ? 'border-red-300 dark:border-red-700'
                      : 'border-white/10 focus:border-primary-300'
                  } bg-[var(--bg-card)] px-4 py-3 pr-12 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-primary-200 transition-all`}
                  placeholder="Enter your new password"
                  required
                  minLength={8}
                />
                <button
                  type="button"
                  onClick={() => setShowPasswords({ ...showPasswords, new: !showPasswords.new })}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                >
                  {showPasswords.new ? (
                    <EyeOff className="w-5 h-5" />
                  ) : (
                    <Eye className="w-5 h-5" />
                  )}
                </button>
              </div>

              {/* Password Strength Indicator */}
              {formData.newPassword && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  className="mt-3 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Password Strength:</span>
                    <span className={`font-semibold ${
                      passwordStrength.score <= 1 ? 'text-red-500' :
                      passwordStrength.score === 2 ? 'text-orange-500' :
                      passwordStrength.score === 3 ? 'text-yellow-500' :
                      'text-emerald-500'
                    }`}>
                      {getStrengthLabel()}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${(passwordStrength.score / 4) * 100}%` }}
                      transition={{ duration: 0.3 }}
                      className={`h-full ${getStrengthColor()} transition-colors`}
                    />
                  </div>

                  {/* Requirements Checklist */}
                  <div className="grid grid-cols-2 gap-2 mt-3">
                    {[
                      { key: 'length', label: 'At least 8 characters', met: passwordStrength.meetsRequirements.length },
                      { key: 'uppercase', label: 'One uppercase letter', met: passwordStrength.meetsRequirements.uppercase },
                      { key: 'lowercase', label: 'One lowercase letter', met: passwordStrength.meetsRequirements.lowercase },
                      { key: 'number', label: 'One number', met: passwordStrength.meetsRequirements.number },
                      { key: 'special', label: 'One special character', met: passwordStrength.meetsRequirements.special },
                    ].map((req) => (
                      <div key={req.key} className="flex items-center gap-2 text-xs">
                        {req.met ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                        ) : (
                          <Circle className="w-4 h-4 text-gray-400 flex-shrink-0" />
                        )}
                        <span className={req.met ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--text-secondary)]'}>
                          {req.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}

              {errors.newPassword && (
                <p className="mt-2 text-xs text-red-600 dark:text-red-400 flex items-center gap-1">
                  <XCircle className="w-3 h-3" />
                  {errors.newPassword}
                </p>
              )}
            </div>

            {/* Confirm Password */}
            <div>
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--text-muted)] mb-2 block flex items-center gap-2">
                <Lock className="w-4 h-4" />
                Confirm New Password *
              </label>
              <div className="relative">
                <input
                  type={showPasswords.confirm ? 'text' : 'password'}
                  value={formData.confirmPassword}
                  onChange={(e) => {
                    setFormData({ ...formData, confirmPassword: e.target.value });
                    if (errors.confirmPassword) {
                      setErrors({ ...errors, confirmPassword: '' });
                    }
                  }}
                  className={`w-full rounded-2xl border-2 ${
                    errors.confirmPassword
                      ? 'border-red-300 dark:border-red-700'
                      : formData.confirmPassword && formData.newPassword === formData.confirmPassword
                      ? 'border-emerald-300 dark:border-emerald-700'
                      : 'border-white/10 focus:border-primary-300'
                  } bg-[var(--bg-card)] px-4 py-3 pr-12 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-primary-200 transition-all`}
                  placeholder="Confirm your new password"
                  required
                  minLength={8}
                />
                <button
                  type="button"
                  onClick={() => setShowPasswords({ ...showPasswords, confirm: !showPasswords.confirm })}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                >
                  {showPasswords.confirm ? (
                    <EyeOff className="w-5 h-5" />
                  ) : (
                    <Eye className="w-5 h-5" />
                  )}
                </button>
              </div>
              {formData.confirmPassword && formData.newPassword === formData.confirmPassword && !errors.confirmPassword && (
                <p className="mt-2 text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" />
                  Passwords match
                </p>
              )}
              {errors.confirmPassword && (
                <p className="mt-2 text-xs text-red-600 dark:text-red-400 flex items-center gap-1">
                  <XCircle className="w-3 h-3" />
                  {errors.confirmPassword}
                </p>
              )}
            </div>

            {/* Submit Button */}
            <div className="pt-4">
              <Button3D
                type="submit"
                variant="primary"
                disabled={loading || isSubmitting || passwordStrength.score < 3}
                className="w-full shadow-lg shadow-primary-500/30"
              >
                {loading || isSubmitting ? (
                  <span className="flex items-center justify-center gap-2">
                    <motion.div
                      animate={{ rotate: 360 }}
                      transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                      className="w-5 h-5 rounded-full border-2 border-white border-t-transparent"
                    />
                    Updating Password...
                  </span>
                ) : (
                  <>
                    <Lock className="w-4 h-4 mr-2" />
                    Update Password
                  </>
                )}
              </Button3D>
              {passwordStrength.score < 3 && formData.newPassword && (
                <p className="mt-2 text-xs text-amber-600 dark:text-amber-400 text-center">
                  Password strength must be at least "Good" to proceed
                </p>
              )}
            </div>
          </form>
        </div>
      </GlassPanel>
    </Card3D>
  );
}

