"""Analytics routes"""
from fastapi import APIRouter, Depends, Body, HTTPException, Query
from typing import Optional, Dict, List
from datetime import datetime, date, timedelta
from app.middleware.auth import get_current_user
from app.utils.timezone import get_ist_now
from app.db_helper import DBHelper
from app.logger import logger
from app.utils.policy import get_visible_ticket_ids, is_ceo
from app.utils.role_helper import get_role_name
from app.config import get_settings
from app.redis_client import get_redis, make_cache_key
import httpx
import json

router = APIRouter()


@router.get("/dashboard")
async def get_dashboard(current_user: dict = Depends(get_current_user)):
    """
    Get analytics dashboard data - CEO-only.
    
    REFACTORED: This endpoint is now CEO-only. All analytics are restricted to CEO role.
    """
    try:
        # STRICT CEO-ONLY CHECK - Refactored for visibility control only
        user_role = get_role_name(current_user)
        is_user_ceo = await is_ceo(current_user)
        
        if not is_user_ceo or user_role != "CEO":
            logger.warning(f"Non-CEO user {current_user.get('id')} (role: {user_role}) attempted to access analytics dashboard")
            raise HTTPException(
                status_code=403,
                detail="Access denied. Analytics are restricted to CEO role."
            )
        
        # Get visible ticket IDs using policy engine
        visible_ticket_ids = await get_visible_ticket_ids(current_user)
        
        # Build WHERE clause for ticket filtering
        if not visible_ticket_ids and not await is_ceo(current_user):
            # No visible tickets, return empty analytics
            return {
                "data": {
                    "statusCounts": [],
                    "severityDistribution": [],
                    "workflowDurations": [],
                    "ticketsPerUser": [],
                    "dailySummary": []
                }
            }
        
        # Build ticket filter
        if await is_ceo(current_user):
            # CEO sees all tickets
            ticket_filter = ""
            ticket_params = []
        else:
            # Filter by visible ticket IDs
            placeholders = ",".join([f"${i+1}" for i in range(len(visible_ticket_ids))])
            ticket_filter = f"WHERE id IN ({placeholders})"
            ticket_params = visible_ticket_ids
        
        # Status counts
        status_query = f"""
            SELECT status, COUNT(*)::int as total
            FROM tickets
            {ticket_filter}
            GROUP BY status
        """
        status_counts = await DBHelper.query_raw(status_query, *ticket_params)
        
        # Severity distribution
        severity_query = f"""
            SELECT site, severity, COUNT(*)::int as total
            FROM tickets
            {ticket_filter}
            GROUP BY site, severity
        """
        severity_dist = await DBHelper.query_raw(severity_query, *ticket_params)
        
        # Workflow durations (simplified - using created/updated timestamps)
        if await is_ceo(current_user):
            workflow_query = """
                SELECT 
                    status,
                    AVG(EXTRACT(EPOCH FROM ("updatedAt" - "createdAt")) / 3600)::float as avg_hours
                FROM tickets
                WHERE "updatedAt" IS NOT NULL AND "createdAt" IS NOT NULL
                GROUP BY status
            """
            workflow_durations = await DBHelper.query_raw(workflow_query)
        else:
            workflow_query = f"""
                SELECT 
                    status,
                    AVG(EXTRACT(EPOCH FROM ("updatedAt" - "createdAt")) / 3600)::float as avg_hours
                FROM tickets
                {ticket_filter} AND "updatedAt" IS NOT NULL AND "createdAt" IS NOT NULL
                GROUP BY status
            """
            workflow_durations = await DBHelper.query_raw(workflow_query, *ticket_params)
        
        # Tickets per user
        if await is_ceo(current_user):
            tickets_per_user_query = """
                SELECT 
                    "assigned_user_id" as assignee_id,
                    COUNT(*)::int as total
                FROM tickets
                WHERE "assigned_user_id" IS NOT NULL
                GROUP BY "assigned_user_id"
            """
            tickets_per_user = await DBHelper.query_raw(tickets_per_user_query)
        else:
            tickets_per_user_query = f"""
                SELECT 
                    "assigned_user_id" as assignee_id,
                    COUNT(*)::int as total
                FROM tickets
                {ticket_filter} AND "assigned_user_id" IS NOT NULL
                GROUP BY "assigned_user_id"
            """
            tickets_per_user = await DBHelper.query_raw(tickets_per_user_query, *ticket_params)
        
        # Daily summary (last 30 days)
        if await is_ceo(current_user):
            daily_summary_query = """
                SELECT 
                    DATE("createdAt") as day,
                    COUNT(*) FILTER (WHERE "createdAt"::date = DATE("createdAt"))::int as created_count,
                    COUNT(*) FILTER (WHERE status = 'COMPLETED' AND DATE("updatedAt") = DATE("createdAt"))::int as completed_count,
                    COUNT(*) FILTER (WHERE severity = 'P1' AND DATE("createdAt") = DATE("createdAt"))::int as p1_count
                FROM tickets
                WHERE "createdAt" >= NOW() - INTERVAL '30 days'
                GROUP BY DATE("createdAt")
                ORDER BY day DESC
            """
            daily_summary = await DBHelper.query_raw(daily_summary_query)
        else:
            daily_summary_query = f"""
                SELECT 
                    DATE("createdAt") as day,
                    COUNT(*) FILTER (WHERE "createdAt"::date = DATE("createdAt"))::int as created_count,
                    COUNT(*) FILTER (WHERE status = 'COMPLETED' AND DATE("updatedAt") = DATE("createdAt"))::int as completed_count,
                    COUNT(*) FILTER (WHERE severity = 'P1' AND DATE("createdAt") = DATE("createdAt"))::int as p1_count
                FROM tickets
                {ticket_filter} AND "createdAt" >= NOW() - INTERVAL '30 days'
                GROUP BY DATE("createdAt")
                ORDER BY day DESC
            """
            daily_summary = await DBHelper.query_raw(daily_summary_query, *ticket_params)
        
        return {
            "data": {
                "statusCounts": [{"status": sc["status"], "total": sc["total"]} for sc in status_counts],
                "severityDistribution": [
                    {"site": sd.get("site"), "severity": sd["severity"], "total": sd["total"]} 
                    for sd in severity_dist
                ],
                "workflowDurations": [
                    {"status": wd["status"], "avgHours": float(wd.get("avg_hours", 0))} 
                    for wd in workflow_durations
                ],
                "ticketsPerUser": [
                    {"assignee_id": tpu["assignee_id"], "total": tpu["total"]} 
                    for tpu in tickets_per_user
                ],
                "dailySummary": [
                    {
                        "day": str(ds["day"]),
                        "created_count": ds.get("created_count", 0),
                        "completed_count": ds.get("completed_count", 0),
                        "p1_count": ds.get("p1_count", 0)
                    }
                    for ds in daily_summary
                ]
            }
        }
    except Exception as e:
        logger.error(f"Error getting analytics dashboard: {str(e)}")
        raise


