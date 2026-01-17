"""
Notification service for creating and sending notifications
"""
from typing import Optional
from app.db_helper import DBHelper
from app.services.email_service import send_email, create_ticket_notification_email, create_project_notification_email
from app.logger import logger
import uuid
from datetime import datetime
from app.utils.timezone import get_ist_now, to_naive


async def notify_project_join_request(
    manager_id: str,
    project_id: str,
    project_name: str,
    created_by_name: str
) -> Optional[str]:
    """Notify a manager about a project join request"""
    title = "Project Join Request"
    message = f"You have been assigned as manager for project '{project_name}' by {created_by_name}. Please approve or reject the request."
    
    return await create_notification(
        user_id=manager_id,
        notification_type="PROJECT_JOIN_REQUEST",
        title=title,
        message=message,
        ticket_id=None,
        should_send_email=True,
        additional_info=f"project_id:{project_id}"
    )


async def notify_project_created_to_ceo(
    project_id: str,
    project_name: str,
    department_name: str,
    created_by_name: str,
    manager_name: str
) -> Optional[str]:
    """
    Notify CEO about a new project creation
    
    CRITICAL: CEO receives ZERO emails - only in-app notifications
    """
    from app.db_helper import DBHelper
    
    try:
        # Find CEO user(s) by role name
        ceo_query = """
            SELECT u.id, u.email, u."firstName", u."lastName"
            FROM users u
            INNER JOIN roles r ON u.role_id = r.id
            WHERE UPPER(r.name) IN ('CEO', 'CHIEF EXECUTIVE OFFICER', 'CHIEF_EXECUTIVE_OFFICER')
            LIMIT 1
        """
        ceo_result = await DBHelper.query_raw(ceo_query)
        
        if not ceo_result or len(ceo_result) == 0:
            logger.warning("CEO user not found - skipping CEO notification for project creation")
            return None
        
        ceo_user = ceo_result[0]
        ceo_id = ceo_user["id"]
        
        title = "New Project Created"
        message = f"A new project '{project_name}' has been created by {created_by_name} in the {department_name} department. Manager: {manager_name}."
        
        # CRITICAL: CEO receives ZERO emails - only in-app notifications
        return await create_notification(
            user_id=ceo_id,
            notification_type="PROJECT_CREATED",
            title=title,
            message=message,
            ticket_id=None,
            should_send_email=False,  # CEO gets NO emails - in-app only
            additional_info=f"project_id:{project_id}"
        )
    except Exception as e:
        logger.error(f"Error notifying CEO about project creation: {str(e)}", exc_info=True)
        return None


async def notify_team_member_added(
    team_member_id: str,
    project_id: str,
    project_name: str,
    manager_name: str
) -> Optional[str]:
    """Notify a team member about being added to a project"""
    title = "Added to Project Team"
    message = f"You have been added to the project '{project_name}' by {manager_name}. Check your projects to get started."
    
    return await create_notification(
        user_id=team_member_id,
        notification_type="PROJECT_TEAM_MEMBER_ADDED",
        title=title,
        message=message,
        ticket_id=None,
        should_send_email=True,
        additional_info=f"project_id:{project_id}"
    )


async def notify_team_member_approval_request(
    team_member_id: str,
    project_id: str,
    project_name: str,
    manager_name: str
) -> Optional[str]:
    """Notify a team member about a project join request that requires their approval"""
    title = "Project Team Join Request"
    message = f"You have been requested to join the project '{project_name}' by {manager_name}. Please approve or reject the request."
    
    return await create_notification(
        user_id=team_member_id,
        notification_type="PROJECT_JOIN_REQUEST",
        title=title,
        message=message,
        ticket_id=None,
        should_send_email=True,
        additional_info=f"project_id:{project_id}"
    )


