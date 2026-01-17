"""
Recurring Ticket Service
Handles creation, scheduling, and generation of recurring tickets
"""
from typing import Optional, List, Dict, Any
from datetime import datetime, timedelta, time
from enum import Enum
from app.db_helper import DBHelper
from app.logger import logger
from app.utils.timezone import get_ist_now, to_naive, to_ist
import uuid


class RecurrenceType(str, Enum):
    DAILY = "DAILY"
    WEEKLY = "WEEKLY"
    MONTHLY = "MONTHLY"
    CUSTOM = "CUSTOM"


class RecurringTicketStatus(str, Enum):
    ACTIVE = "ACTIVE"
    PAUSED = "PAUSED"
    STOPPED = "STOPPED"


async def create_recurring_ticket(
    ticket_template_data: Dict[str, Any],
    recurrence_type: str,
    interval_value: int,
    start_date: datetime,
    created_by_id: str,
    end_date: Optional[datetime] = None,
    max_occurrences: Optional[int] = None,
    time_of_day: Optional[time] = None,
    custom_days_of_week: Optional[List[int]] = None,
    custom_day_of_month: Optional[int] = None,
) -> str:
    """
    Create a recurring ticket configuration.
    
    Args:
        ticket_template_data: The ticket data to use as template
        recurrence_type: DAILY, WEEKLY, MONTHLY, or CUSTOM
        interval_value: Every X days/weeks/months
        start_date: When to start generating tickets
        end_date: Optional end date
        max_occurrences: Optional max number of occurrences
        created_by_id: User creating the recurring ticket
        time_of_day: Optional time of day to create tickets
        custom_days_of_week: For WEEKLY/CUSTOM - list of day numbers (0=Monday, 6=Sunday)
        custom_day_of_month: For MONTHLY - day of month (1-31)
    
    Returns:
        The recurring_ticket_id
    """
    try:
        import json
        
        # Store template data as JSON in the recurring_tickets table
        # We'll add a template_data JSONB column or store it in a text field
        # For now, we'll create a placeholder template_ticket_id and store template data separately
        template_ticket_id = str(uuid.uuid4())  # Placeholder - not an actual ticket
        
        # Calculate next_run_at based on start_date and time_of_day
        # Ensure start_date is timezone-aware
        start_date_aware = to_ist(start_date) if start_date else None
        next_run = start_date_aware
        
        if time_of_day:
            # Combine date and time, then make it timezone-aware
            next_run = datetime.combine(start_date_aware.date(), time_of_day)
            next_run = to_ist(next_run)  # Make timezone-aware for comparison
            if next_run < get_ist_now():
                # If time has passed today, schedule for tomorrow
                next_run += timedelta(days=1)
        
        # Create recurring ticket record
        recurring_ticket_id = str(uuid.uuid4())
        
        # Store template data as JSON
        import json
        template_data_json = json.dumps(ticket_template_data)
        
        insert_query = """
            INSERT INTO recurring_tickets (
                id, ticket_template_id, template_data, recurrence_type, interval_value,
                start_date, end_date, max_occurrences, next_run_at,
                status, created_by_id, time_of_day, custom_days_of_week,
                custom_day_of_month, created_at, updated_at
            )
            VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
            RETURNING id
        """
        
        now = to_naive(get_ist_now())
        start_date_naive = to_naive(start_date) if isinstance(start_date, datetime) else start_date
        end_date_naive = to_naive(end_date) if end_date and isinstance(end_date, datetime) else end_date
        next_run_naive = to_naive(next_run) if isinstance(next_run, datetime) else next_run
        
        result = await DBHelper.query_raw(
            insert_query,
            recurring_ticket_id,
            template_ticket_id,  # Placeholder ID
            template_data_json,  # Store template data as JSONB
            recurrence_type,
            interval_value,
            start_date_naive,
            end_date_naive,
            max_occurrences,
            next_run_naive,
            RecurringTicketStatus.ACTIVE.value,
            created_by_id,
            time_of_day,
            custom_days_of_week,
            custom_day_of_month,
            now,
            now
        )
        
        if not result or len(result) == 0:
            raise Exception("Failed to create recurring ticket")
        
        # Store template data - we'll need to add a template_data column to the migration
        # For now, let's create a separate query to store it
        # Actually, let's update the migration to include template_data JSONB column
        # For this implementation, we'll fetch template data from the API call and store it separately
        # The generate_ticket_from_template function will receive template_data as parameter
        
        logger.info(f"Created recurring ticket: {recurring_ticket_id}, type={recurrence_type}, interval={interval_value}")
        return recurring_ticket_id
        
    except Exception as e:
        logger.error(f"Error creating recurring ticket: {str(e)}", exc_info=True)
        raise


