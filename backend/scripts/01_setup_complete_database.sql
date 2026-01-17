-- ============================================================
-- COMPLETE DATABASE SETUP SCRIPT
-- ============================================================
-- Run this script in Supabase SQL Editor to set up the entire database
-- This script is IDEMPOTENT - safe to run multiple times
-- ============================================================

-- ============================================================
-- STEP 1: CREATE ALL ENUMS
-- ============================================================

-- Severity enum
DO $$ BEGIN
    CREATE TYPE "Severity" AS ENUM ('P1', 'P2', 'P3', 'P4');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- TicketState enum
DO $$ BEGIN
    CREATE TYPE "TicketState" AS ENUM ('OPEN', 'CLOSE');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Status enum
DO $$ BEGIN
    CREATE TYPE "Status" AS ENUM ('OPEN', 'IN_PROGRESS', 'IN_REVIEW', 'COMPLETED', 'REOPENED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- department enum
DO $$ BEGIN
    CREATE TYPE "department" AS ENUM (
        'DATABASE_ADMINISTRATOR',
        'OPERATIONS',
        'DIGITAL_MARKETING',
        'AI_DEPARTMENT',
        'TRAINING_AND_DEVELOPMENT',
        'HR_DEPARTMENT',
        'TECHBERRY_SALES',
        'TIRONATION_SALES',
        'ADMIN'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- PunchType enum
DO $$ BEGIN
    CREATE TYPE "PunchType" AS ENUM ('IN', 'OUT');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- DeviceType enum
DO $$ BEGIN
    CREATE TYPE "DeviceType" AS ENUM ('WEB', 'MOBILE', 'BIOMETRIC', 'CARD_READER', 'API');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AttendanceStatus enum
DO $$ BEGIN
    CREATE TYPE "AttendanceStatus" AS ENUM (
        'PRESENT',
        'ABSENT',
        'HALF_DAY',
        'LATE',
        'EARLY_LEAVE',
        'ON_LEAVE',
        'SINGLE_PUNCH_ABSENT',
        'OVERTIME',
        'MISSING_PUNCH'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CorrectionRequestStatus enum
DO $$ BEGIN
    CREATE TYPE "CorrectionRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- LeaveType enum
DO $$ BEGIN
    CREATE TYPE "LeaveType" AS ENUM ('ANNUAL', 'CASUAL', 'SICK');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- LeaveRequestStatus enum
DO $$ BEGIN
    CREATE TYPE "LeaveRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- HalfDayType enum
DO $$ BEGIN
    CREATE TYPE "HalfDayType" AS ENUM ('FIRST_HALF', 'SECOND_HALF');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- NotificationType enum
DO $$ BEGIN
    CREATE TYPE "NotificationType" AS ENUM (
        'TICKET_CREATED',
        'TICKET_ALLOCATED',
        'TICKET_REOPENED',
        'TICKET_UPDATED',
        'STATUS_CHANGED',
        'SEVERITY_ESCALATED',
        'COMMENT_ADDED',
        'TICKET_CLOSED',
        'TICKET_COMPLETED',
        'PASSWORD_EXPIRY_WARNING',
        'PROJECT_JOIN_REQUEST',
        'PROJECT_APPROVED',
        'PROJECT_REJECTED'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- ProjectStatus enum
DO $$ BEGIN
    CREATE TYPE "ProjectStatus" AS ENUM ('PENDING_APPROVAL', 'ACTIVE', 'ARCHIVED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- ============================================================
-- STEP 2: CREATE BASE TABLES (in dependency order)
-- ============================================================

-- Roles table (no dependencies)
CREATE TABLE IF NOT EXISTS "roles" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "name" TEXT NOT NULL UNIQUE
);

-- Departments table (no dependencies)
CREATE TABLE IF NOT EXISTS "departments" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "name" TEXT NOT NULL UNIQUE,
    "code" TEXT NOT NULL UNIQUE
);

-- Teams table (depends on departments)
CREATE TABLE IF NOT EXISTS "teams" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "name" TEXT NOT NULL,
    "department_id" TEXT NOT NULL,
    CONSTRAINT "teams_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT,
    CONSTRAINT "teams_name_department_id_unique" UNIQUE ("name", "department_id")
);

-- Shifts table (no dependencies)
CREATE TABLE IF NOT EXISTS "shifts" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "name" TEXT NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "break_duration" INTEGER NOT NULL DEFAULT 60,
    "grace_period" INTEGER NOT NULL DEFAULT 15,
    "half_day_threshold" DOUBLE PRECISION NOT NULL DEFAULT 4.0,
    "full_day_threshold" DOUBLE PRECISION NOT NULL DEFAULT 8.0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Users table (depends on roles, departments, teams, shifts, and self-reference)
CREATE TABLE IF NOT EXISTS "users" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL UNIQUE,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL UNIQUE,
    "site" TEXT NOT NULL,
    "managerId" TEXT,
    "role_id" TEXT,
    "department_id" TEXT,
    "team_id" TEXT,
    "shift_id" TEXT,
    "passwordChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "can_create_accounts" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "users_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE SET NULL,
    CONSTRAINT "users_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "users"("id") ON DELETE SET NULL,
    CONSTRAINT "users_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL,
    CONSTRAINT "users_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE SET NULL,
    CONSTRAINT "users_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE SET NULL
);

-- Create indexes for users
CREATE INDEX IF NOT EXISTS "users_email_idx" ON "users"("email");
CREATE INDEX IF NOT EXISTS "users_employeeId_idx" ON "users"("employeeId");
CREATE INDEX IF NOT EXISTS "users_role_id_idx" ON "users"("role_id");
CREATE INDEX IF NOT EXISTS "users_managerId_idx" ON "users"("managerId");
CREATE INDEX IF NOT EXISTS "users_department_id_idx" ON "users"("department_id");
CREATE INDEX IF NOT EXISTS "users_team_id_idx" ON "users"("team_id");
CREATE INDEX IF NOT EXISTS "users_site_idx" ON "users"("site");

-- Tickets table (depends on users, departments, teams, projects)
CREATE TABLE IF NOT EXISTS "tickets" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "ticket_id" TEXT UNIQUE,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "task_name" TEXT,
    "daily_task_type" TEXT,
    "employeeId" TEXT NOT NULL,
    "employeeName" TEXT NOT NULL,
    "site" TEXT NOT NULL,
    "severity" "Severity" NOT NULL DEFAULT 'P4',
    "responseTime" TEXT,
    "resolution" TEXT,
    "ticketState" "TicketState" NOT NULL DEFAULT 'OPEN',
    "status" "Status" NOT NULL DEFAULT 'OPEN',
    "taskOwner" TEXT NOT NULL,
    "ipAddress" TEXT,
    "ticketAnalysis" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_on" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    "created_on_behalf_of_id" TEXT,
    "department_id" TEXT,
    "assigned_team_id" TEXT,
    "assigned_user_id" TEXT NOT NULL,
    "ownerApprovalPending" BOOLEAN NOT NULL DEFAULT false,
    "current_assignee" TEXT,
    "forward_message" TEXT,
    "estimated_days" INTEGER,
    "auto_deadline" TIMESTAMP(3),
    "is_overdue" BOOLEAN NOT NULL DEFAULT false,
    "is_reopened" BOOLEAN NOT NULL DEFAULT false,
    "project_id" TEXT,
    "search_vector" tsvector,
    CONSTRAINT "tickets_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id"),
    CONSTRAINT "tickets_created_on_behalf_of_id_fkey" FOREIGN KEY ("created_on_behalf_of_id") REFERENCES "users"("id"),
    CONSTRAINT "tickets_assigned_user_id_fkey" FOREIGN KEY ("assigned_user_id") REFERENCES "users"("id"),
    CONSTRAINT "tickets_current_assignee_fkey" FOREIGN KEY ("current_assignee") REFERENCES "users"("id"),
    CONSTRAINT "tickets_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id"),
    CONSTRAINT "tickets_assigned_team_id_fkey" FOREIGN KEY ("assigned_team_id") REFERENCES "teams"("id")
);