async def create_notification(
    user_id: str,
    notification_type: str,
    title: str,
    message: str,
    ticket_id: Optional[str] = None,
    should_send_email: bool = True,
    additional_info: Optional[str] = None
) -> Optional[str]:
    """
    Create a notification in the database and optionally send email
    
    NOTIFICATION RULES:
    1. ALL users (including CEO) receive in-app notifications (bell icon)
    2. Non-CEO users receive BOTH email AND in-app notifications
    3. CEO receives ONLY in-app notifications (NO emails) - they check notifications via bell icon only
    
    This function automatically:
    - Creates in-app notification in database (always)
    - Checks if user is CEO and disables email if so
    - Sends email notification if should_send_email=True AND user is not CEO
    
    Args:
        user_id: ID of the user to notify
        notification_type: Type of notification (TICKET_ALLOCATED, TICKET_REOPENED, etc.)
        title: Notification title
        message: Notification message
        ticket_id: Optional ticket ID if notification is related to a ticket
        should_send_email: Whether to send email notification (default: True, but auto-disabled for CEO)
        additional_info: Optional additional info (e.g., project_id:xxx)
    
    Returns:
        Notification ID if created successfully, None otherwise
    """
    try:
        notification_id = str(uuid.uuid4())
        
        # Insert notification into database
        query = """
            INSERT INTO notifications (id, user_id, ticket_id, type, title, message, "is_read", "email_sent", "created_at")
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            RETURNING id
        """
        
        email_sent = False
        
        # CRITICAL: Check if user is CEO - CEO receives ZERO emails
        ceo_check_query = """
            SELECT u.id, r.name as role_name
            FROM users u
            LEFT JOIN roles r ON u.role_id = r.id
            WHERE u.id = $1
        """
        user_check = await DBHelper.query_raw(ceo_check_query, user_id)
        is_ceo = False
        if user_check and len(user_check) > 0:
            role_name = user_check[0].get("role_name", "").upper() if user_check[0].get("role_name") else ""
            is_ceo = role_name in ["CEO", "CHIEF EXECUTIVE OFFICER", "CHIEF_EXECUTIVE_OFFICER"]
        
        # ENTERPRISE RULE: CEO receives ZERO emails - only in-app notifications
        if is_ceo:
            logger.info(f"CEO user {user_id} detected - skipping email notification (in-app only)")
            should_send_email = False
        
        # Send email if requested and user is not CEO
        if should_send_email and not is_ceo:
            try:
                # Check if a notification for this ticket and user was already sent recently (within last 5 seconds)
                # This prevents duplicate emails if the same notification is triggered multiple times
                if ticket_id and notification_type in ["TICKET_CREATED", "TICKET_ALLOCATED"]:
                    recent_notification_query = """
                        SELECT id FROM notifications
                        WHERE user_id = $1 
                        AND ticket_id = $2 
                        AND type IN ('TICKET_CREATED', 'TICKET_ALLOCATED')
                        AND "created_at" > NOW() - INTERVAL '5 seconds'
                        LIMIT 1
                    """
                    recent_notifications = await DBHelper.query_raw(recent_notification_query, user_id, ticket_id)
                    if recent_notifications and len(recent_notifications) > 0:
                        logger.info(f"Skipping duplicate email notification for user {user_id}, ticket {ticket_id} - notification sent recently")
                        email_sent = True  # Mark as sent to avoid creating duplicate notification record
                        # Still create the notification record but don't send email
                        result = await DBHelper.query_raw(
                            query,
                            notification_id,
                            user_id,
                            ticket_id,
                            notification_type,
                            title,
                            message,
                            False,  # is_read
                            True,  # email_sent (already sent)
                            get_ist_now()
                        )
                        if result:
                            logger.info(f"Notification created (duplicate email skipped): {notification_id} for user {user_id}")
                            return notification_id
                        return None
                
                logger.info(f"Attempting to send email notification to user {user_id} for {notification_type}")
                
                # Get user email
                user_query = "SELECT email, \"firstName\", \"lastName\" FROM users WHERE id = $1"
                user_result = await DBHelper.query_raw(user_query, user_id)
                
                if user_result and len(user_result) > 0:
                    user_email = user_result[0].get("email")
                    user_name = f"{user_result[0].get('firstName', '')} {user_result[0].get('lastName', '')}".strip()
                    logger.info(f"Found user {user_id}: {user_email} ({user_name})")
                    
                    if user_email:
                        # Check if this is a project-related notification
                        is_project_notification = notification_type.startswith("PROJECT_")
                        
                        if is_project_notification:
                            # Extract project_id from additional_info if available
                            project_id = None
                            if additional_info and "project_id:" in additional_info:
                                project_id = additional_info.split("project_id:")[-1].strip()
                            
                            # Get project details if project_id is available
                            project_name_from_db = title  # Use title as fallback
                            manager_name = None
                            department_name = None
                            created_by_name = None
                            
                            if project_id:
                                try:
                                    project_query = """
                                        SELECT p.name, p.department_id, d.name as department_name, p.created_by,
                                               u."firstName" || ' ' || u."lastName" as created_by_name,
                                               pm.manager_id, m."firstName" || ' ' || m."lastName" as manager_name
                                        FROM projects p
                                        LEFT JOIN departments d ON p.department_id = d.id
                                        LEFT JOIN users u ON p.created_by = u.id
                                        LEFT JOIN project_managers pm ON p.id = pm.project_id AND pm.approval_status = 'APPROVED'
                                        LEFT JOIN users m ON pm.manager_id = m.id
                                        WHERE p.id = $1
                                        LIMIT 1
                                    """
                                    project_result = await DBHelper.query_raw(project_query, project_id)
                                    
                                    if project_result and len(project_result) > 0:
                                        project_name_from_db = project_result[0].get("name") or title
                                        department_name = project_result[0].get("department_name")
                                        created_by_name = project_result[0].get("created_by_name")
                                        manager_name = project_result[0].get("manager_name")
                                        logger.info(f"Found project {project_id}: {project_name_from_db}")
                                except Exception as project_lookup_error:
                                    logger.warning(f"Error looking up project {project_id} for email: {project_lookup_error}, using provided title: {title}")
                            
                            # Parse message to extract names if not found in DB
                            import re
                            if not manager_name and message and "by" in message:
                                # Try to extract from message like "added by {name}" or "assigned by {name}"
                                match = re.search(r'(?:added|assigned)\s+by\s+([^.]+)', message, re.IGNORECASE)
                                if match:
                                    manager_name = match.group(1).strip()
                            
                            # For PROJECT_JOIN_REQUEST, extract created_by_name from message
                            if notification_type == "PROJECT_JOIN_REQUEST" and not created_by_name and message and "by" in message:
                                match = re.search(r'assigned.*?by\s+([^.]+)', message, re.IGNORECASE)
                                if match:
                                    created_by_name = match.group(1).strip()
                            
                            # For PROJECT_TEAM_MEMBER_ADDED, extract manager_name from message
                            if notification_type == "PROJECT_TEAM_MEMBER_ADDED" and not manager_name and message and "by" in message:
                                match = re.search(r'by\s+([^.]+)', message)
                                if match:
                                    manager_name = match.group(1).strip()
                            
                            # Create and send project email
                            logger.info(f"Creating project email for {user_email} with subject for {notification_type}")
                            email_subject, email_html = create_project_notification_email(
                                project_name=project_name_from_db,
                                project_id=project_id,
                                notification_type=notification_type,
                                additional_info=additional_info,
                                manager_name=manager_name,
                                department_name=department_name,
                                created_by_name=created_by_name
                            )
                        else:
                            # Handle ticket notifications
                            ticket_title_for_email = title
                            ticket_display_id = ticket_id
                            
                            # Get ticket details for email if ticket_id is provided
                            if ticket_id:
                                try:
                                    ticket_query = "SELECT title, \"ticket_id\" FROM tickets WHERE id = $1"
                                    ticket_result = await DBHelper.query_raw(ticket_query, ticket_id)
                                    
                                    if ticket_result and len(ticket_result) > 0:
                                        ticket_title_for_email = ticket_result[0].get("title", title)
                                        ticket_display_id = ticket_result[0].get("ticket_id") or ticket_id
                                        logger.info(f"Found ticket {ticket_id}: {ticket_title_for_email}")
                                    else:
                                        logger.warning(f"Ticket {ticket_id} not found in database yet, using provided title: {title}")
                                except Exception as ticket_lookup_error:
                                    logger.warning(f"Error looking up ticket {ticket_id} for email: {ticket_lookup_error}, using provided title: {title}")
                            
                            # Create and send ticket email
                            logger.info(f"Creating ticket email for {user_email} with subject for {notification_type}")
                            email_subject, email_html = create_ticket_notification_email(
                                ticket_title=ticket_title_for_email if ticket_id else None,
                                ticket_id=ticket_display_id if ticket_id else None,
                                notification_type=notification_type,
                                additional_info=additional_info
                            )
                        
                        logger.info(f"Sending email to {user_email} with subject: {email_subject}")
                        email_sent = await send_email(
                            to_email=user_email,
                            subject=email_subject,
                            html_body=email_html
                        )
                        
                        if email_sent:
                            logger.info(f"[SUCCESS] Email notification sent successfully to {user_email} for {notification_type}")
                        else:
                            logger.error(f"[ERROR] Failed to send email notification to {user_email} for {notification_type} - send_email returned False")
                            logger.error(f"[ERROR] This means the email service returned False - check SMTP configuration and logs above")
                    else:
                        logger.error(f"✗ User {user_id} ({user_name}) has no email address in database")
                        email_sent = False
                else:
                    logger.error(f"✗ User {user_id} not found in database for email notification")
                    email_sent = False
            except Exception as e:
                logger.error(f"✗ Exception sending email notification to user {user_id}: {str(e)}", exc_info=True)
                # Don't fail the notification creation if email fails
                email_sent = False
        else:
            logger.info(f"Email sending disabled for notification {notification_type} to user {user_id}")
            email_sent = False
        
        # Insert notification
        result = await DBHelper.query_raw(
            query,
            notification_id,
            user_id,
            ticket_id,
            notification_type,
            title,
            message,
            False,  # is_read
            email_sent,
            to_naive(get_ist_now())
        )
        
        if result:
            logger.info(f"Notification created: {notification_id} for user {user_id}")
            return notification_id
        
        return None
        
    except Exception as e:
        logger.error(f"Failed to create notification: {str(e)}")
        return None


