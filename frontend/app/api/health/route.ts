/**
 * Health check endpoint for Cloud Run
 * 
 * CLOUD RUN: This endpoint allows infrastructure to verify the frontend is running.
 * Returns 200 OK with basic service information.
 */
import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'Task Manager Frontend',
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || 'production',
    apiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL || 'not configured',
  }, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store, must-revalidate',
    },
  });
}
