'use client';

import { ReactNode, ComponentPropsWithoutRef } from 'react';
import { motion } from 'framer-motion';

// Omit props that conflict with Framer Motion
type ButtonProps = Omit<
  ComponentPropsWithoutRef<'button'>, 
  'onAnimationStart' | 'onAnimationEnd' | 'onAnimationIteration' | 
  'onDragStart' | 'onDrag' | 'onDragEnd' | 'onDragOver' | 'onDragEnter' | 'onDragLeave' | 'onDrop'
>;

interface Button3DProps extends ButtonProps {
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'danger';
}

export default function Button3D({ children, variant = 'primary', className = '', ...props }: Button3DProps) {
  return (
    <motion.button
      className={`button-3d button-${variant} ${className}`}
      whileHover={{ scale: 1.05 }}
      whileTap={{ scale: 0.95 }}
      {...props}
    >
      {children}
    </motion.button>
  );
}


