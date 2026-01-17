"""
Priority Automation Engine

SINGLE SOURCE OF TRUTH for all severity/priority calculations.
This service MUST be the ONLY place where ticket severity is computed.

Design Principles:
1. Severity is ALWAYS system-derived (except authorized manual overrides)
2. Calculation is based on Impact + Urgency + Context
3. Hard rules override scoring engine
4. All calculations are explainable and auditable
5. No silent changes - everything is logged

⚠️ CRITICAL: Do NOT bypass this engine. All ticket creation/update flows
   that affect priority MUST call this service.
"""

from enum import Enum
from typing import Dict, Optional, Tuple
from app.logger import logger


class Impact(str, Enum):
    """Business impact levels"""
    SERVICE_DOWN = "SERVICE_DOWN"           # Critical - service unavailable
    MULTIPLE_USERS = "MULTIPLE_USERS"       # High - multiple users affected
    SINGLE_USER = "SINGLE_USER"             # Medium - one user affected
    INFORMATIONAL = "INFORMATIONAL"         # Low - informational/enhancement


class Urgency(str, Enum):
    """Time sensitivity levels"""
    IMMEDIATE = "IMMEDIATE"                 # Needs immediate attention
    HIGH = "HIGH"                           # Needs attention today
    NORMAL = "NORMAL"                       # Can wait a few days
    LOW = "LOW"                             # Can wait indefinitely


class SeveritySource(str, Enum):
    """How severity was determined"""
    SYSTEM = "SYSTEM"                       # Scoring engine
    RULE_ENGINE = "RULE_ENGINE"             # Hard rule matched
    MANUAL_OVERRIDE = "MANUAL_OVERRIDE"     # Authorized user override


class Severity(str, Enum):
    """Priority levels"""
    P1 = "P1"  # Critical
    P2 = "P2"  # High
    P3 = "P3"  # Medium
    P4 = "P4"  # Low


# ============================================================================
# CONFIGURATION - Adjust these values to tune the priority engine
# ============================================================================

# Impact scores
IMPACT_SCORES = {
    Impact.SERVICE_DOWN: 50,
    Impact.MULTIPLE_USERS: 30,
    Impact.SINGLE_USER: 10,
    Impact.INFORMATIONAL: 5,
}

# Urgency scores
URGENCY_SCORES = {
    Urgency.IMMEDIATE: 40,
    Urgency.HIGH: 25,
    Urgency.NORMAL: 10,
    Urgency.LOW: 5,
}

# Context modifiers (additive)
CONTEXT_PRODUCTION_DEPT = 15  # Production environment tickets get priority boost
CONTEXT_OFF_HOURS = 5         # Off-hours tickets might need special attention
CONTEXT_VIP_REPORTER = 10     # VIP users get priority boost
CONTEXT_SECURITY = 20         # Security-related tickets get priority boost
CONTEXT_REOPENED = 10         # Reopened tickets get priority boost

# Severity thresholds (inclusive)
SEVERITY_THRESHOLDS = {
    Severity.P1: 80,  # >= 80 points = P1
    Severity.P2: 55,  # >= 55 points = P2
    Severity.P3: 30,  # >= 30 points = P3
    Severity.P4: 0,   # < 30 points = P4
}

# SLA Configuration (minutes for response / hours for resolution)
SLA_CONFIG = {
    Severity.P1: {
        "response_minutes": 15,
        "resolution_hours": 4,
        "description": "Critical - Immediate response required"
    },
    Severity.P2: {
        "response_minutes": 60,
        "resolution_hours": 24,
        "description": "High - Response within 1 hour"
    },
    Severity.P3: {
        "response_minutes": 240,
        "resolution_hours": 72,
        "description": "Medium - Response within 4 hours"
    },
    Severity.P4: {
        "response_minutes": None,  # Best effort
        "resolution_hours": None,  # Best effort
        "description": "Low - Best effort"
    },
}


# ============================================================================
# HARD RULES LAYER - These rules OVERRIDE the scoring engine
# ============================================================================

def apply_hard_rules(
    impact: Impact,
    urgency: Urgency,
    context: Optional[Dict] = None
) -> Optional[Tuple[Severity, str, SeveritySource]]:
    """
    Hard rules that OVERRIDE scoring engine.
    
    Returns:
        Tuple of (severity, reason, source) if a rule matches, None otherwise
    """
    context = context or {}
    
    # Rule 1: SERVICE_DOWN = Always P1
    if impact == Impact.SERVICE_DOWN:
        return (
            Severity.P1,
            "Service outage detected - critical priority assigned",
            SeveritySource.RULE_ENGINE
        )
    
    # Rule 2: SECURITY incident = Always P1
    if context.get("is_security_incident"):
        return (
            Severity.P1,
            "Security incident - critical priority assigned",
            SeveritySource.RULE_ENGINE
        )
    
    # Rule 3: Production + MULTIPLE_USERS + IMMEDIATE = P1
    if (
        context.get("is_production_dept") and
        impact == Impact.MULTIPLE_USERS and
        urgency == Urgency.IMMEDIATE
    ):
        return (
            Severity.P1,
            "Production environment with multiple users affected immediately - critical priority",
            SeveritySource.RULE_ENGINE
        )
    
    # Rule 4: Data breach or data loss = P1
    if context.get("involves_data_breach") or context.get("involves_data_loss"):
        return (
            Severity.P1,
            "Data breach or data loss detected - critical priority assigned",
            SeveritySource.RULE_ENGINE
        )
    
    # No hard rule matched
    return None


