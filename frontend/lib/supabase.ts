import { createClient } from '@supabase/supabase-js';

// Supabase configuration
// Get the SUPABASE_ANON_KEY from your Supabase project settings -> API
// This is safe to use in the browser (different from SERVICE_ROLE_KEY)
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://zldzvfldyzxpiltiuccv.supabase.co';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

if (!supabaseAnonKey && typeof window !== 'undefined') {
  console.error('⚠️ NEXT_PUBLIC_SUPABASE_ANON_KEY is not set. Please add it to your environment variables.');
}

// Create a single supabase client for interacting with your database
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
