'use client';

import { ReactNode } from 'react';
import { motion } from 'framer-motion';

interface Card3DProps {
  children: ReactNode;
  className?: string;
  variant?: 'primary' | 'secondary';
  intensity?: number;
}

export default function Card3D({ children, className = '', variant = 'primary', intensity }: Card3DProps) {
  return (
    <motion.div
      className={`card-3d ${className}`}
      whileHover={{ scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
    >
      {children}
    </motion.div>
  );
}


