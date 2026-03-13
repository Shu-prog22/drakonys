const express = require('express');
const { db } = require('../../database');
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

function getCooldownInfo(userId, dragonId, actionType) {
  const row = db.prepare(
    'SELECT last_action FROM actions_cooldown WHERE user_id = ? AND dragon_id = ? AND action_type = ?'
  ).get(userId, dragonId, actionType);

  if (!row) return { onCooldown: false, remainingSeconds: 0, lastAction: null };

  const now = Math.floor(Date.now() / 1000);
  const cooldownDuration = actionType === 'fight' ? COOLDOWN_1H : COOLDOWN_8H;
  const elapsed = now - row.last_action;
  const remaining = cooldownDuration - elapsed;

  return {
    onCooldown: remaining > 0,
    remainingSeconds: remaining > 0 ? remaining : 0,
    lastAction: row.last_action
  };
}

function setCooldown(userId, dragonId, actionType) {
  const now = Math.floor(Date.now() / 1000);
  db.prepare(`
    INSERT INTO actions_cooldown (user_id, dragon_id, action_type, last_action)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, dragon_id, action_type) DO UPDATE SET last_action = excluded.last_action
  `).run(userId, dragonId, actionType, now);
}

function checkLevelUp(dragon) {
  const threshold = dragon.level * 100;
  if (dragon.xp >= threshold) {
    const newLevel = dragon.level + 1;
    db.prepare(`
      UPDATE dragons SET
        level = ?,
        xp = xp - ?,
        strength = strength + 1,
        agility = agility + 1,
        magic = magic + 1,
        max_health = max_health + 10,
        health = MIN(health + 10, max_health + 10)
      WHERE id = ?
    `).run(newLevel, threshold, dragon.id);
    return true;
  }
  return false;
}

// GET /api/dragons/mine
router.get('/mine', requireAuth, (req, res) => {
  const dragons = db.prepare('SELECT * FROM dragons WHERE owner_id = ? ORDER BY level DESC, created_at ASC').all(req.session.userId);

  const now = Math.floor(Date.now() / 1000);
  // Apply natural hunger decay (1 point every ~7.2 minutes = 100 points in 12 hours)
  const dragonsWithCooldowns = dragons.map(d => {
    const hoursSinceCreated = (now - d.created_at) / 3600;
    const hungerDecay = Math.floor(hoursSinceCreated * 8.33); // ~8.33 per hour
    const currentHunger = Math.max(0, 100 - hungerDecay % 200); // cycle

    const feedCd = getCooldownInfo(req.session.userId, d.id, 'feed');
    const trainCd = getCooldownInfo(req.session.userId, d.id, 'train');
    const healCd = getCooldownInfo(req.session.userId, d.id, 'heal');
    const fightCd = getCooldownInfo(req.session.userId, d.id, 'fight');

    return {
      ...d,
      cooldowns: {
        feed: feedCd,
        train: trainCd,
        heal: healCd,
        fight: fightCd
      }
    };
  });

  res.json(dragonsWithCooldowns);
});

// GET /api/dragons/:id
router.get('/:id', requireAuth, (req, res) => {
  const dragon = db.prepare('SELECT * FROM dragons WHERE id = ?').get(req.params.id);
  if (!dragon) return res.status(404).json({ error: 'Dragon non trouvé.' });

  const feedCd = getCooldownInfo(req.session.userId, dragon.id, 'feed');
  const trainCd = getCooldownInfo(req.session.userId, dragon.id, 'train');
  const healCd = getCooldownInfo(req.session.userId, dragon.id, 'heal');
  const fightCd = getCooldownInfo(req.session.userId, dragon.id, 'fight');

  res.json({
    ...dragon,
    cooldowns: { feed: feedCd, train: trainCd, heal: healCd, fight: fightCd }
  });
});

