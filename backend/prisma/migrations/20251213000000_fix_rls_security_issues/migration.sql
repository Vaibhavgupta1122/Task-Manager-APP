-- Fix RLS Security Issues
-- Enable Row Level Security on all public tables that are missing RLS
-- Revoke public access from materialized views

-- ============================================
-- Enable RLS on Tables
-- ============================================

-- Enable RLS on notifications table
ALTER TABLE IF EXISTS public.notifications ENABLE ROW LEVEL SECURITY;

-- Enable RLS on project-related tables
ALTER TABLE IF EXISTS public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.project_managers ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.project_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.project_audit_logs ENABLE ROW LEVEL SECURITY;

-- Enable RLS on system_flags table
ALTER TABLE IF EXISTS public.system_flags ENABLE ROW LEVEL SECURITY;

-- Enable RLS on user_metadata table (if it exists)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'user_metadata') THEN
        ALTER TABLE public.user_metadata ENABLE ROW LEVEL SECURITY;
    END IF;
END $$;

-- ============================================
-- Create Deny-All Policies for Tables
-- ============================================

-- Policy for notifications table
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE schemaname = 'public' 
        AND tablename = 'notifications' 
        AND policyname = 'Deny all public access to notifications'
    ) THEN
        CREATE POLICY "Deny all public access to notifications"
            ON public.notifications
            FOR ALL
            USING (false);
    END IF;
END $$;

-- Policy for projects table
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE schemaname = 'public' 
        AND tablename = 'projects' 
        AND policyname = 'Deny all public access to projects'
    ) THEN
        CREATE POLICY "Deny all public access to projects"
            ON public.projects
            FOR ALL
            USING (false);
    END IF;
END $$;

-- Policy for project_managers table
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE schemaname = 'public' 
        AND tablename = 'project_managers' 
        AND policyname = 'Deny all public access to project_managers'
    ) THEN
        CREATE POLICY "Deny all public access to project_managers"
            ON public.project_managers
            FOR ALL
            USING (false);
    END IF;
END $$;

-- Policy for project_teams table
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE schemaname = 'public' 
        AND tablename = 'project_teams' 
        AND policyname = 'Deny all public access to project_teams'
    ) THEN
        CREATE POLICY "Deny all public access to project_teams"
            ON public.project_teams
            FOR ALL
            USING (false);
    END IF;
END $$;

-- Policy for project_audit_logs table
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE schemaname = 'public' 
        AND tablename = 'project_audit_logs' 
        AND policyname = 'Deny all public access to project_audit_logs'
    ) THEN
        CREATE POLICY "Deny all public access to project_audit_logs"
            ON public.project_audit_logs
            FOR ALL
            USING (false);
    END IF;
END $$;

-- Policy for system_flags table
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE schemaname = 'public' 
        AND tablename = 'system_flags' 
        AND policyname = 'Deny all public access to system_flags'
    ) THEN
        CREATE POLICY "Deny all public access to system_flags"
            ON public.system_flags
            FOR ALL
            USING (false);
    END IF;
END $$;

-- Policy for user_metadata table (if it exists)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'user_metadata') THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_policies 
            WHERE schemaname = 'public' 
            AND tablename = 'user_metadata' 
            AND policyname = 'Deny all public access to user_metadata'
        ) THEN
            CREATE POLICY "Deny all public access to user_metadata"
                ON public.user_metadata
                FOR ALL
                USING (false);
        END IF;
    END IF;
END $$;

-- ============================================
-- Revoke Public Access from Materialized Views
-- ============================================

-- Revoke SELECT permissions from anon and authenticated roles on materialized views
-- These views should only be accessible via service role

-- Revoke from analytics_ticket_severity
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_matviews WHERE schemaname = 'public' AND matviewname = 'analytics_ticket_severity') THEN
        BEGIN
            REVOKE SELECT ON public.analytics_ticket_severity FROM anon;
        EXCEPTION WHEN OTHERS THEN
            -- Permission might not exist, ignore
        END;
        BEGIN
            REVOKE SELECT ON public.analytics_ticket_severity FROM authenticated;
        EXCEPTION WHEN OTHERS THEN
            -- Permission might not exist, ignore
        END;
    END IF;
END $$;

-- Revoke from analytics_ticket_daily_summary
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_matviews WHERE schemaname = 'public' AND matviewname = 'analytics_ticket_daily_summary') THEN
        BEGIN
            REVOKE SELECT ON public.analytics_ticket_daily_summary FROM anon;
        EXCEPTION WHEN OTHERS THEN
            -- Permission might not exist, ignore
        END;
        BEGIN
            REVOKE SELECT ON public.analytics_ticket_daily_summary FROM authenticated;
        EXCEPTION WHEN OTHERS THEN
            -- Permission might not exist, ignore
        END;
    END IF;
END $$;

-- Revoke from analytics_ticket_counts
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_matviews WHERE schemaname = 'public' AND matviewname = 'analytics_ticket_counts') THEN
        BEGIN
            REVOKE SELECT ON public.analytics_ticket_counts FROM anon;
        EXCEPTION WHEN OTHERS THEN
            -- Permission might not exist, ignore
        END;
        BEGIN
            REVOKE SELECT ON public.analytics_ticket_counts FROM authenticated;
        EXCEPTION WHEN OTHERS THEN
            -- Permission might not exist, ignore
        END;
    END IF;
END $$;

-- Revoke from analytics_tickets_per_user
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_matviews WHERE schemaname = 'public' AND matviewname = 'analytics_tickets_per_user') THEN
        BEGIN
            REVOKE SELECT ON public.analytics_tickets_per_user FROM anon;
        EXCEPTION WHEN OTHERS THEN
            -- Permission might not exist, ignore
        END;
        BEGIN
            REVOKE SELECT ON public.analytics_tickets_per_user FROM authenticated;
        EXCEPTION WHEN OTHERS THEN
            -- Permission might not exist, ignore
        END;
    END IF;
END $$;

-- Revoke from analytics_workflow_stage_durations
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_matviews WHERE schemaname = 'public' AND matviewname = 'analytics_workflow_stage_durations') THEN
        BEGIN
            REVOKE SELECT ON public.analytics_workflow_stage_durations FROM anon;
        EXCEPTION WHEN OTHERS THEN
            -- Permission might not exist, ignore
        END;
        BEGIN
            REVOKE SELECT ON public.analytics_workflow_stage_durations FROM authenticated;
        EXCEPTION WHEN OTHERS THEN
            -- Permission might not exist, ignore
        END;
    END IF;
END $$;

