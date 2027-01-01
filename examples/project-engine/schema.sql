-- One verified destination per database. Never update a site's identity in place.
CREATE TABLE IF NOT EXISTS fb_project_target (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  engine TEXT NOT NULL, host TEXT NOT NULL, scope TEXT NOT NULL,
  environment TEXT NOT NULL, worker TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS fb_public_pages (
  engine TEXT NOT NULL, host TEXT NOT NULL, scope TEXT NOT NULL,
  page_id TEXT PRIMARY KEY NOT NULL, path TEXT NOT NULL UNIQUE,
  document TEXT NOT NULL, hash TEXT, published_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS fb_public_history (
  revision INTEGER PRIMARY KEY AUTOINCREMENT,
  engine TEXT, host TEXT, scope TEXT, page_id TEXT, path TEXT,
  document TEXT, hash TEXT, published_at TEXT, withdrawn INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS fb_page_insert AFTER INSERT ON fb_public_pages BEGIN
  INSERT INTO fb_public_history (engine,host,scope,page_id,path,document,hash,published_at,withdrawn)
  VALUES (NEW.engine,NEW.host,NEW.scope,NEW.page_id,NEW.path,NEW.document,NEW.hash,NEW.published_at,0);
END;
CREATE TRIGGER IF NOT EXISTS fb_page_update AFTER UPDATE ON fb_public_pages BEGIN
  INSERT INTO fb_public_history (engine,host,scope,page_id,path,document,hash,published_at,withdrawn)
  VALUES (NEW.engine,NEW.host,NEW.scope,NEW.page_id,NEW.path,NEW.document,NEW.hash,NEW.published_at,0);
END;
CREATE TRIGGER IF NOT EXISTS fb_page_delete AFTER DELETE ON fb_public_pages BEGIN
  INSERT INTO fb_public_history (engine,host,scope,page_id,path,document,hash,published_at,withdrawn)
  VALUES (OLD.engine,OLD.host,OLD.scope,OLD.page_id,OLD.path,OLD.document,OLD.hash,OLD.published_at,1);
END;