async def calculate_next_run_date(
    recurring_ticket: Dict[str, Any],
    last_run: Optional[datetime] = None
) -> Optional[datetime]:
    """
    Calculate the next run date for a recurring ticket.
    
    Args:
        recurring_ticket: The recurring ticket record from database
        last_run: The last time a ticket was generated (optional, uses next_run_at if not provided)
    
    Returns:
        Next run datetime or None if recurrence has ended
    """
    try:
        recurrence_type = recurring_ticket.get("recurrence_type")
        interval_value = recurring_ticket.get("interval_value", 1)
        start_date = recurring_ticket.get("start_date")
        end_date = recurring_ticket.get("end_date")
        max_occurrences = recurring_ticket.get("max_occurrences")
        occurrence_count = recurring_ticket.get("occurrence_count", 0)
        time_of_day = recurring_ticket.get("time_of_day")
        custom_days_of_week = recurring_ticket.get("custom_days_of_week")
        custom_day_of_month = recurring_ticket.get("custom_day_of_month")
        
        # Check if max occurrences reached
        if max_occurrences and occurrence_count >= max_occurrences:
            return None
        
        # Check if end date passed
        now = get_ist_now()
        if end_date:
            # Ensure end_date is timezone-aware
            if isinstance(end_date, datetime):
                end_date_aware = to_ist(end_date)
            else:
                end_date_aware = to_ist(datetime.fromisoformat(str(end_date)))
            if now > end_date_aware:
                return None
        
        # Calculate base date (use last_run or next_run_at, or start_date)
        # Ensure all dates are timezone-aware
        if last_run:
            base_date = to_ist(last_run)
        else:
            next_run_at = recurring_ticket.get("next_run_at")
            if next_run_at:
                if isinstance(next_run_at, datetime):
                    base_date = to_ist(next_run_at)
                else:
                    base_date = to_ist(datetime.fromisoformat(str(next_run_at)))
            else:
                if isinstance(start_date, datetime):
                    base_date = to_ist(start_date)
                else:
                    base_date = to_ist(datetime.fromisoformat(str(start_date)))
        
        # Calculate next run based on recurrence type
        if recurrence_type == "DAILY":
            next_run = base_date + timedelta(days=interval_value)
        elif recurrence_type == "WEEKLY":
            if custom_days_of_week:
                # Find next matching day of week
                current_weekday = base_date.weekday()
                next_run = base_date
                for _ in range(7 * interval_value):  # Look ahead up to interval_value weeks
                    next_run += timedelta(days=1)
                    if next_run.weekday() in custom_days_of_week:
                        break
            else:
                next_run = base_date + timedelta(weeks=interval_value)
        elif recurrence_type == "MONTHLY":
            if custom_day_of_month:
                # Find next occurrence of this day in the month
                next_run = base_date + timedelta(days=1)
                # Move to the next month
                if next_run.month == 12:
                    next_run = next_run.replace(year=next_run.year + 1, month=1, day=min(custom_day_of_month, 28))
                else:
                    next_run = next_run.replace(month=next_run.month + 1, day=min(custom_day_of_month, 28))
                # Adjust for months with fewer days
                while next_run.day != custom_day_of_month and next_run.day < 28:
                    try:
                        next_run = next_run.replace(day=min(custom_day_of_month, 28))
                    except ValueError:
                        # Day doesn't exist in this month, use last day
                        if next_run.month == 12:
                            next_run = next_run.replace(year=next_run.year + 1, month=1, day=28)
                        else:
                            next_run = next_run.replace(month=next_run.month + 1, day=28)
                        break
            else:
                # Simple monthly: add interval_value months
                next_run = base_date
                for _ in range(interval_value):
                    if next_run.month == 12:
                        next_run = next_run.replace(year=next_run.year + 1, month=1)
                    else:
                        next_run = next_run.replace(month=next_run.month + 1)
        elif recurrence_type == "CUSTOM":
            # Custom interval in days
            next_run = base_date + timedelta(days=interval_value)
        else:
            logger.warning(f"Unknown recurrence type: {recurrence_type}")
            return None
        
        # Apply time_of_day if specified
        if time_of_day:
            if isinstance(time_of_day, str):
                # Parse time string (HH:MM:SS)
                time_parts = time_of_day.split(":")
                hour = int(time_parts[0])
                minute = int(time_parts[1]) if len(time_parts) > 1 else 0
                time_of_day = time(hour, minute)
            # Combine date and time, then make it timezone-aware
            next_run = datetime.combine(next_run.date(), time_of_day)
            next_run = to_ist(next_run)
        
        # Check if next_run is before end_date
        if end_date:
            # Ensure end_date is timezone-aware
            if isinstance(end_date, datetime):
                end_date_aware = to_ist(end_date)
            else:
                end_date_aware = to_ist(datetime.fromisoformat(str(end_date)))
            if next_run > end_date_aware:
                return None
        
        return next_run
        
    except Exception as e:
        logger.error(f"Error calculating next run date: {str(e)}", exc_info=True)
        return None


