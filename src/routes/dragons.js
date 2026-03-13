const express = require('express');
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

const DRAGON_NAMES = [
  'Ignarion', 'Sylvara', 'Drakon', 'Zephyros', 'Terrox', 'Aquila', 'Pyrax', 'Luneth',
  'Emberos', 'Crysta', 'Fendrel', 'Glacius', 'Thornix', 'Veloria', 'Stoneclaw',
  'Cinders', 'Noctus', 'Solvane', 'Dracolith', 'Aurion'
];

const COOLDOWN_8H = 8 * 60 * 60; // seconds
const COOLDOWN_1H = 1 * 60 * 60; // seconds

async function getCooldownInfo(userId, dragonId, actionType) {
  const row = (await pool.query(
    'SELECT last_action FROM actions_cooldown WHERE user_id = $1 AND dragon_id = $2 AND action_type = $3',
    [userId, dragonId, actionType]
  )).rows[0];

  if (!row) return { onCooldown: false, remainingSeconds: 0, lastAction: null };

  const now = Math.floor(Date.now() / 1000);
  const cooldownDuration = actionType === 'fight' ? COOLDOWN_1H : COOLDOWN_8H;
  const elapsed = now - parseInt(row.last_action);
  const remaining = cooldownDuration - elapsed;

  return {
    onCooldown: remaining > 0,
    remainingSeconds: remaining > 0 ? remaining : 0,
    lastAction: row.last_action
  };
}

async function setCooldown(userId, dragonId, actionType) {
  const now = Math.floor(Date.now() / 1000);
  await pool.query(`
    INSERT INTO actions_cooldown (user_id, dragon_id, action_type, last_action)
    VALUES ($1, $2, $3, $4)
    ON CONFLICT (user_id, dragon_id, action_type) DO UPDATE SET last_action = EXCLUDED.last_action
  `, [userId, dragonId, actionType, now]);
}

async function checkLevelUp(dragon) {
  const threshold = dragon.level * 100;
  if (dragon.xp >= threshold) {
    const newLevel = dragon.level + 1;
    await pool.query(`
      UPDATE dragons SET
        level = $1,
        xp = xp - $2,
        strength = strength + 1,
        agility = agility + 1,
        magic = magic + 1,
        max_health = max_health + 10,
        health = LEAST(health + 10, max_health + 10)
      WHERE id = $3
    `, [newLevel, threshold, dragon.id]);
    return true;
  }
  return false;
}

