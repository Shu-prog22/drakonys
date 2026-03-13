const Database = require('better-sqlite3');
const path = require('path');

const dbPath = process.env.DB_PATH || path.join(__dirname, 'drakonys.db');
const db = new Database(dbPath);

// Enable WAL mode for better performance
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      level INTEGER DEFAULT 1,
      xp INTEGER DEFAULT 0,
      gold INTEGER DEFAULT 500,
      reputation INTEGER DEFAULT 0,
      is_admin INTEGER DEFAULT 0,
      reset_token TEXT,
      reset_expires INTEGER,
      created_at INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS dragons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER REFERENCES users(id),
      name TEXT NOT NULL,
      race TEXT NOT NULL,
      gender TEXT NOT NULL,
      level INTEGER DEFAULT 1,
      xp INTEGER DEFAULT 0,
      strength INTEGER NOT NULL,
      agility INTEGER NOT NULL,
      magic INTEGER NOT NULL,
      health INTEGER DEFAULT 100,
      max_health INTEGER DEFAULT 100,
      hunger INTEGER DEFAULT 100,
      happiness INTEGER DEFAULT 100,
      for_sale INTEGER DEFAULT 0,
      sale_price INTEGER DEFAULT 0,
      parent1_id INTEGER,
      parent2_id INTEGER,
      generation INTEGER DEFAULT 1,
      created_at INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS eggs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER REFERENCES users(id),
      parent1_id INTEGER,
      parent2_id INTEGER,
      race TEXT NOT NULL,
      incubation_end INTEGER NOT NULL,
      hatched INTEGER DEFAULT 0,
      created_at INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      effect TEXT NOT NULL,
      effect_value INTEGER NOT NULL,
      price INTEGER NOT NULL,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      item_id INTEGER REFERENCES items(id),
      quantity INTEGER DEFAULT 1,
      UNIQUE(user_id, item_id)
    );

    CREATE TABLE IF NOT EXISTS actions_cooldown (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      dragon_id INTEGER REFERENCES dragons(id),
      action_type TEXT NOT NULL,
      last_action INTEGER NOT NULL,
      UNIQUE(user_id, dragon_id, action_type)
    );

    CREATE TABLE IF NOT EXISTS combat_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attacker_id INTEGER REFERENCES dragons(id),
      defender_name TEXT NOT NULL,
      defender_race TEXT,
      winner TEXT NOT NULL,
      xp_gained INTEGER DEFAULT 0,
      gold_gained INTEGER DEFAULT 0,
      log TEXT,
      created_at INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS news (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      author_id INTEGER REFERENCES users(id),
      created_at INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS market_listings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      seller_id INTEGER REFERENCES users(id),
      dragon_id INTEGER REFERENCES dragons(id),
      price INTEGER NOT NULL,
      created_at INTEGER DEFAULT (unixepoch())
    );
  `);
}

module.exports = { db, initDatabase };
