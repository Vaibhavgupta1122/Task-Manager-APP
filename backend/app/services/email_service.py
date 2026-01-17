"""
Email service for sending notifications
"""
import aiosmtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from typing import Optional
from app.config import get_settings
from app.logger import logger

settings = get_settings()


async def send_email(
    to_email: str,
    subject: str,
    html_body: str,
    text_body: Optional[str] = None
) -> bool:
    """
    Send an email notification
    
    Args:
        to_email: Recipient email address
        subject: Email subject
        html_body: HTML email body
        text_body: Plain text email body (optional)
    
    Returns:
        True if email was sent successfully, False otherwise
    """
    # Check email configuration
    logger.info(f"[EMAIL SERVICE] Checking SMTP configuration: host={settings.smtp_host}, port={settings.smtp_port}, username={settings.smtp_username}, from_email={settings.smtp_from_email}")
    logger.info(f"[EMAIL SERVICE] SMTP password configured: {bool(settings.smtp_password)}")
    
    if not settings.smtp_host or not settings.smtp_username or not settings.smtp_password:
        logger.error(f"[EMAIL SERVICE] ✗ Email not configured properly. Missing: host={not settings.smtp_host}, username={not settings.smtp_username}, password={not settings.smtp_password}")
        logger.warning(f"[EMAIL SERVICE] Would send to {to_email}: {subject}")
        return False
    
    try:
        logger.info(f"Creating email message for {to_email}")
        # Create message
        message = MIMEMultipart("alternative")
        message["Subject"] = subject
        from_email = settings.smtp_from_email or settings.smtp_username
        message["From"] = f"{settings.smtp_from_name} <{from_email}>"
        message["To"] = to_email
        
        logger.info(f"Email From: {message['From']}, To: {message['To']}, Subject: {message['Subject']}")
        
        # Add text and HTML parts
        if text_body:
            text_part = MIMEText(text_body, "plain")
            message.attach(text_part)
        
        html_part = MIMEText(html_body, "html")
        message.attach(html_part)
        
        # Send email
        logger.info(f"Connecting to SMTP server {settings.smtp_host}:{settings.smtp_port}")
        # For Gmail port 587, we connect without SSL first, then upgrade with STARTTLS
        # Don't use use_tls=True in constructor for port 587 (that's for port 465 with SSL)
        smtp = aiosmtplib.SMTP(
            hostname=settings.smtp_host, 
            port=settings.smtp_port
        )
        await smtp.connect()
        logger.info(f"Connected to SMTP server")
        
        # Start TLS if enabled (for port 587, this upgrades the connection)
        if settings.smtp_use_tls:
            try:
                logger.info("Starting TLS (STARTTLS)...")
                await smtp.starttls()
                logger.info("TLS (STARTTLS) started successfully")
            except Exception as tls_error:
                error_msg = str(tls_error).lower()
                # If TLS is already active, that's fine - continue
                if "already using tls" in error_msg or "already connected" in error_msg:
                    logger.info("TLS already active, continuing...")
                else:
                    logger.warning(f"TLS start warning (continuing anyway): {tls_error}")
                    # For some servers, TLS might not be needed or already active
        
        logger.info(f"Logging in with username: {settings.smtp_username}")
        await smtp.login(settings.smtp_username, settings.smtp_password)
        logger.info("SMTP login successful")
        
        logger.info(f"Sending email message to {to_email}...")
        await smtp.send_message(message)
        logger.info("Email message sent")
        
        await smtp.quit()
        logger.info("SMTP connection closed")
        
        logger.info(f"[SUCCESS] Email sent successfully to {to_email}: {subject}")
        return True
        
    except Exception as e:
        logger.error(f"[ERROR] Failed to send email to {to_email}: {str(e)}", exc_info=True)
        return False


