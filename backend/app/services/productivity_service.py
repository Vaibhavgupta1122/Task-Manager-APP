"""
Productivity Service Layer
Handles all productivity calculation logic based on login/logout events
"""
from datetime import datetime, date, timedelta
from typing import Optional, Dict, List
import uuid
from app.db_helper import DBHelper
from app.logger import logger
from app.utils.timezone import get_ist_now, get_ist_date, to_naive, to_ist, IST


class ProductivityService:
    """Service for productivity tracking and calculations"""
    
    @staticmethod
    def _calculate_seconds_within_day(start_time: datetime, end_time: datetime, target_date: date) -> int:
        """
        Calculate the number of seconds between start_time and end_time that fall within target_date (IST).
        
        Args:
            start_time: Start datetime (timezone-aware, in IST)
            end_time: End datetime (timezone-aware, in IST)
            target_date: The date (IST) to calculate seconds for
        
        Returns:
            Number of seconds within target_date
        """
        # Get start and end of target_date in IST
        day_start = datetime.combine(target_date, datetime.min.time()).replace(tzinfo=IST)
        day_end = day_start + timedelta(days=1)
        
        # Clamp start_time and end_time to be within the day
        effective_start = max(start_time, day_start)
        effective_end = min(end_time, day_end)
        
        # If effective_start >= effective_end, no time within this day
        if effective_start >= effective_end:
            return 0
        
        return int((effective_end - effective_start).total_seconds())
    
    @staticmethod
    async def start_work_session(
        user_id: str,
        ip_address: Optional[str] = None,
        user_agent: Optional[str] = None
    ) -> Dict:
        """
        Start a new work session (called on login).
        
        Logic:
        1. If there's an active break session, close it and calculate break duration
        2. Create a new work session
        3. Update daily productivity record
        """
        try:
            now_aware = get_ist_now()
            now = to_naive(now_aware)
            today = get_ist_date().date()
            
            # Step 1: Close any active break session
            active_break_query = """
                SELECT * FROM "break_sessions"
                WHERE "user_id" = $1 AND "break_end" IS NULL
                ORDER BY "break_start" DESC
                LIMIT 1
            """
            active_breaks = await DBHelper.query_raw(active_break_query, user_id)
            
            if active_breaks:
                active_break = active_breaks[0]
                break_start_naive = active_break["break_start"]
                
                # Calculate break duration
                if isinstance(break_start_naive, str):
                    break_start = datetime.fromisoformat(break_start_naive.replace('Z', '+00:00'))
                else:
                    break_start = to_ist(break_start_naive) if break_start_naive else None
                
                if break_start:
                    # Update break session with total break seconds (for historical record)
                    total_break_duration = (now_aware - break_start).total_seconds()
                    total_break_seconds = int(total_break_duration)
                    
                    # Update break session
                    update_break_query = """
                        UPDATE "break_sessions"
                        SET "break_end" = $1, "break_seconds" = $2, "updated_at" = $3
                        WHERE "id" = $4
                    """
                    await DBHelper.query_raw(
                        update_break_query,
                        now,
                        total_break_seconds,
                        now,
                        active_break["id"]
                    )
                    
                    # Update daily productivity: add break time for each day the break spans
                    # Get the date when break started (IST)
                    break_start_date = break_start.date()
                    
                    # Calculate break time for today
                    break_seconds_today = ProductivityService._calculate_seconds_within_day(
                        break_start, now_aware, today
                    )
                    
                    if break_seconds_today > 0:
                        await ProductivityService._update_daily_productivity_break(
                            user_id, today, break_seconds_today
                        )
                    
                    # If break started on a different day, also update that day's record
                    if break_start_date != today:
                        break_seconds_start_day = ProductivityService._calculate_seconds_within_day(
                            break_start, now_aware, break_start_date
                        )
                        if break_seconds_start_day > 0:
                            await ProductivityService._update_daily_productivity_break(
                                user_id, break_start_date, break_seconds_start_day
                            )
                    
                    logger.info(f"✅ Closed break session for user {user_id}, break duration: {break_seconds}s ({round(break_seconds/60, 1)} minutes). Work session resuming.")
            
            # Step 2: Check if there's already an active work session
            active_session_query = """
                SELECT * FROM "user_sessions"
                WHERE "user_id" = $1 AND "session_end" IS NULL
                ORDER BY "session_start" DESC
                LIMIT 1
            """
            active_sessions = await DBHelper.query_raw(active_session_query, user_id)
            
            if active_sessions:
                # Already have an active session, return it
                logger.info(f"User {user_id} already has an active work session")
                return {
                    "sessionId": active_sessions[0]["id"],
                    "sessionStart": _to_ist_iso(active_sessions[0]["session_start"]),
                    "alreadyActive": True
                }
            
            # Step 3: Create new work session
            session_id = str(uuid.uuid4())
            create_session_query = """
                INSERT INTO "user_sessions"
                ("id", "user_id", "session_start", "ip_address", "user_agent", "created_at", "updated_at")
                VALUES ($1, $2, $3, $4, $5, $6, $7)
                RETURNING *
            """
            session_result = await DBHelper.query_raw(
                create_session_query,
                session_id,
                user_id,
                now,
                ip_address,
                user_agent,
                now,
                now
            )
            
            new_session = session_result[0]
            
            # Step 4: Update daily productivity: set first_login_time if not set
            await ProductivityService._update_daily_productivity_login(user_id, today, now)
            
            logger.info(f"Started new work session for user {user_id} at {now}")
            
            return {
                "sessionId": new_session["id"],
                "sessionStart": _to_ist_iso(new_session["session_start"]),
                "alreadyActive": False
            }
            
        except Exception as e:
            logger.error(f"Error starting work session for user {user_id}: {str(e)}", exc_info=True)
            raise
    
    @staticmethod
    async def end_work_session(
        user_id: str,
        ip_address: Optional[str] = None,
        user_agent: Optional[str] = None
    ) -> Dict:
        """
        End the current work session and start a break (called on logout).
        
        Logic:
        1. Find active work session
        2. Calculate work duration and update session
        3. Update daily productivity with work time
        4. Create a new break session (break_end = NULL, will be closed on next login)
        """
        try:
            now_aware = get_ist_now()
            now = to_naive(now_aware)
            today = get_ist_date().date()
            
            # Step 1: Find active work session
            active_session_query = """
                SELECT * FROM "user_sessions"
                WHERE "user_id" = $1 AND "session_end" IS NULL
                ORDER BY "session_start" DESC
                LIMIT 1
            """
            active_sessions = await DBHelper.query_raw(active_session_query, user_id)
            
            if not active_sessions:
                logger.info(f"No active work session found for user {user_id} during logout")
                # Still create a break session
                await ProductivityService._create_break_session(user_id, now)
                return {
                    "message": "No active session to close, break started",
                    "workSeconds": 0
                }
            
            active_session = active_sessions[0]
            session_start_naive = active_session["session_start"]
            
            # Step 2: Calculate work duration
            if isinstance(session_start_naive, str):
                session_start = datetime.fromisoformat(session_start_naive.replace('Z', '+00:00'))
            else:
                session_start = to_ist(session_start_naive) if session_start_naive else None
            
            if not session_start:
                logger.warning(f"Invalid session_start for user {user_id}")
                session_start = now_aware
            
            # Calculate total work duration for session record (for historical purposes)
            total_work_duration = (now_aware - session_start).total_seconds()
            total_work_seconds = int(total_work_duration)
            
            # Step 3: Update work session with total work seconds
            update_session_query = """
                UPDATE "user_sessions"
                SET "session_end" = $1, "work_seconds" = $2, "updated_at" = $3
                WHERE "id" = $4
            """
            await DBHelper.query_raw(
                update_session_query,
                now,
                total_work_seconds,
                now,
                active_session["id"]
            )
            
            # Step 4: Update daily productivity with work time for each day the session spans
            # Get the date when session started (IST)
            session_start_date = session_start.date()
            
            # Calculate work time for today
            work_seconds_today = ProductivityService._calculate_seconds_within_day(
                session_start, now_aware, today
            )
            
            if work_seconds_today > 0:
                await ProductivityService._update_daily_productivity_work(user_id, today, work_seconds_today, now)
            
            # If session started on a different day, also update that day's record
            if session_start_date != today:
                work_seconds_start_day = ProductivityService._calculate_seconds_within_day(
                    session_start, now_aware, session_start_date
                )
                if work_seconds_start_day > 0:
                    # Use session_start as the logout time for the start day
                    session_start_naive = to_naive(session_start)
                    await ProductivityService._update_daily_productivity_work(
                        user_id, session_start_date, work_seconds_start_day, session_start_naive
                    )
            
            # Step 5: Create new break session (active, break_end = NULL)
            await ProductivityService._create_break_session(user_id, now)
            
            logger.info(f"✅ Ended work session for user {user_id}, work duration today: {work_seconds_today}s. Break time started calculating.")
            
            return {
                "message": "Work session ended and break started",
                "workSeconds": work_seconds_today,
                "sessionEnd": _to_ist_iso(now)
            }
            
        except Exception as e:
            logger.error(f"Error ending work session for user {user_id}: {str(e)}", exc_info=True)
            raise
    
    @staticmethod
    async def _create_break_session(user_id: str, break_start: datetime) -> None:
        """
        Create a new active break session and increment break count.
        Break count is incremented when break starts (on logout), not when it ends.
        
        IMPORTANT: If there's already an active break session, don't create a duplicate.
        This prevents multiple break sessions from being created on repeated logout calls.
        """
        today = get_ist_date().date()
        
        # Check if there's already an active break session
        existing_break_query = """
            SELECT * FROM "break_sessions"
            WHERE "user_id" = $1 AND "break_end" IS NULL
            ORDER BY "break_start" DESC
            LIMIT 1
        """
        existing_breaks = await DBHelper.query_raw(existing_break_query, user_id)
        
        if existing_breaks:
            logger.info(f"User {user_id} already has an active break session, skipping creation")
            return
        
        break_id = str(uuid.uuid4())
        
        # Create break session
        create_break_query = """
            INSERT INTO "break_sessions"
            ("id", "user_id", "break_start", "created_at", "updated_at")
            VALUES ($1, $2, $3, $4, $5)
        """
        await DBHelper.query_raw(
            create_break_query,
            break_id,
            user_id,
            break_start,
            break_start,
            break_start
        )
        
        # Increment break count in daily productivity (break is taken on logout)
        get_record_query = """
            SELECT * FROM "daily_productivity"
            WHERE "user_id" = $1 AND "date" = $2
        """
        records = await DBHelper.query_raw(get_record_query, user_id, today)
        
        if records:
            # Increment break count
            update_query = """
                UPDATE "daily_productivity"
                SET "break_count" = "break_count" + 1,
                    "updated_at" = $1
                WHERE "id" = $2
            """
            await DBHelper.query_raw(
                update_query,
                to_naive(get_ist_now()),
                records[0]["id"]
            )
        else:
            # Create new record with break_count = 1
            record_id = str(uuid.uuid4())
            now = to_naive(get_ist_now())
            create_query = """
                INSERT INTO "daily_productivity"
                ("id", "user_id", "date", "break_count", "created_at", "updated_at")
                VALUES ($1, $2, $3, 1, $4, $5)
            """
            await DBHelper.query_raw(
                create_query,
                record_id,
                user_id,
                today,
                now,
                now
            )
    
    @staticmethod
    async def _update_daily_productivity_login(user_id: str, date: date, login_time: datetime) -> None:
        """Update daily productivity record with first login time"""
        # Get or create daily productivity record
        get_record_query = """
            SELECT * FROM "daily_productivity"
            WHERE "user_id" = $1 AND "date" = $2
        """
        records = await DBHelper.query_raw(get_record_query, user_id, date)
        
        if records:
            # Update first_login_time if not set
            if not records[0].get("first_login_time"):
                update_query = """
                    UPDATE "daily_productivity"
                    SET "first_login_time" = $1, "updated_at" = $2
                    WHERE "id" = $3
                """
                await DBHelper.query_raw(update_query, login_time, login_time, records[0]["id"])
        else:
            # Create new record
            record_id = str(uuid.uuid4())
            create_query = """
                INSERT INTO "daily_productivity"
                ("id", "user_id", "date", "first_login_time", "created_at", "updated_at")
                VALUES ($1, $2, $3, $4, $5, $6)
            """
            await DBHelper.query_raw(
                create_query,
                record_id,
                user_id,
                date,
                login_time,
                login_time,
                login_time
            )
    
    @staticmethod
    async def _update_daily_productivity_work(user_id: str, date: date, work_seconds: int, logout_time: datetime) -> None:
        """Update daily productivity record with work time and last logout"""
        # Get or create daily productivity record
        get_record_query = """
            SELECT * FROM "daily_productivity"
            WHERE "user_id" = $1 AND "date" = $2
        """
        records = await DBHelper.query_raw(get_record_query, user_id, date)
        
        if records:
            # Update work time and last logout
            update_query = """
                UPDATE "daily_productivity"
                SET "total_work_seconds" = "total_work_seconds" + $1,
                    "last_logout_time" = $2,
                    "updated_at" = $3
                WHERE "id" = $4
            """
            await DBHelper.query_raw(
                update_query,
                work_seconds,
                logout_time,
                logout_time,
                records[0]["id"]
            )
        else:
            # Create new record
            record_id = str(uuid.uuid4())
            create_query = """
                INSERT INTO "daily_productivity"
                ("id", "user_id", "date", "total_work_seconds", "last_logout_time", "created_at", "updated_at")
                VALUES ($1, $2, $3, $4, $5, $6, $7)
            """
            await DBHelper.query_raw(
                create_query,
                record_id,
                user_id,
                date,
                work_seconds,
                logout_time,
                logout_time,
                logout_time
            )
    
    @staticmethod
    async def _update_daily_productivity_break(user_id: str, date: date, break_seconds: int) -> None:
        """
        Update daily productivity record with break time.
        NOTE: Break count is NOT incremented here - it's incremented when break starts (on logout).
        This method only adds the break duration when break ends (on login).
        """
        # Get or create daily productivity record
        get_record_query = """
            SELECT * FROM "daily_productivity"
            WHERE "user_id" = $1 AND "date" = $2
        """
        records = await DBHelper.query_raw(get_record_query, user_id, date)
        
        if records:
            # Update break time only (count was already incremented when break started)
            update_query = """
                UPDATE "daily_productivity"
                SET "total_break_seconds" = "total_break_seconds" + $1,
                    "updated_at" = $2
                WHERE "id" = $3
            """
            await DBHelper.query_raw(
                update_query,
                break_seconds,
                to_naive(get_ist_now()),
                records[0]["id"]
            )
        else:
            # Create new record (shouldn't happen, but handle gracefully)
            record_id = str(uuid.uuid4())
            now = to_naive(get_ist_now())
            create_query = """
                INSERT INTO "daily_productivity"
                ("id", "user_id", "date", "total_break_seconds", "break_count", "created_at", "updated_at")
                VALUES ($1, $2, $3, $4, 0, $5, $6)
            """
            await DBHelper.query_raw(
                create_query,
                record_id,
                user_id,
                date,
                break_seconds,
                now,
                now
            )
    
    @staticmethod
    async def get_daily_productivity(user_id: str, target_date: Optional[date] = None) -> Optional[Dict]:
        """
        Get daily productivity data for a user.
        If target_date is None, returns today's data.
        Recalculates totals from all sessions for the target date to ensure accuracy.
        """
        if target_date is None:
            target_date = get_ist_date().date()
        
        # Get the start and end of target_date in IST
        day_start_ist = datetime.combine(target_date, datetime.min.time()).replace(tzinfo=IST)
        day_end_ist = day_start_ist + timedelta(days=1)
        day_start_naive = to_naive(day_start_ist)
        day_end_naive = to_naive(day_end_ist)
        
        # CRITICAL: Only get sessions that STARTED on the target_date (IST)
        # This ensures we only count work time from the first login of the day
        work_sessions_query = """
            SELECT * FROM "user_sessions"
            WHERE "user_id" = $1 
            AND "session_start" >= $2
            AND "session_start" < $3
            ORDER BY "session_start" ASC
        """
        work_sessions = await DBHelper.query_raw(work_sessions_query, user_id, day_start_naive, day_end_naive)
        
        total_work_seconds = 0
        first_login_time = None
        last_logout_time = None
        
        # Calculate work time from first login until end of day or logout
        for session in work_sessions:
            session_start_naive = session["session_start"]
            session_end_naive = session.get("session_end")
            
            # Convert to IST - database stores naive timestamps, assume they're in IST
            if isinstance(session_start_naive, str):
                # Parse string and convert to IST
                try:
                    session_start = datetime.fromisoformat(session_start_naive.replace('Z', '+00:00'))
                    session_start = session_start.astimezone(IST)
                except:
                    # If parsing fails, assume it's naive and add IST timezone
                    session_start = datetime.fromisoformat(session_start_naive)
                    session_start = session_start.replace(tzinfo=IST)
            else:
                # Assume naive datetime from database is in IST
                session_start = to_ist(session_start_naive) if session_start_naive else None
            
            if not session_start:
                continue
            
            # CRITICAL: Double-check session started on target_date (IST) after conversion
            session_start_date_ist = session_start.date()
            if session_start_date_ist != target_date:
                logger.debug(f"Skipping session: started on {session_start_date_ist} (IST), target is {target_date}")
                continue
            
            # Track first login (earliest session start on this day)
            if first_login_time is None:
                first_login_time = to_naive(session_start)
            else:
                first_login_ist = to_ist(first_login_time)
                if session_start < first_login_ist:
                    first_login_time = to_naive(session_start)
            
            # Determine end time: use session_end if available, otherwise use end of day or current time
            if session_end_naive:
                if isinstance(session_end_naive, str):
                    session_end = datetime.fromisoformat(session_end_naive.replace('Z', '+00:00'))
                else:
                    session_end = to_ist(session_end_naive)
                
                # If session ended on the same day, use session_end; otherwise cap at end of day
                if session_end.date() == target_date:
                    effective_end = session_end
                    if last_logout_time is None:
                        last_logout_time = to_naive(session_end)
                    else:
                        last_logout_ist = to_ist(last_logout_time)
                        if session_end > last_logout_ist:
                            last_logout_time = to_naive(session_end)
                else:
                    # Session ended on next day - cap at end of target_date
                    effective_end = day_end_ist
            else:
                # Active session - use current time but cap at end of day
                now_ist = get_ist_now()
                effective_end = min(now_ist, day_end_ist)
            
            # Calculate work time from session start to effective end (within the day)
            work_seconds = ProductivityService._calculate_seconds_within_day(
                session_start, effective_end, target_date
            )
            total_work_seconds += work_seconds
        
        # CRITICAL: Only get break sessions that STARTED on the target_date (IST)
        # This ensures we only count break time from breaks that started on this day
        break_sessions_query = """
            SELECT * FROM "break_sessions"
            WHERE "user_id" = $1 
            AND "break_start" >= $2
            AND "break_start" < $3
            ORDER BY "break_start" ASC
        """
        break_sessions = await DBHelper.query_raw(break_sessions_query, user_id, day_start_naive, day_end_naive)
        
        total_break_seconds = 0
        break_count = 0
        
        for break_session in break_sessions:
            break_start_naive = break_session["break_start"]
            break_end_naive = break_session.get("break_end")
            
            # Convert to IST
            if isinstance(break_start_naive, str):
                break_start = datetime.fromisoformat(break_start_naive.replace('Z', '+00:00'))
            else:
                break_start = to_ist(break_start_naive) if break_start_naive else None
            
            if not break_start:
                continue
            
            # Ensure break started on target_date (IST)
            if break_start.date() != target_date:
                continue
            
            # Count breaks that started on this day
            break_count += 1
            
            # Determine end time: use break_end if available, otherwise use end of day or current time
            if break_end_naive:
                if isinstance(break_end_naive, str):
                    break_end = datetime.fromisoformat(break_end_naive.replace('Z', '+00:00'))
                else:
                    break_end = to_ist(break_end_naive)
                
                # If break ended on the same day, use break_end; otherwise cap at end of day
                if break_end.date() == target_date:
                    effective_end = break_end
                else:
                    # Break ended on next day - cap at end of target_date
                    effective_end = day_end_ist
            else:
                # Active break - use current time but cap at end of day
                now_ist = get_ist_now()
                effective_end = min(now_ist, day_end_ist)
            
            # Calculate break time from break start to effective end (within the day)
            break_seconds = ProductivityService._calculate_seconds_within_day(
                break_start, effective_end, target_date
            )
            total_break_seconds += break_seconds
        
        # Get current state
        current_state = await ProductivityService._get_current_state(user_id)
        
        # Get daily productivity record for metadata (first_login_time, last_logout_time if not calculated)
        query = """
            SELECT * FROM "daily_productivity"
            WHERE "user_id" = $1 AND "date" = $2
        """
        records = await DBHelper.query_raw(query, user_id, target_date)
        
        # Use stored first_login_time and last_logout_time if we didn't calculate them from sessions
        if records:
            record = records[0]
            if first_login_time is None:
                first_login_time = record.get("first_login_time")
            if last_logout_time is None:
                last_logout_time = record.get("last_logout_time")
        
        return {
            "date": target_date.isoformat(),
            "firstLoginTime": _to_ist_iso(first_login_time),
            "lastLogoutTime": _to_ist_iso(last_logout_time),
            "totalWorkSeconds": total_work_seconds,
            "totalBreakSeconds": total_break_seconds,
            "breakCount": break_count,
            "totalWorkHours": round(total_work_seconds / 3600.0, 2),
            "totalBreakHours": round(total_break_seconds / 3600.0, 2),
            "currentState": current_state
        }
    
    @staticmethod
    async def _get_current_state(user_id: str) -> str:
        """Get current state: 'WORKING' or 'ON_BREAK'"""
        # Check for active work session
        active_session_query = """
            SELECT * FROM "user_sessions"
            WHERE "user_id" = $1 AND "session_end" IS NULL
            ORDER BY "session_start" DESC
            LIMIT 1
        """
        active_sessions = await DBHelper.query_raw(active_session_query, user_id)
        
        if active_sessions:
            return "WORKING"
        
        # Check for active break
        active_break_query = """
            SELECT * FROM "break_sessions"
            WHERE "user_id" = $1 AND "break_end" IS NULL
            ORDER BY "break_start" DESC
            LIMIT 1
        """
        active_breaks = await DBHelper.query_raw(active_break_query, user_id)
        
        if active_breaks:
            return "ON_BREAK"
        
        return "IDLE"


def _to_ist_iso(dt) -> Optional[str]:
    """Helper to convert datetime to IST ISO string"""
    if dt is None:
        return None
    ist_dt = to_ist(dt)
    return ist_dt.isoformat()

