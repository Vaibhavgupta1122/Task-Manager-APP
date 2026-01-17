/**
 * API Request Caching and Deduplication
 * Prevents multiple simultaneous calls to the same endpoint
 * Works in both local and deployed environments
 */

interface CacheEntry<T> {
  data: T;
  timestamp: number;
  promise?: Promise<T>;
}

class APICache {
  private cache = new Map<string, CacheEntry<any>>();
  private readonly DEFAULT_TTL = 30000; // 30 seconds default TTL
  private readonly MAX_CACHE_SIZE = 100; // Prevent memory leaks

  /**
   * Get cached data or execute fetch function
   * Deduplicates simultaneous requests
   */
  async get<T>(
    key: string,
    fetchFn: () => Promise<T>,
    ttl: number = this.DEFAULT_TTL
  ): Promise<T> {
    const now = Date.now();
    const entry = this.cache.get(key);

    // Return cached data if still valid
    if (entry && (now - entry.timestamp) < ttl) {
      return entry.data;
    }

    // If there's an ongoing request, return its promise
    if (entry?.promise) {
      return entry.promise;
    }

    // Create new request
    const promise = fetchFn()
      .then((data) => {
        // Cache the result
        this.cache.set(key, {
          data,
          timestamp: now,
        });
        // Clean up promise reference
        const updatedEntry = this.cache.get(key);
        if (updatedEntry) {
          updatedEntry.promise = undefined;
        }
        return data;
      })
      .catch((error) => {
        // Remove promise on error
        const errorEntry = this.cache.get(key);
        if (errorEntry) {
          errorEntry.promise = undefined;
        }
        throw error;
      });

    // Store promise for deduplication
    this.cache.set(key, {
      data: entry?.data, // Keep old data as fallback
      timestamp: entry?.timestamp || now,
      promise,
    });

    // Cleanup old entries if cache is too large
    if (this.cache.size > this.MAX_CACHE_SIZE) {
      this.cleanup();
    }

    return promise;
  }

  /**
   * Invalidate cache entry
   */
  invalidate(key: string): void {
    this.cache.delete(key);
  }

  /**
   * Invalidate all cache entries matching a pattern
   */
  invalidatePattern(pattern: string | RegExp): void {
    const regex = typeof pattern === 'string' ? new RegExp(pattern) : pattern;
    for (const key of this.cache.keys()) {
      if (regex.test(key)) {
        this.cache.delete(key);
      }
    }
  }

  /**
   * Clear all cache
   */
  clear(): void {
    this.cache.clear();
  }

  /**
   * Remove expired entries
   */
  private cleanup(): void {
    const now = Date.now();
    const entriesToDelete: string[] = [];

    for (const [key, entry] of this.cache.entries()) {
      // Keep entries that are still valid or have ongoing promises
      if ((now - entry.timestamp) >= this.DEFAULT_TTL && !entry.promise) {
        entriesToDelete.push(key);
      }
    }

    entriesToDelete.forEach((key) => this.cache.delete(key));
  }
}

// Singleton instance
export const apiCache = new APICache();

// Cache keys
export const CACHE_KEYS = {
  USER_ME: 'user:me',
  USER_PROJECTS: (userId: string) => `user:${userId}:projects`,
  TICKETS: (filters?: string) => `tickets:${filters || 'all'}`,
  ANALYTICS: 'analytics:dashboard',
  DEPARTMENTS: 'departments:all',
  TEAMS: 'teams:all',
  USERS: 'users:all',
} as const;