-- Create indexes for tickets
CREATE INDEX IF NOT EXISTS "tickets_taskOwner_idx" ON "tickets"("taskOwner");
CREATE INDEX IF NOT EXISTS "tickets_createdById_idx" ON "tickets"("createdById");
CREATE INDEX IF NOT EXISTS "tickets_current_assignee_idx" ON "tickets"("current_assignee");
CREATE INDEX IF NOT EXISTS "tickets_status_idx" ON "tickets"("status");
CREATE INDEX IF NOT EXISTS "tickets_severity_idx" ON "tickets"("severity");
CREATE INDEX IF NOT EXISTS "tickets_ticketState_idx" ON "tickets"("ticketState");
CREATE INDEX IF NOT EXISTS "tickets_createdAt_idx" ON "tickets"("createdAt");
CREATE INDEX IF NOT EXISTS "tickets_department_id_idx" ON "tickets"("department_id");
CREATE INDEX IF NOT EXISTS "tickets_assigned_team_id_idx" ON "tickets"("assigned_team_id");
CREATE INDEX IF NOT EXISTS "tickets_assigned_user_id_idx" ON "tickets"("assigned_user_id");
CREATE INDEX IF NOT EXISTS "tickets_auto_deadline_idx" ON "tickets"("auto_deadline");
CREATE INDEX IF NOT EXISTS "tickets_is_overdue_idx" ON "tickets"("is_overdue");
CREATE INDEX IF NOT EXISTS "tickets_project_id_idx" ON "tickets"("project_id");

