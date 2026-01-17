"""
Script to run the audit logs clean rebuild migration directly
"""
import asyncio
import asyncpg
import os
from dotenv import load_dotenv

load_dotenv()

async def run_migration():
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        print("❌ DATABASE_URL not found in environment")
        return
    
    print("[INFO] Connecting to database...")
    conn = await asyncpg.connect(database_url)
    
    try:
        print("[INFO] Reading migration file...")
        migration_path = os.path.join(
            os.path.dirname(__file__),
            "..",
            "prisma",
            "migrations",
            "20260113000001_recreate_audit_logs_clean",
            "migration.sql"
        )
        
        with open(migration_path, "r", encoding="utf-8") as f:
            migration_sql = f.read()
        
        print("[INFO] Executing migration...")
        await conn.execute(migration_sql)
        
        print("[SUCCESS] Migration completed successfully!")
        print("[SUCCESS] Both audit_logs and audit_logs_backup tables have been recreated")
        
    except Exception as e:
        print(f"[ERROR] Migration failed: {str(e)}")
        import traceback
        traceback.print_exc()
    finally:
        await conn.close()
        print("[INFO] Database connection closed")

if __name__ == "__main__":
    asyncio.run(run_migration())
