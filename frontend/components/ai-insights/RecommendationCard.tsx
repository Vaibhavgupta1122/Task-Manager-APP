'use client';

import { motion } from 'framer-motion';
import { Lightbulb, ArrowRight } from 'lucide-react';
import type { AIInsights } from '@/lib/api';

interface RecommendationCardProps {
  recommendation: AIInsights['recommendation'];
}

export default function RecommendationCard({ recommendation }: RecommendationCardProps) {
  const getPriorityColor = (priority: string) => {
    const config = {
      HIGH: 'bg-red-500/20 text-red-400 border-red-500/30',
      MEDIUM: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
      LOW: 'bg-blue-500/20 text-blue-400 border-blue-500/30'
    };
    return config[priority as keyof typeof config] || config.MEDIUM;
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="relative overflow-hidden rounded-xl bg-gradient-to-br from-primary-500/20 via-primary-500/10 to-accent-500/10 border border-primary-500/20 p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1">
          <div className="flex items-center gap-3 mb-3">
            <div className="p-2 rounded-lg bg-primary-500/20">
              <Lightbulb className="w-5 h-5 text-primary-400" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)] uppercase tracking-wider">
                Recommended Action
              </h3>
              <span className={`inline-block mt-1 px-2 py-1 rounded-md text-xs font-semibold border ${getPriorityColor(recommendation.priority)}`}>
                {recommendation.priority} Priority
              </span>
            </div>
          </div>
          <h4 className="text-lg font-bold text-[var(--text-primary)] mb-2">
            {recommendation.title}
          </h4>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            {recommendation.description}
          </p>
        </div>
        <motion.div
          animate={{ x: [0, 4, 0] }}
          transition={{ duration: 2, repeat: Infinity, repeatDelay: 2 }}
          className="flex-shrink-0"
        >
          <ArrowRight className="w-6 h-6 text-primary-400" />
        </motion.div>
      </div>
    </motion.div>
  );
}