@router.post("/refresh")
async def refresh_analytics(
    request_body: Optional[dict] = Body(None),
    current_user: dict = Depends(get_current_user)
):
    """
    Refresh analytics cache (if caching is implemented).
    For now, this just triggers a recalculation.
    """
    try:
        # In the future, this could invalidate cache
        # For now, just return success
        reason = request_body.get("reason") if request_body else None
        logger.info(f"Analytics refresh requested by user {current_user.get('id')}, reason: {reason}")
        return {
            "message": "Analytics refresh completed",
            "timestamp": get_ist_now().isoformat()
        }
    except Exception as e:
        logger.error(f"Error refreshing analytics: {str(e)}")
        raise


@router.get("/home")
async def get_home_analytics(current_user: dict = Depends(get_current_user)):
    """
    Get home dashboard analytics - CEO-only.
    Returns ticket counts, workload, attendance, and time-based trends.
    
    REFACTORED: This endpoint is now CEO-only. All analytics are restricted to CEO role.
    """
    try:
        # STRICT CEO-ONLY CHECK - Refactored for visibility control only
        user_role = get_role_name(current_user)
        is_user_ceo = await is_ceo(current_user)
        
        if not is_user_ceo or user_role != "CEO":
            logger.warning(f"Non-CEO user {current_user.get('id')} (role: {user_role}) attempted to access analytics")
            raise HTTPException(
                status_code=403,
                detail="Access denied. Analytics are restricted to CEO role."
            )
        
        user_id = current_user.get("id")
        
        # Get visible ticket IDs using policy engine
        visible_ticket_ids = await get_visible_ticket_ids(current_user)
        
        # Build ticket filter
        if is_user_ceo:
            ticket_filter = ""
            ticket_params = []
        elif visible_ticket_ids:
            placeholders = ",".join([f"${i+1}" for i in range(len(visible_ticket_ids))])
            ticket_filter = f"WHERE id IN ({placeholders})"
            ticket_params = visible_ticket_ids
        else:
            # No visible tickets - return empty metrics
            return {
                "tickets": {
                    "assigned": 0,
                    "completed": 0,
                    "overdue": 0,
                    "total": 0,
                    "byStatus": [],
                    "bySeverity": []
                },
                "workload": {
                    "distribution": [],
                    "trends": []
                },
                "attendance": {
                    "today": None,
                    "monthly": {
                        "presentDays": 0,
                        "absentDays": 0,
                        "totalHours": 0
                    }
                },
                "timeTrends": {
                    "weekly": [],
                    "monthly": []
                }
            }
        
        # Ticket counts
        if is_user_ceo:
            ticket_counts_query = """
                SELECT 
                    COUNT(*) FILTER (WHERE "assigned_user_id" IS NOT NULL)::int as assigned,
                    COUNT(*) FILTER (WHERE status = 'COMPLETED')::int as completed,
                    COUNT(*) FILTER (WHERE "is_overdue" = true)::int as overdue,
                    COUNT(*)::int as total
                FROM tickets
            """
            ticket_counts = await DBHelper.query_raw(ticket_counts_query)
        else:
            ticket_counts_query = f"""
                SELECT 
                    COUNT(*) FILTER (WHERE "assigned_user_id" IS NOT NULL)::int as assigned,
                    COUNT(*) FILTER (WHERE status = 'COMPLETED')::int as completed,
                    COUNT(*) FILTER (WHERE "is_overdue" = true)::int as overdue,
                    COUNT(*)::int as total
                FROM tickets
                {ticket_filter}
            """
            ticket_counts = await DBHelper.query_raw(ticket_counts_query, *ticket_params)
        
        ticket_counts_data = ticket_counts[0] if ticket_counts else {
            "assigned": 0, "completed": 0, "overdue": 0, "total": 0
        }
        
        # Tickets by status
        if is_user_ceo:
            status_query = """
                SELECT status, COUNT(*)::int as total
                FROM tickets
                GROUP BY status
                ORDER BY total DESC
            """
            status_data = await DBHelper.query_raw(status_query)
        else:
            status_query = f"""
                SELECT status, COUNT(*)::int as total
                FROM tickets
                {ticket_filter}
                GROUP BY status
                ORDER BY total DESC
            """
            status_data = await DBHelper.query_raw(status_query, *ticket_params)
        
        # Tickets by severity
        if is_user_ceo:
            severity_query = """
                SELECT severity, COUNT(*)::int as total
                FROM tickets
                GROUP BY severity
                ORDER BY total DESC
            """
            severity_data = await DBHelper.query_raw(severity_query)
        else:
            severity_query = f"""
                SELECT severity, COUNT(*)::int as total
                FROM tickets
                {ticket_filter}
                GROUP BY severity
                ORDER BY total DESC
            """
            severity_data = await DBHelper.query_raw(severity_query, *ticket_params)
        
        # Workload distribution (tickets per user)
        if is_user_ceo:
            workload_query = """
                SELECT 
                    u.id,
                    u."firstName" || ' ' || u."lastName" as name,
                    COUNT(t.id)::int as ticket_count
                FROM users u
                LEFT JOIN tickets t ON t."assigned_user_id" = u.id
                WHERE u.id IS NOT NULL
                GROUP BY u.id, u."firstName", u."lastName"
                HAVING COUNT(t.id) > 0
                ORDER BY ticket_count DESC
                LIMIT 10
            """
            workload_data = await DBHelper.query_raw(workload_query)
        else:
            # For non-CEO, only show workload for visible tickets
            if visible_ticket_ids:
                placeholders = ",".join([f"${i+1}" for i in range(len(visible_ticket_ids))])
                workload_query = f"""
                    SELECT 
                        u.id,
                        u."firstName" || ' ' || u."lastName" as name,
                        COUNT(t.id)::int as ticket_count
                    FROM tickets t
                    LEFT JOIN users u ON t."assigned_user_id" = u.id
                    WHERE t.id IN ({placeholders}) AND u.id IS NOT NULL
                    GROUP BY u.id, u."firstName", u."lastName"
                    ORDER BY ticket_count DESC
                    LIMIT 10
                """
                workload_data = await DBHelper.query_raw(workload_query, *visible_ticket_ids)
            else:
                workload_data = []
        
        # Time trends - weekly (last 7 days)
        if is_user_ceo:
            weekly_trend_query = """
                SELECT 
                    DATE("createdAt") as day,
                    COUNT(*)::int as created,
                    COUNT(*) FILTER (WHERE status = 'COMPLETED')::int as completed
                FROM tickets
                WHERE "createdAt" >= NOW() - INTERVAL '7 days'
                GROUP BY DATE("createdAt")
                ORDER BY day ASC
            """
            weekly_trend = await DBHelper.query_raw(weekly_trend_query)
        else:
            if visible_ticket_ids:
                placeholders = ",".join([f"${i+1}" for i in range(len(visible_ticket_ids))])
                weekly_trend_query = f"""
                    SELECT 
                        DATE("createdAt") as day,
                        COUNT(*)::int as created,
                        COUNT(*) FILTER (WHERE status = 'COMPLETED')::int as completed
                    FROM tickets
                    WHERE id IN ({placeholders}) AND "createdAt" >= NOW() - INTERVAL '7 days'
                    GROUP BY DATE("createdAt")
                    ORDER BY day ASC
                """
                weekly_trend = await DBHelper.query_raw(weekly_trend_query, *visible_ticket_ids)
            else:
                weekly_trend = []
        
        # Time trends - monthly (last 30 days)
        if is_user_ceo:
            monthly_trend_query = """
                SELECT 
                    DATE_TRUNC('week', "createdAt") as week,
                    COUNT(*)::int as created,
                    COUNT(*) FILTER (WHERE status = 'COMPLETED')::int as completed
                FROM tickets
                WHERE "createdAt" >= NOW() - INTERVAL '30 days'
                GROUP BY DATE_TRUNC('week', "createdAt")
                ORDER BY week ASC
            """
            monthly_trend = await DBHelper.query_raw(monthly_trend_query)
        else:
            if visible_ticket_ids:
                placeholders = ",".join([f"${i+1}" for i in range(len(visible_ticket_ids))])
                monthly_trend_query = f"""
                    SELECT 
                        DATE_TRUNC('week', "createdAt") as week,
                        COUNT(*)::int as created,
                        COUNT(*) FILTER (WHERE status = 'COMPLETED')::int as completed
                    FROM tickets
                    WHERE id IN ({placeholders}) AND "createdAt" >= NOW() - INTERVAL '30 days'
                    GROUP BY DATE_TRUNC('week', "createdAt")
                    ORDER BY week ASC
                """
                monthly_trend = await DBHelper.query_raw(monthly_trend_query, *visible_ticket_ids)
            else:
                monthly_trend = []
        
        # Attendance data removed - feature no longer available
        
        return {
            "tickets": {
                "assigned": ticket_counts_data.get("assigned", 0),
                "completed": ticket_counts_data.get("completed", 0),
                "overdue": ticket_counts_data.get("overdue", 0),
                "total": ticket_counts_data.get("total", 0),
                "byStatus": [{"status": s["status"], "total": s["total"]} for s in status_data],
                "bySeverity": [{"severity": s["severity"], "total": s["total"]} for s in severity_data]
            },
            "workload": {
                "distribution": [
                    {"userId": w["id"], "name": w["name"], "ticketCount": w["ticket_count"]}
                    for w in workload_data
                ],
                "trends": []
            },
            "attendance": {
                "today": None,
                "monthly": {
                    "presentDays": 0,
                    "absentDays": 0,
                    "totalHours": 0
                }
            },
            "timeTrends": {
                "weekly": [
                    {
                        "day": str(t["day"]),
                        "created": t["created"],
                        "completed": t["completed"]
                    }
                    for t in weekly_trend
                ],
                "monthly": [
                    {
                        "week": str(t["week"]),
                        "created": t["created"],
                        "completed": t["completed"]
                    }
                    for t in monthly_trend
                ]
            },
            "role": user_role,
            "timestamp": get_ist_now().isoformat()
        }
    except Exception as e:
        logger.error(f"Error getting home analytics: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Failed to get home analytics: {str(e)}")


