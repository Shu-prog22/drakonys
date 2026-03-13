const express = require('express');
const { db } = require('../../database');

const router = express.Router();

// GET /api/leaderboard/players - top 20 players by level + reputation
router.get('/players', (req, res) => {
  const players = db.prepare(`
    SELECT u.id, u.username, u.level, u.xp, u.reputation, u.gold, u.created_at,
           COUNT(d.id) as dragon_count,
           MAX(d.level) as best_dragon_level
    FROM users u
    LEFT JOIN dragons d ON d.owner_id = u.id
    GROUP BY u.id
    ORDER BY u.level DESC, u.reputation DESC, u.xp DESC
    LIMIT 20
  `).all();
  res.json(players);
});

// GET /api/leaderboard/dragons - top 20 dragons by level
router.get('/dragons', (req, res) => {
  const dragons = db.prepare(`
    SELECT d.*, u.username as owner_name
    FROM dragons d
    JOIN users u ON u.id = d.owner_id
    ORDER BY d.level DESC, d.xp DESC
    LIMIT 20
  `).all();
  res.json(dragons);
});

module.exports = router;
