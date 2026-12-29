import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

export const AADHAAR_BUCKET = import.meta.env.VITE_AADHAAR_BUCKET?.trim() || 'aadhaar-images';

function looksConfigured(url, key) {
  if (!url || !key) return false;
  if (url.includes('your-project-ref') || key.includes('your-public-anon-key')) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

/** True when both Supabase environment variables are present and plausible. */
export const isSupabaseConfigured = looksConfigured(supabaseUrl, supabaseAnonKey);

/**
 * The Supabase client, or null if configuration is missing.
 * Uses ONLY the public anon key; all data access is enforced by RLS.
 */
export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null;
