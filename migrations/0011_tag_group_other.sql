-- Tags made on the recipe form can skip choosing a group: they go in 'other'.
-- SQLite can't change a CHECK in place, and rebuilding the table would
-- cascade-delete recipe_categories, so swap the column instead (a column's
-- own CHECK goes with it when it's dropped).
ALTER TABLE categories ADD COLUMN tag_group_new TEXT NOT NULL DEFAULT 'course'
  CHECK (tag_group_new IN ('course', 'ingredient', 'kind', 'occasion', 'family', 'source', 'practical', 'other'));
UPDATE categories SET tag_group_new = tag_group;
DROP INDEX categories_tag_group;
ALTER TABLE categories DROP COLUMN tag_group;
ALTER TABLE categories RENAME COLUMN tag_group_new TO tag_group;
CREATE INDEX categories_tag_group ON categories (tag_group, name COLLATE NOCASE);
