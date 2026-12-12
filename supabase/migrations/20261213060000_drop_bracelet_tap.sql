-- Undo 20261213050000_bracelet_tap: we keep the simple 4-letter drink code at the bar (no bracelet tap mock-up).
-- The table was empty when this was written. Version after 20261213050000, the latest on the shared DB.
drop function if exists bracelet_tap(text);
drop function if exists bracelet_redeem(text, text);
drop function if exists bracelet_link();
alter publication supabase_realtime drop table bracelets;
drop table if exists bracelets;