async def generate_ticket_from_template(
    recurring_ticket: Dict[str, Any],
    template_data: Dict[str, Any]
) -> Optional[str]:
    """
    Generate a new ticket instance from a recurring ticket template.
    
    Args:
        recurring_ticket: The recurring ticket configuration
        template_data: The ticket template data
    
    Returns:
        The generated ticket_id or None if generation failed
    """
    try:
        ticket_id = str(uuid.uuid4())
        recurring_ticket_id = recurring_ticket.get("id")
        
        # PRIORITY AUTOMATION: Calculate priority using the priority engine
        from app.services.priority_engine import calculate_ticket_priority, build_priority_context
        
        # Get impact and urgency from template (with defaults)
        impact = template_data.get("impact", "INFORMATIONAL")
        urgency = template_data.get("urgency", "NORMAL")
        
        # Build context for priority calculation
        priority_context = build_priority_context({
            "departmentCode": template_data.get("departmentCode"),
            "title": template_data.get("title"),
            "description": template_data.get("description"),
            "isReopened": False,
            "projectId": template_data.get("projectId")
        })
        
        # Calculate priority
        priority_result = calculate_ticket_priority(
            impact=impact,
            urgency=urgency,
            context=priority_context
        )
        
        # Create ticket using template data with auto-calculated priority
        insert_query = """
            INSERT INTO tickets (
                id, title, description, "employeeId", "employeeName", 
                site, severity, severity_source, severity_reason, severity_score,
                impact, urgency,
                "assigned_user_id", "assigned_team_id", 
                "department_id", "created_on_behalf_of_id", "project_id",
                "createdById", "taskOwner", "ticketState", status, 
                "current_assignee", "recurring_ticket_id", "is_recurring_instance",
                "createdAt", "updatedAt"
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26)
            RETURNING id
        """
        
        now = to_naive(get_ist_now())
        
        # Extract key fields for logging and validation
        assigned_user_id = template_data.get("assignedUserId")
        project_id = template_data.get("projectId")
        assigned_team_id = template_data.get("assignedTeamId")
        
        # CRITICAL FIX: Validate assignedTeamId is not a project ID or virtual team ID
        # Team IDs should not start with "project-" or be "all-teams", so if it does, set to None
        if assigned_team_id and isinstance(assigned_team_id, str):
            if assigned_team_id.startswith("project-") or assigned_team_id == "all-teams":
                logger.warning(f"Recurring ticket {ticket_id} has virtual team ID ({assigned_team_id}), setting to None")
                assigned_team_id = None
        
        # Log ticket generation details for debugging
        logger.info(
            f"Generating recurring ticket: ticket_id={ticket_id}, assigned_user_id={assigned_user_id}, "
            f"project_id={project_id}, assigned_team_id={assigned_team_id}, status=OPEN, "
            f"priority={priority_result['severity']} (score: {priority_result['severity_score']})"
        )
        
        if not assigned_user_id:
            logger.warning(f"Recurring ticket {ticket_id} has no assigned_user_id - ticket may not appear in assignee's board")
        
        if not project_id:
            logger.info(f"Recurring ticket {ticket_id} has no project_id - ticket will still be visible to assignees due to assignment-based visibility")
        
        result = await DBHelper.query_raw(
            insert_query,
            ticket_id,
            template_data.get("title"),
            template_data.get("description"),
            template_data.get("employeeId"),
            template_data.get("employeeName"),
            template_data.get("site"),
            priority_result["severity"],         # Calculated severity
            priority_result["severity_source"],  # How it was calculated
            priority_result["severity_reason"],  # Explanation
            priority_result["severity_score"],   # Numeric score
            impact,                              # Impact level
            urgency,                             # Urgency level
            assigned_user_id,
            assigned_team_id,  # Use validated assigned_team_id (no virtual IDs)
            template_data.get("departmentId"),
            template_data.get("createdOnBehalfOfId"),
            project_id,
            recurring_ticket.get("created_by_id"),
            template_data.get("taskOwner") or recurring_ticket.get("created_by_id"),
            "OPEN",
            "OPEN",
            assigned_user_id,  # Also set as current_assignee
            recurring_ticket_id,
            True,  # is_recurring_instance
            now,
            now
        )
        
        if not result or len(result) == 0:
            raise Exception("Failed to generate ticket from template")
        
        generated_ticket = result[0]
        ticket_title = generated_ticket.get("title", template_data.get("title", "Untitled"))
        
        # Audit log ticket generation from recurring template - CRITICAL: Must be stored
        try:
            from app.services.auditLogger import log_audit_event, AuditAction, EntityType
            from types import SimpleNamespace
            
            # Create a minimal request-like object for audit logging
            # Since this is a background task, we don't have a real request
            fake_request = SimpleNamespace()
            fake_request.headers = {"user-agent": "System-Scheduler"}
            fake_request.method = "POST"
            
            # Get creator user info for audit log
            created_by_id = recurring_ticket.get("created_by_id")
            creator_user = {
                "id": created_by_id,
                "email": "system@task-manager.com",  # System-generated
                "role": "SYSTEM"
            }
            
            # Try to get actual creator email
            if created_by_id:
                from app.db_helper import DBHelper
                user_query = "SELECT email, role FROM users WHERE id = $1"
                user_result = await DBHelper.query_raw(user_query, created_by_id)
                if user_result and len(user_result) > 0:
                    creator_user["email"] = user_result[0].get("email", "system@task-manager.com")
                    creator_user["role"] = user_result[0].get("role", "SYSTEM")
            
            await log_audit_event(
                request=fake_request,
                current_user=creator_user,
                action=AuditAction.TICKET_CREATED,
                entity_type=EntityType.TICKET,
                entity_id=ticket_id,
                entity_name=ticket_title,
                after={
                    "title": ticket_title,
                    "recurring_ticket_id": recurring_ticket_id,
                    "is_recurring_instance": True,
                    "assigned_user_id": assigned_user_id
                },
                metadata={
                    "source": "recurring_template",
                    "recurring_ticket_id": recurring_ticket_id,
                    "frequency": recurring_ticket.get("frequency"),
                    "interval": recurring_ticket.get("interval")
                },
                fail_on_error=False  # Don't fail ticket generation if audit logging fails
            )
        except Exception as audit_error:
            # Log but don't fail ticket generation
            logger.error(f"Failed to log audit event for generated ticket {ticket_id}: {str(audit_error)}")
        
        # Update recurring ticket: increment occurrence_count, update last_run_at and next_run_at
        next_run = await calculate_next_run_date(recurring_ticket)
        
        update_query = """
            UPDATE recurring_tickets
            SET occurrence_count = occurrence_count + 1,
                last_run_at = $1,
                next_run_at = $2,
                updated_at = $3
            WHERE id = $4
        """
        
        await DBHelper.query_raw(
            update_query,
            now,
            to_naive(next_run) if next_run else None,
            now,
            recurring_ticket_id
        )
        
        # If next_run is None or max_occurrences reached, mark as STOPPED
        if not next_run:
            stop_query = """
                UPDATE recurring_tickets
                SET status = 'STOPPED', updated_at = $1
                WHERE id = $2
            """
            await DBHelper.query_raw(stop_query, now, recurring_ticket_id)
        
        logger.info(f"Generated ticket {ticket_id} from recurring ticket {recurring_ticket_id} - assigned_user_id={assigned_user_id}, project_id={project_id}, status=OPEN")
        
        # Send notifications to the assigned user
        # CRITICAL FIX: Add multiple safety checks before sending notifications
        if assigned_user_id:
            try:
                from app.services.notification_service import notify_ticket_created
                
                # SAFETY CHECK 1: Verify the recurring ticket is still ACTIVE (in case it was just stopped)
                recurring_status_check = "SELECT status FROM recurring_tickets WHERE id = $1"
                recurring_status_result = await DBHelper.query_raw(recurring_status_check, recurring_ticket_id)
                
                if not recurring_status_result or recurring_status_result[0].get("status") != "ACTIVE":
                    logger.warning(f"Recurring ticket {recurring_ticket_id} is no longer ACTIVE, skipping notification for ticket {ticket_id}")
                    return ticket_id
                
                # SAFETY CHECK 2: Verify the ticket was actually created in database
                ticket_verification_query = "SELECT id, title FROM tickets WHERE id = $1"
                ticket_verification_result = await DBHelper.query_raw(ticket_verification_query, ticket_id)
                
                if not ticket_verification_result or len(ticket_verification_result) == 0:
                    logger.error(f"Ticket {ticket_id} not found in database after creation, skipping notification")
                    return None
                
                # SAFETY CHECK 3: Verify assigned user still exists and is active
                assigned_user_verification = "SELECT id, email, \"firstName\", \"lastName\" FROM users WHERE id = $1"
                assigned_user_result = await DBHelper.query_raw(assigned_user_verification, assigned_user_id)
                
                if not assigned_user_result or len(assigned_user_result) == 0:
                    logger.warning(f"Assigned user {assigned_user_id} not found, skipping notification for ticket {ticket_id}")
                    return ticket_id
                
                # SAFETY CHECK 4: Verify creator still exists
                creator_query = """
                    SELECT "firstName", "lastName"
                    FROM users
                    WHERE id = $1
                """
                creator_result = await DBHelper.query_raw(creator_query, recurring_ticket.get("created_by_id"))
                creator_name = "System"
                if creator_result and len(creator_result) > 0:
                    creator_name = f"{creator_result[0].get('firstName', '')} {creator_result[0].get('lastName', '')}".strip()
                    if not creator_name:
                        creator_name = "System"
                else:
                    logger.warning(f"Creator user {recurring_ticket.get('created_by_id')} not found, using 'System' as creator")
                
                # Get ticket title for notification (use verified title from database)
                ticket_title = ticket_verification_result[0].get("title", "Recurring Task")
                
                # All safety checks passed - send notification (email and in-app)
                notification_id = await notify_ticket_created(
                    user_id=assigned_user_id,
                    ticket_id=ticket_id,
                    ticket_title=ticket_title,
                    assigned_by=creator_name
                )
                if notification_id:
                    logger.info(f"✓ Notification sent for recurring ticket {ticket_id} to user {assigned_user_id}: {notification_id}")
                else:
                    logger.warning(f"✗ Failed to send notification for recurring ticket {ticket_id} to user {assigned_user_id}")
            except Exception as notif_error:
                # Don't fail ticket generation if notification fails, but log it
                logger.error(f"✗ Error sending notification for recurring ticket {ticket_id}: {str(notif_error)}", exc_info=True)
        else:
            logger.warning(f"No assigned_user_id found for recurring ticket {ticket_id}, skipping notifications")
        
        return ticket_id
        
    except Exception as e:
        logger.error(f"Error generating ticket from template: {str(e)}", exc_info=True)
        return None