# ============================================================================
# SCORING ENGINE - Calculates priority based on impact + urgency + context
# ============================================================================

def calculate_priority_score(
    impact: Impact,
    urgency: Urgency,
    context: Optional[Dict] = None
) -> Tuple[int, str]:
    """
    Calculate numeric priority score based on impact, urgency, and context.
    
    Args:
        impact: Business impact level
        urgency: Time sensitivity level
        context: Optional context modifiers (dict with boolean flags)
    
    Returns:
        Tuple of (score, breakdown_explanation)
    """
    context = context or {}
    
    # Base scores
    impact_score = IMPACT_SCORES.get(impact, 0)
    urgency_score = URGENCY_SCORES.get(urgency, 0)
    
    # Context modifiers
    context_score = 0
    context_reasons = []
    
    if context.get("is_production_dept"):
        context_score += CONTEXT_PRODUCTION_DEPT
        context_reasons.append("Production environment (+15)")
    
    if context.get("is_off_hours"):
        context_score += CONTEXT_OFF_HOURS
        context_reasons.append("Off-hours ticket (+5)")
    
    if context.get("is_vip_reporter"):
        context_score += CONTEXT_VIP_REPORTER
        context_reasons.append("VIP user (+10)")
    
    if context.get("is_security_related"):
        context_score += CONTEXT_SECURITY
        context_reasons.append("Security-related (+20)")
    
    if context.get("is_reopened"):
        context_score += CONTEXT_REOPENED
        context_reasons.append("Reopened ticket (+10)")
    
    # Total score
    total_score = impact_score + urgency_score + context_score
    
    # Build explanation
    breakdown = f"Impact: {impact.value} ({impact_score}), Urgency: {urgency.value} ({urgency_score})"
    if context_reasons:
        breakdown += f", Context: {', '.join(context_reasons)}"
    breakdown += f" = Total: {total_score}"
    
    return total_score, breakdown


def score_to_severity(score: int) -> Severity:
    """Convert numeric score to severity level"""
    if score >= SEVERITY_THRESHOLDS[Severity.P1]:
        return Severity.P1
    elif score >= SEVERITY_THRESHOLDS[Severity.P2]:
        return Severity.P2
    elif score >= SEVERITY_THRESHOLDS[Severity.P3]:
        return Severity.P3
    else:
        return Severity.P4


# ============================================================================
# MAIN API - Single entry point for all priority calculations
# ============================================================================

def calculate_ticket_priority(
    impact: str,
    urgency: str,
    context: Optional[Dict] = None
) -> Dict:
    """
    MAIN ENTRY POINT for all priority calculations.
    
    This is the ONLY function that should be called from outside this module.
    
    Args:
        impact: Impact level (SERVICE_DOWN, MULTIPLE_USERS, SINGLE_USER, INFORMATIONAL)
        urgency: Urgency level (IMMEDIATE, HIGH, NORMAL, LOW)
        context: Optional context dict with flags:
            - is_production_dept: bool
            - is_security_incident: bool
            - is_security_related: bool
            - is_off_hours: bool
            - is_vip_reporter: bool
            - is_reopened: bool
            - involves_data_breach: bool
            - involves_data_loss: bool
            - department_code: str (optional)
            - ticket_type: str (optional)
    
    Returns:
        Dict with:
            - severity: str (P1, P2, P3, P4)
            - severity_source: str (SYSTEM, RULE_ENGINE, MANUAL_OVERRIDE)
            - severity_reason: str (human-readable explanation)
            - severity_score: int (numeric score for transparency)
            - sla_response_minutes: int | None
            - sla_resolution_hours: int | None
    """
    try:
        # Convert strings to enums
        impact_enum = Impact(impact.upper() if isinstance(impact, str) else impact)
        urgency_enum = Urgency(urgency.upper() if isinstance(urgency, str) else urgency)
    except ValueError as e:
        logger.error(f"Invalid impact or urgency value: {e}")
        # Fallback to safe defaults
        impact_enum = Impact.INFORMATIONAL
        urgency_enum = Urgency.NORMAL
    
    context = context or {}
    
    # LAYER 1: Check hard rules first
    hard_rule_result = apply_hard_rules(impact_enum, urgency_enum, context)
    if hard_rule_result:
        severity, reason, source = hard_rule_result
        # For hard rules, we still calculate score for transparency
        score, _ = calculate_priority_score(impact_enum, urgency_enum, context)
        
        logger.info(f"Priority assigned via hard rule: {severity.value} - {reason}")
        
        return {
            "severity": severity.value,
            "severity_source": source.value,
            "severity_reason": reason,
            "severity_score": score,
            "sla_response_minutes": SLA_CONFIG[severity]["response_minutes"],
            "sla_resolution_hours": SLA_CONFIG[severity]["resolution_hours"],
        }
    
    # LAYER 2: Use scoring engine
    score, breakdown = calculate_priority_score(impact_enum, urgency_enum, context)
    severity = score_to_severity(score)
    
    reason = f"System-calculated priority based on scoring: {breakdown}"
    
    logger.info(f"Priority assigned via scoring engine: {severity.value} (score: {score})")
    
    return {
        "severity": severity.value,
        "severity_source": SeveritySource.SYSTEM.value,
        "severity_reason": reason,
        "severity_score": score,
        "sla_response_minutes": SLA_CONFIG[severity]["response_minutes"],
        "sla_resolution_hours": SLA_CONFIG[severity]["resolution_hours"],
    }


