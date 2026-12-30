-- The time zone at the venue, such as Africa/Lagos. Every visitor sees wedding and event times in it.
-- Blank means not recorded yet: weddings made before this column take the zone of the couple's own
-- browser, where their times were typed, when the couple next opens their pages.
ALTER TABLE weddings ADD COLUMN IF NOT EXISTS time_zone text NOT NULL DEFAULT '';
