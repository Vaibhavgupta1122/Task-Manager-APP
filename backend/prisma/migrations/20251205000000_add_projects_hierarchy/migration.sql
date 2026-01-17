-- CreateEnum for ProjectStatus
CREATE TYPE "ProjectStatus" AS ENUM ('PENDING_APPROVAL', 'ACTIVE', 'ARCHIVED');

-- CreateTable for projects
CREATE TABLE "projects" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "department_id" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "status" "ProjectStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable for project_managers
CREATE TABLE "project_managers" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "manager_id" TEXT NOT NULL,
    "approval_status" TEXT NOT NULL DEFAULT 'PENDING', -- PENDING, APPROVED, REJECTED
    "approved_at" TIMESTAMP(3),
    "approved_by" TEXT,
    "ip_address" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_managers_pkey" PRIMARY KEY ("id")
);

-- CreateTable for project_teams
CREATE TABLE "project_teams" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "manager_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable for project_audit_logs
CREATE TABLE "project_audit_logs" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip_address" TEXT,
    "metadata" TEXT,

    CONSTRAINT "project_audit_logs_pkey" PRIMARY KEY ("id")
);

-- Add project_id to tickets (nullable for backward compatibility)
ALTER TABLE "tickets" ADD COLUMN "project_id" TEXT;

-- CreateIndex
CREATE INDEX "projects_department_id_idx" ON "projects"("department_id");
CREATE INDEX "projects_created_by_idx" ON "projects"("created_by");
CREATE INDEX "projects_status_idx" ON "projects"("status");
CREATE INDEX "projects_created_at_idx" ON "projects"("created_at");

CREATE UNIQUE INDEX "project_managers_project_id_manager_id_key" ON "project_managers"("project_id", "manager_id");
CREATE INDEX "project_managers_project_id_idx" ON "project_managers"("project_id");
CREATE INDEX "project_managers_manager_id_idx" ON "project_managers"("manager_id");
CREATE INDEX "project_managers_approval_status_idx" ON "project_managers"("approval_status");

CREATE UNIQUE INDEX "project_teams_project_id_user_id_key" ON "project_teams"("project_id", "user_id");
CREATE INDEX "project_teams_project_id_idx" ON "project_teams"("project_id");
CREATE INDEX "project_teams_manager_id_idx" ON "project_teams"("manager_id");
CREATE INDEX "project_teams_user_id_idx" ON "project_teams"("user_id");

CREATE INDEX "project_audit_logs_project_id_idx" ON "project_audit_logs"("project_id");
CREATE INDEX "project_audit_logs_actor_id_idx" ON "project_audit_logs"("actor_id");
CREATE INDEX "project_audit_logs_timestamp_idx" ON "project_audit_logs"("timestamp");
CREATE INDEX "project_audit_logs_action_idx" ON "project_audit_logs"("action");

CREATE INDEX "tickets_project_id_idx" ON "tickets"("project_id");

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "projects" ADD CONSTRAINT "projects_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "project_managers" ADD CONSTRAINT "project_managers_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_managers" ADD CONSTRAINT "project_managers_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "project_teams" ADD CONSTRAINT "project_teams_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_teams" ADD CONSTRAINT "project_teams_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "project_teams" ADD CONSTRAINT "project_teams_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "project_audit_logs" ADD CONSTRAINT "project_audit_logs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_audit_logs" ADD CONSTRAINT "project_audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tickets" ADD CONSTRAINT "tickets_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

