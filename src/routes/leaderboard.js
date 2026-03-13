const express = require('express');
const { pool } = require('../../database');

const router = express.Router();

// GET /api/leaderboard/players - top 20 players by level + reputation
router.get('/players', async (req, res) => {
  try {
    const players = (await pool.query(`
      SELECT u.id, u.username, u.level, u.xp, u.reputation, u.gold, u.created_at,
             COUNT(d.id) as dragon_count,
             MAX(d.level) as best_dragon_level
      FROM users u
      LEFT JOIN dragons d ON d.owner_id = u.id
      GROUP BY u.id
      ORDER BY u.level DESC, u.reputation DESC, u.xp DESC
      LIMIT 20
    `)).rows;
    res.json(players);
  } catch (err) {
    console.error('Leaderboard players error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// GET /api/leaderboard/dragons - top 20 dragons by level
router.get('/dragons', async (req, res) => {
  try {
    const dragons = (await pool.query(`
      SELECT d.*, u.username as owner_name
      FROM dragons d
      JOIN users u ON u.id = d.owner_id
      ORDER BY d.level DESC, d.xp DESC
      LIMIT 20
    `)).rows;
    res.json(dragons);
  } catch (err) {
    console.error('Leaderboard dragons error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

module.exports = router;
