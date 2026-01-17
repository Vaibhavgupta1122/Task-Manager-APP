"""
Diagnostic script to check audit logs storage
"""
import asyncio
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.db_helper import DBHelper
from app.db import init_db

async def check_audit_logs():
    """Check audit logs in database"""
    try:
        # Initialize database
        await init_db()
        
        # Check total count
        count_result = await DBHelper.query_raw("SELECT COUNT(*)::int as total FROM audit_logs")
        total = count_result[0]["total"] if count_result else 0
        print(f"\n📊 Total audit logs in database: {total}")
        
        if total > 0:
            # Get recent logs
            recent_logs = await DBHelper.query_raw(
                "SELECT id, timestamp, action_type, summary, actor_email, actor_role, entity_type "
                "FROM audit_logs ORDER BY timestamp DESC LIMIT 10"
            )
            print(f"\n📋 Recent audit logs (last 10):")
            for i, log in enumerate(recent_logs, 1):
                print(f"  {i}. [{log.get('timestamp')}] {log.get('action_type')} - {log.get('summary')}")
                print(f"     Actor: {log.get('actor_email')} ({log.get('actor_role')}) | Entity: {log.get('entity_type')}")
        
        # Check RLS status
        rls_status = await DBHelper.query_raw(
            "SELECT relname, relforcerowsecurity FROM pg_class WHERE relname = 'audit_logs'"
        )
        if rls_status:
            rls_enabled = rls_status[0].get('relforcerowsecurity', False)
            print(f"\n🔒 RLS Status: {'ENABLED' if rls_enabled else 'DISABLED'}")
        
        # Check permissions
        permissions = await DBHelper.query_raw(
            """
            SELECT grantee, privilege_type 
            FROM information_schema.role_table_grants 
            WHERE table_name = 'audit_logs' AND grantee = 'authenticated'
            """
        )
        print(f"\n🔑 Permissions for 'authenticated' role:")
        for perm in permissions:
            print(f"  - {perm.get('privilege_type')}")
        
        # Check triggers
        triggers = await DBHelper.query_raw(
            """
            SELECT trigger_name, event_manipulation, event_object_table
            FROM information_schema.triggers
            WHERE event_object_table = 'audit_logs'
            """
        )
        print(f"\n⚙️  Triggers on audit_logs:")
        for trigger in triggers:
            print(f"  - {trigger.get('trigger_name')} ({trigger.get('event_manipulation')})")
        
        # Check foreign key constraints
        fk_constraints = await DBHelper.query_raw(
            """
            SELECT conname, confdeltype
            FROM pg_constraint
            WHERE conrelid = 'audit_logs'::regclass AND contype = 'f'
            """
        )
        print(f"\n🔗 Foreign Key Constraints:")
        for fk in fk_constraints:
            delete_type = fk.get('confdeltype', 'n')
            delete_action = {
                'c': 'CASCADE',
                'r': 'RESTRICT',
                'n': 'SET NULL',
                'd': 'SET DEFAULT',
                'a': 'NO ACTION'
            }.get(delete_type, 'UNKNOWN')
            print(f"  - {fk.get('conname')}: ON DELETE {delete_action}")
        
    except Exception as e:
        print(f"\n❌ Error: {str(e)}")
        import traceback
        traceback.print_exc()

if __name__ == "__main__":
    asyncio.run(check_audit_logs())