async def notify_ticket_allocated(
    user_id: str,
    ticket_id: str,
    ticket_title: str
) -> Optional[str]:
    """
    Create a notification when a ticket is allocated to a user
    
    Args:
        user_id: ID of the user the ticket is allocated to
        ticket_id: ID of the ticket
        ticket_title: Title of the ticket
    
    Returns:
        Notification ID if created successfully, None otherwise
    """
    return await create_notification(
        user_id=user_id,
        notification_type="TICKET_ALLOCATED",
        title="New Ticket Assigned",
        message=f"Ticket '{ticket_title}' has been assigned to you.",
        ticket_id=ticket_id,
        should_send_email=True
    )


async def notify_ticket_reopened(
    user_id: str,
    ticket_id: str,
    ticket_title: str
) -> Optional[str]:
    """
    Create a notification when a ticket is reopened and assigned to a user
    
    Args:
        user_id: ID of the user the ticket is assigned to
        ticket_id: ID of the ticket
        ticket_title: Title of the ticket
    
    Returns:
        Notification ID if created successfully, None otherwise
    """
    return await create_notification(
        user_id=user_id,
        notification_type="TICKET_REOPENED",
        title="Ticket Reopened",
        message=f"Ticket '{ticket_title}' has been reopened and assigned to you.",
        ticket_id=ticket_id,
        should_send_email=True
    )


