"""
CEO Analytics Service

This service computes comprehensive executive-level analytics for the CEO dashboard.
All metrics are calculated deterministically using SQL queries.

CRITICAL: This service ONLY computes metrics. LLM integration is separate and only
provides explanations, not calculations.
"""
import asyncio
from typing import Dict, List, Optional
from datetime import datetime, timedelta
from app.db_helper import DBHelper
from app.logger import logger
from app.utils.timezone import get_ist_now, to_naive


class CEOAnalyticsService:
    """Service for computing CEO-level analytics"""
    
    @staticmethod
    async def get_system_pulse() -> Dict:
        """
        Compute System Pulse KPIs:
        - Total tickets
        - Open vs Closed trend
        - SLA health score
        - Overdue risk indicator
        - Workload balance index
        """
        try:
            # Total tickets
            total_query = "SELECT COUNT(*)::int as total FROM tickets"
            total_result = await DBHelper.query_raw(total_query)
            total_tickets = total_result[0]["total"] if total_result else 0
            
            # Open vs Closed
            status_query = """
                SELECT 
                    status,
                    COUNT(*)::int as count
                FROM tickets
                GROUP BY status
            """
            status_data = await DBHelper.query_raw(status_query)
            status_map = {s["status"]: s["count"] for s in status_data}
            
            open_tickets = sum([
                status_map.get("OPEN", 0),
                status_map.get("IN_PROGRESS", 0),
                status_map.get("PENDING", 0),
                status_map.get("REVIEW", 0),
            ])
            closed_tickets = status_map.get("COMPLETED", 0)
            
            # Overdue tickets
            overdue_query = """
                SELECT COUNT(*)::int as count
                FROM tickets
                WHERE "is_overdue" = true
            """
            overdue_result = await DBHelper.query_raw(overdue_query)
            overdue_count = overdue_result[0]["count"] if overdue_result else 0
            
            # SLA Health Score (0-100)
            # Based on: completion rate, overdue ratio, average resolution time
            if total_tickets > 0:
                completion_rate = (closed_tickets / total_tickets) * 100
                overdue_ratio = (overdue_count / total_tickets) * 100
                
                # Average resolution time (in hours) for completed tickets
                resolution_time_query = """
                    SELECT 
                        AVG(EXTRACT(EPOCH FROM ("updatedAt" - "createdAt")) / 3600)::float as avg_hours
                    FROM tickets
                    WHERE status = 'COMPLETED' 
                    AND "updatedAt" IS NOT NULL 
                    AND "createdAt" IS NOT NULL
                """
                resolution_result = await DBHelper.query_raw(resolution_time_query)
                avg_resolution_hours = resolution_result[0].get("avg_hours", 0) if resolution_result else 0
                
                # SLA Health: Higher completion, lower overdue, reasonable resolution time
                sla_score = min(100, max(0, 
                    (completion_rate * 0.5) +  # 50% weight on completion
                    ((100 - min(overdue_ratio * 2, 100)) * 0.3) +  # 30% weight on low overdue
                    ((100 - min(avg_resolution_hours / 10, 100)) * 0.2)  # 20% weight on fast resolution
                ))
            else:
                sla_score = 100  # No tickets = perfect health
            
            # Workload Balance Index (0-100)
            # Measures how evenly tickets are distributed across users
            workload_query = """
                SELECT 
                    COUNT(DISTINCT "assigned_user_id")::int as assigned_users,
                    COUNT(*)::int as total_assigned
                FROM tickets
                WHERE "assigned_user_id" IS NOT NULL
            """
            workload_result = await DBHelper.query_raw(workload_query)
            assigned_users = workload_result[0].get("assigned_users", 0) if workload_result else 0
            total_assigned = workload_result[0].get("total_assigned", 0) if workload_result else 0
            
            if assigned_users > 0 and total_assigned > 0:
                avg_per_user = total_assigned / assigned_users
                
                # Get variance in workload distribution
                variance_query = """
                    SELECT 
                        "assigned_user_id",
                        COUNT(*)::int as ticket_count
                    FROM tickets
                    WHERE "assigned_user_id" IS NOT NULL
                    GROUP BY "assigned_user_id"
                """
                variance_data = await DBHelper.query_raw(variance_query)
                ticket_counts = [v["ticket_count"] for v in variance_data]
                
                if len(ticket_counts) > 1:
                    # Calculate coefficient of variation (lower = more balanced)
                    mean = sum(ticket_counts) / len(ticket_counts)
                    variance = sum((x - mean) ** 2 for x in ticket_counts) / len(ticket_counts)
                    std_dev = variance ** 0.5
                    cv = (std_dev / mean) if mean > 0 else 0
                    # Convert to 0-100 scale (lower CV = higher balance)
                    balance_index = max(0, min(100, 100 - (cv * 100)))
                else:
                    balance_index = 100  # Single user = perfectly balanced (by definition)
            else:
                balance_index = 100  # No assignments = balanced
            
            return {
                "totalTickets": total_tickets,
                "openTickets": open_tickets,
                "closedTickets": closed_tickets,
                "overdueCount": overdue_count,
                "slaHealthScore": round(sla_score, 1),
                "workloadBalanceIndex": round(balance_index, 1),
                "completionRate": round((closed_tickets / total_tickets * 100) if total_tickets > 0 else 0, 1),
                "overdueRatio": round((overdue_count / total_tickets * 100) if total_tickets > 0 else 0, 1)
            }
        except Exception as e:
            logger.error(f"Error computing system pulse: {str(e)}", exc_info=True)
            return {
                "totalTickets": 0,
                "openTickets": 0,
                "closedTickets": 0,
                "overdueCount": 0,
                "slaHealthScore": 0,
                "workloadBalanceIndex": 0,
                "completionRate": 0,
                "overdueRatio": 0
            }
    
    @staticmethod
    async def get_department_intelligence() -> List[Dict]:
        """
        Compute Department Intelligence:
        - Active ticket count per department
        - Average resolution time
        - Backlog trend
        - Department health metrics
        """
        try:
            query = """
                SELECT 
                    d.id as department_id,
                    d.name as department_name,
                    COUNT(t.id) FILTER (WHERE t.status != 'COMPLETED')::int as active_tickets,
                    COUNT(t.id) FILTER (WHERE t.status = 'COMPLETED')::int as completed_tickets,
                    COUNT(t.id) FILTER (WHERE t."is_overdue" = true)::int as overdue_tickets,
                    COUNT(t.id)::int as total_tickets,
                    AVG(EXTRACT(EPOCH FROM (t."updatedAt" - t."createdAt")) / 3600) 
                        FILTER (WHERE t.status = 'COMPLETED' AND t."updatedAt" IS NOT NULL)::float as avg_resolution_hours,
                    COUNT(DISTINCT t."assigned_user_id") FILTER (WHERE t."assigned_user_id" IS NOT NULL)::int as active_assignees
                FROM departments d
                LEFT JOIN tickets t ON t."department_id" = d.id
                GROUP BY d.id, d.name
                HAVING COUNT(t.id) > 0
                ORDER BY active_tickets DESC
            """
            dept_data = await DBHelper.query_raw(query)
            
            # Get backlog trend (tickets created in last 7 days vs completed)
            now = get_ist_now()
            week_ago = now - timedelta(days=7)
            
            departments = []
            for dept in dept_data:
                dept_id = dept["department_id"]
                
                # Backlog trend
                trend_query = """
                    SELECT 
                        COUNT(*) FILTER (WHERE "createdAt" >= $1)::int as created_this_week,
                        COUNT(*) FILTER (WHERE status = 'COMPLETED' AND "updatedAt" >= $1)::int as completed_this_week
                    FROM tickets
                    WHERE "department_id" = $2
                """
                trend_result = await DBHelper.query_raw(trend_query, to_naive(week_ago), dept_id)
                trend = trend_result[0] if trend_result else {"created_this_week": 0, "completed_this_week": 0}
                
                total = dept.get("total_tickets", 0)
                active = dept.get("active_tickets", 0)
                completed = dept.get("completed_tickets", 0)
                
                departments.append({
                    "departmentId": dept_id,
                    "departmentName": dept["department_name"],
                    "activeTicketCount": active,
                    "completedTicketCount": completed,
                    "overdueTicketCount": dept.get("overdue_tickets", 0),
                    "totalTicketCount": total,
                    "averageResolutionHours": round(dept.get("avg_resolution_hours", 0) or 0, 1),
                    "activeAssignees": dept.get("active_assignees", 0),
                    "backlogTrend": {
                        "createdThisWeek": trend.get("created_this_week", 0),
                        "completedThisWeek": trend.get("completed_this_week", 0),
                        "netChange": trend.get("created_this_week", 0) - trend.get("completed_this_week", 0)
                    },
                    "completionRate": round((completed / total * 100) if total > 0 else 0, 1),
                    "overdueRatio": round((dept.get("overdue_tickets", 0) / total * 100) if total > 0 else 0, 1)
                })
            
            return departments
        except Exception as e:
            logger.error(f"Error computing department intelligence: {str(e)}", exc_info=True)
            return []
    
    @staticmethod
    async def get_people_intelligence() -> Dict:
        """
        Compute People Intelligence:
        - Overloaded employees
        - Silent overloads (high workload, low visibility)
        - Underutilized team members
        - Workload distribution
        """
        try:
            # Get workload per user
            workload_query = """
                SELECT 
                    u.id as user_id,
                    u."firstName" || ' ' || u."lastName" as name,
                    u.email,
                    d.name as department_name,
                    COUNT(t.id) FILTER (WHERE t.status != 'COMPLETED')::int as active_tickets,
                    COUNT(t.id) FILTER (WHERE t.status = 'COMPLETED')::int as completed_tickets,
                    COUNT(t.id) FILTER (WHERE t."is_overdue" = true)::int as overdue_tickets,
                    COUNT(t.id)::int as total_assigned,
                    AVG(EXTRACT(EPOCH FROM (t."updatedAt" - t."createdAt")) / 3600) 
                        FILTER (WHERE t.status = 'COMPLETED' AND t."updatedAt" IS NOT NULL)::float as avg_resolution_hours
                FROM users u
                LEFT JOIN tickets t ON t."assigned_user_id" = u.id OR t."current_assignee" = u.id
                LEFT JOIN departments d ON u."department_id" = d.id
                WHERE u.id IS NOT NULL
                GROUP BY u.id, u."firstName", u."lastName", u.email, d.name
                HAVING COUNT(t.id) > 0
                ORDER BY active_tickets DESC
            """
            workload_data = await DBHelper.query_raw(workload_query)
            
            if not workload_data:
                return {
                    "overloaded": [],
                    "underutilized": [],
                    "silentOverloads": [],
                    "workloadDistribution": []
                }
            
            # Calculate statistics
            active_counts = [w["active_tickets"] for w in workload_data]
            avg_active = sum(active_counts) / len(active_counts) if active_counts else 0
            max_active = max(active_counts) if active_counts else 0
            
            # Thresholds
            overload_threshold = avg_active * 1.5  # 50% above average
            underutilized_threshold = avg_active * 0.5  # 50% below average
            critical_overload = avg_active * 2  # 2x average = critical
            
            overloaded = []
            underutilized = []
            silent_overloads = []
            
            for user in workload_data:
                active = user.get("active_tickets", 0)
                overdue = user.get("overdue_tickets", 0)
                total = user.get("total_assigned", 0)
                completed = user.get("completed_tickets", 0)
                
                user_info = {
                    "userId": user["user_id"],
                    "name": user["name"],
                    "email": user["email"],
                    "departmentName": user.get("department_name", "Unknown"),
                    "activeTicketCount": active,
                    "overdueTicketCount": overdue,
                    "totalTicketCount": total,
                    "completedTicketCount": completed,
                    "averageResolutionHours": round(user.get("avg_resolution_hours", 0) or 0, 1),
                    "workloadRatio": round((active / avg_active) if avg_active > 0 else 0, 2)
                }
                
                # Overloaded: High active tickets
                if active >= overload_threshold:
                    if active >= critical_overload:
                        user_info["severity"] = "CRITICAL"
                    else:
                        user_info["severity"] = "HIGH"
                    overloaded.append(user_info)
                
                # Silent overload: High workload but low visibility (many tickets, few completed recently)
                # This indicates someone who is taking on work but not completing it
                if active >= overload_threshold and completed < avg_active * 0.5:
                    silent_overloads.append({
                        **user_info,
                        "reason": "High active tickets but low completion rate"
                    })
                
                # Underutilized: Low active tickets
                if active <= underutilized_threshold and total > 0:  # Has been assigned but now low
                    underutilized.append(user_info)
            
            return {
                "overloaded": overloaded[:10],  # Top 10
                "underutilized": underutilized[:10],
                "silentOverloads": silent_overloads[:10],
                "workloadDistribution": [
                    {
                        "userId": w["user_id"],
                        "name": w["name"],
                        "departmentName": w.get("department_name", "Unknown"),
                        "activeTicketCount": w.get("active_tickets", 0),
                        "totalTicketCount": w.get("total_assigned", 0)
                    }
                    for w in workload_data[:20]  # Top 20
                ],
                "statistics": {
                    "averageActiveTickets": round(avg_active, 1),
                    "maxActiveTickets": max_active,
                    "totalUsersWithTickets": len(workload_data)
                }
            }
        except Exception as e:
            logger.error(f"Error computing people intelligence: {str(e)}", exc_info=True)
            return {
                "overloaded": [],
                "underutilized": [],
                "silentOverloads": [],
                "workloadDistribution": [],
                "statistics": {
                    "averageActiveTickets": 0,
                    "maxActiveTickets": 0,
                    "totalUsersWithTickets": 0
                }
            }
    
    @staticmethod
    async def get_predictive_insights() -> Dict:
        """
        Compute Predictive Insights based on trends:
        - SLA breach probability
        - Capacity risks
        - Upcoming workload spikes
        """
        try:
            now = get_ist_now()
            week_ago = now - timedelta(days=7)
            month_ago = now - timedelta(days=30)
            
            # Convert to naive datetimes for PostgreSQL
            week_ago_naive = to_naive(week_ago)
            month_ago_naive = to_naive(month_ago)
            
            # Get trend data
            trend_query = """
                SELECT 
                    DATE("createdAt") as day,
                    COUNT(*) FILTER (WHERE "createdAt" >= $1)::int as created_count,
                    COUNT(*) FILTER (WHERE status = 'COMPLETED' AND "updatedAt" >= $1)::int as completed_count,
                    COUNT(*) FILTER (WHERE "is_overdue" = true)::int as overdue_count
                FROM tickets
                WHERE "createdAt" >= $2
                GROUP BY DATE("createdAt")
                ORDER BY day DESC
                LIMIT 30
            """
            trend_data = await DBHelper.query_raw(trend_query, week_ago_naive, month_ago_naive)
            
            # Calculate rates
            if trend_data:
                recent_created = sum([t["created_count"] for t in trend_data[:7]])  # Last 7 days
                recent_completed = sum([t["completed_count"] for t in trend_data[:7]])
                recent_overdue = sum([t["overdue_count"] for t in trend_data[:7]])
                
                earlier_created = sum([t["created_count"] for t in trend_data[7:14]]) if len(trend_data) > 7 else 0
                earlier_completed = sum([t["completed_count"] for t in trend_data[7:14]]) if len(trend_data) > 7 else 0
                
                # Creation rate trend
                creation_rate_change = ((recent_created - earlier_created) / earlier_created * 100) if earlier_created > 0 else 0
                
                # Completion rate trend
                completion_rate_change = ((recent_completed - earlier_completed) / earlier_completed * 100) if earlier_completed > 0 else 0
                
                # Net flow (creation - completion)
                net_flow = recent_created - recent_completed
                
                # SLA Breach Probability
                # Based on: overdue trend, completion rate vs creation rate
                if recent_created > 0:
                    completion_ratio = recent_completed / recent_created
                    if completion_ratio < 0.8:  # Completing less than 80% of created tickets
                        sla_breach_probability = min(100, max(0, (1 - completion_ratio) * 100))
                    else:
                        sla_breach_probability = max(0, (recent_overdue / recent_created) * 100)
                else:
                    sla_breach_probability = 0
                
                # Capacity Risk
                # If creation rate is increasing faster than completion rate
                if creation_rate_change > completion_rate_change + 10:  # 10% gap
                    capacity_risk = "HIGH"
                elif creation_rate_change > completion_rate_change:
                    capacity_risk = "MEDIUM"
                else:
                    capacity_risk = "LOW"
                
                # Workload Spike Prediction
                # Based on creation trend
                if creation_rate_change > 20:  # 20% increase
                    workload_spike = "HIGH"
                    spike_days = 7  # Predict spike in next 7 days
                elif creation_rate_change > 10:
                    workload_spike = "MEDIUM"
                    spike_days = 14
                else:
                    workload_spike = "LOW"
                    spike_days = None
            else:
                creation_rate_change = 0
                completion_rate_change = 0
                net_flow = 0
                sla_breach_probability = 0
                capacity_risk = "LOW"
                workload_spike = "LOW"
                spike_days = None
            
            return {
                "slaBreachProbability": round(sla_breach_probability, 1),
                "capacityRisk": capacity_risk,
                "workloadSpikePrediction": workload_spike,
                "predictedSpikeDays": spike_days,
                "trends": {
                    "creationRateChange": round(creation_rate_change, 1),
                    "completionRateChange": round(completion_rate_change, 1),
                    "netFlow": net_flow,
                    "recentCreated": recent_created if trend_data else 0,
                    "recentCompleted": recent_completed if trend_data else 0
                }
            }
        except Exception as e:
            logger.error(f"Error computing predictive insights: {str(e)}", exc_info=True)
            return {
                "slaBreachProbability": 0,
                "capacityRisk": "LOW",
                "workloadSpikePrediction": "LOW",
                "predictedSpikeDays": None,
                "trends": {
                    "creationRateChange": 0,
                    "completionRateChange": 0,
                    "netFlow": 0,
                    "recentCreated": 0,
                    "recentCompleted": 0
                }
            }
    
    @staticmethod
    async def get_all_analytics() -> Dict:
        """Get all CEO analytics in one call"""
        try:
            system_pulse, dept_intelligence, people_intelligence, predictive = await asyncio.gather(
                CEOAnalyticsService.get_system_pulse(),
                CEOAnalyticsService.get_department_intelligence(),
                CEOAnalyticsService.get_people_intelligence(),
                CEOAnalyticsService.get_predictive_insights()
            )
            
            return {
                "systemPulse": system_pulse,
                "departmentIntelligence": dept_intelligence,
                "peopleIntelligence": people_intelligence,
                "predictiveInsights": predictive,
                "timestamp": get_ist_now().isoformat()
            }
        except Exception as e:
            logger.error(f"Error getting all CEO analytics: {str(e)}", exc_info=True)
            raise

