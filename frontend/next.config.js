/**
 * Next.js configuration
 * 
 * Cloud Run compatible: Uses build-time environment variables only.
 * NEXT_PUBLIC_API_BASE_URL must be set at build time via:
 * - Docker build: --build-arg NEXT_PUBLIC_API_BASE_URL=...
 * - Local dev: export NEXT_PUBLIC_API_BASE_URL=... before npm run dev
 * 
 * No .env files are used - all configuration comes from environment variables.
 */
const path = require('path');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  
  // Optimize chunk loading to prevent errors
  onDemandEntries: {
    // Period (in ms) where the server will keep pages in the buffer
    maxInactiveAge: 120 * 1000, // Increased to 120s to prevent chunk unloading
    // Number of pages that should be kept simultaneously without being disposed
    pagesBufferLength: 10, // Increased to 10 to keep more pages in memory
  },
  
  // Increase chunk loading timeout
  experimental: {
    // Increase timeout for chunk loading
    serverComponentsExternalPackages: [],
  },
  
  // Generate unique build IDs to help with cache invalidation
  // DISABLED: Using timestamp causes chunk mismatches on every rebuild
  // Instead, use a stable build ID that only changes on actual code changes
  // generateBuildId: async () => {
  //   return `build-${Date.now()}-${Math.random().toString(36).substring(7)}`;
  // },
  
  env: {
    // This reads from build-time environment variables only
    // For Cloud Run, set via --build-arg during Docker build
    NEXT_PUBLIC_API_BASE_URL: process.env.NEXT_PUBLIC_API_BASE_URL,
  },
  
  webpack: (config, { isServer, dev }) => {
    // Explicitly resolve path aliases for webpack
    // Next.js reads paths from tsconfig.json, but we ensure it works in Docker builds
    const projectRoot = path.resolve(__dirname);
    
    // Initialize resolve if it doesn't exist
    if (!config.resolve) {
      config.resolve = {};
    }
    
    // Get existing aliases (Next.js may have already set some from tsconfig.json)
    const existingAlias = config.resolve.alias || {};
    
    // Set alias for @ to point to project root
    // This ensures @/lib/store resolves to /app/lib/store.ts
    // We override any existing @ alias to ensure it points to the correct absolute path
    config.resolve.alias = {
      ...existingAlias,
      '@': projectRoot,
    };
    
    // Optimize chunk loading for better reliability
    if (!isServer) {
      config.optimization = {
        ...config.optimization,
        // Prevent chunk load errors by splitting chunks more conservatively
        splitChunks: {
          chunks: 'all',
          maxInitialRequests: 25, // Increased to allow more initial chunks
          maxAsyncRequests: 30, // Increased for async chunks
          cacheGroups: {
            default: false,
            vendors: false,
            // Vendor chunk for node_modules - larger chunks reduce load errors
            vendor: {
              name: 'vendor',
              chunks: 'all',
              test: /node_modules/,
              priority: 20,
              minChunks: 1,
              reuseExistingChunk: true,
            },
            // Common chunk for shared code
            common: {
              name: 'common',
              minChunks: 2,
              chunks: 'all',
              priority: 10,
              reuseExistingChunk: true,
              enforce: true,
            },
            // Framework chunk (React, Next.js) - keep separate for better caching
            framework: {
              name: 'framework',
              test: /[\\/]node_modules[\\/](react|react-dom|next)[\\/]/,
              priority: 30,
              reuseExistingChunk: true,
              enforce: true,
            },
          },
        },
        // Increase chunk loading timeout
        chunkIds: 'deterministic', // Use deterministic IDs for better caching
      };
    }
    
    // Debug: Log the alias configuration (only in development)
    if (dev && !isServer) {
      console.log('Webpack alias @ resolved to:', projectRoot);
    }
    
    return config;
  },
}

module.exports = nextConfig