-- Projects table (depends on departments, users)
CREATE TABLE IF NOT EXISTS "projects" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "department_id" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "status" "ProjectStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "projects_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id"),
    CONSTRAINT "projects_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id")
);

-- Add project_id foreign key to tickets
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint 
        WHERE conname = 'tickets_project_id_fkey'
    ) THEN
        ALTER TABLE "tickets" 
        ADD CONSTRAINT "tickets_project_id_fkey" 
        FOREIGN KEY ("project_id") REFERENCES "projects"("id");
    END IF;
END $$;

-- Create indexes for projects
CREATE INDEX IF NOT EXISTS "projects_department_id_idx" ON "projects"("department_id");
CREATE INDEX IF NOT EXISTS "projects_created_by_idx" ON "projects"("created_by");
CREATE INDEX IF NOT EXISTS "projects_status_idx" ON "projects"("status");
CREATE INDEX IF NOT EXISTS "projects_created_at_idx" ON "projects"("created_at");

-- Project Managers table
CREATE TABLE IF NOT EXISTS "project_managers" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "project_id" TEXT NOT NULL,
    "manager_id" TEXT NOT NULL,
    "approval_status" TEXT NOT NULL DEFAULT 'PENDING',
    "approved_at" TIMESTAMP(3),
    "approved_by" TEXT,
    "ip_address" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "project_managers_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE,
    CONSTRAINT "project_managers_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "users"("id"),
    CONSTRAINT "project_managers_project_id_manager_id_unique" UNIQUE ("project_id", "manager_id")
);

CREATE INDEX IF NOT EXISTS "project_managers_project_id_idx" ON "project_managers"("project_id");
CREATE INDEX IF NOT EXISTS "project_managers_manager_id_idx" ON "project_managers"("manager_id");
CREATE INDEX IF NOT EXISTS "project_managers_approval_status_idx" ON "project_managers"("approval_status");

-- Project Teams table
CREATE TABLE IF NOT EXISTS "project_teams" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "project_id" TEXT NOT NULL,
    "manager_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "approval_status" TEXT NOT NULL DEFAULT 'PENDING',
    "approved_at" TIMESTAMP(3),
    "approved_by" TEXT,
    "ip_address" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "project_teams_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE,
    CONSTRAINT "project_teams_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "users"("id"),
    CONSTRAINT "project_teams_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
    CONSTRAINT "project_teams_project_id_user_id_unique" UNIQUE ("project_id", "user_id")
);

CREATE INDEX IF NOT EXISTS "project_teams_project_id_idx" ON "project_teams"("project_id");
CREATE INDEX IF NOT EXISTS "project_teams_manager_id_idx" ON "project_teams"("manager_id");
CREATE INDEX IF NOT EXISTS "project_teams_user_id_idx" ON "project_teams"("user_id");
CREATE INDEX IF NOT EXISTS "project_teams_approval_status_idx" ON "project_teams"("approval_status");

