'use client';

import { useEffect } from 'react';
import { setupChunkErrorHandler } from '@/lib/chunk-error-handler';

/**
 * Client component that sets up global error handling for ChunkLoadErrors
 * Must be rendered in the root layout to catch all errors
 */
export default function ChunkErrorHandler() {
  useEffect(() => {
    setupChunkErrorHandler();
  }, []);

  return null;
}