def create_project_notification_email(
    project_name: Optional[str],
    project_id: Optional[str],
    notification_type: str,
    additional_info: Optional[str] = None,
    manager_name: Optional[str] = None,
    department_name: Optional[str] = None,
    created_by_name: Optional[str] = None
) -> tuple[str, str]:
    """
    Create email subject and HTML body for project notifications
    
    Args:
        project_name: Name of the project
        project_id: ID of the project
        notification_type: Type of notification (PROJECT_CREATED, PROJECT_JOIN_REQUEST, PROJECT_TEAM_MEMBER_ADDED)
        additional_info: Optional additional information
        manager_name: Name of the manager (for some notifications)
        department_name: Name of the department (for some notifications)
        created_by_name: Name of the creator (for some notifications)
    
    Returns:
        Tuple of (subject, html_body)
    """
    frontend_url = settings.frontend_url.rstrip('/')
    
    if notification_type == "PROJECT_CREATED":
        subject = "New Project Created"
        action_text = f"A new project has been created in the {department_name or 'system'}"
        action_color = "#10b981"  # Green
        header_icon = "🎯"
        header_title = "New Project Created"
        project_url = f"{frontend_url}/project-management"
    elif notification_type == "PROJECT_JOIN_REQUEST":
        subject = "Project Manager Assignment Request"
        action_text = f"You have been assigned as manager for a project"
        action_color = "#3b82f6"  # Blue
        header_icon = "📋"
        header_title = "Project Manager Assignment"
        project_url = f"{frontend_url}/project-approvals"
        # Add approval instruction
        if additional_info:
            action_text += ". Please review and approve the request."
    elif notification_type == "PROJECT_TEAM_MEMBER_ADDED":
        subject = "Added to Project Team"
        action_text = f"You have been added to the project team for '{project_name}'"
        action_color = "#8b5cf6"  # Purple
        header_icon = "👥"
        header_title = "Added to Project Team"
        project_url = f"{frontend_url}/my-projects"
    else:
        subject = "Project Notification"
        action_text = "You have a project-related notification"
        action_color = "#6b7280"  # Gray
        header_icon = "🎯"
        header_title = "Project Notification"
        project_url = f"{frontend_url}/my-projects"
    
    # Build details section with proper HTML escaping
    def escape_html(text):
        if not text:
            return ""
        return str(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;").replace("'", "&#x27;")
    
    safe_project_name = escape_html(project_name) if project_name else "Project"
    safe_project_id = escape_html(project_id[:8] + "...") if project_id else ""
    safe_manager_name = escape_html(manager_name) if manager_name else ""
    safe_department_name = escape_html(department_name) if department_name else ""
    safe_created_by_name = escape_html(created_by_name) if created_by_name else ""
    
    details_html = ""
    
    if project_name:
        details_html += f'''
                        <div class="ticket-detail-row">
                            <div class="ticket-detail-label">Project Name:</div>
                            <div class="ticket-detail-value">{safe_project_name}</div>
                        </div>
        '''
    if project_id:
        details_html += f'''
                        <div class="ticket-detail-row">
                            <div class="ticket-detail-label">Project ID:</div>
                            <div class="ticket-detail-value">{safe_project_id}</div>
                        </div>
        '''
    if manager_name:
        details_html += f'''
                        <div class="ticket-detail-row">
                            <div class="ticket-detail-label">Manager:</div>
                            <div class="ticket-detail-value">{safe_manager_name}</div>
                        </div>
        '''
    if department_name:
        details_html += f'''
                        <div class="ticket-detail-row">
                            <div class="ticket-detail-label">Department:</div>
                            <div class="ticket-detail-value">{safe_department_name}</div>
                        </div>
        '''
    if created_by_name:
        details_html += f'''
                        <div class="assigned-by">
                            <span class="assigned-by-label">Created by:</span>
                            <span class="assigned-by-name">{safe_created_by_name}</span>
                        </div>
        '''
    
    html_body = f"""
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>
            * {{
                margin: 0;
                padding: 0;
                box-sizing: border-box;
            }}
            body {{
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
                line-height: 1.6;
                color: #1f2937;
                background-color: #f3f4f6;
                padding: 20px;
            }}
            .email-wrapper {{
                max-width: 600px;
                width: 100%;
                margin: 0 auto;
                background-color: #ffffff;
                overflow: hidden;
                box-sizing: border-box;
            }}
            .header {{
                background: linear-gradient(135deg, {action_color} 0%, {action_color}dd 100%);
                padding: 40px 30px;
                text-align: center;
                border-radius: 8px 8px 0 0;
                box-sizing: border-box;
            }}
            .header-icon {{
                font-size: 48px;
                margin-bottom: 15px;
            }}
            .header-title {{
                font-size: 24px;
                font-weight: 700;
                color: #ffffff;
                margin: 0;
                word-wrap: break-word;
                overflow-wrap: break-word;
                line-height: 1.3;
            }}
            .container {{
                padding: 40px 30px;
                box-sizing: border-box;
                width: 100%;
            }}
            .greeting {{
                font-size: 16px;
                color: #4b5563;
                margin-bottom: 20px;
                word-wrap: break-word;
            }}
            .message {{
                font-size: 16px;
                color: #1f2937;
                margin-bottom: 30px;
                line-height: 1.8;
                word-wrap: break-word;
                overflow-wrap: break-word;
                max-width: 100%;
            }}
            .ticket-card {{
                background: linear-gradient(135deg, #f9fafb 0%, #f3f4f6 100%);
                border: 2px solid {action_color};
                border-radius: 12px;
                padding: 25px;
                margin: 30px 0;
                box-shadow: 0 4px 6px rgba(0, 0, 0, 0.05);
                box-sizing: border-box;
                width: 100%;
                overflow: hidden;
            }}
            .ticket-label {{
                font-size: 12px;
                font-weight: 600;
                text-transform: uppercase;
                letter-spacing: 0.5px;
                color: #6b7280;
                margin-bottom: 8px;
            }}
            .ticket-title {{
                font-size: 20px;
                font-weight: 700;
                color: #111827;
                margin: 0 0 15px 0;
                line-height: 1.4;
                word-wrap: break-word;
                overflow-wrap: break-word;
                max-width: 100%;
            }}
            .ticket-details {{
                display: flex;
                flex-direction: column;
                gap: 12px;
                margin-top: 20px;
                padding-top: 20px;
                border-top: 1px solid #e5e7eb;
                width: 100%;
                box-sizing: border-box;
            }}
            .ticket-detail-row {{
                display: flex;
                align-items: flex-start;
                font-size: 14px;
                margin-bottom: 8px;
                word-wrap: break-word;
                overflow-wrap: break-word;
                width: 100%;
                box-sizing: border-box;
                flex-wrap: wrap;
            }}
            .ticket-detail-label {{
                font-weight: 600;
                color: #6b7280;
                min-width: 120px;
                flex-shrink: 0;
                margin-bottom: 4px;
            }}
            .ticket-detail-value {{
                color: #1f2937;
                font-weight: 500;
                flex: 1;
                min-width: 200px;
                word-wrap: break-word;
                overflow-wrap: break-word;
                max-width: 100%;
                box-sizing: border-box;
            }}
            .assigned-by {{
                display: flex;
                align-items: center;
                gap: 8px;
                margin-top: 15px;
                padding: 12px;
                background-color: #ffffff;
                border-radius: 8px;
                border-left: 3px solid {action_color};
            }}
            .assigned-by-label {{
                font-size: 13px;
                font-weight: 600;
                color: #6b7280;
            }}
            .assigned-by-name {{
                font-size: 14px;
                font-weight: 600;
                color: {action_color};
            }}
            .button-container {{
                text-align: center;
                margin: 35px 0;
            }}
            .button {{
                display: inline-block;
                padding: 16px 32px;
                background: linear-gradient(135deg, {action_color} 0%, {action_color}dd 100%);
                color: #ffffff;
                text-decoration: none;
                border-radius: 8px;
                font-weight: 600;
                font-size: 16px;
                box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
                transition: transform 0.2s, box-shadow 0.2s;
            }}
            .button:hover {{
                transform: translateY(-2px);
                box-shadow: 0 6px 12px rgba(0, 0, 0, 0.15);
            }}
            .footer {{
                margin-top: 40px;
                padding-top: 30px;
                border-top: 2px solid #e5e7eb;
                text-align: center;
                font-size: 13px;
                color: #6b7280;
            }}
            .footer-text {{
                margin: 8px 0;
            }}
            .divider {{
                height: 1px;
                background: linear-gradient(to right, transparent, #e5e7eb, transparent);
                margin: 30px 0;
            }}
        </style>
    </head>
    <body>
        <div class="email-wrapper">
            <div class="header">
                <div class="header-icon">{header_icon}</div>
                <h1 class="header-title">{header_title}</h1>
            </div>
            <div class="container">
                <div class="greeting">
                    Hello,
                </div>
                <div class="message">
                    <strong>{action_text}</strong>.
                </div>
                <div class="ticket-card">
                    <div class="ticket-label">Project Details</div>
                    <div class="ticket-title">{safe_project_name}</div>
                    <div class="ticket-details">
                        {details_html if details_html else '<div class="ticket-detail-row"><div class="ticket-detail-label"></div><div class="ticket-detail-value">Project information</div></div>'}
                    </div>
                </div>
                <div class="button-container">
                    <a href="{project_url}" class="button">View Project →</a>
                </div>
                <div class="divider"></div>
                <div class="footer">
                    <p class="footer-text">This is an automated notification from <strong>Valtrix</strong> by TechBerry InfoTech Pvt. Ltd.</p>
                    <p class="footer-text">If you have any questions, please contact your administrator.</p>
                </div>
            </div>
        </div>
    </body>
    </html>
    """
    
    return subject, html_body


def create_ticket_notification_email(
    ticket_title: Optional[str],
    ticket_id: Optional[str],
    notification_type: str,
    ticket_url: Optional[str] = None,
    additional_info: Optional[str] = None
) -> tuple[str, str]:
    """
    Create email subject and HTML body for ticket notifications
    
    Args:
        ticket_title: Title of the ticket (optional for non-ticket notifications)
        ticket_id: ID of the ticket (optional for non-ticket notifications)
        notification_type: Type of notification
        ticket_url: Optional URL to view the ticket
        additional_info: Optional additional information to display
    
    Returns:
        Tuple of (subject, html_body)
    """
    if notification_type == "TICKET_CREATED":
        subject = f"New Ticket Assigned: {ticket_title}"
        if additional_info:
            action_text = f"has been assigned to you by {additional_info}"
        else:
            action_text = "has been created and assigned to you"
        action_color = "#10b981"  # Green
    elif notification_type == "TICKET_ALLOCATED":
        subject = f"New Ticket Assigned: {ticket_title}"
        action_text = "has been assigned to you"
        action_color = "#3b82f6"  # Blue
    elif notification_type == "TICKET_REOPENED":
        subject = f"Ticket Reopened: {ticket_title}"
        action_text = "has been reopened and assigned to you"
        action_color = "#8b5cf6"  # Purple
    elif notification_type == "TICKET_FORWARDED":
        subject = f"Ticket Forwarded: {ticket_title}"
        action_text = "has been forwarded to you"
        action_color = "#6366f1"  # Indigo
    elif notification_type == "STATUS_CHANGED":
        subject = f"Ticket Status Changed: {ticket_title}"
        action_text = "status has been updated"
        action_color = "#f59e0b"  # Amber
    elif notification_type == "SEVERITY_ESCALATED":
        subject = f"⚠️ Ticket Severity Escalated: {ticket_title}"
        action_text = "severity has been escalated"
        action_color = "#ef4444"  # Red
    elif notification_type == "COMMENT_ADDED":
        subject = f"New Comment on Ticket: {ticket_title}"
        action_text = "has a new comment"
        action_color = "#06b6d4"  # Cyan
    elif notification_type == "TICKET_CLOSED":
        subject = f"Ticket Closed: {ticket_title}"
        action_text = "has been closed"
        action_color = "#6b7280"  # Gray
    elif notification_type == "TICKET_COMPLETED":
        subject = f"Ticket Completed: {ticket_title}"
        action_text = "has been completed"
        action_color = "#10b981"  # Green
    elif notification_type == "PASSWORD_EXPIRY_WARNING":
        subject = "Password Expiry Warning"
        action_text = "Your password will expire soon"
        action_color = "#f59e0b"  # Amber
        # For password expiry, we don't need ticket info
        if not ticket_title:
            ticket_title = "Password Expiry"
        if not ticket_id:
            ticket_id = "N/A"
        ticket_url = None
    else:
        subject = f"Ticket Update: {ticket_title}" if ticket_title else "Notification"
        action_text = "has been updated"
        action_color = "#6b7280"  # Gray
    
    # Create ticket URL if not provided and ticket_id exists
    if not ticket_url and ticket_id:
        frontend_url = settings.frontend_url.rstrip('/')
        ticket_url = f"{frontend_url}/board?ticketId={ticket_id}"
    
    # Determine header title and icon based on notification type
    header_titles = {
        "TICKET_CREATED": "New Ticket Assigned",
        "TICKET_ALLOCATED": "New Ticket Assigned",
        "TICKET_REOPENED": "Ticket Reopened",
        "TICKET_FORWARDED": "Ticket Forwarded",
        "STATUS_CHANGED": "Ticket Status Changed",
        "SEVERITY_ESCALATED": "Ticket Severity Escalated",
        "COMMENT_ADDED": "New Comment Added",
        "TICKET_CLOSED": "Ticket Closed",
        "TICKET_COMPLETED": "Ticket Completed",
        "PASSWORD_EXPIRY_WARNING": "Password Expiry Warning"
    }
    header_title = header_titles.get(notification_type, "Ticket Notification")
    header_icon = "📋" if notification_type.startswith("TICKET") else "🔔"
    
    # Build assigned by section if available
    assigned_by_section = ""
    if additional_info and notification_type == "TICKET_CREATED":
        assigned_by_section = f'''
                <div class="assigned-by">
                    <span class="assigned-by-label">Assigned by:</span>
                    <span class="assigned-by-name">{additional_info}</span>
                </div>
        '''
    
    html_body = f"""
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <!--[if mso]>
        <style type="text/css">
            table {{border-collapse:collapse;border-spacing:0;margin:0;}}
            div, td {{padding:0;}}
            div {{margin:0 !important;}}
        </style>
        <![endif]-->
        <style>
            * {{
                margin: 0;
                padding: 0;
                box-sizing: border-box;
            }}
            body {{
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
                line-height: 1.6;
                color: #1f2937;
                background-color: #f3f4f6;
                padding: 20px;
            }}
            .email-wrapper {{
                max-width: 600px;
                margin: 0 auto;
                background-color: #ffffff;
            }}
            .header {{
                background: linear-gradient(135deg, {action_color} 0%, {action_color}dd 100%);
                padding: 40px 30px;
                text-align: center;
                border-radius: 8px 8px 0 0;
            }}
            .header-icon {{
                font-size: 48px;
                margin-bottom: 15px;
            }}
            .header-title {{
                font-size: 24px;
                font-weight: 700;
                color: #ffffff;
                margin: 0;
                word-wrap: break-word;
                overflow-wrap: break-word;
                line-height: 1.3;
            }}
            .header {{
                box-sizing: border-box;
            }}
            .container {{
                padding: 40px 30px;
                box-sizing: border-box;
                width: 100%;
            }}
            .greeting {{
                font-size: 16px;
                color: #4b5563;
                margin-bottom: 20px;
                word-wrap: break-word;
            }}
            .message {{
                font-size: 16px;
                color: #1f2937;
                margin-bottom: 30px;
                line-height: 1.8;
                word-wrap: break-word;
                overflow-wrap: break-word;
                max-width: 100%;
            }}
            .ticket-card {{
                background: linear-gradient(135deg, #f9fafb 0%, #f3f4f6 100%);
                border: 2px solid {action_color};
                border-radius: 12px;
                padding: 25px;
                margin: 30px 0;
                box-shadow: 0 4px 6px rgba(0, 0, 0, 0.05);
                box-sizing: border-box;
                width: 100%;
                overflow: hidden;
            }}
            .ticket-label {{
                font-size: 12px;
                font-weight: 600;
                text-transform: uppercase;
                letter-spacing: 0.5px;
                color: #6b7280;
                margin-bottom: 8px;
            }}
            .ticket-title {{
                font-size: 20px;
                font-weight: 700;
                color: #111827;
                margin: 0 0 15px 0;
                line-height: 1.4;
                word-wrap: break-word;
                overflow-wrap: break-word;
                max-width: 100%;
            }}
            .ticket-details {{
                margin-top: 20px;
                padding-top: 20px;
                border-top: 1px solid #e5e7eb;
                width: 100%;
                box-sizing: border-box;
            }}
            .ticket-detail-row {{
                font-size: 14px;
                margin-bottom: 12px;
                word-wrap: break-word;
                overflow-wrap: break-word;
                width: 100%;
                box-sizing: border-box;
                display: table;
                table-layout: fixed;
            }}
            .ticket-detail-label {{
                font-weight: 600;
                color: #6b7280;
                display: table-cell;
                width: 100px;
                padding-right: 15px;
                vertical-align: top;
                word-wrap: break-word;
            }}
            .ticket-detail-value {{
                color: #1f2937;
                font-weight: 500;
                display: table-cell;
                word-wrap: break-word;
                overflow-wrap: break-word;
                width: auto;
                box-sizing: border-box;
            }}
            .assigned-by {{
                display: flex;
                align-items: center;
                gap: 8px;
                margin-top: 15px;
                padding: 12px;
                background-color: #ffffff;
                border-radius: 8px;
                border-left: 3px solid {action_color};
            }}
            .assigned-by-label {{
                font-size: 13px;
                font-weight: 600;
                color: #6b7280;
            }}
            .assigned-by-name {{
                font-size: 14px;
                font-weight: 600;
                color: {action_color};
            }}
            .button-container {{
                text-align: center;
                margin: 35px 0;
            }}
            .button {{
                display: inline-block;
                padding: 16px 32px;
                background: linear-gradient(135deg, {action_color} 0%, {action_color}dd 100%);
                color: #ffffff;
                text-decoration: none;
                border-radius: 8px;
                font-weight: 600;
                font-size: 16px;
                box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
                transition: transform 0.2s, box-shadow 0.2s;
            }}
            .button:hover {{
                transform: translateY(-2px);
                box-shadow: 0 6px 12px rgba(0, 0, 0, 0.15);
            }}
            .footer {{
                margin-top: 40px;
                padding-top: 30px;
                border-top: 2px solid #e5e7eb;
                text-align: center;
                font-size: 13px;
                color: #6b7280;
            }}
            .footer-text {{
                margin: 8px 0;
            }}
            .divider {{
                height: 1px;
                background: linear-gradient(to right, transparent, #e5e7eb, transparent);
                margin: 30px 0;
            }}
        </style>
    </head>
    <body>
        <div class="email-wrapper">
            <div class="header">
                <div class="header-icon">{header_icon}</div>
                <h1 class="header-title">{header_title}</h1>
            </div>
            <div class="container">
                <div class="greeting">
                    Hello,
                </div>
                <div class="message">
                    A new ticket <strong>{action_text}</strong>:
                </div>
                {f'''
                <div class="ticket-card">
                    <div class="ticket-label">Task Name</div>
                    <div class="ticket-title">{ticket_title}</div>
                    <div class="ticket-details">
                        <div class="ticket-detail-row">
                            <span class="ticket-detail-label">Ticket ID:</span>
                            <span class="ticket-detail-value">{ticket_id}</span>
                        </div>
                        {assigned_by_section}
                    </div>
                </div>
                ''' if ticket_id else ''}
                <div class="button-container">
                    {f'<a href="{ticket_url}" class="button">{"View Ticket" if notification_type.startswith("TICKET") else "View Project"} →</a>' if ticket_url else (f'<a href="{settings.frontend_url.rstrip("/")}/my-projects" class="button">View Projects →</a>' if notification_type.startswith("PROJECT") else '')}
                </div>
                <div class="divider"></div>
                <div class="footer">
                    <p class="footer-text">This is an automated notification from <strong>Valtrix</strong> by TechBerry InfoTech Pvt. Ltd.</p>
                    <p class="footer-text">If you have any questions, please contact your administrator.</p>
                </div>
            </div>
        </div>
    </body>
    </html>
    """
    
    text_body = f"""
Ticket Notification

A ticket {action_text}:

Title: {ticket_title}
Ticket ID: {ticket_id}

Please review and take necessary action.

View ticket: {ticket_url}

---
This is an automated notification from Valtrix by TechBerry InfoTech Pvt. Ltd.
    """
    
    return subject, html_body

