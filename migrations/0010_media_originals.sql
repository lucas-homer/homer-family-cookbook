-- A cropped photo is a new file (media ids never change their bytes, so they
-- can be cached forever). The photo it was first cropped from stays in R2
-- under its own id so a later crop starts from the whole picture again.
ALTER TABLE recipe_media ADD COLUMN original_id TEXT;
ALTER TABLE recipe_media ADD COLUMN original_content_type TEXT;
