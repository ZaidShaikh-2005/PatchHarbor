-- One recent, aggregate scan result per GitHub account. No issue or file data.
CREATE TABLE ph_scan_report (
 account TEXT PRIMARY KEY,
 started INTEGER NOT NULL,
 summary TEXT NOT NULL
);
