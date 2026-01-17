/**
 * Global ChunkLoadError Handler
 * 
 * This module handles the common ChunkLoadError that occurs when:
 * - The app is rebuilt while a user has an old version open
 * - Network issues prevent loading chunks
 * - Cached chunks are outdated
 * 
 * Solution: Automatically reload the page when a chunk fails to load
 */

let hasReloaded = false;

export function setupChunkErrorHandler() {
  if (typeof window === 'undefined') return;

  // Prevent multiple reloads in quick succession
  const RELOAD_COOLDOWN = 5000; // 5 seconds
  let lastReloadAttempt = 0;

  // Handle unhandled promise rejections (common for dynamic imports)
  window.addEventListener('unhandledrejection', (event) => {
    const error = event.reason;
    
    // Check if it's a ChunkLoadError
    if (
      error?.name === 'ChunkLoadError' ||
      error?.message?.includes('Loading chunk') ||
      error?.message?.includes('Failed to fetch dynamically imported module')
    ) {
      console.warn('🔄 ChunkLoadError detected. Reloading page...');
      
      const now = Date.now();
      
      // Prevent reload loops
      if (now - lastReloadAttempt < RELOAD_COOLDOWN) {
        console.warn('⚠️ Reload attempted too soon. Waiting...');
        return;
      }
      
      if (!hasReloaded) {
        lastReloadAttempt = now;
        hasReloaded = true;
        
        // Store that we're reloading to prevent loops
        sessionStorage.setItem('chunk-reload-attempt', now.toString());
        
        // Small delay to ensure any pending operations complete
        setTimeout(() => {
          window.location.reload();
        }, 100);
      }
    }
  });

  // Handle regular errors
  window.addEventListener('error', (event) => {
    const error = event.error;
    
    // Check if it's a ChunkLoadError
    if (
      error?.name === 'ChunkLoadError' ||
      error?.message?.includes('Loading chunk') ||
      error?.message?.includes('Failed to fetch dynamically imported module')
    ) {
      console.warn('🔄 ChunkLoadError detected in error handler. Reloading page...');
      event.preventDefault();
      
      const now = Date.now();
      
      if (now - lastReloadAttempt < RELOAD_COOLDOWN) {
        return;
      }
      
      if (!hasReloaded) {
        lastReloadAttempt = now;
        hasReloaded = true;
        sessionStorage.setItem('chunk-reload-attempt', now.toString());
        
        setTimeout(() => {
          window.location.reload();
        }, 100);
      }
    }
  });

  // Check if we just reloaded due to a chunk error
  const lastReloadStr = sessionStorage.getItem('chunk-reload-attempt');
  if (lastReloadStr) {
    const timeSinceReload = Date.now() - parseInt(lastReloadStr);
    
    // If reload was recent (within 30 seconds), clear the flag
    if (timeSinceReload < 30000) {
      console.log('✅ Page successfully reloaded after chunk error');
      sessionStorage.removeItem('chunk-reload-attempt');
    }
  }
}

// Retry helper for dynamic imports with exponential backoff
export async function retryDynamicImport<T>(
  importFn: () => Promise<T>,
  maxRetries = 3,
  initialDelay = 1000
): Promise<T> {
  let lastError: Error | null = null;
  
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await importFn();
    } catch (error: any) {
      lastError = error;
      
      // If it's the last retry or a permanent error, throw
      if (i === maxRetries - 1 || !isRetryableError(error)) {
        throw error;
      }
      
      // Exponential backoff
      const delay = initialDelay * Math.pow(2, i);
      console.log(`⏳ Retry ${i + 1}/${maxRetries} for dynamic import after ${delay}ms...`);
      
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  
  throw lastError;
}

function isRetryableError(error: any): boolean {
  return (
    error?.name === 'ChunkLoadError' ||
    error?.message?.includes('Loading chunk') ||
    error?.message?.includes('Failed to fetch') ||
    error?.message?.includes('NetworkError')
  );
}