-- Project Audit Logs table
CREATE TABLE IF NOT EXISTS "project_audit_logs" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "project_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip_address" TEXT,
    "metadata" TEXT,
    CONSTRAINT "project_audit_logs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE,
    CONSTRAINT "project_audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id")
);

CREATE INDEX IF NOT EXISTS "project_audit_logs_project_id_idx" ON "project_audit_logs"("project_id");
CREATE INDEX IF NOT EXISTS "project_audit_logs_actor_id_idx" ON "project_audit_logs"("actor_id");
CREATE INDEX IF NOT EXISTS "project_audit_logs_timestamp_idx" ON "project_audit_logs"("timestamp");
CREATE INDEX IF NOT EXISTS "project_audit_logs_action_idx" ON "project_audit_logs"("action");

-- Audit Logs table
CREATE TABLE IF NOT EXISTS "audit_logs" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "ticketId" TEXT,
    "userId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "fieldName" TEXT,
    "oldValue" TEXT,
    "newValue" TEXT,
    "ipAddress" TEXT,
    "metadata" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "audit_logs_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "tickets"("id") ON DELETE CASCADE,
    CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id")
);

CREATE INDEX IF NOT EXISTS "audit_logs_ticketId_idx" ON "audit_logs"("ticketId");
CREATE INDEX IF NOT EXISTS "audit_logs_userId_idx" ON "audit_logs"("userId");
CREATE INDEX IF NOT EXISTS "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");
CREATE INDEX IF NOT EXISTS "audit_logs_action_idx" ON "audit_logs"("action");

-- Ticket Forward History table
CREATE TABLE IF NOT EXISTS "ticket_forward_history" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "ticket_id" TEXT NOT NULL,
    "forwarded_by" TEXT NOT NULL,
    "forwarded_to" TEXT NOT NULL,
    "message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ticket_forward_history_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE,
    CONSTRAINT "ticket_forward_history_forwarded_by_fkey" FOREIGN KEY ("forwarded_by") REFERENCES "users"("id"),
    CONSTRAINT "ticket_forward_history_forwarded_to_fkey" FOREIGN KEY ("forwarded_to") REFERENCES "users"("id")
);

CREATE INDEX IF NOT EXISTS "ticket_forward_history_ticket_id_idx" ON "ticket_forward_history"("ticket_id");
CREATE INDEX IF NOT EXISTS "ticket_forward_history_forwarded_by_idx" ON "ticket_forward_history"("forwarded_by");
CREATE INDEX IF NOT EXISTS "ticket_forward_history_forwarded_to_idx" ON "ticket_forward_history"("forwarded_to");
CREATE INDEX IF NOT EXISTS "ticket_forward_history_created_at_idx" ON "ticket_forward_history"("created_at");

-- Ticket Comments table (for contextual comments on forward/reopen actions)
CREATE TABLE IF NOT EXISTS "ticket_comments" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "ticket_id" TEXT NOT NULL,
    "comment_text" TEXT NOT NULL,
    "action_type" TEXT NOT NULL CHECK ("action_type" IN ('FORWARDED', 'REOPENED')),
    "from_user_id" TEXT NOT NULL,
    "to_user_id" TEXT,
    "from_department" TEXT,
    "to_department" TEXT,
    "previous_status" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ticket_comments_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE,
    CONSTRAINT "ticket_comments_from_user_id_fkey" FOREIGN KEY ("from_user_id") REFERENCES "users"("id"),
    CONSTRAINT "ticket_comments_to_user_id_fkey" FOREIGN KEY ("to_user_id") REFERENCES "users"("id")
);

CREATE INDEX IF NOT EXISTS "ticket_comments_ticket_id_idx" ON "ticket_comments"("ticket_id");
CREATE INDEX IF NOT EXISTS "ticket_comments_action_type_idx" ON "ticket_comments"("action_type");
CREATE INDEX IF NOT EXISTS "ticket_comments_created_at_idx" ON "ticket_comments"("created_at");

-- Attachments table
CREATE TABLE IF NOT EXISTS "attachments" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "ticket_id" TEXT,
    "uploaded_by" TEXT,
    "filename" TEXT NOT NULL,
    "content_type" TEXT,
    "size_bytes" BIGINT,
    "storage_path" TEXT NOT NULL,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attachments_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE,
    CONSTRAINT "attachments_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id")
);

