const express = require('express');
const { db } = require('../../database');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// GET /api/market
router.get('/', requireAuth, (req, res) => {
  const listings = db.prepare(`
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
    WHERE ml.seller_id != ? AND d.for_sale = 1
    ORDER BY ml.created_at DESC
  `).all(req.session.userId);

  res.json(listings);
});

// POST /api/market/list
router.post('/list', requireAuth, (req, res) => {
  const { dragonId, price } = req.body;

  if (!dragonId || !price || price < 1) {
    return res.status(400).json({ error: 'Dragon ID et prix valide requis.' });
  }

  const dragon = db.prepare('SELECT * FROM dragons WHERE id = ? AND owner_id = ?').get(dragonId, req.session.userId);
  if (!dragon) {
    return res.status(404).json({ error: 'Dragon non trouvé ou vous n\'en êtes pas propriétaire.' });
  }

  if (dragon.for_sale) {
    return res.status(400).json({ error: 'Ce dragon est déjà en vente.' });
  }

  db.prepare('UPDATE dragons SET for_sale = 1, sale_price = ? WHERE id = ?').run(price, dragonId);

  // Remove any existing listing and create new one
  db.prepare('DELETE FROM market_listings WHERE dragon_id = ?').run(dragonId);
  const result = db.prepare(
    'INSERT INTO market_listings (seller_id, dragon_id, price) VALUES (?, ?, ?)'
  ).run(req.session.userId, dragonId, price);

  const listing = db.prepare('SELECT * FROM market_listings WHERE id = ?').get(result.lastInsertRowid);
  res.json({ listing, message: `${dragon.name} mis en vente pour ${price} or.` });
});

// DELETE /api/market/:listingId
router.delete('/:listingId', requireAuth, (req, res) => {
  const listing = db.prepare(
    'SELECT * FROM market_listings WHERE id = ? AND seller_id = ?'
  ).get(req.params.listingId, req.session.userId);

  if (!listing) {
    return res.status(404).json({ error: 'Annonce non trouvée ou vous n\'en êtes pas propriétaire.' });
  }

  db.prepare('DELETE FROM market_listings WHERE id = ?').run(listing.id);
  db.prepare('UPDATE dragons SET for_sale = 0, sale_price = 0 WHERE id = ?').run(listing.dragon_id);

  res.json({ message: 'Annonce retirée avec succès.' });
});

// POST /api/market/buy/:listingId
router.post('/buy/:listingId', requireAuth, (req, res) => {
  const listing = db.prepare(`
    SELECT ml.*, d.name as dragon_name
    FROM market_listings ml
    JOIN dragons d ON d.id = ml.dragon_id
    WHERE ml.id = ?
  `).get(req.params.listingId);

  if (!listing) {
    return res.status(404).json({ error: 'Annonce non trouvée.' });
  }

  if (listing.seller_id === req.session.userId) {
    return res.status(400).json({ error: 'Vous ne pouvez pas acheter votre propre dragon.' });
  }

  const buyer = db.prepare('SELECT gold FROM users WHERE id = ?').get(req.session.userId);
  if (buyer.gold < listing.price) {
    return res.status(400).json({ error: `Pas assez d'or. Requis: ${listing.price}, disponible: ${buyer.gold}.` });
  }

  // Transaction: transfer gold and dragon
  const transfer = db.transaction(() => {
    db.prepare('UPDATE users SET gold = gold - ? WHERE id = ?').run(listing.price, req.session.userId);
    db.prepare('UPDATE users SET gold = gold + ? WHERE id = ?').run(listing.price, listing.seller_id);
    db.prepare('UPDATE dragons SET owner_id = ?, for_sale = 0, sale_price = 0 WHERE id = ?').run(req.session.userId, listing.dragon_id);
    db.prepare('DELETE FROM market_listings WHERE id = ?').run(listing.id);
  });

  transfer();

  const dragon = db.prepare('SELECT * FROM dragons WHERE id = ?').get(listing.dragon_id);
  res.json({ dragon, message: `Vous avez acheté ${listing.dragon_name} pour ${listing.price} or!` });
});

// GET /api/market/items - shop items
router.get('/items', requireAuth, (req, res) => {
  const items = db.prepare('SELECT * FROM items ORDER BY price ASC').all();
  const inventory = db.prepare('SELECT item_id, quantity FROM inventory WHERE user_id = ?').all(req.session.userId);
  const invMap = {};
  inventory.forEach(inv => { invMap[inv.item_id] = inv.quantity; });

  const itemsWithStock = items.map(item => ({
    ...item,
    owned: invMap[item.id] || 0
  }));

  res.json(itemsWithStock);
});

// POST /api/market/buy-item/:itemId
router.post('/buy-item/:itemId', requireAuth, (req, res) => {
  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(req.params.itemId);
  if (!item) return res.status(404).json({ error: 'Article non trouvé.' });

  const { quantity = 1 } = req.body;
  const totalCost = item.price * quantity;

  const user = db.prepare('SELECT gold FROM users WHERE id = ?').get(req.session.userId);
  if (user.gold < totalCost) {
    return res.status(400).json({ error: `Pas assez d'or. Requis: ${totalCost}, disponible: ${user.gold}.` });
  }

  db.prepare('UPDATE users SET gold = gold - ? WHERE id = ?').run(totalCost, req.session.userId);
  db.prepare(`
    INSERT INTO inventory (user_id, item_id, quantity) VALUES (?, ?, ?)
    ON CONFLICT(user_id, item_id) DO UPDATE SET quantity = quantity + excluded.quantity
  `).run(req.session.userId, item.id, quantity);

  res.json({ message: `Acheté ${quantity}x ${item.name} pour ${totalCost} or.` });
});

// GET /api/market/inventory - user's inventory
router.get('/inventory', requireAuth, (req, res) => {
  const inventory = db.prepare(`
    SELECT inv.id, inv.quantity, i.*
    FROM inventory inv
    JOIN items i ON i.id = inv.item_id
    WHERE inv.user_id = ?
    ORDER BY i.type, i.name
  `).all(req.session.userId);
  res.json(inventory);
});

module.exports = router;
