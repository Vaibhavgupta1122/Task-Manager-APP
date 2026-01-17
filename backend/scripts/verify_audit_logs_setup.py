"""
Script to verify audit logs database setup and diagnose issues
Run this to check if audit logs can be stored and retrieved
"""
import asyncio
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.db_helper import DBHelper
from app.db import init_db, get_db
from app.logger import logger

async def verify_audit_logs_setup():
    """Verify audit logs database setup"""
    try:
        print("\n" + "="*60)
        print("AUDIT LOGS DATABASE SETUP VERIFICATION")
        print("="*60 + "\n")
        
        # Initialize database
        print("1. Initializing database connection...")
        await init_db()
        pool = get_db()
        if not pool:
            print("❌ FAILED: Database connection not available")
            return False
        print("✓ Database connection established\n")
        
        # Check RLS status
        print("2. Checking RLS status...")
        rls_query = """
            SELECT relforcerowsecurity as rls_enabled
            FROM pg_class 
            WHERE relname = 'audit_logs'
        """
        rls_result = await DBHelper.query_raw(rls_query)
        rls_enabled = rls_result[0].get("rls_enabled", False) if rls_result and len(rls_result) > 0 else False
        
        if rls_enabled:
            print("❌ CRITICAL: RLS IS ENABLED on audit_logs table!")
            print("   This will block all INSERT and SELECT operations!")
            print("   SOLUTION: Run migration 20260114000000_fix_audit_logs_rls_access")
            print("   Or manually run: ALTER TABLE audit_logs DISABLE ROW LEVEL SECURITY;\n")
        else:
            print("✓ RLS is DISABLED (correct)\n")
        
        # Check permissions
        print("3. Checking permissions...")
        perm_query = """
            SELECT privilege_type 
            FROM information_schema.role_table_grants 
            WHERE table_name = 'audit_logs' AND grantee = 'authenticated'
        """
        perm_result = await DBHelper.query_raw(perm_query)
        permissions = [p.get("privilege_type") for p in perm_result] if perm_result else []
        
        has_select = "SELECT" in permissions
        has_insert = "INSERT" in permissions
        
        if not has_select:
            print("❌ MISSING: SELECT permission for authenticated role")
        else:
            print("✓ SELECT permission granted")
            
        if not has_insert:
            print("❌ MISSING: INSERT permission for authenticated role")
        else:
            print("✓ INSERT permission granted")
        print()
        
        # Check triggers
        print("4. Checking immutability triggers...")
        trigger_query = """
            SELECT tgname as trigger_name, tgenabled as enabled
            FROM pg_trigger 
            WHERE tgrelid = 'audit_logs'::regclass 
            AND tgname LIKE '%audit_logs%'
        """
        trigger_result = await DBHelper.query_raw(trigger_query)
        triggers = [{"name": t.get("trigger_name"), "enabled": t.get("enabled")} for t in trigger_result] if trigger_result else []
        
        deletion_protected = any("deletion" in t.get("trigger_name", "").lower() for t in triggers)
        update_protected = any("update" in t.get("trigger_name", "").lower() for t in triggers)
        
        if deletion_protected:
            print("✓ Deletion protection trigger active")
        else:
            print("⚠️ WARNING: Deletion protection trigger missing")
            
        if update_protected:
            print("✓ Update protection trigger active")
        else:
            print("⚠️ WARNING: Update protection trigger missing")
        print()
        
        # Test INSERT
        print("5. Testing INSERT operation...")
        test_id = "test-verification-" + str(asyncio.get_event_loop().time())
        test_query = """
            INSERT INTO audit_logs (
                id, timestamp, action, action_type, entity_type, entity_id, 
                summary, details, actor_id, actor_email, actor_role,
                ip_address, user_agent, metadata, created_at
            )
            VALUES ($1, NOW(), 'TEST_VERIFICATION', 'TEST_VERIFICATION', 'USER', NULL, 
                    'Test verification log', '{}'::jsonb, NULL, 'system@test.com', 'SYSTEM',
                    '127.0.0.1', 'Test Script', '{}'::jsonb, NOW())
            ON CONFLICT (id) DO NOTHING
        """
        
        try:
            async with pool.acquire() as conn:
                async with conn.transaction():
                    result = await conn.execute(test_query, test_id)
                    print(f"   Insert result: {result}")
                    
                    if "INSERT" in result and ("0 1" in result or "1" in result.split()[-1]):
                        print("✓ INSERT operation succeeded\n")
                        
                        # Verify it was stored
                        print("6. Verifying INSERT was committed...")
                        await asyncio.sleep(0.1)
                        verify_query = "SELECT id, summary FROM audit_logs WHERE id = $1"
                        verify_result = await DBHelper.query_raw(verify_query, test_id)
                        
                        if verify_result and len(verify_result) > 0:
                            print("✓✓✓ VERIFICATION SUCCESS: Test log was stored and retrieved!")
                            print(f"   Log ID: {test_id}")
                            print(f"   Summary: {verify_result[0].get('summary')}\n")
                            
                            # Clean up test log
                            print("7. Cleaning up test log...")
                            try:
                                # This should fail due to deletion trigger, which is good
                                delete_query = "DELETE FROM audit_logs WHERE id = $1"
                                await DBHelper.execute_raw(delete_query, test_id)
                                print("⚠️ WARNING: Test log was deleted - deletion trigger not working!")
                            except Exception as del_error:
                                if "cannot be deleted" in str(del_error).lower():
                                    print("✓ Deletion trigger working - test log protected from deletion")
                                else:
                                    print(f"⚠️ Unexpected error during deletion test: {del_error}")
                        else:
                            print("❌ CRITICAL: Test log was NOT found after INSERT!")
                            print("   This indicates the INSERT did not commit or was rolled back")
                            if rls_enabled:
                                print("   LIKELY CAUSE: RLS is enabled and blocking SELECT queries")
                    else:
                        print(f"❌ INSERT operation failed or returned unexpected result: {result}")
        except Exception as insert_error:
            print(f"❌ INSERT test FAILED: {str(insert_error)}")
            if rls_enabled:
                print("   LIKELY CAUSE: RLS is enabled and blocking INSERT operations")
            print(f"   Error details: {type(insert_error).__name__}")
            import traceback
            traceback.print_exc()
        
        # Check existing logs
        print("\n8. Checking existing audit logs...")
        count_query = "SELECT COUNT(*)::int as total FROM audit_logs"
        count_result = await DBHelper.query_raw(count_query)
        total = count_result[0].get("total", 0) if count_result and len(count_result) > 0 else 0
        print(f"   Total audit logs in database: {total}")
        
        if total > 0:
            recent_query = """
                SELECT id, timestamp, action_type, summary, actor_email
                FROM audit_logs 
                ORDER BY COALESCE(timestamp, created_at) DESC 
                LIMIT 5
            """
            recent_result = await DBHelper.query_raw(recent_query)
            print(f"   Recent logs (last 5):")
            for log in recent_result:
                print(f"     - [{log.get('timestamp')}] {log.get('action_type')}: {log.get('summary')}")
        else:
            print("   ⚠️ No audit logs found in database")
        
        print("\n" + "="*60)
        print("VERIFICATION COMPLETE")
        print("="*60 + "\n")
        
        # Summary
        if rls_enabled:
            print("❌ CRITICAL ISSUE: RLS is enabled - this must be fixed!")
            print("   Run: ALTER TABLE audit_logs DISABLE ROW LEVEL SECURITY;")
            return False
        elif not has_insert or not has_select:
            print("⚠️ PERMISSION ISSUE: Missing required permissions")
            return False
        else:
            print("✓ Database setup appears correct")
            return True
            
    except Exception as e:
        print(f"\n❌ VERIFICATION FAILED: {str(e)}")
        import traceback
        traceback.print_exc()
        return False

if __name__ == "__main__":
    asyncio.run(verify_audit_logs_setup())
