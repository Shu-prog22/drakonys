const express = require('express');
const { pool } = require('../../database');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

const ENEMIES = [
  { name: 'Lézard des Sables',  race: 'Désert',  strength: 5,  agility: 5,  magic: 2,  health: 30,  goldReward: 15,  xpReward: 30  },
  { name: 'Wyverne Sauvage',    race: 'Montagne', strength: 12, agility: 10, magic: 5,  health: 60,  goldReward: 40,  xpReward: 70  },
  { name: 'Hydre Corrompue',    race: 'Marais',   strength: 18, agility: 8,  magic: 12, health: 100, goldReward: 80,  xpReward: 120 },
  { name: 'Golem de Pierre',    race: 'Terre',    strength: 22, agility: 4,  magic: 6,  health: 120, goldReward: 100, xpReward: 150 },
  { name: 'Drake Ancien',       race: 'Ancien',   strength: 25, agility: 15, magic: 20, health: 150, goldReward: 150, xpReward: 200 }
];

const COOLDOWN_1H = 1 * 60 * 60; // seconds

async function getCooldownInfo(userId, dragonId, actionType) {
  const row = (await pool.query(
    'SELECT last_action FROM actions_cooldown WHERE user_id = $1 AND dragon_id = $2 AND action_type = $3',
    [userId, dragonId, actionType]
  )).rows[0];

  if (!row) return { onCooldown: false, remainingSeconds: 0 };

  const now = Math.floor(Date.now() / 1000);
  const remaining = COOLDOWN_1H - (now - parseInt(row.last_action));
  return {
    onCooldown: remaining > 0,
    remainingSeconds: remaining > 0 ? remaining : 0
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

function calcPower(entity) {
  const roll = Math.floor(Math.random() * 20) + 1;
  return entity.strength * 2 + entity.agility + entity.magic * 1.5 + roll;
}

// GET /api/combat/enemies
router.get('/enemies', requireAuth, (req, res) => {
  res.json(ENEMIES);
});

// POST /api/combat/fight
router.post('/fight', requireAuth, async (req, res) => {
  const { dragonId, enemyIndex } = req.body;

  if (dragonId === undefined || enemyIndex === undefined) {
    return res.status(400).json({ error: 'Dragon ID et ennemi requis.' });
  }

  try {
    const dragon = (await pool.query(
      'SELECT * FROM dragons WHERE id = $1 AND owner_id = $2',
      [dragonId, req.session.userId]
    )).rows[0];
    if (!dragon) return res.status(404).json({ error: 'Dragon non trouvé.' });

    if (dragon.health <= 0) {
      return res.status(400).json({ error: 'Votre dragon est à bout de forces et ne peut pas combattre.' });
    }

    const cd = await getCooldownInfo(req.session.userId, dragon.id, 'fight');
    if (cd.onCooldown) {
      return res.status(429).json({
        error: `Combat indisponible. Votre dragon se repose. Réessayez dans ${Math.ceil(cd.remainingSeconds / 60)} minutes.`,
        remainingSeconds: cd.remainingSeconds
      });
    }

    const enemyIdx = parseInt(enemyIndex);
    if (enemyIdx < 0 || enemyIdx >= ENEMIES.length) {
      return res.status(400).json({ error: 'Ennemi invalide.' });
    }

    const enemy = { ...ENEMIES[enemyIdx] };
    const playerPower = calcPower(dragon);
    const enemyPower = calcPower(enemy);

    const rounds = [];
    let playerHP = dragon.health;
    let enemyHP = enemy.health;
    let roundNum = 1;

    // Simulate up to 10 rounds
    while (playerHP > 0 && enemyHP > 0 && roundNum <= 10) {
      const pRoll = Math.floor(Math.random() * 20) + 1;
      const eRoll = Math.floor(Math.random() * 20) + 1;
      const pAtk = dragon.strength * 2 + dragon.agility + dragon.magic * 1.5 + pRoll;
      const eAtk = enemy.strength * 2 + enemy.agility + enemy.magic * 1.5 + eRoll;

      let roundText = `Tour ${roundNum}: `;

      if (pAtk >= eAtk) {
        const dmg = Math.max(5, Math.floor((pAtk - eAtk) / 2 + dragon.strength));
        enemyHP -= dmg;
        roundText += `${dragon.name} attaque pour ${dmg} dégâts! (${enemy.name}: ${Math.max(0, enemyHP)} PV)`;
      } else {
        const dmg = Math.max(3, Math.floor((eAtk - pAtk) / 2 + enemy.strength));
        playerHP -= dmg;
        roundText += `${enemy.name} contre-attaque pour ${dmg} dégâts! (${dragon.name}: ${Math.max(0, playerHP)} PV)`;
      }

      rounds.push(roundText);
      roundNum++;
    }

    const playerWon = enemyHP <= 0 || (playerHP > 0 && enemyHP > playerHP);
    const winner = playerWon ? 'player' : 'enemy';

    let xpGained = 0;
    let goldGained = 0;
    let leveledUp = false;

    if (playerWon) {
      xpGained = enemy.xpReward;
      goldGained = enemy.goldReward;

      await pool.query('UPDATE dragons SET xp = xp + $1 WHERE id = $2', [xpGained, dragon.id]);
      await pool.query('UPDATE users SET gold = gold + $1, reputation = reputation + 1 WHERE id = $2', [goldGained, req.session.userId]);

      let updatedDragon = (await pool.query('SELECT * FROM dragons WHERE id = $1', [dragon.id])).rows[0];
      leveledUp = await checkLevelUp(updatedDragon);

      rounds.push(`🏆 Victoire! ${dragon.name} a vaincu ${enemy.name}! +${xpGained} XP, +${goldGained} or.`);
      if (leveledUp) rounds.push(`⭐ ${dragon.name} a passé au niveau suivant!`);
    } else {
      await pool.query('UPDATE dragons SET health = GREATEST(0, health - 20) WHERE id = $1', [dragon.id]);
      rounds.push(`💀 Défaite! ${dragon.name} a perdu contre ${enemy.name}. -20 PV.`);
    }

    await setCooldown(req.session.userId, dragon.id, 'fight');

    const logText = rounds.join('\n');
    await pool.query(
      'INSERT INTO combat_logs (attacker_id, defender_name, defender_race, winner, xp_gained, gold_gained, log) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [dragon.id, enemy.name, enemy.race, winner, xpGained, goldGained, logText]
    );

    const updatedDragon = (await pool.query('SELECT * FROM dragons WHERE id = $1', [dragon.id])).rows[0];

    res.json({
      winner,
      rounds,
      dragon: updatedDragon,
      xpGained,
      goldGained,
      leveledUp,
      enemy: { name: enemy.name, race: enemy.race }
    });
  } catch (err) {
    console.error('Fight error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// GET /api/combat/history
router.get('/history', requireAuth, async (req, res) => {
  try {
    const dragons = (await pool.query('SELECT id FROM dragons WHERE owner_id = $1', [req.session.userId])).rows;
    if (dragons.length === 0) return res.json([]);

    const ids = dragons.map(d => d.id);
    const placeholders = ids.map((_, i) => `$${i + 1}`).join(',');

    const logs = (await pool.query(`
      SELECT cl.*, d.name as dragon_name, d.race as dragon_race
      FROM combat_logs cl
      JOIN dragons d ON d.id = cl.attacker_id
      WHERE cl.attacker_id IN (${placeholders})
      ORDER BY cl.created_at DESC
      LIMIT 20
    `, ids)).rows;

    res.json(logs);
  } catch (err) {
    console.error('History error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

module.exports = router;
