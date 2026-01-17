'use client';

import { motion } from 'framer-motion';
import { LineChart, Line, BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import type { AIInsights } from '@/lib/api';
import { formatISTDateOnly } from '@/lib/timezone';

interface InsightGraphsProps {
  graphs: AIInsights['graphs'];
  explanations: {
    completionTrend?: string;
    statusDistribution?: string;
    workloadDistribution?: string;
  };
}

const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'];

export default function InsightGraphs({ graphs, explanations }: InsightGraphsProps) {
  const hasData = graphs.completionTrend.data.length > 0 || 
                  graphs.statusDistribution.data.length > 0 || 
                  graphs.workloadDistribution.data.length > 0;
  
  if (!hasData) {
    return (
      <div className="p-6 rounded-xl bg-[var(--bg-muted)]/30 border border-white/10 text-center">
        <p className="text-sm text-[var(--text-secondary)]">
          No graph data available. Metrics will appear as data becomes available.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Completion Trend Line Chart */}
      {graphs.completionTrend.data.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-6 rounded-xl bg-[var(--bg-muted)]/30 border border-white/10"
        >
          <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-4">
            {graphs.completionTrend.title}
          </h3>
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={graphs.completionTrend.data}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
              <XAxis 
                dataKey="period" 
                stroke="rgba(255,255,255,0.5)"
                tick={{ fill: 'rgba(255,255,255,0.7)', fontSize: 10 }}
                tickFormatter={(value) => {
                  // Format date to show day only
                  try {
                    const date = new Date(value);
                    return formatISTDateOnly(date.toISOString());
                  } catch {
                    return value;
                  }
                }}
              />
              <YAxis 
                stroke="rgba(255,255,255,0.5)"
                tick={{ fill: 'rgba(255,255,255,0.7)', fontSize: 12 }}
              />
              <Tooltip 
                contentStyle={{ 
                  backgroundColor: 'rgba(0,0,0,0.8)', 
                  border: '1px solid rgba(255,255,255,0.1)',
                  borderRadius: '8px'
                }}
              />
              <Legend />
              <Line 
                type="monotone" 
                dataKey="created" 
                stroke="#3b82f6" 
                strokeWidth={2}
                name="Created"
              />
              <Line 
                type="monotone" 
                dataKey="completed" 
                stroke="#10b981" 
                strokeWidth={2}
                name="Completed"
              />
            </LineChart>
          </ResponsiveContainer>
          {explanations.completionTrend && (
            <p className="text-xs text-[var(--text-secondary)] mt-3 italic">
              {explanations.completionTrend}
            </p>
          )}
        </motion.div>
      )}

      {/* Status Distribution Donut Chart */}
      {graphs.statusDistribution.data.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="p-6 rounded-xl bg-[var(--bg-muted)]/30 border border-white/10"
        >
          <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-4">
            {graphs.statusDistribution.title}
          </h3>
          <ResponsiveContainer width="100%" height={200}>
            <PieChart>
              <Pie
                data={graphs.statusDistribution.data}
                cx="50%"
                cy="50%"
                labelLine={false}
                label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`}
                outerRadius={70}
                fill="#8884d8"
                dataKey="total"
              >
                {graphs.statusDistribution.data.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip 
                contentStyle={{ 
                  backgroundColor: 'rgba(0,0,0,0.8)', 
                  border: '1px solid rgba(255,255,255,0.1)',
                  borderRadius: '8px'
                }}
              />
            </PieChart>
          </ResponsiveContainer>
          {explanations.statusDistribution && (
            <p className="text-xs text-[var(--text-secondary)] mt-3 italic">
              {explanations.statusDistribution}
            </p>
          )}
        </motion.div>
      )}

      {/* Workload Distribution Bar Chart */}
      {graphs.workloadDistribution.data.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="p-6 rounded-xl bg-[var(--bg-muted)]/30 border border-white/10 lg:col-span-2"
        >
          <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-4">
            {graphs.workloadDistribution.title}
          </h3>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={graphs.workloadDistribution.data}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
              <XAxis 
                dataKey="name" 
                stroke="rgba(255,255,255,0.5)"
                tick={{ fill: 'rgba(255,255,255,0.7)', fontSize: 12 }}
                angle={-45}
                textAnchor="end"
                height={80}
              />
              <YAxis 
                stroke="rgba(255,255,255,0.5)"
                tick={{ fill: 'rgba(255,255,255,0.7)', fontSize: 12 }}
              />
              <Tooltip 
                contentStyle={{ 
                  backgroundColor: 'rgba(0,0,0,0.8)', 
                  border: '1px solid rgba(255,255,255,0.1)',
                  borderRadius: '8px'
                }}
              />
              <Bar dataKey="ticketCount" fill="#3b82f6" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
          {explanations.workloadDistribution && (
            <p className="text-xs text-[var(--text-secondary)] mt-3 italic">
              {explanations.workloadDistribution}
            </p>
          )}
        </motion.div>
      )}
    </div>
  );
}

