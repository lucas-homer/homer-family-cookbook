-- Account deletion (App Store guideline 5.1.1(v)). A deleted account keeps its
-- row so the recipes, notes and photos it added stay in the cookbook under the
-- same name, but its email, password, sessions, favorites and history are
-- removed and it can never sign in again. deleted_at marks it.
ALTER TABLE users ADD COLUMN deleted_at TEXT;
