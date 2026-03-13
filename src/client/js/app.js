/* ============================================================
   DRAKONYS — SPA Frontend
   ============================================================ */

// --- State ---
let currentUser = null;
let currentView = 'dragons';
let selectedRace = null;
let selectedEnemy = null;
let allDragons = [];
let sidebarOpen = false;

// --- Dragon / Race Configuration ---
const RACE_CONFIG = {
  'Feu':      { emoji: '🔥', color: '#e53935', stats: 'For:18 Agi:12 Mag:8'  },
  'Forêt':    { emoji: '🌿', color: '#43a047', stats: 'For:13 Agi:13 Mag:12' },
  'Sage':     { emoji: '⚡', color: '#8e24aa', stats: 'For:7  Agi:11 Mag:20' },
  'Montagne': { emoji: '⛰️', color: '#6d4c41', stats: 'For:16 Agi:8  Mag:10' },
  'Plaine':   { emoji: '🌾', color: '#f9a825', stats: 'For:12 Agi:18 Mag:8'  },
  'Eau':      { emoji: '💧', color: '#1e88e5', stats: 'For:10 Agi:14 Mag:16' }
};

function getRaceEmoji(race) {
  return (RACE_CONFIG[race] || {}).emoji || '🐲';
}

// --- API Helper ---
async function api(method, path, body) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin'
  };
  if (body && method !== 'GET') opts.body = JSON.stringify(body);
  const res = await fetch(path, opts);
  if (res.status === 401) {
    currentUser = null;
    showPage('login');
    throw new Error('Session expirée. Veuillez vous reconnecter.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Erreur réseau'), { status: res.status, data });
  return data;
}

// --- Toast Notification ---
let toastTimer = null;
function showToast(message, type = 'info') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = `toast ${type}`;
  toast.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => { toast.classList.add('hidden'); toast.style.opacity = '1'; }, 500);
  }, 3500);
}

// --- Modal ---
function openModal(html) {
  document.getElementById('modal-content').innerHTML = html;
  document.getElementById('modal-overlay').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modal-overlay').classList.add('hidden');
}

// --- Sidebar Toggle (mobile) ---
function toggleSidebar() {
  sidebarOpen = !sidebarOpen;
  document.getElementById('sidebar').classList.toggle('open', sidebarOpen);
}

// --- Page Navigation ---
function showPage(pageName) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const page = document.getElementById(`page-${pageName}`);
  if (page) page.classList.add('active');
}

function navigate(viewName) {
  currentView = viewName;
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  const view = document.getElementById(`view-${viewName}`);
  if (view) view.classList.add('active');

  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  const navItem = document.querySelector(`.nav-item[data-view="${viewName}"]`);
  if (navItem) navItem.classList.add('active');

  // Close sidebar on mobile after navigation
  if (window.innerWidth <= 768) {
    sidebarOpen = false;
    document.getElementById('sidebar').classList.remove('open');
  }

  // Load view data
  switch (viewName) {
    case 'dragons':    refreshDragons(); break;
    case 'elevage':    loadElevage(); break;
    case 'market':     loadMarket(); break;
    case 'shop':       loadShop(); break;
    case 'combat':     loadCombat(); break;
    case 'leaderboard': loadLeaderboard(); break;
    case 'news':       loadNews(); break;
    case 'admin':      loadAdmin(); break;
  }
}

// --- Auth: Login ---
async function handleLogin(e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  const btn = document.getElementById('login-btn');

  errEl.classList.add('hidden');
  btn.disabled = true;
  btn.textContent = 'Connexion...';

  try {
    const { user, needsDragon } = await api('POST', '/api/auth/login', { email, password });
    currentUser = user;
    updateUserUI();

    if (needsDragon) {
      buildRaceGrid();
      showPage('choose-dragon');
    } else {
      showPage('game');
      navigate('dragons');
    }
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Se connecter';
  }
}

// --- Auth: Register ---
async function handleRegister(e) {
  e.preventDefault();
  const username = document.getElementById('reg-username').value.trim();
  const email = document.getElementById('reg-email').value.trim();
  const password = document.getElementById('reg-password').value;
  const errEl = document.getElementById('register-error');
  const btn = document.getElementById('register-btn');

  errEl.classList.add('hidden');
  btn.disabled = true;
  btn.textContent = 'Création...';

  try {
    const { user } = await api('POST', '/api/auth/register', { username, email, password });
    currentUser = user;
    updateUserUI();
    buildRaceGrid();
    showPage('choose-dragon');
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Créer mon compte';
  }
}

// --- Auth: Choose Dragon ---
function buildRaceGrid() {
  const grid = document.getElementById('race-grid');
  grid.innerHTML = '';
  selectedRace = null;

  Object.entries(RACE_CONFIG).forEach(([race, cfg]) => {
    const card = document.createElement('div');
    card.className = 'race-card';
    card.innerHTML = `
      <span class="race-emoji">${cfg.emoji}</span>
      <span class="race-name">${race}</span>
      <div class="race-stats">${cfg.stats}</div>
    `;
    card.addEventListener('click', () => {
      document.querySelectorAll('.race-card').forEach(c => c.classList.remove('selected'));
      card.classList.add('selected');
      selectedRace = race;
    });
    grid.appendChild(card);
  });
}

async function handleChooseDragon(e) {
  e.preventDefault();
  const name = document.getElementById('dragon-name').value.trim();
  const gender = document.querySelector('input[name="dragon-gender"]:checked')?.value;
  const errEl = document.getElementById('choose-error');
  const btn = document.getElementById('choose-btn');

  if (!selectedRace) {
    errEl.textContent = 'Veuillez choisir une race.';
    errEl.classList.remove('hidden');
    return;
  }

  errEl.classList.add('hidden');
  btn.disabled = true;
  btn.textContent = 'Création...';

  try {
    const { dragon } = await api('POST', '/api/auth/choose-dragon', { name, race: selectedRace, gender });
    showToast(`${dragon.name} est votre premier dragon!`, 'success');
    showPage('game');
    navigate('dragons');
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Choisir ce dragon';
  }
}