@router.get("/goal")
async def get_user_goal(current_user: dict = Depends(get_current_user)):
    """
    Get user's goal completion percentage based on assigned tickets.
    Calculates: (completed tickets / total assigned tickets) * 100
    
    Returns:
    - completionPercentage: 0-100
    - totalAssigned: Total tickets assigned to user
    - completed: Number of completed tickets
    """
    try:
        user_id = current_user.get("id")
        if not user_id:
            return {
                "completionPercentage": 0,
                "totalAssigned": 0,
                "completed": 0
            }
        
        # Get total assigned tickets (where current_assignee = user_id)
        # CRITICAL FIX: Exclude tickets that the user has forwarded to others
        # Forwarded tickets should not count towards the user's active workload
        # Only count non-deleted tickets
        
        # DEBUG: First check what tickets user has as current_assignee
        debug_query = """
            SELECT id, title, status, "current_assignee", "assigned_user_id"
            FROM tickets
            WHERE "current_assignee" = $1
            AND "ticketState" != 'CLOSE'
        """
        debug_tickets = await DBHelper.query_raw(debug_query, user_id)
        logger.info(f"[GOAL DEBUG] User {user_id}: Found {len(debug_tickets)} tickets where current_assignee = user")
        for ticket in debug_tickets:
            logger.info(f"[GOAL DEBUG]   - Ticket {ticket['id']}: {ticket['title']} (status={ticket['status']})")
        
        # DEBUG: Check what's in forward history for this user
        forward_debug_query = """
            SELECT ticket_id FROM ticket_forward_history WHERE forwarded_by = $1
        """
        forwarded_tickets = await DBHelper.query_raw(forward_debug_query, user_id)
        logger.info(f"[GOAL DEBUG] User {user_id}: Forwarded {len(forwarded_tickets)} tickets")
        for fwd in forwarded_tickets:
            logger.info(f"[GOAL DEBUG]   - Forwarded ticket: {fwd['ticket_id']}")
        
        total_query = """
            SELECT COUNT(*)::int as total
            FROM tickets
            WHERE "current_assignee" = $1
            AND "ticketState" != 'CLOSE'
            AND status IN ('OPEN', 'IN_PROGRESS', 'IN_REVIEW', 'COMPLETED', 'REOPENED')
            AND id NOT IN (
                SELECT ticket_id FROM ticket_forward_history 
                WHERE forwarded_by = $1
            )
        """
        total_result = await DBHelper.query_raw(total_query, user_id)
        total_assigned = total_result[0].get("total", 0) if total_result else 0
        
        # DEBUG: Log what we found
        logger.info(f"[GOAL DEBUG] User {user_id}: total_assigned AFTER filtering={total_assigned}")
        
        # Get completed tickets (status = 'COMPLETED')
        # Also exclude forwarded tickets from completed count
        completed_query = """
            SELECT COUNT(*)::int as total
            FROM tickets
            WHERE "current_assignee" = $1
            AND status = 'COMPLETED'
            AND "ticketState" != 'CLOSE'
            AND id NOT IN (
                SELECT ticket_id FROM ticket_forward_history 
                WHERE forwarded_by = $1
            )
        """
        completed_result = await DBHelper.query_raw(completed_query, user_id)
        completed = completed_result[0].get("total", 0) if completed_result else 0
        
        # DEBUG: Log completed count
        logger.info(f"[GOAL DEBUG] User {user_id}: completed={completed}")
        
        # Calculate completion percentage
        if total_assigned == 0:
            completion_percentage = 0
        else:
            completion_percentage = round((completed / total_assigned) * 100, 0)
        
        result = {
            "completionPercentage": int(completion_percentage),
            "totalAssigned": total_assigned,
            "completed": completed
        }
        logger.info(f"[GOAL DEBUG] User {user_id}: Returning {result}")
        
        return result
    except Exception as e:
        logger.error(f"Error getting user goal: {str(e)}", exc_info=True)
        # Return safe defaults on error
        return {
            "completionPercentage": 0,
            "totalAssigned": 0,
            "completed": 0
        }


