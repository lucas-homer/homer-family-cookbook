-- Shared invite links: one link that several people can use, up to max_uses.
-- used_at now means "used up" (use_count reached max_uses); used_by is only
-- set for single-use invites. invite_uses records who joined with which link.
ALTER TABLE invites ADD COLUMN max_uses INTEGER NOT NULL DEFAULT 1 CHECK (max_uses >= 1);
ALTER TABLE invites ADD COLUMN use_count INTEGER NOT NULL DEFAULT 0;
UPDATE invites SET use_count = 1 WHERE used_at IS NOT NULL;

CREATE TABLE invite_uses (
  invite_id TEXT NOT NULL REFERENCES invites (id) ON DELETE CASCADE,
  user_id   TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  used_at   TEXT NOT NULL,
  PRIMARY KEY (invite_id, user_id)
);
