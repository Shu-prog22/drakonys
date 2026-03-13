const express = require('express');
const session = require('express-session');
const path = require('path');
const { db, initDatabase } = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;

// Initialize database
initDatabase();

// Session store with SQLite
const SQLiteStore = require('connect-sqlite3')(session);

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(session({
  store: new SQLiteStore({
    db: 'sessions.db',
    dir: __dirname
  }),
  secret: process.env.SESSION_SECRET || 'drakonys-secret-2024',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
  }
}));

// Static files
app.use(express.static(path.join(__dirname, 'src/client')));

// Routes
const authRoutes = require('./src/routes/auth');
const dragonRoutes = require('./src/routes/dragons');
const marketRoutes = require('./src/routes/market');
const combatRoutes = require('./src/routes/combat');
const adminRoutes = require('./src/routes/admin');
const leaderboardRoutes = require('./src/routes/leaderboard');

app.use('/api/auth', authRoutes);
app.use('/api/dragons', dragonRoutes);
app.use('/api/market', marketRoutes);
app.use('/api/combat', combatRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/news', adminRoutes); // news public route also served from admin router
app.use('/api/leaderboard', leaderboardRoutes);

// Seed items if empty
function seedItems() {
  const count = db.prepare('SELECT COUNT(*) as c FROM items').get();
  if (count.c === 0) {
    const insertItem = db.prepare(
      'INSERT INTO items (name, type, effect, effect_value, price, description) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const seedAll = db.transaction(() => {
      insertItem.run('Viande Crue', 'food', 'hunger', 30, 50, 'Nourriture basique pour votre dragon');
      insertItem.run('Festin Royal', 'food', 'hunger', 70, 150, 'Un repas digne des grands dragons');
      insertItem.run('Potion de Soin', 'potion', 'health', 40, 100, 'Restaure la santé de votre dragon');
      insertItem.run('Élixir Sacré', 'potion', 'health', 100, 300, 'Soin complet miraculeux');
      insertItem.run('Herbe du Bonheur', 'food', 'happiness', 40, 80, 'Rend votre dragon heureux');
      insertItem.run('Fruit Enchanté', 'food', 'hunger_happiness', 40, 120, 'Nourriture magique polyvalente');
    });
    seedAll();
    console.log('Items seeded successfully.');
  }
}

seedItems();

// Create default admin if none exists
function createDefaultAdmin() {
  const admin = db.prepare('SELECT id FROM users WHERE is_admin = 1').get();
  if (!admin) {
    const bcrypt = require('bcrypt');
    const hash = bcrypt.hashSync('admin123', 10);
    db.prepare(
      'INSERT OR IGNORE INTO users (username, email, password_hash, is_admin, gold) VALUES (?, ?, ?, 1, 9999)'
    ).run('Admin', 'admin@drakonys.com', hash);
    console.log('Default admin created: admin@drakonys.com / admin123');
  }
}

createDefaultAdmin();

// Fallback to index.html for SPA
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'src/client/index.html'));
});

app.listen(PORT, () => {
  console.log(`Drakonys server running on http://localhost:${PORT}`);
});
