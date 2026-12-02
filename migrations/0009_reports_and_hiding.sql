-- Reporting and hiding (App Store guideline 1.2, user-generated content).
-- A member reports a recipe to the family admins, and can hide everything a
-- particular person adds. Admins resolve reports: dismiss, delete the recipe,
-- or remove the person from the cookbook.

CREATE TABLE reports (
  id           TEXT PRIMARY KEY,
  -- Kept when the recipe is deleted, so the admin's history still reads well.
  recipe_id    TEXT REFERENCES recipes (id) ON DELETE SET NULL,
  recipe_title TEXT NOT NULL,
  author_id    TEXT REFERENCES users (id) ON DELETE SET NULL,
  reporter_id  TEXT REFERENCES users (id) ON DELETE SET NULL,
  reason       TEXT NOT NULL CHECK (reason IN ('offensive', 'spam', 'private-info', 'other')),
  details      TEXT,
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'recipe-deleted', 'member-removed')),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  resolved_at  TEXT,
  resolved_by  TEXT REFERENCES users (id) ON DELETE SET NULL
);
CREATE INDEX reports_status ON reports (status, created_at);

-- "Hide June's recipes": per viewer, private to them.
CREATE TABLE hidden_authors (
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  author_id  TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, author_id)
);
