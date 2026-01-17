# Stage 1: Build
FROM node:20-alpine AS builder

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
# Use npm ci if lock file exists, otherwise npm install
RUN if [ -f "package-lock.json" ]; then \
      npm ci; \
    else \
      npm install --production=false; \
    fi

# Copy source code
COPY . .

# Ensure public directory exists (Next.js requires it)
RUN mkdir -p /app/public

# Build Next.js application
# Set output to standalone for optimized production build
# NEXT_PUBLIC_* env vars must be available at build time
ARG NEXT_PUBLIC_API_BASE_URL
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY

# Fail fast if required env vars are not provided
RUN if [ -z "$NEXT_PUBLIC_API_BASE_URL" ]; then \
      echo "ERROR: NEXT_PUBLIC_API_BASE_URL build argument is required" >&2; \
      exit 1; \
    fi
RUN if [ -z "$NEXT_PUBLIC_SUPABASE_URL" ]; then \
      echo "ERROR: NEXT_PUBLIC_SUPABASE_URL build argument is required" >&2; \
      exit 1; \
    fi
RUN if [ -z "$NEXT_PUBLIC_SUPABASE_ANON_KEY" ]; then \
      echo "ERROR: NEXT_PUBLIC_SUPABASE_ANON_KEY build argument is required" >&2; \
      exit 1; \
    fi

ENV NEXT_PUBLIC_API_BASE_URL=$NEXT_PUBLIC_API_BASE_URL
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# Stage 2: Production
FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1

# Create non-root user
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# Copy built application from builder
# Next.js standalone output structure
# Create public directory first (Next.js may not create it if empty)
RUN mkdir -p /app/public
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

# Expose port 8080 (Cloud Run default)
# CLOUD RUN: PORT env var is automatically set by Cloud Run
# Next.js standalone mode reads PORT from environment automatically
EXPOSE 8080

# Start the application
# CLOUD RUN: server.js automatically uses PORT env var from Cloud Run
# No need for wrapper scripts - standalone mode handles this natively
CMD ["node", "server.js"]