CREATE INDEX IF NOT EXISTS "attachments_ticket_id_idx" ON "attachments"("ticket_id");
CREATE INDEX IF NOT EXISTS "attachments_uploaded_by_idx" ON "attachments"("uploaded_by");

-- Candidates table
CREATE TABLE IF NOT EXISTS "candidates" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "full_name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "resume_attachment_id" TEXT,
    "profile_data" JSONB NOT NULL DEFAULT '{}',
    "created_by" TEXT,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "candidates_resume_attachment_id_fkey" FOREIGN KEY ("resume_attachment_id") REFERENCES "attachments"("id"),
    CONSTRAINT "candidates_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id")
);

CREATE INDEX IF NOT EXISTS "candidates_created_by_idx" ON "candidates"("created_by");
CREATE INDEX IF NOT EXISTS "candidates_resume_attachment_id_idx" ON "candidates"("resume_attachment_id");

-- Account Requests table
CREATE TABLE IF NOT EXISTS "account_requests" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "name" TEXT NOT NULL,
    "emp_code" TEXT NOT NULL UNIQUE,
    "department_code" "department" NOT NULL,
    "designation" TEXT NOT NULL,
    "head_count" INTEGER NOT NULL,
    "reporting_to_id" TEXT,
    "ip_address" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fk_account_requests_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "fk_account_requests_reporting_to" FOREIGN KEY ("reporting_to_id") REFERENCES "users"("id") ON UPDATE NO ACTION
);

CREATE INDEX IF NOT EXISTS "idx_account_requests_created_by" ON "account_requests"("created_by");
CREATE INDEX IF NOT EXISTS "idx_account_requests_emp_code" ON "account_requests"("emp_code");
CREATE INDEX IF NOT EXISTS "idx_account_requests_reporting_to" ON "account_requests"("reporting_to_id");

-- Department Code Counters table
CREATE TABLE IF NOT EXISTS "department_code_counters" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "department" "department" NOT NULL UNIQUE,
    "last_number" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Attendance Logs table
CREATE TABLE IF NOT EXISTS "attendance_logs" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL UNIQUE,
    "loginAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "logoutAt" TIMESTAMP(3),
    "loginIp" TEXT,
    "logoutIp" TEXT,
    "loginUserAgent" TEXT,
    "logoutUserAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attendance_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "attendance_logs_userId_loginAt_idx" ON "attendance_logs"("userId", "loginAt");

-- Attendance Records table
CREATE TABLE IF NOT EXISTS "attendance_records" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "user_id" TEXT NOT NULL,
    "shift_id" TEXT,
    "date" DATE NOT NULL,
    "clock_in" TIMESTAMP(3),
    "clock_out" TIMESTAMP(3),
    "status" "AttendanceStatus" NOT NULL DEFAULT 'PRESENT',
    "hours_worked" DOUBLE PRECISION,
    "late_minutes" INTEGER NOT NULL DEFAULT 0,
    "early_leave_minutes" INTEGER NOT NULL DEFAULT 0,
    "overtime_minutes" INTEGER NOT NULL DEFAULT 0,
    "loss_of_pay" DOUBLE PRECISION DEFAULT 0,
    "remarks" TEXT,
    "is_regularized" BOOLEAN NOT NULL DEFAULT false,
    "regularized_by" TEXT,
    "regularized_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attendance_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
    CONSTRAINT "attendance_records_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id"),
    CONSTRAINT "attendance_records_user_id_date_unique" UNIQUE ("user_id", "date")
);

CREATE INDEX IF NOT EXISTS "attendance_records_user_id_date_idx" ON "attendance_records"("user_id", "date");
CREATE INDEX IF NOT EXISTS "attendance_records_date_idx" ON "attendance_records"("date");
CREATE INDEX IF NOT EXISTS "attendance_records_status_idx" ON "attendance_records"("status");

