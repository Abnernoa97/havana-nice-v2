-- Additive administrative observation history. No existing rows are rewritten.
-- Receipt cursors are cumulative confirmations, not proof of each message being seen.
CREATE TABLE IF NOT EXISTS member_observation_events (
 id TEXT PRIMARY KEY NOT NULL,
 actor_id TEXT NOT NULL REFERENCES chat_members(actor_id) ON DELETE CASCADE,
 event_type TEXT NOT NULL CHECK(event_type IN ('chat.read','audio.listen')),
 target_id TEXT NOT NULL,
 detail TEXT NOT NULL DEFAULT '',
 occurred_at INTEGER NOT NULL,
 platform TEXT NOT NULL DEFAULT '',
 seconds INTEGER NOT NULL DEFAULT 0 CHECK(seconds BETWEEN 0 AND 86400)
);
CREATE INDEX IF NOT EXISTS idx_member_observation_by_actor ON member_observation_events(actor_id,occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_announcements_page ON admin_member_announcements(created_at DESC,broadcast_id DESC,recipient_id);
CREATE TRIGGER IF NOT EXISTS log_member_chat_read_first
AFTER INSERT ON chat_read_receipts WHEN NEW.last_read_seq>0
BEGIN
 INSERT INTO member_observation_events(id,actor_id,event_type,target_id,detail,occurred_at)
 SELECT lower(hex(randomblob(16))),NEW.actor_id,'chat.read',CAST(NEW.last_read_seq AS TEXT),CAST(NEW.last_read_seq AS TEXT),
 CAST(unixepoch(NEW.updated_at,'subsec')*1000 AS INTEGER)
 WHERE EXISTS(SELECT 1 FROM chat_members WHERE actor_id=NEW.actor_id AND active=1);
END;
CREATE TRIGGER IF NOT EXISTS log_member_chat_read_advance
AFTER UPDATE OF last_read_seq ON chat_read_receipts WHEN NEW.last_read_seq>OLD.last_read_seq
BEGIN
 INSERT INTO member_observation_events(id,actor_id,event_type,target_id,detail,occurred_at)
 SELECT lower(hex(randomblob(16))),NEW.actor_id,'chat.read',CAST(NEW.last_read_seq AS TEXT),CAST(NEW.last_read_seq AS TEXT),
 CAST(unixepoch(NEW.updated_at,'subsec')*1000 AS INTEGER)
 WHERE EXISTS(SELECT 1 FROM chat_members WHERE actor_id=NEW.actor_id AND active=1);
END;