@router.get("/ai-insights")
async def get_ai_insights(
    force_refresh: Optional[bool] = Query(None, description="Force refresh AI insights (bypass cache)"),
    current_user: dict = Depends(get_current_user)
):
    """
    Get AI-generated insights - CEO-only.
    Uses Grok LLM to generate executive summary, key insights, risks, and recommendations.
    Responses are cached for 6-12 hours.
    
    REFACTORED: This endpoint is now CEO-only. AI insights are restricted to CEO role.
    """
    try:
        # STRICT CEO-ONLY CHECK - Refactored for visibility control only
        user_role = get_role_name(current_user)
        is_user_ceo = await is_ceo(current_user)
        
        if not is_user_ceo or user_role != "CEO":
            logger.warning(f"Non-CEO user {current_user.get('id')} (role: {user_role}) attempted to access AI insights")
            raise HTTPException(
                status_code=403,
                detail="Access denied. AI insights are restricted to CEO role."
            )
        
        settings = get_settings()
        user_id = current_user.get("id")
        
        # Handle force_refresh parameter (from query string)
        force_refresh_bool = force_refresh if force_refresh is not None else False
        
        # Check if Grok API key is configured
        if not settings.grok_api_key:
            logger.warning("Grok API key not configured - returning fallback message")
            # Return fallback with calculated values but no LLM labels
            analytics_data = await get_home_analytics(current_user)
            total_tickets = analytics_data["tickets"]["total"]
            overdue_tickets = analytics_data["tickets"]["overdue"]
            
            if total_tickets > 0:
                overdue_ratio = overdue_tickets / total_tickets
                risk_level_value = "HIGH" if overdue_ratio > 0.2 else "MEDIUM" if overdue_ratio > 0.1 else "LOW"
            else:
                risk_level_value = "LOW"
            
            return {
                "chips": {
                    "riskLevel": {"value": risk_level_value, "label": risk_level_value, "explanation": "AI insights not configured"},
                    "trendDirection": {"value": "STABLE", "label": "Stable", "explanation": "AI insights not configured"},
                    "workloadBalance": {"value": "BALANCED", "label": "Balanced", "explanation": "AI insights not configured"},
                    "slaHealth": {"value": "GOOD", "label": "Good", "explanation": "AI insights not configured"}
                },
                "graphs": {
                    "completionTrend": {"type": "line", "data": [], "title": "Completion Trend"},
                    "statusDistribution": {"type": "donut", "data": [], "title": "Status Distribution"},
                    "workloadDistribution": {"type": "bar", "data": [], "title": "Workload Distribution"}
                },
                "graphExplanations": {},
                "risks": [],
                "recommendation": {
                    "title": "Configure AI Insights",
                    "description": "AI insights are not configured. Please contact your administrator to enable this feature.",
                    "priority": "LOW"
                },
                "cached": False,
                "timestamp": get_ist_now().isoformat()
            }
        
        # Create cache key based on user ID and role
        cache_key = make_cache_key("ai_insights", user_id, user_role)
        cache_ttl = 21600  # 6 hours in seconds
        
        # Check cache first (unless force refresh)
        if not force_refresh_bool:
            redis = await get_redis()
            if redis:
                try:
                    cached_data = await redis.get(cache_key)
                    if cached_data:
                        logger.info(f"Returning cached AI insights for user {user_id}")
                        return json.loads(cached_data)
                except Exception as e:
                    logger.warning(f"Error reading from cache: {str(e)}")
        
        # Get analytics data for LLM input
        analytics_data = await get_home_analytics(current_user)
        
        # Prepare metrics for LLM (only send aggregated data, no raw ticket data)
        metrics_for_llm = {
            "tickets": {
                "assigned": analytics_data["tickets"]["assigned"],
                "completed": analytics_data["tickets"]["completed"],
                "overdue": analytics_data["tickets"]["overdue"],
                "total": analytics_data["tickets"]["total"],
                "byStatus": analytics_data["tickets"]["byStatus"],
                "bySeverity": analytics_data["tickets"]["bySeverity"]
            },
            "workload": {
                "distribution": analytics_data["workload"]["distribution"][:5]  # Top 5 only
            },
            "attendance": analytics_data["attendance"],
            "timeTrends": {
                "weekly": analytics_data["timeTrends"]["weekly"],
                "monthly": analytics_data["timeTrends"]["monthly"]
            },
            "role": user_role
        }
        
        # Calculate chip values from backend data (deterministic)
        total_tickets = analytics_data["tickets"]["total"]
        overdue_tickets = analytics_data["tickets"]["overdue"]
        completed_tickets = analytics_data["tickets"]["completed"]
        
        # Calculate ratios
        overdue_ratio = (overdue_tickets / total_tickets) if total_tickets > 0 else 0.0
        completion_rate = (completed_tickets / total_tickets) if total_tickets > 0 else 0.0
        
        # Risk Level: Based on overdue ratio
        if total_tickets > 0:
            if overdue_ratio > 0.2:
                risk_level_value = "HIGH"
            elif overdue_ratio > 0.1:
                risk_level_value = "MEDIUM"
            else:
                risk_level_value = "LOW"
        else:
            risk_level_value = "LOW"
        
        # Trend Direction: Based on weekly trends
        weekly_trends = analytics_data["timeTrends"]["weekly"]
        if len(weekly_trends) >= 2:
            recent_completed = sum([t["completed"] for t in weekly_trends[-3:]])
            earlier_completed = sum([t["completed"] for t in weekly_trends[:max(1, len(weekly_trends)-3)]])
            if recent_completed > earlier_completed * 1.1:
                trend_direction_value = "UP"
            elif recent_completed < earlier_completed * 0.9:
                trend_direction_value = "DOWN"
            else:
                trend_direction_value = "STABLE"
        else:
            trend_direction_value = "STABLE"
        
        # Workload Balance: Based on distribution variance
        workload_dist = analytics_data["workload"]["distribution"]
        if len(workload_dist) > 1:
            ticket_counts = [w["ticketCount"] for w in workload_dist]
            avg_count = sum(ticket_counts) / len(ticket_counts)
            max_count = max(ticket_counts)
            if max_count > avg_count * 2:
                workload_balance_value = "UNBALANCED"
            elif max_count > avg_count * 1.5:
                workload_balance_value = "MODERATE"
            else:
                workload_balance_value = "BALANCED"
        else:
            workload_balance_value = "BALANCED"
        
        # SLA Health: Based on completion rate and overdue
        if total_tickets > 0:
            if completion_rate > 0.8 and overdue_tickets == 0:
                sla_health_value = "EXCELLENT"
            elif completion_rate > 0.6 and overdue_ratio < 0.1:
                sla_health_value = "GOOD"
            elif completion_rate > 0.4:
                sla_health_value = "FAIR"
            else:
                sla_health_value = "POOR"
        else:
            sla_health_value = "GOOD"
        
        # Prepare graph data for frontend
        graph_data = {
            "completionTrend": {
                "type": "line",
                "data": [
                    {"period": t["day"], "created": t["created"], "completed": t["completed"]}
                    for t in weekly_trends[-7:]  # Last 7 days
                ],
                "title": "Completion Trend (7 Days)"
            },
            "statusDistribution": {
                "type": "donut",
                "data": analytics_data["tickets"]["byStatus"],
                "title": "Status Distribution"
            },
            "workloadDistribution": {
                "type": "bar",
                "data": workload_dist[:5],  # Top 5
                "title": "Top 5 Workload Distribution"
            }
        }
        
        # Calculate risks from data (deterministic)
        calculated_risks = []
        if overdue_tickets > 0:
            calculated_risks.append({
                "severity": "HIGH" if overdue_ratio > 0.2 else "MEDIUM",
                "metric": "Overdue Tickets",
                "value": str(overdue_tickets),
                "threshold": "0"
            })
        if total_tickets > 0 and completion_rate < 0.5:
            calculated_risks.append({
                "severity": "MEDIUM",
                "metric": "Low Completion Rate",
                "value": f"{completion_rate*100:.1f}%",
                "threshold": "50%"
            })
        if workload_balance_value == "UNBALANCED" and len(workload_dist) > 0:
            max_workload = max([w["ticketCount"] for w in workload_dist])
            calculated_risks.append({
                "severity": "MEDIUM",
                "metric": "Workload Imbalance",
                "value": f"{max_workload} tickets",
                "threshold": "Balanced distribution"
            })
        
        # System prompt for Grok - now includes chip values and graph context
        system_prompt = """You are an AI analytics assistant for a task management system. 
Your role is to analyze provided metrics and generate INTERPRETATIONS and LABELS only.

CRITICAL RULES:
- NEVER invent or hallucinate numbers - only use metrics provided
- NEVER generate raw numbers - only interpret and provide insights
- You will receive calculated chip values (Risk Level, Trend, Workload, SLA) - provide LABELS and EXPLANATIONS
- For graphs, provide 1-2 line explanations of what the data shows
- For risks, explain WHY they matter, not WHAT they are (the backend provides the what)
- Be concise, professional, and executive-friendly

Return your response as JSON with this structure:
{
  "chips": {
    "riskLevel": {"label": "High Risk", "explanation": "Brief explanation"},
    "trendDirection": {"label": "Improving", "explanation": "Brief explanation"},
    "workloadBalance": {"label": "Balanced", "explanation": "Brief explanation"},
    "slaHealth": {"label": "Excellent", "explanation": "Brief explanation"}
  },
  "graphExplanations": {
    "completionTrend": "1-2 line explanation of the trend",
    "statusDistribution": "1-2 line explanation of status patterns",
    "workloadDistribution": "1-2 line explanation of workload patterns"
  },
  "riskExplanations": [
    {"metric": "Overdue Tickets", "explanation": "Why this matters"},
    {"metric": "Low Completion Rate", "explanation": "Why this matters"}
  ],
  "recommendation": {
    "title": "Short action title",
    "description": "One focused, actionable recommendation",
    "priority": "HIGH|MEDIUM|LOW"
  }
}"""
        
        # User prompt with metrics and calculated values
        user_prompt = f"""Analyze the following task management metrics for a {user_role}:

Metrics:
{json.dumps(metrics_for_llm, indent=2)}

Calculated Chip Values (provide labels and explanations):
- Risk Level: {risk_level_value} (overdue ratio: {overdue_ratio*100:.1f}% if tickets exist)
- Trend Direction: {trend_direction_value} (based on completion trends)
- Workload Balance: {workload_balance_value} (based on distribution variance)
- SLA Health: {sla_health_value} (completion rate: {completion_rate*100:.1f}% if tickets exist)

Calculated Risks (provide explanations for WHY they matter):
{json.dumps(calculated_risks, indent=2)}

Generate labels, explanations, and recommendations following the specified format."""
        
        # Call Grok API
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                response = await client.post(
                    settings.grok_api_url,
                    headers={
                        "Authorization": f"Bearer {settings.grok_api_key}",
                        "Content-Type": "application/json"
                    },
                    json={
                        "model": "grok-4-fast-reasoning",
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_prompt}
                        ],
                        "temperature": 0.7,
                        "max_tokens": 1000
                    }
                )
                
                if response.status_code != 200:
                    logger.error(f"Grok API error: {response.status_code} - {response.text}")
                    raise HTTPException(
                        status_code=500,
                        detail="Failed to generate AI insights"
                    )
                
                grok_response = response.json()
                content = grok_response.get("choices", [{}])[0].get("message", {}).get("content", "")
                
                # Parse JSON from response
                try:
                    insights_data = json.loads(content)
                except json.JSONDecodeError:
                    # If response is not JSON, try to extract JSON from markdown code blocks
                    import re
                    json_match = re.search(r'```json\s*(\{.*?\})\s*```', content, re.DOTALL)
                    if json_match:
                        insights_data = json.loads(json_match.group(1))
                    else:
                        # Fallback: create structured response
                        insights_data = {
                            "chips": {
                                "riskLevel": {"label": risk_level_value, "explanation": "Risk assessment"},
                                "trendDirection": {"label": trend_direction_value, "explanation": "Trend analysis"},
                                "workloadBalance": {"label": workload_balance_value, "explanation": "Workload assessment"},
                                "slaHealth": {"label": sla_health_value, "explanation": "SLA status"}
                            },
                            "graphExplanations": {
                                "completionTrend": "Analyzing completion trends",
                                "statusDistribution": "Reviewing status patterns",
                                "workloadDistribution": "Examining workload distribution"
                            },
                            "riskExplanations": [],
                            "recommendation": {
                                "title": "Review Metrics",
                                "description": "Please review your task management metrics",
                                "priority": "MEDIUM"
                            }
                        }
                
                # Merge backend-calculated values with LLM labels/explanations
                # Ensure chips have values from backend
                if "chips" not in insights_data:
                    insights_data["chips"] = {}
                
                insights_data["chips"]["riskLevel"] = insights_data["chips"].get("riskLevel", {})
                insights_data["chips"]["riskLevel"]["value"] = risk_level_value
                
                insights_data["chips"]["trendDirection"] = insights_data["chips"].get("trendDirection", {})
                insights_data["chips"]["trendDirection"]["value"] = trend_direction_value
                
                insights_data["chips"]["workloadBalance"] = insights_data["chips"].get("workloadBalance", {})
                insights_data["chips"]["workloadBalance"]["value"] = workload_balance_value
                
                insights_data["chips"]["slaHealth"] = insights_data["chips"].get("slaHealth", {})
                insights_data["chips"]["slaHealth"]["value"] = sla_health_value
                
                # Merge calculated risks with LLM explanations
                risk_explanations_map = {
                    r["metric"]: r.get("explanation", "") 
                    for r in insights_data.get("riskExplanations", [])
                }
                
                enriched_risks = []
                for risk in calculated_risks:
                    enriched_risks.append({
                        **risk,
                        "explanation": risk_explanations_map.get(risk["metric"], f"{risk['metric']} requires attention")
                    })
                
                result = {
                    "chips": insights_data.get("chips", {}),
                    "graphs": graph_data,
                    "graphExplanations": insights_data.get("graphExplanations", {}),
                    "risks": enriched_risks,
                    "recommendation": insights_data.get("recommendation", {
                        "title": "Review Metrics",
                        "description": "Please review your task management metrics",
                        "priority": "MEDIUM"
                    }),
                    "cached": False,
                    "timestamp": get_ist_now().isoformat()
                }
                
                # Cache the result
                redis = await get_redis()
                if redis:
                    try:
                        await redis.setex(
                            cache_key,
                            cache_ttl,
                            json.dumps(result)
                        )
                        logger.info(f"Cached AI insights for user {user_id}")
                    except Exception as e:
                        logger.warning(f"Error caching AI insights: {str(e)}")
                
                return result
                
        except httpx.TimeoutException:
            logger.error("Grok API timeout")
            raise HTTPException(
                status_code=504,
                detail="AI insights service timeout"
            )
        except Exception as e:
            logger.error(f"Error calling Grok API: {str(e)}", exc_info=True)
            raise HTTPException(
                status_code=500,
                detail=f"Failed to generate AI insights: {str(e)}"
            )
            
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting AI insights: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=500,
            detail=f"Failed to get AI insights: {str(e)}"
        )


