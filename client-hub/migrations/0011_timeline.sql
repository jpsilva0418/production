-- Wedding-day makeup timeline (owner request, 1 Dec 2026). The bride fills in her key
-- times; Leti builds the grid (time slots x artists); the bride may put names in slots.
ALTER TABLE weddings ADD COLUMN ceremony_time TEXT NOT NULL DEFAULT '';
ALTER TABLE weddings ADD COLUMN photos_ready_time TEXT NOT NULL DEFAULT '';
ALTER TABLE weddings ADD COLUMN venue_access_time TEXT NOT NULL DEFAULT '';
ALTER TABLE weddings ADD COLUMN timeline_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE weddings ADD COLUMN timeline TEXT;
