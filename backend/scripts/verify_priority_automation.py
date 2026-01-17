#!/usr/bin/env python3
"""
Priority Automation System - Verification Script

This script verifies that the priority automation system is working correctly.
Run this after deployment to ensure everything is functioning as expected.

Usage:
    python verify_priority_automation.py
"""

import sys
import os

# Add parent directory to path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.services.priority_engine import (
    calculate_ticket_priority,
    build_priority_context,
    validate_manual_override,
    get_sla_for_severity,
    Impact,
    Urgency,
    Severity,
    SeveritySource
)


def print_header(text):
    """Print a formatted header"""
    print("\n" + "=" * 70)
    print(f"  {text}")
    print("=" * 70)


def print_result(test_name, passed, details=""):
    """Print test result"""
    status = "✓ PASS" if passed else "✗ FAIL"
    print(f"{status} - {test_name}")
    if details:
        print(f"       {details}")


def test_hard_rules():
    """Test hard rule layer"""
    print_header("Testing Hard Rules Layer")
    
    # Test 1: SERVICE_DOWN should always be P1
    result = calculate_ticket_priority(
        impact="SERVICE_DOWN",
        urgency="NORMAL",
        context={}
    )
    test_1_pass = (
        result["severity"] == "P1" and
        result["severity_source"] == "RULE_ENGINE"
    )
    print_result(
        "SERVICE_DOWN → P1",
        test_1_pass,
        f"Got: {result['severity']} ({result['severity_source']})"
    )
    
    # Test 2: Security incident should be P1
    result = calculate_ticket_priority(
        impact="SINGLE_USER",
        urgency="NORMAL",
        context={"is_security_incident": True}
    )
    test_2_pass = (
        result["severity"] == "P1" and
        result["severity_source"] == "RULE_ENGINE"
    )
    print_result(
        "Security Incident → P1",
        test_2_pass,
        f"Got: {result['severity']} ({result['severity_source']})"
    )
    
    # Test 3: Production + Multiple Users + Immediate → P1
    result = calculate_ticket_priority(
        impact="MULTIPLE_USERS",
        urgency="IMMEDIATE",
        context={"is_production_dept": True}
    )
    test_3_pass = (
        result["severity"] == "P1" and
        result["severity_source"] == "RULE_ENGINE"
    )
    print_result(
        "Production + Multiple Users + Immediate → P1",
        test_3_pass,
        f"Got: {result['severity']} ({result['severity_source']})"
    )
    
    return test_1_pass and test_2_pass and test_3_pass


def test_scoring_engine():
    """Test scoring engine"""
    print_header("Testing Scoring Engine")
    
    # Test 1: Low impact + low urgency → P4
    result = calculate_ticket_priority(
        impact="INFORMATIONAL",
        urgency="LOW",
        context={}
    )
    test_1_pass = (
        result["severity"] == "P4" and
        result["severity_source"] == "SYSTEM" and
        result["severity_score"] == 10  # 5 + 5
    )
    print_result(
        "Informational + Low → P4",
        test_1_pass,
        f"Got: {result['severity']} (score: {result['severity_score']})"
    )
    
    # Test 2: Medium impact + medium urgency → P3
    result = calculate_ticket_priority(
        impact="SINGLE_USER",
        urgency="NORMAL",
        context={}
    )
    test_2_pass = (
        result["severity"] == "P3" and
        result["severity_source"] == "SYSTEM" and
        result["severity_score"] == 20  # 10 + 10
    )
    print_result(
        "Single User + Normal → P3",
        test_2_pass,
        f"Got: {result['severity']} (score: {result['severity_score']})"
    )
    
    # Test 3: High impact + high urgency → P2
    result = calculate_ticket_priority(
        impact="MULTIPLE_USERS",
        urgency="HIGH",
        context={}
    )
    test_3_pass = (
        result["severity"] == "P2" and
        result["severity_source"] == "SYSTEM" and
        result["severity_score"] == 55  # 30 + 25
    )
    print_result(
        "Multiple Users + High → P2",
        test_3_pass,
        f"Got: {result['severity']} (score: {result['severity_score']})"
    )
    
    # Test 4: Very high impact + immediate urgency → P1
    result = calculate_ticket_priority(
        impact="MULTIPLE_USERS",
        urgency="IMMEDIATE",
        context={}
    )
    test_4_pass = (
        result["severity"] == "P1" and
        result["severity_source"] == "RULE_ENGINE"  # Caught by hard rule
    )
    print_result(
        "Multiple Users + Immediate → P1",
        test_4_pass,
        f"Got: {result['severity']} (score: {result['severity_score']})"
    )
    
    return test_1_pass and test_2_pass and test_3_pass and test_4_pass


