const express = require('express');
const { pool } = require('../../database');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// GET /api/market
router.get('/', requireAuth, async (req, res) => {
  try {
    const listings = (await pool.query(`
      SELECT
        ml.id as listing_id,
        ml.price,
        ml.created_at as listed_at,
        d.*,
        u.username as seller_name,
        u.level as seller_level
      FROM market_listings ml
      JOIN dragons d ON d.id = ml.dragon_id
      JOIN users u ON u.id = ml.seller_id
      WHERE ml.seller_id != $1 AND d.for_sale = 1
      ORDER BY ml.created_at DESC
    `, [req.session.userId])).rows;

    res.json(listings);
  } catch (err) {
    console.error('Get market error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// POST /api/market/list
router.post('/list', requireAuth, async (req, res) => {
  const { dragonId, price } = req.body;

  if (!dragonId || !price || price < 1) {
    return res.status(400).json({ error: 'Dragon ID et prix valide requis.' });
  }

  try {
    const dragon = (await pool.query(
      'SELECT * FROM dragons WHERE id = $1 AND owner_id = $2',
      [dragonId, req.session.userId]
    )).rows[0];
    if (!dragon) {
      return res.status(404).json({ error: 'Dragon non trouvé ou vous n\'en êtes pas propriétaire.' });
    }

    if (dragon.for_sale) {
      return res.status(400).json({ error: 'Ce dragon est déjà en vente.' });
    }

    await pool.query('UPDATE dragons SET for_sale = 1, sale_price = $1 WHERE id = $2', [price, dragonId]);

    // Remove any existing listing and create new one
    await pool.query('DELETE FROM market_listings WHERE dragon_id = $1', [dragonId]);
    const result = await pool.query(
      'INSERT INTO market_listings (seller_id, dragon_id, price) VALUES ($1, $2, $3) RETURNING id',
      [req.session.userId, dragonId, price]
    );

    const listing = (await pool.query('SELECT * FROM market_listings WHERE id = $1', [result.rows[0].id])).rows[0];
    res.json({ listing, message: `${dragon.name} mis en vente pour ${price} or.` });
  } catch (err) {
    console.error('List error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// DELETE /api/market/:listingId
router.delete('/:listingId', requireAuth, async (req, res) => {
  try {
    const listing = (await pool.query(
      'SELECT * FROM market_listings WHERE id = $1 AND seller_id = $2',
      [req.params.listingId, req.session.userId]
    )).rows[0];

    if (!listing) {
      return res.status(404).json({ error: 'Annonce non trouvée ou vous n\'en êtes pas propriétaire.' });
    }

    await pool.query('DELETE FROM market_listings WHERE id = $1', [listing.id]);
    await pool.query('UPDATE dragons SET for_sale = 0, sale_price = 0 WHERE id = $1', [listing.dragon_id]);

    res.json({ message: 'Annonce retirée avec succès.' });
  } catch (err) {
    console.error('Delete listing error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// POST /api/market/buy/:listingId
router.post('/buy/:listingId', requireAuth, async (req, res) => {
  try {
    const listing = (await pool.query(`
      SELECT ml.*, d.name as dragon_name
      FROM market_listings ml
      JOIN dragons d ON d.id = ml.dragon_id
      WHERE ml.id = $1
    `, [req.params.listingId])).rows[0];

    if (!listing) {
      return res.status(404).json({ error: 'Annonce non trouvée.' });
    }

    if (listing.seller_id === req.session.userId) {
      return res.status(400).json({ error: 'Vous ne pouvez pas acheter votre propre dragon.' });
    }

    const buyer = (await pool.query('SELECT gold FROM users WHERE id = $1', [req.session.userId])).rows[0];
    if (buyer.gold < listing.price) {
      return res.status(400).json({ error: `Pas assez d'or. Requis: ${listing.price}, disponible: ${buyer.gold}.` });
    }

    // Transfer gold and dragon
    await pool.query('UPDATE users SET gold = gold - $1 WHERE id = $2', [listing.price, req.session.userId]);
    await pool.query('UPDATE users SET gold = gold + $1 WHERE id = $2', [listing.price, listing.seller_id]);
    await pool.query('UPDATE dragons SET owner_id = $1, for_sale = 0, sale_price = 0 WHERE id = $2', [req.session.userId, listing.dragon_id]);
    await pool.query('DELETE FROM market_listings WHERE id = $1', [listing.id]);

    const dragon = (await pool.query('SELECT * FROM dragons WHERE id = $1', [listing.dragon_id])).rows[0];
    res.json({ dragon, message: `Vous avez acheté ${listing.dragon_name} pour ${listing.price} or!` });
  } catch (err) {
    console.error('Buy error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// GET /api/market/items - shop items
router.get('/items', requireAuth, async (req, res) => {
  try {
    const items = (await pool.query('SELECT * FROM items ORDER BY price ASC')).rows;
    const inventory = (await pool.query('SELECT item_id, quantity FROM inventory WHERE user_id = $1', [req.session.userId])).rows;
    const invMap = {};
    inventory.forEach(inv => { invMap[inv.item_id] = inv.quantity; });

    const itemsWithStock = items.map(item => ({
      ...item,
      owned: invMap[item.id] || 0
    }));

    res.json(itemsWithStock);
  } catch (err) {
    console.error('Get items error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// POST /api/market/buy-item/:itemId
router.post('/buy-item/:itemId', requireAuth, async (req, res) => {
  try {
    const item = (await pool.query('SELECT * FROM items WHERE id = $1', [req.params.itemId])).rows[0];
    if (!item) return res.status(404).json({ error: 'Article non trouvé.' });

    const { quantity = 1 } = req.body;
    const totalCost = item.price * quantity;

    const user = (await pool.query('SELECT gold FROM users WHERE id = $1', [req.session.userId])).rows[0];
    if (user.gold < totalCost) {
      return res.status(400).json({ error: `Pas assez d'or. Requis: ${totalCost}, disponible: ${user.gold}.` });
    }

    await pool.query('UPDATE users SET gold = gold - $1 WHERE id = $2', [totalCost, req.session.userId]);
    await pool.query(`
      INSERT INTO inventory (user_id, item_id, quantity) VALUES ($1, $2, $3)
      ON CONFLICT (user_id, item_id) DO UPDATE SET quantity = inventory.quantity + EXCLUDED.quantity
    `, [req.session.userId, item.id, quantity]);

    res.json({ message: `Acheté ${quantity}x ${item.name} pour ${totalCost} or.` });
  } catch (err) {
    console.error('Buy item error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// GET /api/market/inventory - user's inventory
router.get('/inventory', requireAuth, async (req, res) => {
  try {
    const inventory = (await pool.query(`
      SELECT inv.id, inv.quantity, i.*
      FROM inventory inv
      JOIN items i ON i.id = inv.item_id
      WHERE inv.user_id = $1
      ORDER BY i.type, i.name
    `, [req.session.userId])).rows;
    res.json(inventory);
  } catch (err) {
    console.error('Get inventory error:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

module.exports = router;
