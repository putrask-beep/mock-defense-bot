import { createClient } from '@supabase/supabase-js';

export type DefenseMode = 'sidang' | 'wawancara';
export type DefenseStrictness = 'kritis' | 'killer';
export type DefenseAction = 'start' | 'reply' | 'evaluate';

export interface DefenseChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

const rawSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const rawSupabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  '';

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const isSupabaseConfigured =
  isValidHttpUrl(rawSupabaseUrl) &&
  rawSupabaseAnonKey.trim().length > 0 &&
  rawSupabaseAnonKey !== 'ISI_ANON_KEY_SUPABASE_DISINI';

const supabaseUrl = isValidHttpUrl(rawSupabaseUrl)
  ? rawSupabaseUrl
  : 'https://placeholder.supabase.co';
const supabaseAnonKey =
  rawSupabaseAnonKey.trim().length > 0
    ? rawSupabaseAnonKey
    : 'placeholder-anon-key';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
