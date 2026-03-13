const express = require('express');
const bcrypt = require('bcrypt');
const { pool } = require('../../database');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

const RACE_STATS = {
  'Feu':      { strength: 18, agility: 12, magic: 8 },
  'Forêt':    { strength: 13, agility: 13, magic: 12 },
  'Sage':     { strength: 7,  agility: 11, magic: 20 },
  'Montagne': { strength: 16, agility: 8,  magic: 10 },
  'Plaine':   { strength: 12, agility: 18, magic: 8 },
  'Eau':      { strength: 10, agility: 14, magic: 16 }
};

// POST /api/auth/register
router.post('/register', async (req, res) => {
  const { username, email, password } = req.body;

  if (!username || !email || !password) {
    return res.status(400).json({ error: 'Tous les champs sont requis.' });
  }
  if (username.length < 3 || username.length > 20) {
    return res.status(400).json({ error: 'Le nom d\'utilisateur doit avoir entre 3 et 20 caractères.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Le mot de passe doit avoir au moins 6 caractères.' });
  }

  try {
    const existing = (await pool.query('SELECT id FROM users WHERE username = $1 OR email = $2', [username, email])).rows[0];
    if (existing) {
      return res.status(409).json({ error: 'Ce nom d\'utilisateur ou email est déjà utilisé.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const insertResult = await pool.query(
      'INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3) RETURNING id',
      [username, email, passwordHash]
    );

    const userId = insertResult.rows[0].id;
    const user = (await pool.query(
      'SELECT id, username, email, level, xp, gold, reputation, is_admin FROM users WHERE id = $1',
      [userId]
    )).rows[0];

    req.session.userId = user.id;
    req.session.username = user.username;
    req.session.isAdmin = user.is_admin === 1;

    res.status(201).json({ user, needsDragon: true });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Erreur serveur lors de l\'inscription.' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email et mot de passe requis.' });
  }

  try {
    const user = (await pool.query('SELECT * FROM users WHERE email = $1', [email])).rows[0];
    if (!user) {
      return res.status(401).json({ error: 'Email ou mot de passe incorrect.' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Email ou mot de passe incorrect.' });
    }

    req.session.userId = user.id;
    req.session.username = user.username;
    req.session.isAdmin = user.is_admin === 1;

    const dragonCount = (await pool.query('SELECT COUNT(*) as c FROM dragons WHERE owner_id = $1', [user.id])).rows[0];

    res.json({
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        level: user.level,
        xp: user.xp,
        gold: user.gold,
        reputation: user.reputation,
        is_admin: user.is_admin
      },
      needsDragon: parseInt(dragonCount.c) === 0
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Erreur serveur lors de la connexion.' });
  }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) return res.status(500).json({ error: 'Erreur lors de la déconnexion.' });
    res.json({ message: 'Déconnecté avec succès.' });
  });
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res) => {
  try {
    const user = (await pool.query(
      'SELECT id, username, email, level, xp, gold, reputation, is_admin FROM users WHERE id = $1',
      [req.session.userId]
    )).rows[0];
    if (!user) return res.status(404).json({ error: 'Utilisateur non trouvé.' });

    const dragonCount = (await pool.query('SELECT COUNT(*) as c FROM dragons WHERE owner_id = $1', [user.id])).rows[0];
    res.json({ ...user, dragonCount: parseInt(dragonCount.c) });
  } catch (err) {
    console.error('Me error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// POST /api/auth/choose-dragon
router.post('/choose-dragon', requireAuth, async (req, res) => {
  const { name, race, gender } = req.body;

  if (!name || !race || !gender) {
    return res.status(400).json({ error: 'Nom, race et genre requis.' });
  }

  const validRaces = Object.keys(RACE_STATS);
  if (!validRaces.includes(race)) {
    return res.status(400).json({ error: 'Race invalide.' });
  }
  if (!['M', 'F'].includes(gender)) {
    return res.status(400).json({ error: 'Genre invalide (M ou F).' });
  }

  try {
    const existing = (await pool.query('SELECT COUNT(*) as c FROM dragons WHERE owner_id = $1', [req.session.userId])).rows[0];
    if (parseInt(existing.c) > 0) {
      return res.status(400).json({ error: 'Vous avez déjà choisi votre dragon de départ.' });
    }

    const stats = RACE_STATS[race];
    const result = await pool.query(
      'INSERT INTO dragons (owner_id, name, race, gender, strength, agility, magic) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
      [req.session.userId, name, race, gender, stats.strength, stats.agility, stats.magic]
    );

    const dragon = (await pool.query('SELECT * FROM dragons WHERE id = $1', [result.rows[0].id])).rows[0];
    res.status(201).json({ dragon });
  } catch (err) {
    console.error('Choose-dragon error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

module.exports = router;