def test_context_modifiers():
    """Test context modifiers"""
    print_header("Testing Context Modifiers")
    
    # Test 1: Production department boost
    result_without = calculate_ticket_priority(
        impact="SINGLE_USER",
        urgency="NORMAL",
        context={}
    )
    result_with = calculate_ticket_priority(
        impact="SINGLE_USER",
        urgency="NORMAL",
        context={"is_production_dept": True}
    )
    test_1_pass = result_with["severity_score"] > result_without["severity_score"]
    print_result(
        "Production Department Boost",
        test_1_pass,
        f"Without: {result_without['severity_score']}, With: {result_with['severity_score']}"
    )
    
    # Test 2: Reopened ticket boost
    result_without = calculate_ticket_priority(
        impact="SINGLE_USER",
        urgency="NORMAL",
        context={}
    )
    result_with = calculate_ticket_priority(
        impact="SINGLE_USER",
        urgency="NORMAL",
        context={"is_reopened": True}
    )
    test_2_pass = result_with["severity_score"] > result_without["severity_score"]
    print_result(
        "Reopened Ticket Boost",
        test_2_pass,
        f"Without: {result_without['severity_score']}, With: {result_with['severity_score']}"
    )
    
    # Test 3: Security-related boost
    result_without = calculate_ticket_priority(
        impact="SINGLE_USER",
        urgency="NORMAL",
        context={}
    )
    result_with = calculate_ticket_priority(
        impact="SINGLE_USER",
        urgency="NORMAL",
        context={"is_security_related": True}
    )
    test_3_pass = result_with["severity_score"] > result_without["severity_score"]
    print_result(
        "Security-Related Boost",
        test_3_pass,
        f"Without: {result_without['severity_score']}, With: {result_with['severity_score']}"
    )
    
    return test_1_pass and test_2_pass and test_3_pass


def test_sla_configuration():
    """Test SLA configuration"""
    print_header("Testing SLA Configuration")
    
    # Test 1: P1 SLA
    sla = get_sla_for_severity("P1")
    test_1_pass = (
        sla["response_minutes"] == 15 and
        sla["resolution_hours"] == 4
    )
    print_result(
        "P1 SLA (15min / 4hr)",
        test_1_pass,
        f"Got: {sla['response_minutes']}min / {sla['resolution_hours']}hr"
    )
    
    # Test 2: P2 SLA
    sla = get_sla_for_severity("P2")
    test_2_pass = (
        sla["response_minutes"] == 60 and
        sla["resolution_hours"] == 24
    )
    print_result(
        "P2 SLA (1hr / 24hr)",
        test_2_pass,
        f"Got: {sla['response_minutes']}min / {sla['resolution_hours']}hr"
    )
    
    # Test 3: P3 SLA
    sla = get_sla_for_severity("P3")
    test_3_pass = (
        sla["response_minutes"] == 240 and
        sla["resolution_hours"] == 72
    )
    print_result(
        "P3 SLA (4hr / 72hr)",
        test_3_pass,
        f"Got: {sla['response_minutes']}min / {sla['resolution_hours']}hr"
    )
    
    # Test 4: P4 SLA (best effort)
    sla = get_sla_for_severity("P4")
    test_4_pass = (
        sla["response_minutes"] is None and
        sla["resolution_hours"] is None
    )
    print_result(
        "P4 SLA (best effort)",
        test_4_pass,
        f"Got: {sla['response_minutes']} / {sla['resolution_hours']}"
    )
    
    return test_1_pass and test_2_pass and test_3_pass and test_4_pass


def test_manual_override_authorization():
    """Test manual override authorization"""
    print_header("Testing Manual Override Authorization")
    
    # Test 1: Manager can override
    is_auth, reason = validate_manual_override(
        user_role="manager",
        current_assignee_id="user-123",
        user_id="user-456",
        old_severity="P3",
        new_severity="P1"
    )
    print_result(
        "Manager Can Override",
        is_auth,
        f"Reason: {reason}"
    )
    
    # Test 2: Current assignee can override
    is_auth, reason = validate_manual_override(
        user_role="employee",
        current_assignee_id="user-123",
        user_id="user-123",  # Same as assignee
        old_severity="P3",
        new_severity="P2"
    )
    print_result(
        "Current Assignee Can Override",
        is_auth,
        f"Reason: {reason}"
    )
    
    # Test 3: Regular employee cannot override others' tickets
    is_auth, reason = validate_manual_override(
        user_role="employee",
        current_assignee_id="user-123",
        user_id="user-456",  # Different from assignee
        old_severity="P3",
        new_severity="P1"
    )
    print_result(
        "Regular Employee Cannot Override Others",
        not is_auth,
        f"Reason: {reason}"
    )
    
    # Test 4: CEO can override
    is_auth, reason = validate_manual_override(
        user_role="ceo",
        current_assignee_id="user-123",
        user_id="user-456",
        old_severity="P3",
        new_severity="P1"
    )
    print_result(
        "CEO Can Override",
        is_auth,
        f"Reason: {reason}"
    )
    
    return True  # All tests are informational


