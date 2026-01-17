"""
Helper functions for extracting role information from current_user dict
"""
from typing import Dict, Optional


def get_role_name(current_user: Dict) -> str:
    """
    Safely extract role name from current_user dict.
    
    Handles both formats:
    - String: "CEO", "ADMIN", etc.
    - Dict: {"id": "...", "name": "CEO"}
    
    Args:
        current_user: User dict from get_current_user
        
    Returns:
        Uppercase role name string, or empty string if not found
    """
    role_obj = current_user.get("role")
    
    if isinstance(role_obj, dict):
        return role_obj.get("name", "").upper()
    elif isinstance(role_obj, str):
        return role_obj.upper()
    else:
        return ""

