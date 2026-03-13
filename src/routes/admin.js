const express = require('express');
const { pool } = require('../../database');
const { requireAdmin } = require('../middleware/auth');

const router = express.Router();

// PUBLIC: GET /api/news (also mounted at /api/admin/news for convenience)
router.get('/news', async (req, res) => {
  try {
    const news = (await pool.query(`
      SELECT n.*, u.username as author_name
      FROM news n
      LEFT JOIN users u ON u.id = n.author_id
      ORDER BY n.created_at DESC
      LIMIT 10
    `)).rows;
    res.json(news);
  } catch (err) {
    console.error('Get news error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// ADMIN: POST /api/admin/news
router.post('/news', requireAdmin, async (req, res) => {
  const { title, content } = req.body;
  if (!title || !content) {
    return res.status(400).json({ error: 'Titre et contenu requis.' });
  }

  try {
    const result = await pool.query(
      'INSERT INTO news (title, content, author_id) VALUES ($1, $2, $3) RETURNING id',
      [title, content, req.session.userId]
    );

    const news = (await pool.query('SELECT * FROM news WHERE id = $1', [result.rows[0].id])).rows[0];
    res.status(201).json(news);
  } catch (err) {
    console.error('Post news error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// ADMIN: DELETE /api/admin/news/:id
router.delete('/news/:id', requireAdmin, async (req, res) => {
  try {
    const news = (await pool.query('SELECT id FROM news WHERE id = $1', [req.params.id])).rows[0];
    if (!news) return res.status(404).json({ error: 'Article non trouvé.' });

    await pool.query('DELETE FROM news WHERE id = $1', [req.params.id]);
    res.json({ message: 'Article supprimé.' });
  } catch (err) {
    console.error('Delete news error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// ADMIN: GET /api/admin/users
router.get('/users', requireAdmin, async (req, res) => {
  try {
    const users = (await pool.query(`
      SELECT u.id, u.username, u.email, u.level, u.xp, u.gold, u.reputation, u.is_admin, u.created_at,
             COUNT(d.id) as dragon_count
      FROM users u
      LEFT JOIN dragons d ON d.owner_id = u.id
      GROUP BY u.id
      ORDER BY u.created_at DESC
    `)).rows;
    res.json(users);
  } catch (err) {
    console.error('Get users error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// ADMIN: POST /api/admin/give-gold
router.post('/give-gold', requireAdmin, async (req, res) => {
  const { userId, amount } = req.body;
  if (!userId || !amount || amount < 1) {
    return res.status(400).json({ error: 'User ID et montant valide requis.' });
  }

  try {
    const user = (await pool.query('SELECT id, username FROM users WHERE id = $1', [userId])).rows[0];
    if (!user) return res.status(404).json({ error: 'Utilisateur non trouvé.' });

    await pool.query('UPDATE users SET gold = gold + $1 WHERE id = $2', [amount, userId]);
    const updated = (await pool.query('SELECT id, username, gold FROM users WHERE id = $1', [userId])).rows[0];

    res.json({ user: updated, message: `${amount} or donné à ${user.username}.` });
  } catch (err) {
    console.error('Give gold error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// ADMIN: POST /api/admin/promote
router.post('/promote', requireAdmin, async (req, res) => {
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: 'User ID requis.' });

  try {
    await pool.query('UPDATE users SET is_admin = 1 WHERE id = $1', [userId]);
    res.json({ message: 'Utilisateur promu administrateur.' });
  } catch (err) {
    console.error('Promote error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// ADMIN: GET /api/admin/stats
router.get('/stats', requireAdmin, async (req, res) => {
  try {
    const userCount = (await pool.query('SELECT COUNT(*) as c FROM users')).rows[0];
    const dragonCount = (await pool.query('SELECT COUNT(*) as c FROM dragons')).rows[0];
    const eggCount = (await pool.query('SELECT COUNT(*) as c FROM eggs WHERE hatched = 0')).rows[0];
    const combatCount = (await pool.query('SELECT COUNT(*) as c FROM combat_logs')).rows[0];
    const marketCount = (await pool.query('SELECT COUNT(*) as c FROM market_listings')).rows[0];

    res.json({
      users: parseInt(userCount.c),
      dragons: parseInt(dragonCount.c),
      eggs: parseInt(eggCount.c),
      combats: parseInt(combatCount.c),
      marketListings: parseInt(marketCount.c)
    });
  } catch (err) {
    console.error('Stats error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

module.exports = router;