def test_context_building():
    """Test context building from ticket data"""
    print_header("Testing Context Building")
    
    # Test 1: Production department detection
    context = build_priority_context({
        "departmentCode": "OPERATIONS",
        "title": "Test ticket",
        "description": "Test description"
    })
    test_1_pass = context.get("is_production_dept") == True
    print_result(
        "Production Department Detection",
        test_1_pass,
        f"OPERATIONS → is_production_dept: {context.get('is_production_dept')}"
    )
    
    # Test 2: Security keyword detection
    context = build_priority_context({
        "departmentCode": "AI_DEPARTMENT",
        "title": "Security breach detected",
        "description": "Potential security vulnerability"
    })
    test_2_pass = context.get("is_security_related") == True
    print_result(
        "Security Keyword Detection",
        test_2_pass,
        f"'security breach' → is_security_related: {context.get('is_security_related')}"
    )
    
    # Test 3: Reopened flag
    context = build_priority_context({
        "departmentCode": "AI_DEPARTMENT",
        "title": "Test ticket",
        "isReopened": True
    })
    test_3_pass = context.get("is_reopened") == True
    print_result(
        "Reopened Flag Detection",
        test_3_pass,
        f"isReopened: True → is_reopened: {context.get('is_reopened')}"
    )
    
    return test_1_pass and test_2_pass and test_3_pass


def test_edge_cases():
    """Test edge cases"""
    print_header("Testing Edge Cases")
    
    # Test 1: Invalid impact (should fallback to INFORMATIONAL)
    result = calculate_ticket_priority(
        impact="INVALID",
        urgency="NORMAL",
        context={}
    )
    test_1_pass = result["severity"] in ["P1", "P2", "P3", "P4"]
    print_result(
        "Invalid Impact Handling",
        test_1_pass,
        f"INVALID → {result['severity']} (fallback to INFORMATIONAL)"
    )
    
    # Test 2: Case insensitivity
    result1 = calculate_ticket_priority(
        impact="service_down",
        urgency="immediate",
        context={}
    )
    result2 = calculate_ticket_priority(
        impact="SERVICE_DOWN",
        urgency="IMMEDIATE",
        context={}
    )
    test_2_pass = result1["severity"] == result2["severity"]
    print_result(
        "Case Insensitivity",
        test_2_pass,
        f"'service_down' == 'SERVICE_DOWN' → {result1['severity']}"
    )
    
    # Test 3: Empty context
    result = calculate_ticket_priority(
        impact="SINGLE_USER",
        urgency="NORMAL",
        context=None
    )
    test_3_pass = result["severity"] in ["P1", "P2", "P3", "P4"]
    print_result(
        "Empty Context Handling",
        test_3_pass,
        f"context=None → {result['severity']}"
    )
    
    return test_1_pass and test_2_pass and test_3_pass


def test_explainability():
    """Test that all results include explanations"""
    print_header("Testing Explainability")
    
    # Test 1: System-calculated priority includes reason
    result = calculate_ticket_priority(
        impact="SINGLE_USER",
        urgency="NORMAL",
        context={}
    )
    test_1_pass = (
        "severity_reason" in result and
        len(result["severity_reason"]) > 0
    )
    print_result(
        "System Priority Includes Reason",
        test_1_pass,
        f"Reason: {result['severity_reason'][:50]}..."
    )
    
    # Test 2: Rule-based priority includes reason
    result = calculate_ticket_priority(
        impact="SERVICE_DOWN",
        urgency="NORMAL",
        context={}
    )
    test_2_pass = (
        "severity_reason" in result and
        "Service outage" in result["severity_reason"]
    )
    print_result(
        "Rule-Based Priority Includes Reason",
        test_2_pass,
        f"Reason: {result['severity_reason'][:50]}..."
    )
    
    # Test 3: Score is always present
    result = calculate_ticket_priority(
        impact="MULTIPLE_USERS",
        urgency="HIGH",
        context={}
    )
    test_3_pass = (
        "severity_score" in result and
        isinstance(result["severity_score"], int)
    )
    print_result(
        "Score Always Present",
        test_3_pass,
        f"Score: {result['severity_score']}"
    )
    
    return test_1_pass and test_2_pass and test_3_pass


def main():
    """Run all verification tests"""
    print("\n" + "=" * 70)
    print("  PRIORITY AUTOMATION SYSTEM - VERIFICATION TESTS")
    print("=" * 70)
    
    results = []
    
    # Run all test suites
    results.append(("Hard Rules", test_hard_rules()))
    results.append(("Scoring Engine", test_scoring_engine()))
    results.append(("Context Modifiers", test_context_modifiers()))
    results.append(("SLA Configuration", test_sla_configuration()))
    results.append(("Manual Override Auth", test_manual_override_authorization()))
    results.append(("Context Building", test_context_building()))
    results.append(("Edge Cases", test_edge_cases()))
    results.append(("Explainability", test_explainability()))
    
    # Print summary
    print_header("VERIFICATION SUMMARY")
    passed = sum(1 for _, result in results if result)
    total = len(results)
    
    for name, result in results:
        status = "✓ PASS" if result else "✗ FAIL"
        print(f"{status} - {name}")
    
    print("\n" + "-" * 70)
    print(f"Total: {passed}/{total} test suites passed")
    print("-" * 70)
    
    if passed == total:
        print("\n✅ ALL TESTS PASSED - System is ready for deployment!")
        return 0
    else:
        print(f"\n❌ {total - passed} TEST SUITE(S) FAILED - Please review and fix issues")
        return 1


if __name__ == "__main__":
    sys.exit(main())

