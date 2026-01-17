/**
 * IST (Indian Standard Time) utilities for frontend
 * All date/time formatting should use IST to match backend
 */

const IST_TIMEZONE = 'Asia/Kolkata';

/**
 * Format a date string to IST timezone
 * @param dateString - ISO date string from backend
 * @param options - Intl.DateTimeFormatOptions
 * @returns Formatted date string in IST
 */
export function formatISTDate(
  dateString: string | null | undefined,
  options: Intl.DateTimeFormatOptions = {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: IST_TIMEZONE,
  }
): string {
  if (!dateString) return 'N/A';
  
  try {
    const date = new Date(dateString);
    return new Intl.DateTimeFormat('en-IN', {
      ...options,
      timeZone: IST_TIMEZONE,
    }).format(date);
  } catch {
    return dateString;
  }
}

/**
 * Format a date string to IST date only (no time)
 */
export function formatISTDateOnly(dateString: string | null | undefined): string {
  return formatISTDate(dateString, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: IST_TIMEZONE,
  });
}

/**
 * Format a date string to IST time only (no date)
 */
export function formatISTTime(dateString: string | null | undefined): string {
  return formatISTDate(dateString, {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: IST_TIMEZONE,
  });
}

/**
 * Format a date string to IST with date and time (compact format for cards)
 */
export function formatISTDateTimeShort(dateString: string | null | undefined): string {
  return formatISTDate(dateString, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: IST_TIMEZONE,
  });
}

/**
 * Get current IST time from backend
 * This is the authoritative time source - use this instead of new Date()
 */
export async function getISTTime(): Promise<Date> {
  try {
    const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || '';
    const getApiBaseURL = (): string => {
      if (!API_BASE_URL) {
        return '/api';
      }
      let baseUrl = API_BASE_URL.trim().replace(/\/+$/, '');
      if (baseUrl.endsWith('/api')) {
        baseUrl = baseUrl.slice(0, -4);
      }
      return `${baseUrl}/api`;
    };

    const response = await fetch(`${getApiBaseURL()}/time/ist`);
    const data = await response.json();
    return new Date(data.timestamp);
  } catch (error) {
    console.error('Failed to fetch IST time, falling back to local time:', error);
    // Fallback to local time if API fails (not ideal, but better than breaking)
    return new Date();
  }
}

/**
 * Get current IST date string (YYYY-MM-DD)
 * Uses local time with IST timezone - no API call needed
 */
export function getISTDateString(): string {
  // Use local time with IST timezone instead of API call
  const now = new Date();
  const istTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  return istTime.toISOString().split('T')[0];
}

