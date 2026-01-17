'use client';

import { useEffect } from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Global error:', error);
    
    // Check if it's a ChunkLoadError
    if (
      error?.name === 'ChunkLoadError' ||
      error?.message?.includes('Loading chunk') ||
      error?.message?.includes('Failed to fetch dynamically imported module')
    ) {
      console.warn('🔄 ChunkLoadError caught by global error boundary. Reloading page...');
      
      // Automatically reload the page for chunk errors
      setTimeout(() => {
        window.location.reload();
      }, 500);
    }
  }, [error]);

  const isChunkError =
    error?.name === 'ChunkLoadError' ||
    error?.message?.includes('Loading chunk') ||
    error?.message?.includes('Failed to fetch dynamically imported module');

  return (
    <html>
      <body>
        <div style={{
          display: 'flex',
          minHeight: '100vh',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#0f172a',
          color: '#f1f5f9',
          padding: '2rem',
        }}>
          <div style={{
            textAlign: 'center',
            maxWidth: '28rem',
            padding: '2rem',
            backgroundColor: '#1e293b',
            borderRadius: '0.5rem',
            border: '1px solid rgba(255, 255, 255, 0.1)',
          }}>
            {isChunkError ? (
              <>
                <div style={{ marginBottom: '1.5rem' }}>
                  <div style={{
                    width: '4rem',
                    height: '4rem',
                    margin: '0 auto',
                    border: '3px solid #3b82f6',
                    borderTopColor: 'transparent',
                    borderRadius: '50%',
                    animation: 'spin 1s linear infinite',
                  }}></div>
                </div>
                <h2 style={{ fontSize: '1.5rem', fontWeight: 'bold', marginBottom: '1rem' }}>
                  Updating Application...
                </h2>
                <p style={{ color: '#94a3b8', marginBottom: '1rem' }}>
                  The application has been updated. Reloading to get the latest version...
                </p>
                <p style={{ fontSize: '0.875rem', color: '#64748b' }}>
                  This will only take a moment.
                </p>
              </>
            ) : (
              <>
                <h2 style={{ fontSize: '1.5rem', fontWeight: 'bold', marginBottom: '1rem', color: '#f87171' }}>
                  ⚠️ Something went wrong
                </h2>
                <p style={{ color: '#94a3b8', marginBottom: '1.5rem' }}>
                  {error?.message || 'An unexpected error occurred'}
                </p>
                <button
                  onClick={() => window.location.reload()}
                  style={{
                    padding: '0.75rem 1.5rem',
                    backgroundColor: '#3b82f6',
                    color: 'white',
                    borderRadius: '0.5rem',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '1rem',
                  }}
                >
                  Reload Page
                </button>
              </>
            )}
          </div>
        </div>
        <style>{`
          @keyframes spin {
            to { transform: rotate(360deg); }
          }
        `}</style>
      </body>
    </html>
  );
}

