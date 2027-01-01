CREATE TABLE IF NOT EXISTS frontbase_marketing_release_v1 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('publish','restore','legacy')),
  content TEXT
);