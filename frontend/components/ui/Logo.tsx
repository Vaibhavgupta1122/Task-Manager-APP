'use client';

import { Zap } from 'lucide-react';

interface LogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg' | number;
  animated?: boolean;
  showText?: boolean;
}

export default function Logo({ className = '', size = 'md', animated, showText = false }: LogoProps) {
  // Handle numeric size by converting to string for className
  const sizeClass = typeof size === 'number' ? '' : `logo-${size}`;
  const sizeStyle = typeof size === 'number' ? { width: size, height: size } : {};
  
  return (
    <div 
      className={`logo flex items-center justify-center ${sizeClass} ${animated ? 'animated' : ''} ${className}`}
      style={sizeStyle}
    >
      {/* Icon only - no text shown by default */}
      <div className="w-full h-full rounded-xl bg-gradient-to-br from-primary-600 to-accent-500 flex items-center justify-center shadow-lg">
        <Zap className="w-3/5 h-3/5 text-white" strokeWidth={2.5} />
      </div>
      {showText && <span className="sr-only">Valtrix</span>}
    </div>
  );
}