async def get_recurring_ticket_template_data(recurring_ticket_id: str) -> Optional[Dict[str, Any]]:
    """
    Get template data for a recurring ticket from the database.
    """
    try:
        import json
        query = """
            SELECT template_data
            FROM recurring_tickets
            WHERE id = $1
        """
        result = await DBHelper.query_raw(query, recurring_ticket_id)
        
        if not result or len(result) == 0:
            return None
        
        template_data_json = result[0].get("template_data")
        if template_data_json:
            if isinstance(template_data_json, dict):
                return template_data_json
            return json.loads(template_data_json) if isinstance(template_data_json, str) else None
        
        return None
    except Exception as e:
        logger.error(f"Error fetching template data for recurring ticket {recurring_ticket_id}: {str(e)}", exc_info=True)
        return None


async def disable_recurring_ticket(recurring_ticket_id: str, reason: str = "Manual stop") -> bool:
    """
    Disable a recurring ticket by setting its status to STOPPED.
    This ensures no future ticket instances will be generated.
    
    Args:
        recurring_ticket_id: The ID of the recurring ticket to disable
        reason: Reason for disabling (for logging)
    
    Returns:
        True if successfully disabled, False otherwise
    """
    try:
        now = to_naive(get_ist_now())
        
        update_query = """
            UPDATE recurring_tickets
            SET status = 'STOPPED',
                next_run_at = NULL,
                updated_at = $1
            WHERE id = $2 AND status = 'ACTIVE'
            RETURNING id
        """
        
        result = await DBHelper.query_raw(update_query, now, recurring_ticket_id)
        
        if result and len(result) > 0:
            logger.info(f"Disabled recurring ticket {recurring_ticket_id}: {reason}")
            return True
        else:
            logger.warning(f"Recurring ticket {recurring_ticket_id} not found or already stopped")
            return False
            
    except Exception as e:
        logger.error(f"Error disabling recurring ticket {recurring_ticket_id}: {str(e)}", exc_info=True)
        return False


