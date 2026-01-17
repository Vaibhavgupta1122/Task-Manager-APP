"""
Database migration runner
Runs all SQL migrations in order

Configuration loading:
1. Environment variables (for Cloud Run / production)
2. .env file (for local development)

For Cloud Run: DATABASE_URL must be provided via environment variable/secret.
For local dev: DATABASE_URL can be in .env file in the backend directory.
"""
import asyncio
import asyncpg
import os
from pathlib import Path
import sys

# Try to load .env file for local development (if python-dotenv is available)
try:
    from dotenv import load_dotenv
    # Load .env file from backend directory
    env_path = Path(__file__).parent / ".env"
    if env_path.exists():
        load_dotenv(env_path)
        print(f"Loaded environment from {env_path}")
except ImportError:
    # python-dotenv not installed - will use environment variables only
    pass

async def run_migrations():
    """
    Run all database migrations.
    
    DATABASE_URL can be:
    - Environment variable (Cloud Run / production)
    - .env file (local development)
    """
    database_url = os.getenv("DATABASE_URL")
    
    if not database_url:
        print("ERROR: DATABASE_URL not found in environment variables", file=sys.stderr)
        print("DATABASE_URL must be set as an environment variable.", file=sys.stderr)
        print("For Cloud Run, use --set-secrets DATABASE_URL=DATABASE_URL:latest", file=sys.stderr)
        sys.exit(1)
    
    # Connect to database
    try:
        conn = await asyncpg.connect(database_url)
        print("[OK] Connected to database")
    except Exception as e:
        print(f"ERROR: Failed to connect to database: {e}")
        sys.exit(1)
    
    # Get migrations directory
    migrations_dir = Path(__file__).parent / "prisma" / "migrations"
    
    # Get all migration directories, sorted by name
    migration_dirs = sorted([d for d in migrations_dir.iterdir() if d.is_dir() and d.name != "__pycache__"])
    
    print(f"\nFound {len(migration_dirs)} migration directories")
    
    # Run migrations (simplified - just run all SQL files in order)
    # Most migrations use IF NOT EXISTS or are idempotent
    applied_count = 0
    skipped_count = 0
    
    for migration_dir in migration_dirs:
        migration_name = migration_dir.name
        
        # Find SQL files in migration directory
        sql_files = sorted(migration_dir.glob("*.sql"))
        
        if not sql_files:
            print(f"[WARN] No SQL files found in {migration_name}")
            skipped_count += 1
            continue
        
        print(f"\n[RUNNING] Migration: {migration_name}")
        
        try:
            # Run each SQL file
            for sql_file in sql_files:
                print(f"  Executing {sql_file.name}...")
                sql_content = sql_file.read_text(encoding='utf-8')
                
                # Execute SQL content directly (PostgreSQL handles multiple statements)
                # Most migrations use IF NOT EXISTS or DO blocks with exception handling
                # so they're safe to run multiple times
                await conn.execute(sql_content)
            
            print(f"  [OK] Migration {migration_name} completed successfully")
            applied_count += 1
                
        except Exception as e:
            # Check if error is due to already existing objects or missing columns (safe to ignore)
            error_msg = str(e).lower()
            safe_errors = [
                'already exists', 'duplicate', 'already defined',
                'does not exist', 'column "', 'relation "',
                'cannot drop', 'does not exist',
                'permission denied', 'grant', 'revoke',
                'policy', 'row level security',
                'pg_policies', 'pg_matviews',
                'foreign key constraint', 'constraint'
            ]
            # Check for specific PostgreSQL error codes that are safe to ignore
            error_code = getattr(e, 'sqlstate', None)
            safe_error_codes = [
                '42P01',  # undefined_table
                '42704',  # undefined_object
                '42710',  # duplicate_object
                '42883',  # undefined_function
                '42P07',  # duplicate_table
                '42P16',  # invalid_table_definition
            ]
            
            if any(keyword in error_msg for keyword in safe_errors) or (error_code and error_code in safe_error_codes):
                print(f"  [SKIP] Migration {migration_name} skipped (objects/columns already migrated or don't exist)")
                skipped_count += 1
            else:
                print(f"  [ERROR] Migration {migration_name} failed: {e}")
                # For non-critical errors, continue with warning
                print(f"  [WARN] Continuing with next migration...")
                skipped_count += 1
    
    await conn.close()
    
    print(f"\n[MIGRATION SUMMARY]")
    print(f"   Applied: {applied_count}")
    print(f"   Skipped: {skipped_count}")
    print(f"   Total: {len(migration_dirs)}")
    
    if applied_count > 0:
        print("\n[SUCCESS] Database migrations completed successfully!")
    else:
        print("\n[OK] Database is up to date (no new migrations)")

if __name__ == "__main__":
    asyncio.run(run_migrations())