// POST /api/dragons/:id/feed
router.post('/:id/feed', requireAuth, (req, res) => {
  const dragon = db.prepare('SELECT * FROM dragons WHERE id = ? AND owner_id = ?').get(req.params.id, req.session.userId);
  if (!dragon) return res.status(404).json({ error: 'Dragon non trouvé ou vous n\'en êtes pas propriétaire.' });

  const cd = getCooldownInfo(req.session.userId, dragon.id, 'feed');
  if (cd.onCooldown) {
    return res.status(429).json({
      error: `Action indisponible. Réessayez dans ${Math.ceil(cd.remainingSeconds / 60)} minutes.`,
      remainingSeconds: cd.remainingSeconds
    });
  }

  // Check for food in inventory first
  const foodItem = db.prepare(`
    SELECT inv.id, inv.quantity, i.name, i.effect_value
    FROM inventory inv
    JOIN items i ON i.id = inv.item_id
    WHERE inv.user_id = ? AND i.type = 'food' AND i.effect LIKE 'hunger%'
    ORDER BY i.effect_value ASC LIMIT 1
  `).get(req.session.userId);

  let hungerGain = 30;
  let happinessGain = 0;
  let goldCost = 0;
  let itemUsed = null;

  if (foodItem) {
    // Use food from inventory
    hungerGain = foodItem.effect_value;
    itemUsed = foodItem.name;
    if (foodItem.quantity <= 1) {
      db.prepare('DELETE FROM inventory WHERE id = ?').run(foodItem.id);
    } else {
      db.prepare('UPDATE inventory SET quantity = quantity - 1 WHERE id = ?').run(foodItem.id);
    }
  } else {
    // Pay gold
    const user = db.prepare('SELECT gold FROM users WHERE id = ?').get(req.session.userId);
    if (user.gold < 30) {
      return res.status(400).json({ error: 'Pas assez d\'or et pas de nourriture en inventaire. (30 or requis)' });
    }
    goldCost = 30;
    db.prepare('UPDATE users SET gold = gold - 30 WHERE id = ?').run(req.session.userId);
  }

  const newHunger = Math.min(100, dragon.hunger + hungerGain);
  const newHappiness = Math.min(100, dragon.happiness + happinessGain);
  db.prepare('UPDATE dragons SET hunger = ?, happiness = ? WHERE id = ?').run(newHunger, newHappiness, dragon.id);

  setCooldown(req.session.userId, dragon.id, 'feed');

  const updatedDragon = db.prepare('SELECT * FROM dragons WHERE id = ?').get(dragon.id);
  res.json({
    dragon: updatedDragon,
    message: itemUsed ? `${dragon.name} a été nourri avec ${itemUsed}!` : `${dragon.name} a été nourri pour ${goldCost} or.`,
    goldCost
  });
});

// POST /api/dragons/:id/train
router.post('/:id/train', requireAuth, (req, res) => {
  const dragon = db.prepare('SELECT * FROM dragons WHERE id = ? AND owner_id = ?').get(req.params.id, req.session.userId);
  if (!dragon) return res.status(404).json({ error: 'Dragon non trouvé ou vous n\'en êtes pas propriétaire.' });

  const cd = getCooldownInfo(req.session.userId, dragon.id, 'train');
  if (cd.onCooldown) {
    return res.status(429).json({
      error: `Action indisponible. Réessayez dans ${Math.ceil(cd.remainingSeconds / 60)} minutes.`,
      remainingSeconds: cd.remainingSeconds
    });
  }

  // Random stat boost
  const stats = ['strength', 'agility', 'magic'];
  const boostedStat = stats[Math.floor(Math.random() * stats.length)];

  db.prepare(`UPDATE dragons SET ${boostedStat} = ${boostedStat} + 1, xp = xp + 50 WHERE id = ?`).run(dragon.id);

  setCooldown(req.session.userId, dragon.id, 'train');

  let updatedDragon = db.prepare('SELECT * FROM dragons WHERE id = ?').get(dragon.id);
  const leveledUp = checkLevelUp(updatedDragon);
  updatedDragon = db.prepare('SELECT * FROM dragons WHERE id = ?').get(dragon.id);

  const statNames = { strength: 'Force', agility: 'Agilité', magic: 'Magie' };
  res.json({
    dragon: updatedDragon,
    message: `Entraînement terminé! ${statNames[boostedStat]} augmentée de 1. +50 XP`,
    boostedStat,
    leveledUp
  });
});

// POST /api/dragons/:id/heal
router.post('/:id/heal', requireAuth, (req, res) => {
  const dragon = db.prepare('SELECT * FROM dragons WHERE id = ? AND owner_id = ?').get(req.params.id, req.session.userId);
  if (!dragon) return res.status(404).json({ error: 'Dragon non trouvé ou vous n\'en êtes pas propriétaire.' });

  if (dragon.health >= dragon.max_health) {
    return res.status(400).json({ error: 'Votre dragon est déjà en pleine santé.' });
  }

  const cd = getCooldownInfo(req.session.userId, dragon.id, 'heal');
  if (cd.onCooldown) {
    return res.status(429).json({
      error: `Action indisponible. Réessayez dans ${Math.ceil(cd.remainingSeconds / 60)} minutes.`,
      remainingSeconds: cd.remainingSeconds
    });
  }

  // Check for potion in inventory first
  const potion = db.prepare(`
    SELECT inv.id, inv.quantity, i.name
    FROM inventory inv
    JOIN items i ON i.id = inv.item_id
    WHERE inv.user_id = ? AND i.type = 'potion'
    ORDER BY i.effect_value ASC LIMIT 1
  `).get(req.session.userId);

  let goldCost = 0;
  let itemUsed = null;

  if (potion) {
    itemUsed = potion.name;
    if (potion.quantity <= 1) {
      db.prepare('DELETE FROM inventory WHERE id = ?').run(potion.id);
    } else {
      db.prepare('UPDATE inventory SET quantity = quantity - 1 WHERE id = ?').run(potion.id);
    }
  } else {
    const user = db.prepare('SELECT gold FROM users WHERE id = ?').get(req.session.userId);
    if (user.gold < 50) {
      return res.status(400).json({ error: 'Pas assez d\'or et pas de potion en inventaire. (50 or requis)' });
    }
    goldCost = 50;
    db.prepare('UPDATE users SET gold = gold - 50 WHERE id = ?').run(req.session.userId);
  }

  db.prepare('UPDATE dragons SET health = max_health WHERE id = ?').run(dragon.id);
  setCooldown(req.session.userId, dragon.id, 'heal');

  const updatedDragon = db.prepare('SELECT * FROM dragons WHERE id = ?').get(dragon.id);
  res.json({
    dragon: updatedDragon,
    message: itemUsed ? `${dragon.name} a été soigné avec ${itemUsed}!` : `${dragon.name} a été soigné pour ${goldCost} or.`,
    goldCost
  });
});

