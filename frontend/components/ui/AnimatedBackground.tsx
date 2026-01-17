'use client';

import { ReactNode } from 'react';

interface AnimatedBackgroundProps {
  children?: ReactNode;
  className?: string;
}

export default function AnimatedBackground({ children, className = '' }: AnimatedBackgroundProps) {
  return (
    <div className={`animated-background ${className}`}>
      {children}
    </div>
  );
}


