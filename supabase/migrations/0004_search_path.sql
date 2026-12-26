-- Pin the one trigger function that had no fixed search path (Supabase security advisor, lint 0011).
alter function refuse_change() set search_path = public;
