CREATE TABLE ph_app (slot INTEGER PRIMARY KEY CHECK(slot=1), config TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE ph_session (sid TEXT PRIMARY KEY, account TEXT NOT NULL, login TEXT NOT NULL, credential TEXT NOT NULL, ai TEXT, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX ph_expires ON ph_session(expires);
--> statement-breakpoint
CREATE TABLE ph_saved (account TEXT NOT NULL, ticket TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY(account,ticket));
--> statement-breakpoint
CREATE TABLE ph_fix (id TEXT PRIMARY KEY, account TEXT NOT NULL, ticket TEXT NOT NULL, stage TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL, result TEXT);
--> statement-breakpoint
CREATE INDEX ph_work ON ph_fix(account,created);
--> statement-breakpoint
CREATE TABLE ph_limit (account TEXT NOT NULL, bucket INTEGER NOT NULL, action TEXT NOT NULL, hits INTEGER NOT NULL, PRIMARY KEY(account,bucket,action));