@router.get("/ceo-dashboard")
async def get_ceo_dashboard(current_user: dict = Depends(get_current_user)):
    """
    Get comprehensive CEO-only analytics dashboard.
    
    STRICT ACCESS CONTROL: This endpoint is ONLY accessible to CEO role.
    All other roles will receive 403 Forbidden.
    
    Returns:
    - System Pulse (KPIs)
    - Department Intelligence
    - People Intelligence
    - Predictive Insights
    """
    try:
        # STRICT CEO-ONLY CHECK
        user_role = get_role_name(current_user)
        is_user_ceo = await is_ceo(current_user)
        
        if not is_user_ceo or user_role != "CEO":
            logger.warning(f"Non-CEO user {current_user.get('id')} (role: {user_role}) attempted to access CEO dashboard")
            raise HTTPException(
                status_code=403,
                detail="Access denied. CEO role required."
            )
        
        # Import service
        from app.services.ceo_analytics_service import CEOAnalyticsService
        
        # Get all analytics
        analytics = await CEOAnalyticsService.get_all_analytics()
        
        return {
            "success": True,
            "data": analytics,
            "timestamp": get_ist_now().isoformat()
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting CEO dashboard: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=500,
            detail=f"Failed to get CEO dashboard: {str(e)}"
        )