-- Attendance Punches table
CREATE TABLE IF NOT EXISTS "attendance_punches" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "attendance_record_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "punch_type" "PunchType" NOT NULL,
    "punch_time" TIMESTAMP(3) NOT NULL,
    "device_type" "DeviceType" DEFAULT 'WEB',
    "ip_address" TEXT,
    "user_agent" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "location_name" TEXT,
    "is_verified" BOOLEAN NOT NULL DEFAULT true,
    "metadata" JSONB DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attendance_punches_attendance_record_id_fkey" FOREIGN KEY ("attendance_record_id") REFERENCES "attendance_records"("id") ON DELETE CASCADE,
    CONSTRAINT "attendance_punches_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "attendance_punches_user_id_punch_time_idx" ON "attendance_punches"("user_id", "punch_time");
CREATE INDEX IF NOT EXISTS "attendance_punches_attendance_record_id_idx" ON "attendance_punches"("attendance_record_id");
CREATE INDEX IF NOT EXISTS "attendance_punches_punch_type_idx" ON "attendance_punches"("punch_type");

-- Attendance Policies table
CREATE TABLE IF NOT EXISTS "attendance_policies" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "name" TEXT NOT NULL UNIQUE,
    "description" TEXT,
    "grace_period" INTEGER NOT NULL DEFAULT 15,
    "half_day_threshold" DOUBLE PRECISION NOT NULL DEFAULT 4.0,
    "full_day_threshold" DOUBLE PRECISION NOT NULL DEFAULT 8.0,
    "max_late_minutes" INTEGER,
    "require_both_punches" BOOLEAN NOT NULL DEFAULT true,
    "allow_multiple_punches" BOOLEAN NOT NULL DEFAULT false,
    "auto_calculate_overtime" BOOLEAN NOT NULL DEFAULT false,
    "overtime_threshold" DOUBLE PRECISION,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "applies_to_shift_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Attendance Correction Requests table
CREATE TABLE IF NOT EXISTS "attendance_correction_requests" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "user_id" TEXT NOT NULL,
    "requested_by_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "requested_clock_in" TIMESTAMP(3),
    "requested_clock_out" TIMESTAMP(3),
    "reason" TEXT NOT NULL,
    "status" "CorrectionRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_by_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attendance_correction_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
    CONSTRAINT "attendance_correction_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE CASCADE,
    CONSTRAINT "attendance_correction_requests_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "attendance_correction_requests_user_id_date_idx" ON "attendance_correction_requests"("user_id", "date");
CREATE INDEX IF NOT EXISTS "attendance_correction_requests_requested_by_id_idx" ON "attendance_correction_requests"("requested_by_id");
CREATE INDEX IF NOT EXISTS "attendance_correction_requests_reviewed_by_id_idx" ON "attendance_correction_requests"("reviewed_by_id");
CREATE INDEX IF NOT EXISTS "attendance_correction_requests_status_idx" ON "attendance_correction_requests"("status");
CREATE INDEX IF NOT EXISTS "attendance_correction_requests_date_idx" ON "attendance_correction_requests"("date");

-- Leave Balances table
CREATE TABLE IF NOT EXISTS "leave_balances" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "user_id" TEXT NOT NULL,
    "leave_type" "LeaveType" NOT NULL,
    "total_allocated" INTEGER NOT NULL DEFAULT 0,
    "accrued" INTEGER NOT NULL DEFAULT 0,
    "taken" INTEGER NOT NULL DEFAULT 0,
    "available" INTEGER NOT NULL DEFAULT 0,
    "year" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "leave_balances_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
    CONSTRAINT "leave_balances_user_id_leave_type_year_unique" UNIQUE ("user_id", "leave_type", "year")
);

CREATE INDEX IF NOT EXISTS "leave_balances_user_id_year_idx" ON "leave_balances"("user_id", "year");

-- Leave Requests table
CREATE TABLE IF NOT EXISTS "leave_requests" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "user_id" TEXT NOT NULL,
    "leave_type" "LeaveType" NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "is_half_day" BOOLEAN NOT NULL DEFAULT false,
    "half_day_type" "HalfDayType",
    "reason" TEXT NOT NULL,
    "status" "LeaveRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_by_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "leave_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
    CONSTRAINT "leave_requests_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "leave_requests_user_id_start_date_idx" ON "leave_requests"("user_id", "start_date");
