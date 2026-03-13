const express = require('express');
const session = require('express-session');
const path = require('path');
const { pool, initDatabase } = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;

// Trust Railway's reverse proxy (required for secure cookies over HTTPS)
app.set('trust proxy', 1);

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Session store with PostgreSQL
const pgSession = require('connect-pg-simple')(session);

app.use(session({
  store: new pgSession({ pool, createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET || 'drakonys-secret-2024',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    secure: !!process.env.RAILWAY_ENVIRONMENT,
    httpOnly: true,
    sameSite: 'lax'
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

// Fallback to index.html for SPA
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'src/client/index.html'));
});

// Seed items if empty
async function seedItems() {
  const result = await pool.query('SELECT COUNT(*) as c FROM items');
  if (parseInt(result.rows[0].c) === 0) {
    await pool.query(
      'INSERT INTO items (name, type, effect, effect_value, price, description) VALUES ($1, $2, $3, $4, $5, $6)',
      ['Viande Crue', 'food', 'hunger', 30, 50, 'Nourriture basique pour votre dragon']
    );
    await pool.query(
      'INSERT INTO items (name, type, effect, effect_value, price, description) VALUES ($1, $2, $3, $4, $5, $6)',
      ['Festin Royal', 'food', 'hunger', 70, 150, 'Un repas digne des grands dragons']
    );
    await pool.query(
      'INSERT INTO items (name, type, effect, effect_value, price, description) VALUES ($1, $2, $3, $4, $5, $6)',
      ['Potion de Soin', 'potion', 'health', 40, 100, 'Restaure la santé de votre dragon']
    );
    await pool.query(
      'INSERT INTO items (name, type, effect, effect_value, price, description) VALUES ($1, $2, $3, $4, $5, $6)',
      ['Élixir Sacré', 'potion', 'health', 100, 300, 'Soin complet miraculeux']
    );
    await pool.query(
      'INSERT INTO items (name, type, effect, effect_value, price, description) VALUES ($1, $2, $3, $4, $5, $6)',
      ['Herbe du Bonheur', 'food', 'happiness', 40, 80, 'Rend votre dragon heureux']
    );
    await pool.query(
      'INSERT INTO items (name, type, effect, effect_value, price, description) VALUES ($1, $2, $3, $4, $5, $6)',
      ['Fruit Enchanté', 'food', 'hunger_happiness', 40, 120, 'Nourriture magique polyvalente']
    );
    console.log('Items seeded successfully.');
  }
}

// Create default admin if none exists
async function createDefaultAdmin() {
  const result = await pool.query('SELECT id FROM users WHERE is_admin = 1');
  if (result.rows.length === 0) {
    const bcrypt = require('bcrypt');
    const hash = await bcrypt.hash('admin123', 10);
    await pool.query(
      'INSERT INTO users (username, email, password_hash, is_admin, gold) VALUES ($1, $2, $3, 1, 9999) ON CONFLICT DO NOTHING',
      ['Admin', 'admin@drakonys.com', hash]
    );
    console.log('Default admin created: admin@drakonys.com / admin123');
  }
}

(async () => {
  try {
    await initDatabase();
    await seedItems();
    await createDefaultAdmin();

    app.listen(PORT, () => {
      console.log(`Drakonys server running on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
})();
