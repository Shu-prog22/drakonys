const express = require('express');
const { db } = require('../../database');
const { requireAdmin } = require('../middleware/auth');

const router = express.Router();

// PUBLIC: GET /api/news (also mounted at /api/admin/news for convenience)
router.get('/news', (req, res) => {
  const news = db.prepare(`
    SELECT n.*, u.username as author_name
    FROM news n
    LEFT JOIN users u ON u.id = n.author_id
    ORDER BY n.created_at DESC
    LIMIT 10
  `).all();
  res.json(news);
});

// ADMIN: POST /api/admin/news
router.post('/news', requireAdmin, (req, res) => {
  const { title, content } = req.body;
  if (!title || !content) {
    return res.status(400).json({ error: 'Titre et contenu requis.' });
  }

  const result = db.prepare(
    'INSERT INTO news (title, content, author_id) VALUES (?, ?, ?)'
  ).run(title, content, req.session.userId);

  const news = db.prepare('SELECT * FROM news WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json(news);
});

// ADMIN: DELETE /api/admin/news/:id
router.delete('/news/:id', requireAdmin, (req, res) => {
  const news = db.prepare('SELECT id FROM news WHERE id = ?').get(req.params.id);
  if (!news) return res.status(404).json({ error: 'Article non trouvé.' });

  db.prepare('DELETE FROM news WHERE id = ?').run(req.params.id);
  res.json({ message: 'Article supprimé.' });
});

// ADMIN: GET /api/admin/users
router.get('/users', requireAdmin, (req, res) => {
  const users = db.prepare(`
    SELECT u.id, u.username, u.email, u.level, u.xp, u.gold, u.reputation, u.is_admin, u.created_at,
           COUNT(d.id) as dragon_count
    FROM users u
    LEFT JOIN dragons d ON d.owner_id = u.id
    GROUP BY u.id
    ORDER BY u.created_at DESC
  `).all();
  res.json(users);
});

// ADMIN: POST /api/admin/give-gold
router.post('/give-gold', requireAdmin, (req, res) => {
  const { userId, amount } = req.body;
  if (!userId || !amount || amount < 1) {
    return res.status(400).json({ error: 'User ID et montant valide requis.' });
  }

  const user = db.prepare('SELECT id, username FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: 'Utilisateur non trouvé.' });

  db.prepare('UPDATE users SET gold = gold + ? WHERE id = ?').run(amount, userId);
  const updated = db.prepare('SELECT id, username, gold FROM users WHERE id = ?').get(userId);

  res.json({ user: updated, message: `${amount} or donné à ${user.username}.` });
});

// ADMIN: POST /api/admin/promote
router.post('/promote', requireAdmin, (req, res) => {
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: 'User ID requis.' });

  db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(userId);
  res.json({ message: 'Utilisateur promu administrateur.' });
});

// ADMIN: GET /api/admin/stats
router.get('/stats', requireAdmin, (req, res) => {
  const userCount = db.prepare('SELECT COUNT(*) as c FROM users').get();
  const dragonCount = db.prepare('SELECT COUNT(*) as c FROM dragons').get();
  const eggCount = db.prepare('SELECT COUNT(*) as c FROM eggs WHERE hatched = 0').get();
  const combatCount = db.prepare('SELECT COUNT(*) as c FROM combat_logs').get();
  const marketCount = db.prepare('SELECT COUNT(*) as c FROM market_listings').get();

  res.json({
    users: userCount.c,
    dragons: dragonCount.c,
    eggs: eggCount.c,
    combats: combatCount.c,
    marketListings: marketCount.c
  });
});

module.exports = router;