async def disable_recurring_tickets_by_user(user_id: str) -> int:
    """
    Disable all recurring tickets created by or assigned to a specific user.
    This should be called when a user is deleted or deactivated.
    
    Args:
        user_id: The ID of the user
    
    Returns:
        Number of recurring tickets disabled
    """
    try:
        now = to_naive(get_ist_now())
        
        # Disable recurring tickets created by this user or assigned to this user
        update_query = """
            UPDATE recurring_tickets
            SET status = 'STOPPED',
                next_run_at = NULL,
                updated_at = $1
            WHERE (created_by_id = $2 OR template_data::jsonb->>'assignedUserId' = $2)
              AND status = 'ACTIVE'
            RETURNING id
        """
        
        result = await DBHelper.query_raw(update_query, now, user_id)
        count = len(result) if result else 0
        
        logger.info(f"Disabled {count} recurring tickets for user {user_id}")
        return count
        
    except Exception as e:
        logger.error(f"Error disabling recurring tickets for user {user_id}: {str(e)}", exc_info=True)
        return 0


async def process_due_recurring_tickets() -> int:
    """
    Process all recurring tickets that are due to generate new ticket instances.
    This should be called periodically (every 5 minutes) to catch tasks at their exact scheduled times.
    
    Returns:
        Number of tickets generated
    """
    try:
        import json
        now = get_ist_now()
        now_naive = to_naive(now)
        
        # Find all active recurring tickets where next_run_at <= now
        # CRITICAL FIX: Only process recurring tickets that are truly ACTIVE and haven't been deleted
        query = """
            SELECT rt.*
            FROM recurring_tickets rt
            WHERE rt.status = 'ACTIVE'
              AND rt.next_run_at <= $1
              AND (rt.end_date IS NULL OR rt.end_date >= $1)
              AND (rt.max_occurrences IS NULL OR rt.occurrence_count < rt.max_occurrences)
            ORDER BY rt.next_run_at ASC
        """
        
        due_tickets = await DBHelper.query_raw(query, now_naive)
        
        if not due_tickets:
            return 0
        
        generated_count = 0
        
        for recurring_ticket in due_tickets:
            try:
                recurring_ticket_id = recurring_ticket.get("id")
                
                # CRITICAL FIX: Double-check that recurring ticket is still ACTIVE (in case it was just disabled)
                status_check_query = """
                    SELECT status, created_by_id
                    FROM recurring_tickets
                    WHERE id = $1
                """
                status_result = await DBHelper.query_raw(status_check_query, recurring_ticket_id)
                
                if not status_result or len(status_result) == 0:
                    logger.warning(f"Recurring ticket {recurring_ticket_id} not found, skipping")
                    continue
                
                current_status = status_result[0].get("status")
                created_by_id = status_result[0].get("created_by_id")
                
                # Skip if status is not ACTIVE (may have been stopped/deleted after query)
                if current_status != "ACTIVE":
                    logger.info(f"Recurring ticket {recurring_ticket_id} status is {current_status}, skipping generation")
                    continue
                
                # Verify the creator user still exists and is active
                user_check_query = """
                    SELECT id, email
                    FROM users
                    WHERE id = $1
                """
                user_result = await DBHelper.query_raw(user_check_query, created_by_id)
                
                if not user_result or len(user_result) == 0:
                    logger.warning(f"Creator user {created_by_id} for recurring ticket {recurring_ticket_id} not found, stopping recurring ticket")
                    # Stop this recurring ticket since creator is gone
                    stop_query = "UPDATE recurring_tickets SET status = 'STOPPED', updated_at = $1 WHERE id = $2"
                    await DBHelper.query_raw(stop_query, now_naive, recurring_ticket_id)
                    continue
                
                # Get template data from database
                template_data_json = recurring_ticket.get("template_data")
                if not template_data_json:
                    logger.warning(f"No template data found for recurring ticket {recurring_ticket_id}, skipping")
                    continue
                
                # Parse template data
                if isinstance(template_data_json, dict):
                    template_data = template_data_json
                elif isinstance(template_data_json, str):
                    template_data = json.loads(template_data_json)
                else:
                    logger.warning(f"Invalid template data format for recurring ticket {recurring_ticket_id}")
                    continue
                
                # Verify assigned user still exists (if specified)
                assigned_user_id = template_data.get("assignedUserId")
                if assigned_user_id:
                    assigned_user_check = "SELECT id FROM users WHERE id = $1"
                    assigned_user_result = await DBHelper.query_raw(assigned_user_check, assigned_user_id)
                    
                    if not assigned_user_result or len(assigned_user_result) == 0:
                        logger.warning(f"Assigned user {assigned_user_id} for recurring ticket {recurring_ticket_id} not found, stopping recurring ticket")
                        # Stop this recurring ticket since assigned user is gone
                        stop_query = "UPDATE recurring_tickets SET status = 'STOPPED', updated_at = $1 WHERE id = $2"
                        await DBHelper.query_raw(stop_query, now_naive, recurring_ticket_id)
                        continue
                
                ticket_id = await generate_ticket_from_template(recurring_ticket, template_data)
                
                if ticket_id:
                    generated_count += 1
                    logger.info(f"Generated ticket {ticket_id} from recurring ticket {recurring_ticket_id}")
                else:
                    logger.warning(f"Failed to generate ticket from recurring ticket {recurring_ticket_id}")
                    
            except Exception as e:
                logger.error(f"Error processing recurring ticket {recurring_ticket.get('id')}: {str(e)}", exc_info=True)
                continue
        
        logger.info(f"Processed {generated_count} recurring tickets")
        return generated_count
        
    except Exception as e:
        logger.error(f"Error processing due recurring tickets: {str(e)}", exc_info=True)
        return 0