// --- Auth: Logout ---
async function handleLogout() {
  try {
    await api('POST', '/api/auth/logout');
  } catch (_) {}
  currentUser = null;
  showPage('home');
}

// --- Update User UI ---
function updateUserUI() {
  if (!currentUser) return;
  document.getElementById('sidebar-username').textContent = currentUser.username;
  document.getElementById('mini-level').textContent = currentUser.level;
  document.getElementById('mini-gold').textContent = (currentUser.gold || 0).toLocaleString();
  document.getElementById('mini-rep').textContent = currentUser.reputation || 0;
  document.getElementById('mobile-gold').textContent = `💰 ${(currentUser.gold || 0).toLocaleString()}`;

  // Show admin nav item if admin
  const adminNav = document.querySelector('.admin-only');
  if (adminNav) adminNav.classList.toggle('hidden', !currentUser.is_admin);
}

async function refreshUserStats() {
  try {
    const user = await api('GET', '/api/auth/me');
    currentUser = user;
    updateUserUI();
  } catch (_) {}
}

// --- Cooldown helpers ---
function formatCooldown(seconds) {
  if (seconds <= 0) return 'Disponible';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

// --- DRAGON VIEW ---
async function refreshDragons() {
  const container = document.getElementById('dragons-list');
  container.innerHTML = '<div class="loading-spinner">Chargement...</div>';

  try {
    const dragons = await api('GET', '/api/dragons/mine');
    allDragons = dragons;

    if (dragons.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <span class="empty-state-icon">🥚</span>
          <p class="empty-state-text">Vous n'avez pas encore de dragon.<br>Commencez l'aventure!</p>
        </div>`;
      return;
    }

    container.innerHTML = '';
    dragons.forEach(dragon => {
      container.appendChild(buildDragonCard(dragon, true));
    });

    await refreshUserStats();
  } catch (err) {
    container.innerHTML = `<div class="empty-state"><p>${err.message}</p></div>`;
  }
}

function buildDragonCard(dragon, showActions = false) {
  const cfg = RACE_CONFIG[dragon.race] || { emoji: '🐲' };
  const hpPct = Math.round((dragon.health / dragon.max_health) * 100);
  const xpPct = Math.round((dragon.xp / (dragon.level * 100)) * 100);
  const strPct = Math.min(100, Math.round((dragon.strength / 40) * 100));
  const agiPct = Math.min(100, Math.round((dragon.agility / 40) * 100));
  const magPct = Math.min(100, Math.round((dragon.magic / 40) * 100));
  const hungerColor = dragon.hunger >= 60 ? '#27ae60' : dragon.hunger >= 30 ? '#f39c12' : '#e74c3c';
  const happyColor  = dragon.happiness >= 60 ? '#9b59b6' : dragon.happiness >= 30 ? '#f39c12' : '#e74c3c';

  const cd = dragon.cooldowns || {};

  const card = document.createElement('div');
  card.className = 'dragon-card';
  card.innerHTML = `
    <div class="dragon-card-header">
      <div class="dragon-avatar">${cfg.emoji}</div>
      <div class="dragon-info">
        <div class="dragon-name">${escHtml(dragon.name)}</div>
        <div class="dragon-subtitle">
          <span class="race-tag race-${dragon.race}">${dragon.race}</span>
          ${dragon.gender === 'M' ? '♂' : '♀'}
          • Gén. ${dragon.generation}
        </div>
      </div>
      <div class="dragon-level-badge">Niv. ${dragon.level}</div>
    </div>

    <div class="dragon-stats">
      <div class="stat-row">
        <span class="stat-label">❤️ Santé</span>
        <div class="stat-bar-bg"><div class="stat-bar hp" style="width:${hpPct}%"></div></div>
        <span class="stat-value">${dragon.health}/${dragon.max_health}</span>
      </div>
      <div class="stat-row">
        <span class="stat-label">🍖 Faim</span>
        <div class="stat-bar-bg"><div class="stat-bar hunger" style="width:${dragon.hunger}%;background:linear-gradient(90deg,${hungerColor},${hungerColor}aa)"></div></div>
        <span class="stat-value">${dragon.hunger}%</span>
      </div>
      <div class="stat-row">
        <span class="stat-label">😊 Humeur</span>
        <div class="stat-bar-bg"><div class="stat-bar happiness" style="width:${dragon.happiness}%;background:linear-gradient(90deg,${happyColor},${happyColor}aa)"></div></div>
        <span class="stat-value">${dragon.happiness}%</span>
      </div>
      <div class="stat-row">
        <span class="stat-label">⚡ XP</span>
        <div class="stat-bar-bg"><div class="stat-bar xp" style="width:${Math.min(100,xpPct)}%"></div></div>
        <span class="stat-value">${dragon.xp}/${dragon.level * 100}</span>
      </div>
      <div class="stat-row">
        <span class="stat-label">⚔️ Force</span>
        <div class="stat-bar-bg"><div class="stat-bar str" style="width:${strPct}%"></div></div>
        <span class="stat-value">${dragon.strength}</span>
      </div>
      <div class="stat-row">
        <span class="stat-label">🏃 Agilité</span>
        <div class="stat-bar-bg"><div class="stat-bar agi" style="width:${agiPct}%"></div></div>
        <span class="stat-value">${dragon.agility}</span>
      </div>
      <div class="stat-row">
        <span class="stat-label">✨ Magie</span>
        <div class="stat-bar-bg"><div class="stat-bar mag" style="width:${magPct}%"></div></div>
        <span class="stat-value">${dragon.magic}</span>
      </div>
    </div>

    ${showActions ? buildDragonActions(dragon, cd) : ''}
  `;

  return card;
}

function buildDragonActions(dragon, cd) {
  const feedCd   = cd.feed   || {};
  const trainCd  = cd.train  || {};
  const healCd   = cd.heal   || {};

  const feedDisabled  = feedCd.onCooldown  ? 'disabled' : '';
  const trainDisabled = trainCd.onCooldown ? 'disabled' : '';
  const healDisabled  = healCd.onCooldown  ? 'disabled' : (dragon.health >= dragon.max_health ? 'disabled' : '');

  const feedLabel  = feedCd.onCooldown  ? `🍖 ${formatCooldown(feedCd.remainingSeconds)}` : '🍖 Nourrir';
  const trainLabel = trainCd.onCooldown ? `💪 ${formatCooldown(trainCd.remainingSeconds)}` : '💪 Entraîner';
  const healLabel  = dragon.health >= dragon.max_health ? '❤️ Soigné' : (healCd.onCooldown ? `❤️ ${formatCooldown(healCd.remainingSeconds)}` : '❤️ Soigner');

  return `
    <div class="dragon-actions">
      <div>
        <button class="btn btn-outline btn-small" onclick="feedDragon(${dragon.id})" ${feedDisabled}>${feedLabel}</button>
      </div>
      <div>
        <button class="btn btn-outline btn-small" onclick="trainDragon(${dragon.id})" ${trainDisabled}>${trainLabel}</button>
      </div>
      <div>
        <button class="btn btn-outline btn-small" onclick="healDragon(${dragon.id})" ${healDisabled}>${healLabel}</button>
      </div>
    </div>
  `;
}

async function feedDragon(id) {
  try {
    const { dragon, message } = await api('POST', `/api/dragons/${id}/feed`);
    showToast(message, 'success');
    refreshDragons();
    refreshUserStats();
  } catch (err) {
    showToast(err.message, 'error');
    if (err.data && err.data.remainingSeconds) refreshDragons();
  }
}

async function trainDragon(id) {
  try {
    const { dragon, message, leveledUp } = await api('POST', `/api/dragons/${id}/train`);
    showToast(message, 'success');
    if (leveledUp) showToast(`⭐ ${dragon.name} a monté de niveau! Niveau ${dragon.level}!`, 'success');
    refreshDragons();
    refreshUserStats();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function healDragon(id) {
  try {
    const { dragon, message } = await api('POST', `/api/dragons/${id}/heal`);
    showToast(message, 'success');
    refreshDragons();
    refreshUserStats();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// --- ELEVAGE VIEW ---
async function loadElevage() {
  await Promise.all([loadEggs(), loadBreedSelects()]);
}

async function loadEggs() {
  const container = document.getElementById('eggs-list');
  container.innerHTML = '<div class="loading-spinner">Chargement...</div>';
  try {
    const eggs = await api('GET', '/api/dragons/eggs/mine');
    if (eggs.length === 0) {
      container.innerHTML = `<div class="empty-state"><span class="empty-state-icon">🥚</span><p class="empty-state-text">Aucun œuf en incubation.</p></div>`;
      return;
    }
    const grid = document.createElement('div');
    grid.className = 'eggs-grid';
    eggs.forEach(egg => {
      const cfg = RACE_CONFIG[egg.race] || { emoji: '🐲' };
      const card = document.createElement('div');
      card.className = `egg-card${egg.ready ? ' ready' : ''}`;
      card.innerHTML = `
        <span class="egg-emoji">${cfg.emoji} 🥚</span>
        <div class="egg-race">${egg.race}</div>
        <div class="egg-timer">${egg.ready ? '✨ Prêt à éclore!' : `⏳ ${formatCooldown(egg.remainingSeconds)}`}</div>
        ${egg.ready ? `<button class="btn btn-primary btn-small" onclick="hatchEgg(${egg.id})">Éclore!</button>` : ''}
      `;
      grid.appendChild(card);
    });
    container.innerHTML = '';
    container.appendChild(grid);
  } catch (err) {
    container.innerHTML = `<p style="color:var(--error)">${err.message}</p>`;
  }
}

async function loadBreedSelects() {
  try {
    const dragons = await api('GET', '/api/dragons/mine');
    allDragons = dragons;
    const males   = dragons.filter(d => d.gender === 'M');
    const females = dragons.filter(d => d.gender === 'F');

    const maleSelect   = document.getElementById('breed-male');
    const femaleSelect = document.getElementById('breed-female');

    maleSelect.innerHTML = '<option value="">-- Mâle --</option>';
    femaleSelect.innerHTML = '<option value="">-- Femelle --</option>';

    males.forEach(d => {
      maleSelect.innerHTML += `<option value="${d.id}">${getRaceEmoji(d.race)} ${escHtml(d.name)} (Niv.${d.level})</option>`;
    });
    females.forEach(d => {
      femaleSelect.innerHTML += `<option value="${d.id}">${getRaceEmoji(d.race)} ${escHtml(d.name)} (Niv.${d.level})</option>`;
    });
  } catch (_) {}
}

async function breedDragons() {
  const dragon1Id = document.getElementById('breed-male').value;
  const dragon2Id = document.getElementById('breed-female').value;
  const resultEl  = document.getElementById('breed-result');

  resultEl.className = 'alert hidden';

  if (!dragon1Id || !dragon2Id) {
    resultEl.textContent = 'Veuillez sélectionner un mâle et une femelle.';
    resultEl.className = 'alert alert-error';
    return;
  }

  try {
    const { egg, message } = await api('POST', '/api/dragons/breed', { dragon1Id: parseInt(dragon1Id), dragon2Id: parseInt(dragon2Id) });
    resultEl.textContent = message;
    resultEl.className = 'alert alert-success';
    showToast(message, 'success');
    loadEggs();
    refreshUserStats();
  } catch (err) {
    resultEl.textContent = err.message;
    resultEl.className = 'alert alert-error';
  }
}

async function hatchEgg(eggId) {
  try {
    const { dragon, message } = await api('POST', `/api/dragons/eggs/${eggId}/hatch`);
    showToast(message, 'success');
    openModal(`
      <div style="text-align:center">
        <div style="font-size:4rem;margin:1rem 0">${getRaceEmoji(dragon.race)}</div>
        <h3 style="margin-bottom:0.5rem">${escHtml(dragon.name)}</h3>
        <p style="color:var(--text-dim)">Race: ${dragon.race} | Génération: ${dragon.generation}</p>
        <p style="margin-top:1rem;color:var(--primary)">${message}</p>
        <button class="btn btn-primary" style="margin-top:1rem" onclick="closeModal();navigate('dragons')">Voir mes dragons</button>
      </div>
    `);
    loadEggs();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// --- MARKET VIEW ---
async function loadMarket() {
  await loadMarketListings();
  await loadMarketSellPanel();
}

async function loadMarketListings() {
  const container = document.getElementById('market-listings');
  container.innerHTML = '<div class="loading-spinner">Chargement...</div>';

  try {
    const listings = await api('GET', '/api/market');
    if (listings.length === 0) {
      container.innerHTML = `<div class="empty-state"><span class="empty-state-icon">🏪</span><p class="empty-state-text">Aucun dragon en vente pour l'instant.</p></div>`;
      return;
    }
    container.innerHTML = '';
    listings.forEach(l => {
      const cfg = RACE_CONFIG[l.race] || { emoji: '🐲' };
      const card = document.createElement('div');
      card.className = 'dragon-card market-dragon-card';
      card.innerHTML = `
        <div class="dragon-card-header">
          <div class="dragon-avatar">${cfg.emoji}</div>
          <div class="dragon-info">
            <div class="dragon-name">${escHtml(l.name)}</div>
            <div class="dragon-subtitle"><span class="race-tag race-${l.race}">${l.race}</span> ${l.gender === 'M' ? '♂' : '♀'} • Gén. ${l.generation}</div>
          </div>
          <div class="dragon-level-badge">Niv. ${l.level}</div>
        </div>
        <div class="dragon-stats" style="font-size:0.85rem;color:var(--text-dim)">
          ⚔️ ${l.strength} &nbsp; 🏃 ${l.agility} &nbsp; ✨ ${l.magic} &nbsp; ❤️ ${l.health}/${l.max_health}
        </div>
        <div class="market-price">💰 ${l.price.toLocaleString()} or</div>
        <div style="font-size:0.78rem;color:var(--text-muted);margin-bottom:0.75rem">Vendeur: ${escHtml(l.seller_name)} (Niv.${l.seller_level})</div>
        <button class="btn btn-primary btn-small" onclick="buyDragon(${l.listing_id}, '${escHtml(l.name)}', ${l.price})">
          Acheter pour ${l.price} or
        </button>
      `;
      container.appendChild(card);
    });
  } catch (err) {
    container.innerHTML = `<div class="empty-state"><p>${err.message}</p></div>`;
  }
}

async function loadMarketSellPanel() {
  // My listings
  const myListingsEl = document.getElementById('my-listings');
  try {
    const allListings = await api('GET', '/api/market');
    // The /api/market route excludes own listings, so we get own separately:
    const dragons = await api('GET', '/api/dragons/mine');
    allDragons = dragons;

    const forSale = dragons.filter(d => d.for_sale);

    if (forSale.length === 0) {
      myListingsEl.innerHTML = `<p style="color:var(--text-dim);margin-bottom:1rem">Vous n'avez aucun dragon en vente.</p>`;
    } else {
      myListingsEl.innerHTML = '<h4 style="margin-bottom:0.75rem;color:var(--text-dim);font-family:Cinzel,serif;font-size:0.85rem">Vos annonces actives:</h4>';
      // Get listing IDs
      const myListingData = await getMyListings();
      forSale.forEach(d => {
        const listing = myListingData.find(l => l.dragon_id === d.id);
        const item = document.createElement('div');
        item.className = 'my-listing-item';
        item.innerHTML = `
          <div>
            ${getRaceEmoji(d.race)} <strong>${escHtml(d.name)}</strong>
            <span style="color:var(--text-dim);font-size:0.85rem"> — ${d.sale_price} or</span>
          </div>
          ${listing ? `<button class="btn btn-ghost btn-small" onclick="cancelListing(${listing.id})">✕ Retirer</button>` : ''}
        `;
        myListingsEl.appendChild(item);
      });
    }

    // Sell form dragon select
    const sellSelect = document.getElementById('sell-dragon');
    sellSelect.innerHTML = '<option value="">Choisir un dragon</option>';
    dragons.filter(d => !d.for_sale).forEach(d => {
      sellSelect.innerHTML += `<option value="${d.id}">${getRaceEmoji(d.race)} ${escHtml(d.name)} (Niv.${d.level})</option>`;
    });
  } catch (err) {
    myListingsEl.innerHTML = `<p style="color:var(--error)">${err.message}</p>`;
  }
}

async function getMyListings() {
  // Workaround: get all dragons for sale and match to listings
  // Since /api/market excludes own listings we need a different approach
  // We'll store listing IDs from sell API responses, or re-fetch by checking dragons
  try {
    const dragons = await api('GET', '/api/dragons/mine');
    const forSale = dragons.filter(d => d.for_sale);
    // Return synthetic listing objects (we won't have IDs unless we persist them)
    // Let's query a sell-specific endpoint via the dragons for_sale_price
    return forSale.map(d => ({ dragon_id: d.id, id: d.listing_id }));
  } catch (_) { return []; }
}

async function cancelListing(listingId) {
  if (!listingId) { showToast('Impossible de retirer cette annonce (ID manquant).', 'error'); return; }
  try {
    const result = await api('DELETE', `/api/market/${listingId}`);
    showToast(result.message || 'Annonce retirée.', 'success');
    loadMarket();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function listDragonForSale() {
  const dragonId = document.getElementById('sell-dragon').value;
  const price    = parseInt(document.getElementById('sell-price').value);
  const resultEl = document.getElementById('sell-result');
  resultEl.className = 'alert hidden';

  if (!dragonId || !price || price < 1) {
    resultEl.textContent = 'Veuillez choisir un dragon et indiquer un prix.';
    resultEl.className = 'alert alert-error';
    return;
  }

  try {
    const { message, listing } = await api('POST', '/api/market/list', { dragonId: parseInt(dragonId), price });
    resultEl.textContent = message;
    resultEl.className = 'alert alert-success';
    showToast(message, 'success');
    loadMarket();
  } catch (err) {
    resultEl.textContent = err.message;
    resultEl.className = 'alert alert-error';
  }
}

async function buyDragon(listingId, name, price) {
  if (!confirm(`Acheter ${name} pour ${price} or?`)) return;
  try {
    const { dragon, message } = await api('POST', `/api/market/buy/${listingId}`);
    showToast(message, 'success');
    loadMarket();
    refreshUserStats();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function switchMarketTab(tab) {
  document.querySelectorAll('#view-market .tab-btn').forEach((b, i) => {
    const tabs = ['buy', 'sell'];
    b.classList.toggle('active', tabs[i] === tab);
  });
  document.getElementById('market-buy').classList.toggle('active', tab === 'buy');
  document.getElementById('market-sell').classList.toggle('active', tab === 'sell');
}

// --- SHOP VIEW ---
async function loadShop() {
  const itemsEl = document.getElementById('shop-items');
  const invEl   = document.getElementById('inventory-list');
  itemsEl.innerHTML = '<div class="loading-spinner">Chargement...</div>';
  invEl.innerHTML   = '<div class="loading-spinner">Chargement...</div>';

  try {
    const [items, inventory] = await Promise.all([
      api('GET', '/api/market/items'),
      api('GET', '/api/market/inventory')
    ]);

    const itemIcons = {
      'Viande Crue': '🥩', 'Festin Royal': '🍗', 'Potion de Soin': '🧪',
      'Élixir Sacré': '✨', 'Herbe du Bonheur': '🌿', 'Fruit Enchanté': '🍎'
    };

    itemsEl.innerHTML = '';
    items.forEach(item => {
      const icon = itemIcons[item.name] || (item.type === 'food' ? '🍖' : '💊');
      const card = document.createElement('div');
      card.className = 'shop-item-card';
      card.innerHTML = `
        <div class="item-icon">${icon}</div>
        <div class="item-name">${escHtml(item.name)}</div>
        <div class="item-desc">${escHtml(item.description || '')}</div>
        <div style="font-size:0.75rem;color:var(--text-muted);margin-bottom:0.25rem">
          ${item.type === 'food' ? '🍖 Nourriture' : '💊 Potion'} | ${effectLabel(item)}
        </div>
        <div class="item-price">💰 ${item.price} or</div>
        ${item.owned > 0 ? `<div style="color:var(--success);font-size:0.75rem;margin-bottom:0.4rem">En stock: ${item.owned}</div>` : ''}
        <button class="btn btn-primary btn-small" onclick="buyItem(${item.id}, '${escHtml(item.name)}', ${item.price})">Acheter</button>
      `;
      itemsEl.appendChild(card);
    });

    if (inventory.length === 0) {
      invEl.innerHTML = `<div class="empty-state"><span class="empty-state-icon">🎒</span><p class="empty-state-text">Inventaire vide.</p></div>`;
    } else {
      invEl.innerHTML = '';
      inventory.forEach(inv => {
        const icon = itemIcons[inv.name] || (inv.type === 'food' ? '🍖' : '💊');
        const row = document.createElement('div');
        row.className = 'inventory-item';
        row.innerHTML = `
          <span class="inv-icon">${icon}</span>
          <span class="inv-name">${escHtml(inv.name)}</span>
          <span class="inv-qty">×${inv.quantity}</span>
        `;
        invEl.appendChild(row);
      });
    }
  } catch (err) {
    itemsEl.innerHTML = `<p style="color:var(--error)">${err.message}</p>`;
    invEl.innerHTML = '';
  }
}

function effectLabel(item) {
  const labels = { hunger: `+${item.effect_value} Faim`, health: `+${item.effect_value} Santé`,
                   happiness: `+${item.effect_value} Bonheur`, hunger_happiness: `+${item.effect_value} Faim+Bonheur` };
  return labels[item.effect] || item.effect;
}

async function buyItem(itemId, name, price) {
  if (!confirm(`Acheter 1× ${name} pour ${price} or?`)) return;
  try {
    const result = await api('POST', `/api/market/buy-item/${itemId}`, { quantity: 1 });
    showToast(result.message, 'success');
    loadShop();
    refreshUserStats();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// --- COMBAT VIEW ---
async function loadCombat() {
  const dragonSelect = document.getElementById('combat-dragon');
  const enemiesGrid  = document.getElementById('enemies-grid');

  // Load dragons
  try {
    const dragons = await api('GET', '/api/dragons/mine');
    allDragons = dragons;
    dragonSelect.innerHTML = '<option value="">Choisir votre champion</option>';
    dragons.forEach(d => {
      dragonSelect.innerHTML += `<option value="${d.id}">${getRaceEmoji(d.race)} ${escHtml(d.name)} (Niv.${d.level} ❤️${d.health}/${d.max_health})</option>`;
    });
  } catch (_) {}

  // Load enemies
  try {
    const enemies = await api('GET', '/api/combat/enemies');
    enemiesGrid.innerHTML = '';
    const difficulties = ['diff-1', 'diff-1', 'diff-2', 'diff-2', 'diff-3'];
    const diffLabels    = ['Facile', 'Facile', 'Moyen', 'Difficile', 'Légendaire'];
    const enemyEmojis   = ['🦎', '🐉', '🐍', '🗿', '🔥'];

    enemies.forEach((enemy, idx) => {
      const card = document.createElement('div');
      card.className = 'enemy-card';
      card.dataset.idx = idx;
      card.innerHTML = `
        <div class="enemy-icon">${enemyEmojis[idx]}</div>
        <div>
          <div class="enemy-name">${escHtml(enemy.name)}</div>
          <div class="enemy-stats">For:${enemy.strength} Agi:${enemy.agility} Mag:${enemy.magic} PV:${enemy.health}</div>
          <div class="enemy-stats">Récompense: +${enemy.xpReward} XP, +${enemy.goldReward} or</div>
        </div>
        <div class="enemy-difficulty ${difficulties[idx]}">${diffLabels[idx]}</div>
      `;
      card.addEventListener('click', () => {
        document.querySelectorAll('.enemy-card').forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');
        selectedEnemy = idx;
        updateFightButton();
      });
      enemiesGrid.appendChild(card);
    });
  } catch (_) {}

  // Load history
  loadCombatHistory();
}

function updateFightButton() {
  const dragonId = document.getElementById('combat-dragon').value;
  const btn = document.getElementById('fight-btn');
  btn.disabled = !(dragonId && selectedEnemy !== null);

  if (dragonId) {
    updateCombatDragonInfo();
  }
}

function updateCombatDragonInfo() {
  const dragonId = parseInt(document.getElementById('combat-dragon').value);
  const preview  = document.getElementById('combat-dragon-info');

  if (!dragonId) { preview.classList.add('hidden'); updateFightButton(); return; }

  const dragon = allDragons.find(d => d.id === dragonId);
  if (!dragon) { preview.classList.add('hidden'); updateFightButton(); return; }

  const cd = (dragon.cooldowns || {}).fight || {};
  const cooldownEl = document.getElementById('combat-cooldown');

  if (cd.onCooldown) {
    cooldownEl.classList.remove('hidden');
    cooldownEl.textContent = `⏳ ${dragon.name} se repose — Disponible dans ${formatCooldown(cd.remainingSeconds)}`;
    document.getElementById('fight-btn').disabled = true;
  } else {
    cooldownEl.classList.add('hidden');
    updateFightButton();
  }

  preview.classList.remove('hidden');
  preview.innerHTML = `
    <div style="display:flex;align-items:center;gap:0.75rem">
      <span style="font-size:2.5rem">${getRaceEmoji(dragon.race)}</span>
      <div>
        <div style="font-family:Cinzel,serif;color:var(--accent)">${escHtml(dragon.name)} — Niv.${dragon.level}</div>
        <div style="font-size:0.8rem;color:var(--text-dim)">
          ⚔️ ${dragon.strength} | 🏃 ${dragon.agility} | ✨ ${dragon.magic} | ❤️ ${dragon.health}/${dragon.max_health}
        </div>
        <div style="font-size:0.75rem;color:var(--text-dim)">Puissance estimée: ${Math.round(dragon.strength*2 + dragon.agility + dragon.magic*1.5 + 10)}</div>
      </div>
    </div>
  `;
}

async function startCombat() {
  const dragonId = document.getElementById('combat-dragon').value;
  if (!dragonId || selectedEnemy === null) return;

  const btn = document.getElementById('fight-btn');
  btn.disabled = true;
  btn.textContent = '⚔️ Combat en cours...';

  const resultSection = document.getElementById('combat-result-section');
  const resultTitle   = document.getElementById('combat-result-title');
  const resultContent = document.getElementById('combat-result-content');

  resultSection.style.display = 'block';
  resultContent.innerHTML = '<div class="loading-spinner">Combat en cours...</div>';

  try {
    const result = await api('POST', '/api/combat/fight', {
      dragonId: parseInt(dragonId),
      enemyIndex: selectedEnemy
    });

    const isWin = result.winner === 'player';
    resultTitle.textContent = isWin ? '🏆 Victoire!' : '💀 Défaite';
    resultTitle.style.color = isWin ? 'var(--success)' : 'var(--error)';

    const logHtml = result.rounds.map(r => {
      let cls = 'log-line';
      if (r.includes('Victoire') || r.includes('vaincu')) cls += ' log-win';
      else if (r.includes('Défaite') || r.includes('perdu')) cls += ' log-lose';
      else if (r.includes('niveau')) cls += ' log-level';
      return `<div class="${cls}">${escHtml(r)}</div>`;
    }).join('');

    resultContent.innerHTML = `
      <div class="combat-log">${logHtml}</div>
      ${isWin ? `
        <div style="margin-top:1rem;padding:0.75rem;background:rgba(46,204,113,0.1);border-radius:8px;border:1px solid var(--success)">
          <strong style="color:var(--success)">Récompenses:</strong>
          <span style="color:var(--text-dim);margin-left:0.5rem">+${result.xpGained} XP | +${result.goldGained} or</span>
          ${result.leveledUp ? `<div style="color:var(--primary);margin-top:0.25rem">⭐ Niveau supérieur atteint!</div>` : ''}
        </div>
      ` : `
        <div style="margin-top:1rem;padding:0.75rem;background:rgba(231,76,60,0.1);border-radius:8px;border:1px solid var(--error)">
          <span style="color:var(--error)">Votre dragon a perdu 20 PV.</span>
        </div>
      `}
    `;

    showToast(isWin ? `Victoire! +${result.xpGained} XP, +${result.goldGained} or` : 'Défaite...', isWin ? 'success' : 'error');

    loadCombatHistory();
    refreshUserStats();
    loadCombat();
  } catch (err) {
    resultContent.innerHTML = `<p style="color:var(--error)">${err.message}</p>`;
    showToast(err.message, 'error');
    if (err.data && err.data.remainingSeconds) {
      document.getElementById('combat-cooldown').classList.remove('hidden');
      document.getElementById('combat-cooldown').textContent =
        `⏳ Disponible dans ${formatCooldown(err.data.remainingSeconds)}`;
    }
  } finally {
    btn.disabled = false;
    btn.textContent = '⚔️ Combattre!';
  }
}

async function loadCombatHistory() {
  const histEl = document.getElementById('combat-history');
  try {
    const logs = await api('GET', '/api/combat/history');
    if (logs.length === 0) {
      histEl.innerHTML = `<div class="empty-state"><span class="empty-state-icon">📜</span><p class="empty-state-text">Aucun combat enregistré.</p></div>`;
      return;
    }
    histEl.innerHTML = `
      <table class="combat-history-table">
        <thead>
          <tr>
            <th>Dragon</th><th>Adversaire</th><th>Résultat</th><th>XP</th><th>Or</th><th>Date</th>
          </tr>
        </thead>
        <tbody>
          ${logs.map(l => `
            <tr>
              <td>${getRaceEmoji(l.dragon_race)} ${escHtml(l.dragon_name)}</td>
              <td>${escHtml(l.defender_name)}</td>
              <td class="${l.winner === 'player' ? 'win-badge' : 'lose-badge'}">${l.winner === 'player' ? '🏆 Victoire' : '💀 Défaite'}</td>
              <td style="color:var(--info)">+${l.xp_gained}</td>
              <td style="color:var(--primary)">+${l.gold_gained}</td>
              <td style="color:var(--text-muted);font-size:0.8rem">${formatDate(l.created_at)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  } catch (_) {
    histEl.innerHTML = '';
  }
}

// --- LEADERBOARD VIEW ---
async function loadLeaderboard() {
  await loadLeaderboardPlayers();
}

async function loadLeaderboardPlayers() {
  const el = document.getElementById('lb-players-content');
  el.innerHTML = '<div class="loading-spinner">Chargement...</div>';
  try {
    const players = await api('GET', '/api/leaderboard/players');
    el.innerHTML = `
      <table class="lb-table">
        <thead>
          <tr><th>#</th><th>Joueur</th><th>Niveau</th><th>Réputation</th><th>Dragons</th><th>Or</th></tr>
        </thead>
        <tbody>
          ${players.map((p, i) => `
            <tr>
              <td class="lb-rank ${i === 0 ? 'gold' : i === 1 ? 'silver' : i === 2 ? 'bronze' : ''}">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</td>
              <td class="lb-name">${escHtml(p.username)}${p.id === currentUser?.id ? ' <span style="color:var(--primary);font-size:0.75rem">(vous)</span>' : ''}</td>
              <td style="color:var(--primary)">${p.level}</td>
              <td style="color:var(--accent)">⭐ ${p.reputation}</td>
              <td>🐲 ${p.dragon_count}</td>
              <td style="color:var(--primary)">💰 ${p.gold.toLocaleString()}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  } catch (err) {
    el.innerHTML = `<p style="color:var(--error)">${err.message}</p>`;
  }
}

async function loadLeaderboardDragons() {
  const el = document.getElementById('lb-dragons-content');
  el.innerHTML = '<div class="loading-spinner">Chargement...</div>';
  try {
    const dragons = await api('GET', '/api/leaderboard/dragons');
    el.innerHTML = `
      <table class="lb-table">
        <thead>
          <tr><th>#</th><th>Dragon</th><th>Race</th><th>Niveau</th><th>Stats</th><th>Maître</th></tr>
        </thead>
        <tbody>
          ${dragons.map((d, i) => `
            <tr>
              <td class="lb-rank ${i === 0 ? 'gold' : i === 1 ? 'silver' : i === 2 ? 'bronze' : ''}">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</td>
              <td class="lb-name">${getRaceEmoji(d.race)} ${escHtml(d.name)}</td>
              <td><span class="race-tag race-${d.race}">${d.race}</span></td>
              <td style="color:var(--primary)">Niv. ${d.level}</td>
              <td style="color:var(--text-dim);font-size:0.85rem">⚔️${d.strength} 🏃${d.agility} ✨${d.magic}</td>
              <td style="color:var(--text-dim)">${escHtml(d.owner_name)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  } catch (err) {
    el.innerHTML = `<p style="color:var(--error)">${err.message}</p>`;
  }
}

function switchLeaderboardTab(tab) {
  document.querySelectorAll('#view-leaderboard .tab-btn').forEach((b, i) => {
    const tabs = ['players', 'dragons'];
    b.classList.toggle('active', tabs[i] === tab);
  });
  document.getElementById('lb-players').classList.toggle('active', tab === 'players');
  document.getElementById('lb-dragons').classList.toggle('active', tab === 'dragons');

  if (tab === 'players') loadLeaderboardPlayers();
  else loadLeaderboardDragons();
}

// --- NEWS VIEW ---
async function loadNews() {
  const el = document.getElementById('news-list');
  el.innerHTML = '<div class="loading-spinner">Chargement...</div>';
  try {
    const news = await api('GET', '/api/news');
    if (news.length === 0) {
      el.innerHTML = `<div class="no-news">📜 Aucune actualité pour le moment.</div>`;
      return;
    }
    el.innerHTML = news.map(n => `
      <div class="news-card">
        <div class="news-title">${escHtml(n.title)}</div>
        <div class="news-meta">
          Par ${escHtml(n.author_name || 'Administrateur')} — ${formatDate(n.created_at)}
        </div>
        <div class="news-content">${escHtml(n.content)}</div>
        ${currentUser?.is_admin ? `<button class="btn btn-ghost btn-small" style="margin-top:0.75rem;color:var(--error)" onclick="deleteNews(${n.id})">🗑️ Supprimer</button>` : ''}
      </div>
    `).join('');
  } catch (err) {
    el.innerHTML = `<p style="color:var(--error)">${err.message}</p>`;
  }
}

async function deleteNews(id) {
  if (!confirm('Supprimer cet article?')) return;
  try {
    await api('DELETE', `/api/admin/news/${id}`);
    showToast('Article supprimé.', 'success');
    loadNews();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// --- ADMIN VIEW ---
async function loadAdmin() {
  if (!currentUser?.is_admin) return;
  loadAdminStats();
  loadAdminUsersList();
}

async function loadAdminStats() {
  const el = document.getElementById('admin-stats');
  try {
    const stats = await api('GET', '/api/admin/stats');
    el.innerHTML = Object.entries({
      'Joueurs': stats.users,
      'Dragons': stats.dragons,
      'Œufs en incubation': stats.eggs,
      'Combats totaux': stats.combats,
      'Annonces marché': stats.marketListings
    }).map(([k, v]) => `
      <div class="admin-stat-item">
        <span class="admin-stat-label">${k}</span>
        <span class="admin-stat-value">${v}</span>
      </div>
    `).join('');
  } catch (_) {}
}

async function loadAdminUsersList() {
  const listEl   = document.getElementById('admin-users-list');
  const selectEl = document.getElementById('admin-users-select');

  try {
    const users = await api('GET', '/api/admin/users');

    selectEl.innerHTML = `
      <div class="form-group">
        <label>Choisir un joueur</label>
        <select id="gold-user" class="select-dark">
          <option value="">Sélectionnez un joueur</option>
          ${users.map(u => `<option value="${u.id}">${escHtml(u.username)} (${u.gold} or)</option>`).join('')}
        </select>
      </div>
    `;

    listEl.innerHTML = `
      <table class="admin-users-table">
        <thead>
          <tr><th>#</th><th>Nom</th><th>Email</th><th>Niv.</th><th>Or</th><th>Dragons</th><th>Admin</th></tr>
        </thead>
        <tbody>
          ${users.map(u => `
            <tr>
              <td style="color:var(--text-muted)">${u.id}</td>
              <td style="color:var(--accent)">${escHtml(u.username)}</td>
              <td style="color:var(--text-dim);font-size:0.78rem">${escHtml(u.email)}</td>
              <td>${u.level}</td>
              <td style="color:var(--primary)">${u.gold}</td>
              <td>${u.dragon_count}</td>
              <td>${u.is_admin ? '<span class="admin-badge">Admin</span>' : '—'}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  } catch (err) {
    listEl.innerHTML = `<p style="color:var(--error)">${err.message}</p>`;
  }
}

async function postNews() {
  const title   = document.getElementById('news-title').value.trim();
  const content = document.getElementById('news-content').value.trim();
  const resultEl = document.getElementById('news-post-result');
  resultEl.className = 'alert hidden';

  if (!title || !content) {
    resultEl.textContent = 'Titre et contenu requis.';
    resultEl.className = 'alert alert-error';
    return;
  }

  try {
    await api('POST', '/api/admin/news', { title, content });
    resultEl.textContent = 'Article publié avec succès!';
    resultEl.className = 'alert alert-success';
    document.getElementById('news-title').value = '';
    document.getElementById('news-content').value = '';
    showToast('Article publié!', 'success');
  } catch (err) {
    resultEl.textContent = err.message;
    resultEl.className = 'alert alert-error';
  }
}

async function giveGold() {
  const userId = document.getElementById('gold-user')?.value;
  const amount = parseInt(document.getElementById('gold-amount').value);
  const resultEl = document.getElementById('give-gold-result');
  resultEl.className = 'alert hidden';

  if (!userId || !amount || amount < 1) {
    resultEl.textContent = 'Veuillez sélectionner un joueur et indiquer un montant.';
    resultEl.className = 'alert alert-error';
    return;
  }

  try {
    const result = await api('POST', '/api/admin/give-gold', { userId: parseInt(userId), amount });
    resultEl.textContent = result.message;
    resultEl.className = 'alert alert-success';
    showToast(result.message, 'success');
    loadAdminUsersList();
  } catch (err) {
    resultEl.textContent = err.message;
    resultEl.className = 'alert alert-error';
  }
}

// --- Utility ---
function escHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(unixTs) {
  if (!unixTs) return '—';
  return new Date(unixTs * 1000).toLocaleDateString('fr-FR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}

// --- Initialize on page load ---
async function init() {
  try {
    const user = await api('GET', '/api/auth/me');
    currentUser = user;
    updateUserUI();

    if (user.dragonCount === 0) {
      buildRaceGrid();
      showPage('choose-dragon');
    } else {
      showPage('game');
      navigate('dragons');
    }
  } catch (_) {
    // Not logged in
    showPage('home');
  }
}

// Add document click listener to close sidebar on mobile
document.addEventListener('click', (e) => {
  const sidebar = document.getElementById('sidebar');
  const hamburger = document.querySelector('.hamburger');
  if (sidebarOpen && sidebar && !sidebar.contains(e.target) && !hamburger.contains(e.target)) {
    sidebarOpen = false;
    sidebar.classList.remove('open');
  }
});

// --- Start App ---
init();
