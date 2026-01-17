'use client';

import { motion } from 'framer-motion';
import { AlertTriangle, TrendingUp, TrendingDown, Minus, Users, Shield, ArrowUp, ArrowDown } from 'lucide-react';
import type { AIInsights } from '@/lib/api';

interface InsightChipsProps {
  chips: AIInsights['chips'];
}

export default function InsightChips({ chips }: InsightChipsProps) {
  const chipConfig = [
    {
      key: 'riskLevel',
      label: 'Risk Level',
      icon: AlertTriangle,
      getColor: (value: string) => {
        if (value === 'HIGH') return 'text-red-500 bg-red-500/10 border-red-500/20';
        if (value === 'MEDIUM') return 'text-yellow-500 bg-yellow-500/10 border-yellow-500/20';
        return 'text-green-500 bg-green-500/10 border-green-500/20';
      }
    },
    {
      key: 'trendDirection',
      label: 'Trend',
      icon: TrendingUp,
      getColor: (value: string) => {
        if (value === 'UP') return 'text-green-500 bg-green-500/10 border-green-500/20';
        if (value === 'DOWN') return 'text-red-500 bg-red-500/10 border-red-500/20';
        return 'text-blue-500 bg-blue-500/10 border-blue-500/20';
      },
      getIcon: (value: string) => {
        if (value === 'UP') return ArrowUp;
        if (value === 'DOWN') return ArrowDown;
        return Minus;
      }
    },
    {
      key: 'workloadBalance',
      label: 'Workload',
      icon: Users,
      getColor: (value: string) => {
        if (value === 'UNBALANCED') return 'text-red-500 bg-red-500/10 border-red-500/20';
        if (value === 'MODERATE') return 'text-yellow-500 bg-yellow-500/10 border-yellow-500/20';
        return 'text-green-500 bg-green-500/10 border-green-500/20';
      }
    },
    {
      key: 'slaHealth',
      label: 'SLA Health',
      icon: Shield,
      getColor: (value: string) => {
        if (value === 'EXCELLENT') return 'text-green-500 bg-green-500/10 border-green-500/20';
        if (value === 'GOOD') return 'text-blue-500 bg-blue-500/10 border-blue-500/20';
        if (value === 'FAIR') return 'text-yellow-500 bg-yellow-500/10 border-yellow-500/20';
        return 'text-red-500 bg-red-500/10 border-red-500/20';
      }
    }
  ];

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      {chipConfig.map((config, idx) => {
        const chip = chips[config.key as keyof typeof chips];
        const Icon = config.icon;
        const DynamicIcon = config.getIcon ? config.getIcon(chip.value) : Icon;
        const colorClasses = config.getColor(chip.value);

        return (
          <motion.div
            key={config.key}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: idx * 0.1 }}
            className={`p-4 rounded-xl border ${colorClasses} backdrop-blur-sm`}
          >
            <div className="flex items-center gap-2 mb-2">
              <DynamicIcon className="w-4 h-4" />
              <span className="text-xs font-semibold uppercase tracking-wider">
                {config.label}
              </span>
            </div>
            <div className="text-lg font-bold mb-1">{chip.label}</div>
            <div className="text-xs opacity-75 line-clamp-2">{chip.explanation}</div>
          </motion.div>
        );
      })}
    </div>
  );
}

