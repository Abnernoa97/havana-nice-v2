-- Private attachments for explicit Admin broadcasts; no changes to Chat/Family originals.
CREATE TABLE IF NOT EXISTS admin_announcement_media (
 id TEXT PRIMARY KEY NOT NULL,
 object_key TEXT NOT NULL UNIQUE,
 mime_type TEXT NOT NULL,
 size_bytes INTEGER NOT NULL CHECK(size_bytes>0),
 created_at INTEGER NOT NULL,
 publish_nonce TEXT,
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_announcement_media_drafts ON admin_announcement_media(publish_nonce,expires_at);
CREATE TABLE IF NOT EXISTS admin_announcement_media_grants (
 token_hash TEXT PRIMARY KEY NOT NULL,
 notice_id TEXT NOT NULL REFERENCES admin_member_announcements(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_announcement_media_grants_expiry ON admin_announcement_media_grants(expires_at);
