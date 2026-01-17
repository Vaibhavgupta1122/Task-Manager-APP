'use client';

import { useEffect } from 'react';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Log the error to console
    console.error('Application error:', error);
    
    // Check if it's a ChunkLoadError
    if (
      error?.name === 'ChunkLoadError' ||
      error?.message?.includes('Loading chunk') ||
      error?.message?.includes('Failed to fetch dynamically imported module')
    ) {
      console.warn('🔄 ChunkLoadError caught by error boundary. Reloading page...');
      
      // Automatically reload the page for chunk errors
      setTimeout(() => {
        window.location.reload();
      }, 500);
    }
  }, [error]);

  // Check if it's a ChunkLoadError for rendering
  const isChunkError =
    error?.name === 'ChunkLoadError' ||
    error?.message?.includes('Loading chunk') ||
    error?.message?.includes('Failed to fetch dynamically imported module');

  if (isChunkError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-base)] text-[var(--text-primary)]">
        <div className="text-center max-w-md p-8">
          <div className="mb-6">
            <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-blue-500 mx-auto"></div>
          </div>
          <h2 className="text-2xl font-bold mb-4">Updating Application...</h2>
          <p className="text-[var(--text-secondary)] mb-4">
            The application has been updated. Reloading to get the latest version...
          </p>
          <p className="text-sm text-[var(--text-muted)]">
            This will only take a moment.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-base)] text-[var(--text-primary)]">
      <div className="text-center max-w-md p-8 bg-[var(--bg-card)] border border-white/10 rounded-lg">
        <h2 className="text-2xl font-bold mb-4 text-red-400">⚠️ Something went wrong</h2>
        <p className="text-[var(--text-secondary)] mb-6">
          {error?.message || 'An unexpected error occurred'}
        </p>
        <div className="flex gap-4 justify-center">
          <button
            onClick={() => reset()}
            className="px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
          >
            Try Again
          </button>
          <button
            onClick={() => window.location.href = '/'}
            className="px-6 py-3 bg-gray-600 text-white rounded-lg hover:bg-gray-700 transition-colors"
          >
            Go Home
          </button>
        </div>
        {error?.digest && (
          <p className="text-xs text-[var(--text-muted)] mt-4">
            Error ID: {error.digest}
          </p>
        )}
      </div>
    </div>
  );
}