async def notify_ticket_forwarded(
    user_id: str,
    ticket_id: str,
    ticket_title: str,
    forwarded_by: Optional[str] = None
) -> Optional[str]:
    """
    Create a notification when a ticket is forwarded to a user
    
    Args:
        user_id: ID of the user the ticket is forwarded to
        ticket_id: ID of the ticket
        ticket_title: Title of the ticket
        forwarded_by: Optional name of the user who forwarded the ticket
    
    Returns:
        Notification ID if created successfully, None otherwise
    """
    message = f"Ticket '{ticket_title}' has been forwarded to you."
    if forwarded_by:
        message = f"Ticket '{ticket_title}' has been forwarded to you by {forwarded_by}."
    
    return await create_notification(
        user_id=user_id,
        notification_type="TICKET_FORWARDED",
        title="Ticket Forwarded",
        message=message,
        ticket_id=ticket_id,
        should_send_email=True,
        additional_info=forwarded_by
    )


async def notify_ticket_created(
    user_id: str,
    ticket_id: str,
    ticket_title: str,
    assigned_by: Optional[str] = None
) -> Optional[str]:
    """Create a notification when a ticket is created"""
    message = f"Ticket '{ticket_title}' has been created and assigned to you."
    if assigned_by:
        message = f"Ticket '{ticket_title}' has been assigned to you by {assigned_by}."
    
    return await create_notification(
        user_id=user_id,
        notification_type="TICKET_CREATED",
        title="New Ticket Assigned",
        message=message,
        ticket_id=ticket_id,
        should_send_email=True,
        additional_info=assigned_by  # Pass assigned_by for email template
    )