def get_sla_for_severity(severity: str) -> Dict:
    """
    Get SLA configuration for a given severity level.
    
    Args:
        severity: Severity level (P1, P2, P3, P4)
    
    Returns:
        Dict with SLA configuration
    """
    try:
        severity_enum = Severity(severity.upper() if isinstance(severity, str) else severity)
        return SLA_CONFIG[severity_enum]
    except (ValueError, KeyError):
        logger.error(f"Invalid severity value: {severity}")
        return SLA_CONFIG[Severity.P4]  # Fallback to P4


# ============================================================================
# VALIDATION HELPERS
# ============================================================================

def validate_manual_override(
    user_role: str,
    current_assignee_id: str,
    user_id: str,
    old_severity: str,
    new_severity: str
) -> Tuple[bool, str]:
    """
    Validate if a user is authorized to manually override severity.
    
    Args:
        user_role: User's role name
        current_assignee_id: ID of current ticket assignee
        user_id: ID of user attempting override
        old_severity: Current severity
        new_severity: Requested severity
    
    Returns:
        Tuple of (is_authorized, reason)
    """
    # Roles allowed to override
    AUTHORIZED_ROLES = {"admin", "ceo", "manager", "team_lead"}
    
    user_role_lower = user_role.lower() if user_role else ""
    
    # Check if user is authorized
    is_authorized = (
        user_role_lower in AUTHORIZED_ROLES or
        current_assignee_id == user_id  # Current assignee can override
    )
    
    if not is_authorized:
        return False, f"User role '{user_role}' is not authorized to override priority"
    
    # Prevent frivolous escalation
    severity_order = {Severity.P4.value: 1, Severity.P3.value: 2, Severity.P2.value: 3, Severity.P1.value: 4}
    
    old_level = severity_order.get(old_severity, 1)
    new_level = severity_order.get(new_severity, 1)
    
    # Warn if trying to escalate by more than 2 levels
    if new_level - old_level > 2:
        logger.warning(
            f"User {user_id} attempting to escalate from {old_severity} to {new_severity} "
            f"(+{new_level - old_level} levels)"
        )
    
    return True, "Authorized"


# ============================================================================
# CONTEXT HELPERS - Extract context from ticket data
# ============================================================================

def build_priority_context(ticket_data: Dict) -> Dict:
    """
    Build context dict from ticket data for priority calculation.
    
    Args:
        ticket_data: Ticket data dict (may include department, status, etc.)
    
    Returns:
        Context dict with boolean flags
    """
    context = {}
    
    # Check if production department
    department_code = ticket_data.get("departmentCode") or ticket_data.get("department_code") or ""
    if department_code:
        # Add production-related departments here
        production_depts = {"OPERATIONS", "DATABASE_ADMINISTRATOR", "ADMIN"}
        context["is_production_dept"] = department_code.upper() in production_depts
    
    # Check if reopened
    context["is_reopened"] = ticket_data.get("isReopened") or ticket_data.get("is_reopened") or False
    
    # Check if security-related
    title = (ticket_data.get("title") or "").lower()
    description = (ticket_data.get("description") or "").lower()
    security_keywords = ["security", "breach", "hack", "vulnerability", "exploit", "malware", "ransomware"]
    context["is_security_related"] = any(keyword in title or keyword in description for keyword in security_keywords)
    context["is_security_incident"] = "security incident" in title or "security incident" in description
    
    # Check for data-related issues
    data_keywords = ["data loss", "data breach", "database down", "data corruption"]
    context["involves_data_breach"] = any(keyword in title or keyword in description for keyword in data_keywords[:2])
    context["involves_data_loss"] = any(keyword in title or keyword in description for keyword in data_keywords[::2])
    
    # TODO: Add VIP user detection (requires user metadata)
    # TODO: Add off-hours detection (requires timestamp analysis)
    
    return context