CREATE INDEX IF NOT EXISTS "leave_requests_user_id_idx" ON "leave_requests"("user_id");
CREATE INDEX IF NOT EXISTS "leave_requests_reviewed_by_id_idx" ON "leave_requests"("reviewed_by_id");
CREATE INDEX IF NOT EXISTS "leave_requests_status_idx" ON "leave_requests"("status");
CREATE INDEX IF NOT EXISTS "leave_requests_start_date_idx" ON "leave_requests"("start_date");
CREATE INDEX IF NOT EXISTS "leave_requests_end_date_idx" ON "leave_requests"("end_date");
CREATE INDEX IF NOT EXISTS "leave_requests_leave_type_idx" ON "leave_requests"("leave_type");

-- System Flags table
CREATE TABLE IF NOT EXISTS "system_flags" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "key" TEXT NOT NULL UNIQUE,
    "value" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Notifications table
CREATE TABLE IF NOT EXISTS "notifications" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "user_id" TEXT NOT NULL,
    "ticket_id" TEXT,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "email_sent" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "read_at" TIMESTAMP(3),
    CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
    CONSTRAINT "notifications_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "notifications_user_id_is_read_idx" ON "notifications"("user_id", "is_read");
CREATE INDEX IF NOT EXISTS "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at");
CREATE INDEX IF NOT EXISTS "notifications_ticket_id_idx" ON "notifications"("ticket_id");

-- ============================================================
-- STEP 3: CREATE TRIGGERS FOR UPDATED_AT
-- ============================================================

-- Function to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW."updatedAt" = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Apply updated_at triggers to relevant tables
DO $$
DECLARE
    table_name TEXT;
    tables TEXT[] := ARRAY['users', 'projects', 'project_managers', 'project_teams', 'attendance_records', 
                           'attendance_policies', 'attendance_correction_requests', 'leave_balances', 
                           'leave_requests', 'system_flags', 'account_requests', 'department_code_counters'];
BEGIN
    FOREACH table_name IN ARRAY tables
    LOOP
        -- Drop trigger if exists
        EXECUTE 'DROP TRIGGER IF EXISTS update_' || table_name || '_updated_at ON ' || table_name;
        
        -- Create trigger
        EXECUTE 'CREATE TRIGGER update_' || table_name || '_updated_at
                 BEFORE UPDATE ON ' || table_name || '
                 FOR EACH ROW
                 EXECUTE FUNCTION update_updated_at_column()';
    END LOOP;
END $$;

-- ============================================================
-- STEP 4: CREATE AUTH USERS SYNC FUNCTION (OPTIONAL)
-- ============================================================
-- NOTE: The trigger on auth.users cannot be created via SQL Editor due to permissions.
-- The function is created here for reference, but the trigger must be set up separately
-- or users can be created directly via the Python script which handles the sync.
-- ============================================================

-- Create function to handle new user creation (if it doesn't exist)
-- This function can be used by a trigger or called manually
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER 
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO public.users (
    id, 
    email, 
    "firstName",
    "lastName",
    "employeeId",
    site,
    "createdAt",
    "updatedAt"
  )
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'firstName', ''),
    COALESCE(NEW.raw_user_meta_data->>'lastName', ''),
    COALESCE(NEW.raw_user_meta_data->>'employeeId', 'EMP-' || SUBSTRING(NEW.id::text, 1, 8)),
    COALESCE(NEW.raw_user_meta_data->>'site', 'HQ'),
    NOW(),
    NOW()
  )
  ON CONFLICT (id) DO NOTHING;
  
  RETURN NEW;
END;
$$;

-- Grant execute permission on the function
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO postgres, authenticated, anon;

-- Add comment for documentation
COMMENT ON FUNCTION public.handle_new_user() IS 'Function to sync new auth.users to public.users table. Trigger setup requires special permissions.';

-- ============================================================
-- COMPLETE!
-- ============================================================
-- All tables and functions have been created.
-- 
-- NOTE: The trigger on auth.users cannot be created automatically due to Supabase permissions.
-- This is OK because:
-- 1. The setup_ceo_account.py script creates users directly in both Auth and database
-- 2. Future users can be created via the backend API which handles the sync
-- 
-- If you need the trigger, you would need to contact Supabase support or use their
-- dashboard features to set it up with appropriate permissions.
-- 
-- Next step: Run setup_ceo_account.py to create the CEO account
-- ============================================================

