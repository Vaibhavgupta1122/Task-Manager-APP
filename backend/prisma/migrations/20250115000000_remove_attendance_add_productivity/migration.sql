-- Migration: Remove attendance management, add daily productivity system
-- This migration:
-- 1. Creates productivity tracking tables
-- 2. Removes attendance-related tables (will be done in separate step to preserve data)

-- User Sessions table: Tracks work sessions (login → logout)
CREATE TABLE IF NOT EXISTS "user_sessions" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "user_id" TEXT NOT NULL,
    "session_start" TIMESTAMP(3) NOT NULL,
    "session_end" TIMESTAMP(3),
    "work_seconds" INTEGER DEFAULT 0,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "user_sessions_user_id_session_start_idx" ON "user_sessions"("user_id", "session_start");
CREATE INDEX IF NOT EXISTS "user_sessions_user_id_session_end_idx" ON "user_sessions"("user_id", "session_end");
CREATE INDEX IF NOT EXISTS "user_sessions_session_start_idx" ON "user_sessions"("session_start");

-- Break Sessions table: Tracks break periods (logout → next login)
CREATE TABLE IF NOT EXISTS "break_sessions" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "user_id" TEXT NOT NULL,
    "break_start" TIMESTAMP(3) NOT NULL,
    "break_end" TIMESTAMP(3),
    "break_seconds" INTEGER DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "break_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "break_sessions_user_id_break_start_idx" ON "break_sessions"("user_id", "break_start");
CREATE INDEX IF NOT EXISTS "break_sessions_user_id_break_end_idx" ON "break_sessions"("user_id", "break_end");

-- Daily Productivity table: Aggregates daily work/break time
CREATE TABLE IF NOT EXISTS "daily_productivity" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "user_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "first_login_time" TIMESTAMP(3),
    "last_logout_time" TIMESTAMP(3),
    "total_work_seconds" INTEGER NOT NULL DEFAULT 0,
    "total_break_seconds" INTEGER NOT NULL DEFAULT 0,
    "break_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "daily_productivity_user_id_date_unique" UNIQUE ("user_id", "date"),
    CONSTRAINT "daily_productivity_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "daily_productivity_user_id_date_idx" ON "daily_productivity"("user_id", "date");
CREATE INDEX IF NOT EXISTS "daily_productivity_date_idx" ON "daily_productivity"("date");





