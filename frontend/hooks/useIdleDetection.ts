'use client';

import { useEffect, useRef, useCallback } from 'react';

/**
 * Idle Detection Hook
 * 
 * Tracks user activity and triggers callback after specified idle time.
 * Monitors: mouse movement, keyboard input, scroll, clicks, and API requests.
 * 
 * @param onIdle - Callback to execute when user is idle for the threshold duration
 * @param idleThreshold - Time in milliseconds before considering user idle (default: 15 minutes)
 * @param warningThreshold - Time in milliseconds before idle to show warning (default: 14 minutes)
 * @param onWarning - Optional callback to show warning before idle timeout
 */
export function useIdleDetection(
  onIdle: () => void,
  idleThreshold: number = 480 * 60 * 1000, // 480 minutes (8 hours) - matches SESSION_TIMEOUT_MINUTES
  warningThreshold: number = 470 * 60 * 1000, // 470 minutes (10 minutes before timeout)
  onWarning?: () => void
) {
  const lastActivityRef = useRef<number>(Date.now());
  const idleTimerRef = useRef<NodeJS.Timeout | null>(null);
  const warningTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isActiveRef = useRef<boolean>(true);

  // Reset idle timer
  const resetIdleTimer = useCallback(() => {
    const now = Date.now();
    lastActivityRef.current = now;
    
    // Clear existing timers
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (warningTimerRef.current) {
      clearTimeout(warningTimerRef.current);
      warningTimerRef.current = null;
    }

    if (!isActiveRef.current) return;

    // Set warning timer (if callback provided)
    if (onWarning && warningThreshold < idleThreshold) {
      const warningDelay = idleThreshold - warningThreshold;
      warningTimerRef.current = setTimeout(() => {
        if (isActiveRef.current && Date.now() - lastActivityRef.current >= warningThreshold) {
          onWarning();
        }
      }, warningDelay);
    }

    // Set idle timer
    idleTimerRef.current = setTimeout(() => {
      if (isActiveRef.current && Date.now() - lastActivityRef.current >= idleThreshold) {
        onIdle();
      }
    }, idleThreshold);
  }, [onIdle, idleThreshold, warningThreshold, onWarning]);

  // Track activity
  const trackActivity = useCallback(() => {
    if (!isActiveRef.current) return;
    resetIdleTimer();
  }, [resetIdleTimer]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Initial timer setup
    resetIdleTimer();

    // Mouse events
    const mouseEvents = ['mousedown', 'mousemove', 'mouseup', 'click', 'contextmenu'];
    mouseEvents.forEach(event => {
      window.addEventListener(event, trackActivity, { passive: true });
    });

    // Keyboard events
    const keyboardEvents = ['keydown', 'keyup', 'keypress'];
    keyboardEvents.forEach(event => {
      window.addEventListener(event, trackActivity, { passive: true });
    });

    // Scroll events
    window.addEventListener('scroll', trackActivity, { passive: true });

    // Touch events (for mobile)
    const touchEvents = ['touchstart', 'touchmove', 'touchend'];
    touchEvents.forEach(event => {
      window.addEventListener(event, trackActivity, { passive: true });
    });

    // Focus events (tab switching)
    window.addEventListener('focus', trackActivity, { passive: true });

    // Visibility change (tab switching)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        trackActivity();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange, { passive: true });

    // Track API requests via fetch and XMLHttpRequest
    const originalFetch = window.fetch;
    window.fetch = async (...args) => {
      trackActivity();
      return originalFetch(...args);
    };

    // Track XMLHttpRequest
    // Store original function
    const originalXHROpen = XMLHttpRequest.prototype.open;
    
    // Override XMLHttpRequest.prototype.open to track activity
    // Use a type that accepts all possible arguments to handle overloads
    XMLHttpRequest.prototype.open = function(
      this: XMLHttpRequest,
      method: string,
      url: string | URL,
      async?: boolean,
      username?: string | null,
      password?: string | null
    ): void {
      this.addEventListener('loadstart', trackActivity, { once: true });
      // Call original - use type assertion to handle overloads
      // JavaScript will handle undefined values correctly
      const args: any[] = [method, url];
      if (async !== undefined) args.push(async);
      if (username !== undefined) args.push(username);
      if (password !== undefined) args.push(password);
      (originalXHROpen as any).apply(this, args);
    } as typeof XMLHttpRequest.prototype.open;

    // Cleanup
    return () => {
      // Clear timers
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
      }
      if (warningTimerRef.current) {
        clearTimeout(warningTimerRef.current);
      }

      // Remove event listeners
      mouseEvents.forEach(event => {
        window.removeEventListener(event, trackActivity);
      });
      keyboardEvents.forEach(event => {
        window.removeEventListener(event, trackActivity);
      });
      window.removeEventListener('scroll', trackActivity);
      touchEvents.forEach(event => {
        window.removeEventListener(event, trackActivity);
      });
      window.removeEventListener('focus', trackActivity);
      document.removeEventListener('visibilitychange', handleVisibilityChange);

      // Restore original functions
      window.fetch = originalFetch;
      XMLHttpRequest.prototype.open = originalXHROpen;

      isActiveRef.current = false;
    };
  }, [trackActivity, resetIdleTimer]);

  // Expose manual reset function
  return {
    reset: trackActivity,
    pause: () => {
      isActiveRef.current = false;
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (warningTimerRef.current) clearTimeout(warningTimerRef.current);
    },
    resume: () => {
      isActiveRef.current = true;
      resetIdleTimer();
    },
  };
}

