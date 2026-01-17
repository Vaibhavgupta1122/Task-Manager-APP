'use client';

import { motion } from 'framer-motion';
import { AlertCircle } from 'lucide-react';
import type { AIInsights } from '@/lib/api';

interface RiskTableProps {
  risks: AIInsights['risks'];
}

export default function RiskTable({ risks }: RiskTableProps) {
  if (risks.length === 0) {
    return (
      <div className="p-6 rounded-xl bg-[var(--bg-muted)]/30 border border-white/10 text-center">
        <p className="text-sm text-[var(--text-secondary)]">
          ✓ No risks identified. All metrics are within acceptable thresholds.
        </p>
      </div>
    );
  }

  const getSeverityBadge = (severity: string) => {
    const config = {
      HIGH: { color: 'bg-red-500/20 text-red-400 border-red-500/30', label: 'HIGH' },
      MEDIUM: { color: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30', label: 'MEDIUM' },
      LOW: { color: 'bg-blue-500/20 text-blue-400 border-blue-500/30', label: 'LOW' }
    };
    const cfg = config[severity as keyof typeof config] || config.MEDIUM;
    
    return (
      <span className={`px-2 py-1 rounded-md text-xs font-semibold border ${cfg.color}`}>
        {cfg.label}
      </span>
    );
  };

  return (
    <div className="overflow-hidden rounded-xl bg-[var(--bg-muted)]/30 border border-white/10">
      <div className="p-4 border-b border-white/10">
        <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-yellow-500" />
          Risk & Attention Items
        </h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-white/10">
              <th className="px-4 py-3 text-left text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
                Severity
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
                Metric
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
                Current Value
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
                Threshold
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
                Why This Matters
              </th>
            </tr>
          </thead>
          <tbody>
            {risks.map((risk, idx) => (
              <motion.tr
                key={idx}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: idx * 0.1 }}
                className="border-b border-white/5 hover:bg-white/5 transition-colors"
              >
                <td className="px-4 py-3">
                  {getSeverityBadge(risk.severity)}
                </td>
                <td className="px-4 py-3 text-sm font-medium text-[var(--text-primary)]">
                  {risk.metric}
                </td>
                <td className="px-4 py-3 text-sm text-[var(--text-secondary)]">
                  {risk.value}
                </td>
                <td className="px-4 py-3 text-sm text-[var(--text-secondary)]">
                  {risk.threshold}
                </td>
                <td className="px-4 py-3 text-sm text-[var(--text-secondary)] max-w-md">
                  {risk.explanation}
                </td>
              </motion.tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