@router.get("/ceo-insights")
async def get_ceo_ai_insights(
    force_refresh: Optional[bool] = Query(None, description="Force refresh AI insights (bypass cache)"),
    current_user: dict = Depends(get_current_user)
):
    """
    Get AI-generated executive insights for CEO dashboard.
    
    STRICT ACCESS CONTROL: This endpoint is ONLY accessible to CEO role.
    
    This endpoint:
    - Computes all metrics using backend services
    - Sends metrics to LLM for explanations only (never calculations)
    - Returns executive summary, risk explanations, and recommendations
    """
    try:
        # STRICT CEO-ONLY CHECK
        user_role = get_role_name(current_user)
        is_user_ceo = await is_ceo(current_user)
        
        if not is_user_ceo or user_role != "CEO":
            logger.warning(f"Non-CEO user {current_user.get('id')} (role: {user_role}) attempted to access CEO insights")
            raise HTTPException(
                status_code=403,
                detail="Access denied. CEO role required."
            )
        
        settings = get_settings()
        user_id = current_user.get("id")
        
        # Handle force_refresh parameter
        force_refresh_bool = force_refresh if force_refresh is not None else False
        
        # Check if Grok API key is configured
        if not settings.grok_api_key:
            logger.warning("Grok API key not configured - returning fallback message")
            return {
                "executiveSummary": "AI insights are not configured. Please contact your administrator.",
                "keyRisks": [],
                "recommendedActions": [],
                "departmentInsights": {},
                "peopleInsights": {},
                "cached": False,
                "timestamp": get_ist_now().isoformat()
            }
        
        # Create cache key
        cache_key = make_cache_key("ceo_insights", user_id, "CEO")
        cache_ttl = 21600  # 6 hours
        
        # Check cache first (unless force refresh)
        if not force_refresh_bool:
            redis = await get_redis()
            if redis:
                try:
                    cached_data = await redis.get(cache_key)
                    if cached_data:
                        logger.info(f"Returning cached CEO insights for user {user_id}")
                        return json.loads(cached_data)
                except Exception as e:
                    logger.warning(f"Error reading from cache: {str(e)}")
        
        # Get analytics data
        from app.services.ceo_analytics_service import CEOAnalyticsService
        analytics = await CEOAnalyticsService.get_all_analytics()
        
        # Prepare metrics for LLM (ONLY for explanations, not calculations)
        metrics_for_llm = {
            "systemPulse": analytics["systemPulse"],
            "departmentIntelligence": analytics["departmentIntelligence"],
            "peopleIntelligence": {
                "overloadedCount": len(analytics["peopleIntelligence"]["overloaded"]),
                "underutilizedCount": len(analytics["peopleIntelligence"]["underutilized"]),
                "silentOverloadsCount": len(analytics["peopleIntelligence"]["silentOverloads"]),
                "statistics": analytics["peopleIntelligence"]["statistics"]
            },
            "predictiveInsights": analytics["predictiveInsights"]
        }
        
        # System prompt for Grok
        system_prompt = """You are an AI executive assistant for a task management system CEO dashboard.
Your role is to analyze provided metrics and generate INTERPRETATIONS, EXPLANATIONS, and RECOMMENDATIONS only.

CRITICAL RULES:
- NEVER invent or hallucinate numbers - only use metrics provided
- NEVER generate raw numbers - only interpret and provide insights
- You will receive calculated metrics - provide LABELS, EXPLANATIONS, and RECOMMENDATIONS
- Be concise, professional, and executive-friendly
- Focus on actionable insights and risks
- Explain WHY things matter, not just WHAT they are

Return your response as JSON with this structure:
{
  "executiveSummary": "2-3 sentence overview of system health, key risks, and one recommended action",
  "keyRisks": [
    {
      "title": "Risk title",
      "severity": "HIGH|MEDIUM|LOW",
      "description": "Why this matters and what it means",
      "impact": "What could happen if not addressed"
    }
  ],
  "recommendedActions": [
    {
      "title": "Action title",
      "priority": "HIGH|MEDIUM|LOW",
      "description": "What to do and why",
      "department": "Department name if applicable"
    }
  ],
  "departmentInsights": {
    "departmentName": {
      "bottleneckReason": "Why this department is a bottleneck",
      "healthStatus": "HEALTHY|WARNING|CRITICAL",
      "recommendation": "What to do about it"
    }
  },
  "peopleInsights": {
    "overloadedExplanation": "Why these people are overloaded and what it means",
    "underutilizedExplanation": "Why these people are underutilized and opportunity",
    "rebalancingSuggestions": "Specific suggestions for rebalancing workload"
  }
}"""
        
        # User prompt with metrics
        user_prompt = f"""Analyze the following CEO dashboard metrics and provide executive insights:

Metrics:
{json.dumps(metrics_for_llm, indent=2)}

Generate executive summary, key risks, recommended actions, department insights, and people insights following the specified format."""
        
        # Call Grok API
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                response = await client.post(
                    settings.grok_api_url,
                    headers={
                        "Authorization": f"Bearer {settings.grok_api_key}",
                        "Content-Type": "application/json"
                    },
                    json={
                        "model": "grok-4-fast-reasoning",
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_prompt}
                        ],
                        "temperature": 0.7,
                        "max_tokens": 2000
                    }
                )
                
                if response.status_code != 200:
                    logger.error(f"Grok API error: {response.status_code} - {response.text}")
                    raise HTTPException(
                        status_code=500,
                        detail="Failed to generate AI insights"
                    )
                
                grok_response = response.json()
                content = grok_response.get("choices", [{}])[0].get("message", {}).get("content", "")
                
                # Parse JSON from response
                try:
                    insights_data = json.loads(content)
                except json.JSONDecodeError:
                    # Try to extract JSON from markdown code blocks
                    import re
                    json_match = re.search(r'```json\s*(\{.*?\})\s*```', content, re.DOTALL)
                    if json_match:
                        insights_data = json.loads(json_match.group(1))
                    else:
                        # Fallback: create structured response
                        insights_data = {
                            "executiveSummary": "System is operational. Review metrics for detailed insights.",
                            "keyRisks": [],
                            "recommendedActions": [],
                            "departmentInsights": {},
                            "peopleInsights": {}
                        }
                
                result = {
                    **insights_data,
                    "cached": False,
                    "timestamp": get_ist_now().isoformat()
                }
                
                # Cache the result
                redis = await get_redis()
                if redis:
                    try:
                        await redis.setex(
                            cache_key,
                            cache_ttl,
                            json.dumps(result)
                        )
                        logger.info(f"Cached CEO insights for user {user_id}")
                    except Exception as e:
                        logger.warning(f"Error caching CEO insights: {str(e)}")
                
                return result
                
        except httpx.TimeoutException:
            logger.error("Grok API timeout")
            raise HTTPException(
                status_code=504,
                detail="AI insights service timeout"
            )
        except Exception as e:
            logger.error(f"Error calling Grok API: {str(e)}", exc_info=True)
            raise HTTPException(
                status_code=500,
                detail=f"Failed to generate AI insights: {str(e)}"
            )
            
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting CEO insights: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=500,
            detail=f"Failed to get CEO insights: {str(e)}"
        )
