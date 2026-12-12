// Connection to the MyFinance cloud database (Supabase).
// VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY come from Vercel's
// environment settings. The anon ("publishable") key is designed to be
// public — Row Level Security in the database protects the data.
// The service_role / secret key must NEVER be put in this app.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase: SupabaseClient | null =
  url && key
    ? createClient(url, key, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      })
    : null;