// POST /api/dragons/breed
router.post('/breed', requireAuth, (req, res) => {
  const { dragon1Id, dragon2Id } = req.body;

  if (!dragon1Id || !dragon2Id || dragon1Id === dragon2Id) {
    return res.status(400).json({ error: 'Sélectionnez deux dragons différents.' });
  }

  const d1 = db.prepare('SELECT * FROM dragons WHERE id = ? AND owner_id = ?').get(dragon1Id, req.session.userId);
  const d2 = db.prepare('SELECT * FROM dragons WHERE id = ? AND owner_id = ?').get(dragon2Id, req.session.userId);

  if (!d1 || !d2) {
    return res.status(404).json({ error: 'Un ou plusieurs dragons non trouvés ou vous n\'en êtes pas propriétaire.' });
  }

  if (d1.gender === d2.gender) {
    return res.status(400).json({ error: 'Les deux dragons doivent être de genres différents.' });
  }

  const user = db.prepare('SELECT gold FROM users WHERE id = ?').get(req.session.userId);
  if (user.gold < 200) {
    return res.status(400).json({ error: 'Pas assez d\'or. L\'élevage coûte 200 or.' });
  }

  db.prepare('UPDATE users SET gold = gold - 200 WHERE id = ?').run(req.session.userId);

  const races = [d1.race, d2.race];
  const childRace = races[Math.floor(Math.random() * races.length)];
  const incubationEnd = Math.floor(Date.now() / 1000) + 24 * 60 * 60; // 24h

  const result = db.prepare(
    'INSERT INTO eggs (owner_id, parent1_id, parent2_id, race, incubation_end) VALUES (?, ?, ?, ?, ?)'
  ).run(req.session.userId, d1.id, d2.id, childRace, incubationEnd);

  const egg = db.prepare('SELECT * FROM eggs WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ egg, message: 'Un œuf a été créé! Il éclorera dans 24 heures.' });
});

// GET /api/eggs/mine
router.get('/eggs/mine', requireAuth, (req, res) => {
  const eggs = db.prepare('SELECT * FROM eggs WHERE owner_id = ? AND hatched = 0 ORDER BY created_at DESC').all(req.session.userId);
  const now = Math.floor(Date.now() / 1000);
  const eggsWithStatus = eggs.map(e => ({
    ...e,
    ready: e.incubation_end <= now,
    remainingSeconds: Math.max(0, e.incubation_end - now)
  }));
  res.json(eggsWithStatus);
});

// POST /api/eggs/:id/hatch
router.post('/eggs/:id/hatch', requireAuth, (req, res) => {
  const egg = db.prepare('SELECT * FROM eggs WHERE id = ? AND owner_id = ?').get(req.params.id, req.session.userId);
  if (!egg) return res.status(404).json({ error: 'Œuf non trouvé.' });
  if (egg.hatched) return res.status(400).json({ error: 'Cet œuf a déjà éclos.' });

  const now = Math.floor(Date.now() / 1000);
  if (egg.incubation_end > now) {
    const remaining = egg.incubation_end - now;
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
    const parent = db.prepare('SELECT generation FROM dragons WHERE id = ?').get(egg.parent1_id);
    if (parent) generation = parent.generation + 1;
  }

  const result = db.prepare(
    'INSERT INTO dragons (owner_id, name, race, gender, strength, agility, magic, parent1_id, parent2_id, generation) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(req.session.userId, randomName, egg.race, gender, stats.strength, stats.agility, stats.magic, egg.parent1_id, egg.parent2_id, generation);

  db.prepare('UPDATE eggs SET hatched = 1 WHERE id = ?').run(egg.id);

  const newDragon = db.prepare('SELECT * FROM dragons WHERE id = ?').get(result.lastInsertRowid);
  res.json({ dragon: newDragon, message: `${randomName} est né! Un magnifique dragon de race ${egg.race}.` });
});

module.exports = router;
