-- The data file. Times ending in _min are minutes since 1970, times ending in _ms are milliseconds since 1970.

CREATE TABLE tables (
  id        INTEGER PRIMARY KEY,
  seats     INTEGER NOT NULL CHECK (seats > 0),
  by_window INTEGER NOT NULL CHECK (by_window IN (0, 1))
) STRICT;

CREATE TABLE joins (                                      -- two tables that may be pushed together
  first  INTEGER NOT NULL REFERENCES tables,
  second INTEGER NOT NULL REFERENCES tables,
  PRIMARY KEY (first, second),
  CHECK (first < second)
) STRICT;

CREATE TABLE bookings (                                   -- everybody who booked, and people who came to the door. Marked, never deleted
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT    NOT NULL CHECK (kind IN ('guest', 'door')),
  status     TEXT    NOT NULL CHECK (status IN ('asked', 'booked', 'seated', 'left', 'given', 'cancelled', 'declined', 'waiting', 'gone')),
  link       TEXT    UNIQUE,                              -- the guest's secret; people from the door have none
  request_id TEXT    NOT NULL UNIQUE,                     -- made by the screen, so that a double tap is one booking
  attempt    INTEGER NOT NULL DEFAULT 1,                  -- which try of that form is on it: an older one that arrives late changes nothing
  name       TEXT    NOT NULL CHECK (name <> ''),
  phone      TEXT    NOT NULL DEFAULT '',
  note       TEXT    NOT NULL DEFAULT '',
  people     INTEGER NOT NULL CHECK (people > 0),
  wish       TEXT    NOT NULL CHECK (wish IN ('window', 'any')),
  evening    TEXT    NOT NULL,                            -- 2026-12-18; after midnight it's still the evening before
  start_min  INTEGER NOT NULL,                            -- the booked time; for people from the door, when they came
  held_until INTEGER NOT NULL,                            -- when the host decides
  kept       INTEGER NOT NULL DEFAULT 0 CHECK (kept IN (0, 1)),
  says_late  INTEGER,                                     -- "I'm running late": 10, 20 or 30
  moved      INTEGER NOT NULL DEFAULT 0 CHECK (moved IN (0, 1)),
  door_since INTEGER,                                     -- waiting at the door since
  came_min   INTEGER,
  left_min   INTEGER,
  made_ms    INTEGER NOT NULL,
  CHECK (kind = 'door' OR (link IS NOT NULL AND phone <> ''))
) STRICT;
CREATE INDEX bookings_by_evening ON bookings (evening, status);

CREATE TABLE holds (                                      -- which booking has which table, and when. One row for each table
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES bookings,
  table_id   INTEGER NOT NULL REFERENCES tables,
  from_min   INTEGER NOT NULL,
  until_min  INTEGER NOT NULL,
  active     INTEGER NOT NULL CHECK (active IN (0, 1)),   -- 0: given away, cancelled, declined or left. The row stays, for Undo and as a record
  sitting    INTEGER NOT NULL DEFAULT 0 CHECK (sitting IN (0, 1)),
  UNIQUE (booking_id, table_id),
  CHECK (active = 0 OR until_min > from_min),
  CHECK (sitting = 0 OR active = 1)
) STRICT;
CREATE INDEX holds_by_table ON holds (table_id, from_min) WHERE active = 1;

-- No table is held twice at overlapping times, whatever the code does.
CREATE TRIGGER holds_overlap_insert AFTER INSERT ON holds WHEN NEW.active = 1 BEGIN
  SELECT RAISE(ABORT, 'table_taken') WHERE EXISTS (SELECT 1 FROM holds
    WHERE table_id = NEW.table_id AND active = 1 AND id <> NEW.id AND from_min < NEW.until_min AND until_min > NEW.from_min);
END;
CREATE TRIGGER holds_overlap_update AFTER UPDATE ON holds WHEN NEW.active = 1 BEGIN
  SELECT RAISE(ABORT, 'table_taken') WHERE EXISTS (SELECT 1 FROM holds
    WHERE table_id = NEW.table_id AND active = 1 AND id <> NEW.id AND from_min < NEW.until_min AND until_min > NEW.from_min);
END;
-- And only one party sits at a table, even when one stays longer than planned.
CREATE UNIQUE INDEX one_party_at_a_table ON holds (table_id) WHERE sitting = 1;

CREATE TABLE history (                                    -- what happened to a booking, and who did it
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES bookings,
  at_ms      INTEGER NOT NULL,
  who        TEXT    NOT NULL CHECK (who IN ('guest', 'host', 'app')),
  what       TEXT    NOT NULL,
  detail     TEXT    NOT NULL DEFAULT ''                  -- tables, times and which fields were corrected; nothing about the person
) STRICT;
CREATE INDEX history_by_booking ON history (booking_id, id);

CREATE TABLE host (                                       -- the one host account
  id       INTEGER PRIMARY KEY CHECK (id = 1),
  password TEXT NOT NULL                                  -- scrypt, with its own salt: never the password itself
) STRICT;

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,                            -- the cookie's value itself isn't stored
  ends_ms    INTEGER NOT NULL
) STRICT;

CREATE TABLE marks (                                      -- browsers where the host has signed in before: their wrong passwords are counted apart
  mark_hash TEXT PRIMARY KEY,                             -- the cookie's value itself isn't stored
  ends_ms   INTEGER NOT NULL
) STRICT;

PRAGMA user_version = 3;