async def notify_status_changed(
    user_id: str,
    ticket_id: str,
    ticket_title: str,
    old_status: str,
    new_status: str
) -> Optional[str]:
    """Create a notification when ticket status changes"""
    return await create_notification(
        user_id=user_id,
        notification_type="STATUS_CHANGED",
        title="Ticket Status Updated",
        message=f"Ticket '{ticket_title}' status changed from {old_status} to {new_status}.",
        ticket_id=ticket_id,
        should_send_email=True
    )


async def notify_severity_escalated(
    user_id: str,
    ticket_id: str,
    ticket_title: str,
    old_severity: str,
    new_severity: str
) -> Optional[str]:
    """Create a notification when ticket severity is escalated to P1 or P2"""
    return await create_notification(
        user_id=user_id,
        notification_type="SEVERITY_ESCALATED",
        title="Ticket Severity Escalated",
        message=f"Ticket '{ticket_title}' severity escalated from {old_severity} to {new_severity}.",
        ticket_id=ticket_id,
        should_send_email=True
    )


async def notify_comment_added(
    user_id: str,
    ticket_id: str,
    ticket_title: str,
    commenter_name: str
) -> Optional[str]:
    """Create a notification when a comment is added to a ticket"""
    return await create_notification(
        user_id=user_id,
        notification_type="COMMENT_ADDED",
        title="New Comment Added",
        message=f"{commenter_name} added a comment on ticket '{ticket_title}'.",
        ticket_id=ticket_id,
        should_send_email=True
    )


async def notify_ticket_closed(
    user_id: str,
    ticket_id: str,
    ticket_title: str
) -> Optional[str]:
    """Create a notification when a ticket is closed"""
    return await create_notification(
        user_id=user_id,
        notification_type="TICKET_CLOSED",
        title="Ticket Closed",
        message=f"Ticket '{ticket_title}' has been closed.",
        ticket_id=ticket_id,
        should_send_email=True
    )


async def notify_password_expiry_warning(
    user_id: str,
    days_remaining: int
) -> Optional[str]:
    """
    Create a notification for password expiry warning (120-day rule)
    
    CRITICAL: CEO receives ZERO emails - only in-app notifications
    """
    # Use create_notification to ensure CEO rule is respected
    return await create_notification(
        user_id=user_id,
        notification_type="PASSWORD_EXPIRY_WARNING",
        title="Password Expiry Warning",
        message=f"Your password will expire in {days_remaining} days. Please change your password soon.",
        ticket_id=None,
        should_send_email=True  # Will be automatically disabled for CEO in create_notification
    )

