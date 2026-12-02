-- Why a video could not play on the wall (2026-12): YouTube's own refusal, in words, or NULL.
ALTER TABLE watch_items ADD COLUMN problem TEXT;