// GET /api/dragons/mine
router.get('/mine', requireAuth, async (req, res) => {
  try {
    const dragons = (await pool.query(
      'SELECT * FROM dragons WHERE owner_id = $1 ORDER BY level DESC, created_at ASC',
      [req.session.userId]
    )).rows;

    const now = Math.floor(Date.now() / 1000);
    const dragonsWithCooldowns = await Promise.all(dragons.map(async d => {
      const hoursSinceCreated = (now - parseInt(d.created_at)) / 3600;
      const hungerDecay = Math.floor(hoursSinceCreated * 8.33);
      const currentHunger = Math.max(0, 100 - hungerDecay % 200);

      const feedCd = await getCooldownInfo(req.session.userId, d.id, 'feed');
      const trainCd = await getCooldownInfo(req.session.userId, d.id, 'train');
      const healCd = await getCooldownInfo(req.session.userId, d.id, 'heal');
      const fightCd = await getCooldownInfo(req.session.userId, d.id, 'fight');

      return {
        ...d,
        cooldowns: {
          feed: feedCd,
          train: trainCd,
          heal: healCd,
          fight: fightCd
        }
      };
    }));

    res.json(dragonsWithCooldowns);
  } catch (err) {
    console.error('Get mine error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// GET /api/dragons/:id
router.get('/:id', requireAuth, async (req, res) => {
  try {
    const dragon = (await pool.query('SELECT * FROM dragons WHERE id = $1', [req.params.id])).rows[0];
    if (!dragon) return res.status(404).json({ error: 'Dragon non trouvé.' });

    const feedCd = await getCooldownInfo(req.session.userId, dragon.id, 'feed');
    const trainCd = await getCooldownInfo(req.session.userId, dragon.id, 'train');
    const healCd = await getCooldownInfo(req.session.userId, dragon.id, 'heal');
    const fightCd = await getCooldownInfo(req.session.userId, dragon.id, 'fight');

    res.json({
      ...dragon,
      cooldowns: { feed: feedCd, train: trainCd, heal: healCd, fight: fightCd }
    });
  } catch (err) {
    console.error('Get dragon error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// POST /api/dragons/:id/feed
router.post('/:id/feed', requireAuth, async (req, res) => {
  try {
    const dragon = (await pool.query(
      'SELECT * FROM dragons WHERE id = $1 AND owner_id = $2',
      [req.params.id, req.session.userId]
    )).rows[0];
    if (!dragon) return res.status(404).json({ error: 'Dragon non trouvé ou vous n\'en êtes pas propriétaire.' });

    const cd = await getCooldownInfo(req.session.userId, dragon.id, 'feed');
    if (cd.onCooldown) {
      return res.status(429).json({
        error: `Action indisponible. Réessayez dans ${Math.ceil(cd.remainingSeconds / 60)} minutes.`,
        remainingSeconds: cd.remainingSeconds
      });
    }

    // Check for food in inventory first
    const foodItem = (await pool.query(`
      SELECT inv.id, inv.quantity, i.name, i.effect_value
      FROM inventory inv
      JOIN items i ON i.id = inv.item_id
      WHERE inv.user_id = $1 AND i.type = 'food' AND i.effect LIKE 'hunger%'
      ORDER BY i.effect_value ASC LIMIT 1
    `, [req.session.userId])).rows[0];

    let hungerGain = 30;
    let happinessGain = 0;
    let goldCost = 0;
    let itemUsed = null;

    if (foodItem) {
      hungerGain = foodItem.effect_value;
      itemUsed = foodItem.name;
      if (foodItem.quantity <= 1) {
        await pool.query('DELETE FROM inventory WHERE id = $1', [foodItem.id]);
      } else {
        await pool.query('UPDATE inventory SET quantity = quantity - 1 WHERE id = $1', [foodItem.id]);
      }
    } else {
      const user = (await pool.query('SELECT gold FROM users WHERE id = $1', [req.session.userId])).rows[0];
      if (user.gold < 30) {
        return res.status(400).json({ error: 'Pas assez d\'or et pas de nourriture en inventaire. (30 or requis)' });
      }
      goldCost = 30;
      await pool.query('UPDATE users SET gold = gold - 30 WHERE id = $1', [req.session.userId]);
    }

    const newHunger = Math.min(100, dragon.hunger + hungerGain);
    const newHappiness = Math.min(100, dragon.happiness + happinessGain);
    await pool.query('UPDATE dragons SET hunger = $1, happiness = $2 WHERE id = $3', [newHunger, newHappiness, dragon.id]);

    await setCooldown(req.session.userId, dragon.id, 'feed');

    const updatedDragon = (await pool.query('SELECT * FROM dragons WHERE id = $1', [dragon.id])).rows[0];
    res.json({
      dragon: updatedDragon,
      message: itemUsed ? `${dragon.name} a été nourri avec ${itemUsed}!` : `${dragon.name} a été nourri pour ${goldCost} or.`,
      goldCost
    });
  } catch (err) {
    console.error('Feed error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// POST /api/dragons/:id/train
router.post('/:id/train', requireAuth, async (req, res) => {
  try {
    const dragon = (await pool.query(
      'SELECT * FROM dragons WHERE id = $1 AND owner_id = $2',
      [req.params.id, req.session.userId]
    )).rows[0];
    if (!dragon) return res.status(404).json({ error: 'Dragon non trouvé ou vous n\'en êtes pas propriétaire.' });

    const cd = await getCooldownInfo(req.session.userId, dragon.id, 'train');
    if (cd.onCooldown) {
      return res.status(429).json({
        error: `Action indisponible. Réessayez dans ${Math.ceil(cd.remainingSeconds / 60)} minutes.`,
        remainingSeconds: cd.remainingSeconds
      });
    }

    // Random stat boost
    const stats = ['strength', 'agility', 'magic'];
    const boostedStat = stats[Math.floor(Math.random() * stats.length)];

    await pool.query(
      `UPDATE dragons SET ${boostedStat} = ${boostedStat} + 1, xp = xp + 50 WHERE id = $1`,
      [dragon.id]
    );

    await setCooldown(req.session.userId, dragon.id, 'train');

    let updatedDragon = (await pool.query('SELECT * FROM dragons WHERE id = $1', [dragon.id])).rows[0];
    const leveledUp = await checkLevelUp(updatedDragon);
    updatedDragon = (await pool.query('SELECT * FROM dragons WHERE id = $1', [dragon.id])).rows[0];

    const statNames = { strength: 'Force', agility: 'Agilité', magic: 'Magie' };
    res.json({
      dragon: updatedDragon,
      message: `Entraînement terminé! ${statNames[boostedStat]} augmentée de 1. +50 XP`,
      boostedStat,
      leveledUp
    });
  } catch (err) {
    console.error('Train error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// POST /api/dragons/:id/heal
router.post('/:id/heal', requireAuth, async (req, res) => {
  try {
    const dragon = (await pool.query(
      'SELECT * FROM dragons WHERE id = $1 AND owner_id = $2',
      [req.params.id, req.session.userId]
    )).rows[0];
    if (!dragon) return res.status(404).json({ error: 'Dragon non trouvé ou vous n\'en êtes pas propriétaire.' });

    if (dragon.health >= dragon.max_health) {
      return res.status(400).json({ error: 'Votre dragon est déjà en pleine santé.' });
    }

    const cd = await getCooldownInfo(req.session.userId, dragon.id, 'heal');
    if (cd.onCooldown) {
      return res.status(429).json({
        error: `Action indisponible. Réessayez dans ${Math.ceil(cd.remainingSeconds / 60)} minutes.`,
        remainingSeconds: cd.remainingSeconds
      });
    }

    // Check for potion in inventory first
    const potion = (await pool.query(`
      SELECT inv.id, inv.quantity, i.name
      FROM inventory inv
      JOIN items i ON i.id = inv.item_id
      WHERE inv.user_id = $1 AND i.type = 'potion'
      ORDER BY i.effect_value ASC LIMIT 1
    `, [req.session.userId])).rows[0];

    let goldCost = 0;
    let itemUsed = null;

    if (potion) {
      itemUsed = potion.name;
      if (potion.quantity <= 1) {
        await pool.query('DELETE FROM inventory WHERE id = $1', [potion.id]);
      } else {
        await pool.query('UPDATE inventory SET quantity = quantity - 1 WHERE id = $1', [potion.id]);
      }
    } else {
      const user = (await pool.query('SELECT gold FROM users WHERE id = $1', [req.session.userId])).rows[0];
      if (user.gold < 50) {
        return res.status(400).json({ error: 'Pas assez d\'or et pas de potion en inventaire. (50 or requis)' });
      }
      goldCost = 50;
      await pool.query('UPDATE users SET gold = gold - 50 WHERE id = $1', [req.session.userId]);
    }

    await pool.query('UPDATE dragons SET health = max_health WHERE id = $1', [dragon.id]);
    await setCooldown(req.session.userId, dragon.id, 'heal');

    const updatedDragon = (await pool.query('SELECT * FROM dragons WHERE id = $1', [dragon.id])).rows[0];
    res.json({
      dragon: updatedDragon,
      message: itemUsed ? `${dragon.name} a été soigné avec ${itemUsed}!` : `${dragon.name} a été soigné pour ${goldCost} or.`,
      goldCost
    });
  } catch (err) {
    console.error('Heal error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// POST /api/dragons/breed
router.post('/breed', requireAuth, async (req, res) => {
  const { dragon1Id, dragon2Id } = req.body;

  if (!dragon1Id || !dragon2Id || dragon1Id === dragon2Id) {
    return res.status(400).json({ error: 'Sélectionnez deux dragons différents.' });
  }

  try {
    const d1 = (await pool.query(
      'SELECT * FROM dragons WHERE id = $1 AND owner_id = $2',
      [dragon1Id, req.session.userId]
    )).rows[0];
    const d2 = (await pool.query(
      'SELECT * FROM dragons WHERE id = $1 AND owner_id = $2',
      [dragon2Id, req.session.userId]
    )).rows[0];

    if (!d1 || !d2) {
      return res.status(404).json({ error: 'Un ou plusieurs dragons non trouvés ou vous n\'en êtes pas propriétaire.' });
    }

    if (d1.gender === d2.gender) {
      return res.status(400).json({ error: 'Les deux dragons doivent être de genres différents.' });
    }

    const user = (await pool.query('SELECT gold FROM users WHERE id = $1', [req.session.userId])).rows[0];
    if (user.gold < 200) {
      return res.status(400).json({ error: 'Pas assez d\'or. L\'élevage coûte 200 or.' });
    }

    await pool.query('UPDATE users SET gold = gold - 200 WHERE id = $1', [req.session.userId]);

    const races = [d1.race, d2.race];
    const childRace = races[Math.floor(Math.random() * races.length)];
    const incubationEnd = Math.floor(Date.now() / 1000) + 24 * 60 * 60; // 24h

    const result = await pool.query(
      'INSERT INTO eggs (owner_id, parent1_id, parent2_id, race, incubation_end) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [req.session.userId, d1.id, d2.id, childRace, incubationEnd]
    );

    const egg = (await pool.query('SELECT * FROM eggs WHERE id = $1', [result.rows[0].id])).rows[0];
    res.status(201).json({ egg, message: 'Un œuf a été créé! Il éclorera dans 24 heures.' });
  } catch (err) {
    console.error('Breed error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// GET /api/eggs/mine
router.get('/eggs/mine', requireAuth, async (req, res) => {
  try {
    const eggs = (await pool.query(
      'SELECT * FROM eggs WHERE owner_id = $1 AND hatched = 0 ORDER BY created_at DESC',
      [req.session.userId]
    )).rows;
    const now = Math.floor(Date.now() / 1000);
    const eggsWithStatus = eggs.map(e => ({
      ...e,
      ready: parseInt(e.incubation_end) <= now,
      remainingSeconds: Math.max(0, parseInt(e.incubation_end) - now)
    }));
    res.json(eggsWithStatus);
  } catch (err) {
    console.error('Get eggs error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// POST /api/eggs/:id/hatch
router.post('/eggs/:id/hatch', requireAuth, async (req, res) => {
  try {
    const egg = (await pool.query(
      'SELECT * FROM eggs WHERE id = $1 AND owner_id = $2',
      [req.params.id, req.session.userId]
    )).rows[0];
    if (!egg) return res.status(404).json({ error: 'Œuf non trouvé.' });
    if (egg.hatched) return res.status(400).json({ error: 'Cet œuf a déjà éclos.' });

    const now = Math.floor(Date.now() / 1000);
    if (parseInt(egg.incubation_end) > now) {
      const remaining = parseInt(egg.incubation_end) - now;
      return res.status(400).json({
        error: `L'œuf n'est pas encore prêt. Encore ${Math.ceil(remaining / 3600)} heures.`,
        remainingSeconds: remaining
      });
    }

    const stats = RACE_STATS[egg.race] || { strength: 10, agility: 10, magic: 10 };
    const randomName = DRAGON_NAMES[Math.floor(Math.random() * DRAGON_NAMES.length)];
    const gender = Math.random() < 0.5 ? 'M' : 'F';

    // Determine generation
    let generation = 1;
    if (egg.parent1_id) {
      const parent = (await pool.query('SELECT generation FROM dragons WHERE id = $1', [egg.parent1_id])).rows[0];
      if (parent) generation = parent.generation + 1;
    }

    const result = await pool.query(
      'INSERT INTO dragons (owner_id, name, race, gender, strength, agility, magic, parent1_id, parent2_id, generation) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id',
      [req.session.userId, randomName, egg.race, gender, stats.strength, stats.agility, stats.magic, egg.parent1_id, egg.parent2_id, generation]
    );

    await pool.query('UPDATE eggs SET hatched = 1 WHERE id = $1', [egg.id]);

    const newDragon = (await pool.query('SELECT * FROM dragons WHERE id = $1', [result.rows[0].id])).rows[0];
    res.json({ dragon: newDragon, message: `${randomName} est né! Un magnifique dragon de race ${egg.race}.` });
  } catch (err) {
    console.error('Hatch error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

module.exports = router;
