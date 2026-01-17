# Use Python 3.12 slim image
FROM python:3.12-slim

# Version: 2025-12-21 (Force rebuild - Fix 405 errors)
# Build argument for deployment tracking
ARG BUILD_DATE=unknown
ARG GIT_COMMIT=unknown
ARG DEPLOYMENT_VERSION=unknown

# Set working directory
WORKDIR /app

# Set environment variables
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Install system dependencies
RUN apt-get update && apt-get install -y \
    gcc \
    postgresql-client \
    && rm -rf /var/lib/apt/lists/*

# Copy requirements first for better caching
COPY requirements.txt .

# Install Python dependencies
RUN pip install --upgrade pip && \
    pip install --no-cache-dir -r requirements.txt

# Copy application code
# CRITICAL: Copy all files to ensure no stale code
COPY . .

# Create version file for runtime verification
RUN echo "BUILD_DATE=${BUILD_DATE}" > /app/.deployment_info && \
    echo "GIT_COMMIT=${GIT_COMMIT}" >> /app/.deployment_info && \
    echo "DEPLOYMENT_VERSION=${DEPLOYMENT_VERSION}" >> /app/.deployment_info && \
    echo "BUILD_TIMESTAMP=$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> /app/.deployment_info

# Create non-root user for security
RUN groupadd -r appuser && useradd -r -g appuser appuser && \
    chown -R appuser:appuser /app

# Switch to non-root user
USER appuser

# Expose port 8080 (Cloud Run requirement)
# PORT env var is set by Cloud Run, default to 8080 for local development
EXPOSE 8080

# Use gunicorn with uvicorn workers for production
# CLOUD RUN: PORT env var is automatically set by Cloud Run (usually 8080)
# Using sh -c to properly handle environment variable substitution
# Workers: 2 for concurrency, timeout: 120s for long-running requests
# Keep-alive: 2s to handle Cloud Run's connection management
# 
# CRITICAL FOR 405 ERROR FIXES:
# - This MUST use app.main:app (NOT app.main_minimal:app)
# - All routes are registered in app.main:app
# - When deploying to Cloud Run, use --no-cache flag to prevent stale builds:
#   gcloud builds submit --tag gcr.io/PROJECT_ID/SERVICE_NAME --no-cache
# - Always create a NEW REVISION on deploy:
#   gcloud run deploy SERVICE_NAME --image gcr.io/PROJECT_ID/SERVICE_NAME --no-traffic
CMD ["sh", "-c", "gunicorn app.main:app --bind 0.0.0.0:${PORT:-8080} --workers 2 --worker-class uvicorn.workers.UvicornWorker --timeout 120 --keep-alive 2 --access-logfile - --error-logfile -"]

