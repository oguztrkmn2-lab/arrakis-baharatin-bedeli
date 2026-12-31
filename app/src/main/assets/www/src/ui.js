/**
 * src/ui.js
 * ATMOSFER & UI/UX AJANI + KODLAYICI AJAN
 * Ekran geçişleri, Hanedan seçimi, Taktik Çöl Haritası, sabit alt brifing paneli,
 * Karakter Yetenek Ağacı & Hanedan/Krallık Geliştirmeleri modalı,
 * 3D saha HUD'u, Carryall 5s tahliye bandı, Hanedan Aktif Yeteneği (G),
 * yüzer dokunmatik joystick, 360° kamera, kart seçimi ve Zafer ekranı.
 */

import {
  HOUSES,
  SECTORS,
  TIME_LABELS,
  THREAT_LABELS,
  MAX_TURNS,
  CHAR_SKILLS,
  HOUSE_UPGRADES,
  gameState,
  resetGame,
  getSectorById,
  getEffectiveWaterCost,
  getHarvesterCost,
  getEffectiveFlareDuration,
  getSosHarvesterInSector,
  getRecords,
  selectHouse,
  confirmHouse,
  buyHarvester,
  payImperialTax,
  unlockCharSkill,
  buyHouseUpgrade,
  continueEndless,
  finalizeOperation,
  confirmRewardAndAdvanceTurn
} from './state.js';
import { ArrakisWorld3D } from './world3d.js';
import { audio } from './audio.js';

const $ = (id) => document.getElementById(id);

let activeWorld = null;
let alertTimeout = null;
let activeTreeTab = 'char'; // 'char' | 'house'

// Floating touch joystick state
const joyState = { active: false, id: null, originX: 0, originY: 0, maxR: 42 };
const lookState = { active: false, id: null, lastX: 0, lastY: 0 };

function showScreen(name) {
  gameState.screen = name;
  const screens = ['title', 'house', 'command', 'ops', 'rewards', 'victory', 'gameover'];
  screens.forEach((s) => {
    const el = $(`screen-${s}`);
    if (el) el.classList.toggle('active', s === name);
  });
}

function showAlert(msg) {
  const el = $('ops-alert');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(alertTimeout);
  alertTimeout = setTimeout(() => {
    el.classList.add('hidden');
  }, 3200);
}

function formatTimer(sec) {
  const total = Math.max(0, Math.floor(sec));
  const m = String(Math.floor(total / 60)).padStart(2, '0');
  const s = String(total % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function applyHouseTheme(houseId) {
  const app = $('app');
  if (!app) return;
  app.classList.remove('theme-atreides', 'theme-harkonnen', 'theme-smugglers');
  if (houseId === 'atreides' || houseId === 'harkonnen' || houseId === 'smugglers') {
    app.classList.add(`theme-${houseId}`);
  }
}

function renderTitleRecord() {
  const el = $('title-record');
  if (!el) return;
  const rec = getRecords();
  if (rec && rec.bestTurn > 0) {
    el.textContent = `En İyi Sefer: Tur ${rec.bestTurn} · ${rec.bestSpice} Baharat · ${rec.totalWins} Zafer`;
    el.classList.remove('hidden');
  } else {
    el.classList.add('hidden');
  }
}

function renderCompass(compass) {
  const track = $('ops-compass-track');
  if (!track || !compass) return;
  const { camYaw, playerX, playerZ, markers } = compass;
  // Screen horizontal half-FOV span mapped to +/- 95 degrees
  const maxAngle = (Math.PI * 95) / 180;
  const fwdX = -Math.sin(camYaw);
  const fwdZ = -Math.cos(camYaw);
  const rightX = Math.cos(camYaw);
  const rightZ = -Math.sin(camYaw);
  const parts = [];

  const projectDir = (vx, vz) => {
    const dotF = vx * fwdX + vz * fwdZ;
    const dotR = vx * rightX + vz * rightZ;
    return Math.atan2(dotR, dotF);
  };

  // Cardinal directions: North (-Z), East (+X), South (+Z), West (-X)
  const cardinals = [
    { label: 'K', vx: 0, vz: -1 },
    { label: 'D', vx: 1, vz: 0 },
    { label: 'G', vx: 0, vz: 1 },
    { label: 'B', vx: -1, vz: 0 }
  ];
  cardinals.forEach((c) => {
    const diff = projectDir(c.vx, c.vz);
    if (Math.abs(diff) <= maxAngle) {
      const pct = 50 + (diff / maxAngle) * 48;
      parts.push(`<span class="cm-cardinal" style="left:${pct.toFixed(1)}%">${c.label}</span>`);
    }
  });

  (markers || []).forEach((m) => {
    const dx = m.x - playerX;
    const dz = m.z - playerZ;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) return;
    const diff = projectDir(dx / len, dz / len);
    if (Math.abs(diff) <= maxAngle) {
      const pct = 50 + (diff / maxAngle) * 48;
      const cls =
        m.type === 'spice'
          ? 'cm-spice'
          : m.type === 'sos'
          ? 'cm-sos'
          : m.type === 'mesa'
          ? 'cm-mesa'
          : m.type === 'worm'
          ? 'cm-worm'
          : 'cm-thumper';
      parts.push(`<span class="cm-marker ${cls}" style="left:${pct.toFixed(1)}%"></span>`);
    }
  });

  track.innerHTML = parts.join('');
}

function disposeActiveWorld() {
  if (activeWorld) {
    activeWorld.dispose();
    activeWorld = null;
  }
  clearTimeout(alertTimeout);
  alertTimeout = null;
  $('ops-alert')?.classList.add('hidden');
  $('ops-extract-banner')?.classList.add('hidden');
  $('ops-danger-vignette')?.classList.remove('active');
  $('ops-sandwalk-vignette')?.classList.remove('active');
  joyState.active = false;
  joyState.id = null;
  $('joystick-base')?.classList.add('hidden');
  lookState.active = false;
  lookState.id = null;
}

/* ---------- 1. HOUSE SELECTION ---------- */
function renderHouseScreen() {
  const grid = $('house-grid');
  grid.innerHTML = '';

  HOUSES.forEach((h) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `select-card ${gameState.selectedHouseId === h.id ? 'selected' : ''}`;
    const abLine = h.ability ? `<li>★ Aktif (${h.ability.key}): ${h.ability.name}</li>` : '';
    card.innerHTML = `
      <span class="card-crest">${h.crest}</span>
      <h3>${h.name}</h3>
      <p>${h.desc}</p>
      <ul class="card-bonuses">
        ${h.bonuses.map((b) => `<li>• ${b}</li>`).join('')}
        ${abLine}
      </ul>
    `;
    card.addEventListener('click', () => {
      audio.playClick();
      selectHouse(h.id);
      renderHouseScreen();
    });
    grid.appendChild(card);
  });

  $('btn-confirm-house').disabled = !gameState.selectedHouseId;
}

/* ---------- 2. COMMAND SCREEN ---------- */
function renderCommandScreen() {
  if (!gameState.house) return;
  $('cmd-house-badge').textContent = gameState.house.name.toUpperCase();
  $('cmd-turn-label').textContent = gameState.endless ? `TUR ${gameState.turn}` : `TUR ${gameState.turn} / ${MAX_TURNS}`;
  $('res-spice').textContent = gameState.spice;
  $('res-solari').textContent = gameState.solari;
  $('res-water').textContent = gameState.water;
  $('res-fremen').textContent = `${gameState.fremen}%`;
  const turnsLeft = Math.max(0, gameState.taxDueTurn - gameState.turn);
  $('res-tax-label').textContent = turnsLeft === 0 ? 'VERGİ (BU TUR!)' : `VERGİ (TUR ${gameState.taxDueTurn})`;
  $('res-tax').textContent = gameState.taxQuota;

  // Skill points badge
  const sp = gameState.skillPoints || 0;
  const spBadge = $('sp-badge');
  if (spBadge) {
    spBadge.textContent = `${sp} YP`;
    spBadge.classList.toggle('hidden', sp <= 0);
  }

  // Tax button visibility
  const taxBtn = $('btn-pay-tax');
  const canPayTax = gameState.spice >= gameState.taxQuota;
  if (turnsLeft <= 1) {
    taxBtn.classList.remove('hidden');
    taxBtn.disabled = !canPayTax;
    taxBtn.textContent = `VERGİ ÖDE (${gameState.taxQuota})`;
    taxBtn.title = canPayTax
      ? `${gameState.taxQuota} Baharat ile vergiyi öde`
      : `Yetersiz Baharat (${gameState.spice}/${gameState.taxQuota})`;
  } else {
    taxBtn.classList.add('hidden');
    taxBtn.title = '';
  }

  // Harvester summary & cost
  const cost = getHarvesterCost();
  $('harvester-cost').textContent = cost;
  $('btn-buy-harvester').disabled = gameState.solari < cost;
  const activeCount = gameState.harvesters.filter((h) => h.status === 'active').length;
  $('harvester-summary').textContent = `Filo: ${activeCount}/${gameState.harvesters.length} aktif`;

  // Map nodes
  const mapEl = $('desert-map');
  mapEl.querySelectorAll('.sector-node').forEach((n) => n.remove());

  SECTORS.forEach((s) => {
    const sos = getSosHarvesterInSector(s.id);
    const hasEvent = gameState.activeEvent && gameState.activeEvent.sectorId === s.id;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sector-node ${gameState.selectedSectorId === s.id ? 'selected' : ''} ${sos ? 'sos' : ''}`;
    btn.style.left = `${s.x}%`;
    btn.style.top = `${s.y}%`;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', gameState.selectedSectorId === s.id ? 'true' : 'false');

    const timeTagClass = s.time === 'night' ? 'tag-night' : s.time === 'sunset' ? 'tag-sunset' : 'tag-day';
    btn.innerHTML = `
      <span class="sector-node-name">${s.name}</span>
      <span class="sector-node-meta">
        <span class="sector-node-tag ${timeTagClass}">${TIME_LABELS[s.time]}</span>
        ${sos ? '<span class="sector-node-tag tag-sos">SOS</span>' : ''}
        ${hasEvent ? `<span class="sector-node-tag tag-day">★</span>` : ''}
      </span>
    `;
    btn.addEventListener('click', () => {
      audio.playClick();
      gameState.selectedSectorId = s.id;
      renderCommandScreen();
    });
    mapEl.appendChild(btn);
  });

  // Harvester list
  const fleetEl = $('fleet-list');
  fleetEl.innerHTML = '';
  gameState.harvesters.forEach((h) => {
    const sec = getSectorById(h.sectorId);
    const row = document.createElement('div');
    row.className = `harvester-row ${h.status === 'broken' ? 'broken' : ''}`;
    row.innerHTML = `
      <div>
        <div class="harv-name">${h.name}</div>
        <div class="harv-sub">${sec.name} · +${Math.round(h.yieldPerTurn * (gameState.mods.spiceMult || 1))} Baharat/tur</div>
      </div>
      <span class="harv-status ${h.status === 'broken' ? 'sos' : ''}">
        ${h.status === 'broken' ? 'SOS' : 'AKTİF'}
      </span>
    `;
    fleetEl.appendChild(row);
  });

  // Active traits
  const traitsEl = $('active-traits');
  traitsEl.innerHTML = '';
  if (gameState.traits.length === 0) {
    traitsEl.innerHTML = '<span class="muted-chip">Henüz yetenek kazanılmadı</span>';
  } else {
    gameState.traits.forEach((t) => {
      const chip = document.createElement('span');
      chip.className = 'trait-chip';
      chip.textContent = (t.level || 1) > 1 ? `${t.name} x${t.level}` : t.name;
      traitsEl.appendChild(chip);
    });
  }

  $('command-log').textContent = gameState.log;

  // Fixed Bottom Briefing Dock
  const sector = getSectorById(gameState.selectedSectorId);
  const waterCost = getEffectiveWaterCost(sector);
  const sosHere = getSosHarvesterInSector(sector.id);
  const evHere = gameState.activeEvent && gameState.activeEvent.sectorId === sector.id ? gameState.activeEvent : null;

  $('brief-sector-name').textContent = sector.name;
  $('brief-time-badge').textContent = TIME_LABELS[sector.time];
  $('brief-sos-badge').classList.toggle('hidden', !sosHere);

  const evBadge = $('brief-event-badge');
  if (evBadge) {
    if (evHere) {
      evBadge.textContent = `★ ${evHere.name}`;
      evBadge.title = evHere.desc;
      evBadge.classList.remove('hidden');
    } else {
      evBadge.classList.add('hidden');
    }
  }

  $('brief-spice').textContent = sector.spiceLabel;
  $('brief-threat').textContent = THREAT_LABELS[sector.threat];
  $('brief-time').textContent = TIME_LABELS[sector.time];
  $('brief-water').textContent = `${waterCost} Su (${gameState.water} mevcut)`;

  const deployBtn = $('btn-deploy-op');
  deployBtn.disabled = gameState.water < waterCost;
  deployBtn.textContent = gameState.water < waterCost ? 'YETERSİZ SU' : 'SAHAYA İN';

  if (!$('modal-trees')?.classList.contains('hidden')) {
    renderTreesModal();
  }
}

/* ---------- 2B. SKILL TREE & HOUSE UPGRADES MODAL ---------- */
function openTreesModal() {
  audio.playClick();
  $('modal-trees')?.classList.remove('hidden');
  renderTreesModal();
}

function closeTreesModal() {
  audio.playClick();
  $('modal-trees')?.classList.add('hidden');
}

function renderTreesModal() {
  $('modal-sp-label').textContent = `${gameState.skillPoints || 0} YP`;
  $('tab-char-skills').classList.toggle('active', activeTreeTab === 'char');
  $('tab-char-skills').setAttribute('aria-selected', activeTreeTab === 'char' ? 'true' : 'false');
  $('tab-house-upgrades').classList.toggle('active', activeTreeTab === 'house');
  $('tab-house-upgrades').setAttribute('aria-selected', activeTreeTab === 'house' ? 'true' : 'false');
  $('char-skill-grid').classList.toggle('hidden', activeTreeTab !== 'char');
  $('house-upgrade-grid').classList.toggle('hidden', activeTreeTab !== 'house');

  // Character Skill Tree — 3 vertical RPG branches with tier 1 -> 2 connectors
  const charGrid = $('char-skill-grid');
  charGrid.innerHTML = '';
  charGrid.classList.remove('tree-grid');
  charGrid.classList.add('skill-tree-branches');
  const ownedSkills = new Set(gameState.charSkills || []);

  const branches = [
    { key: 'stealth', title: 'GİZLİLİK' },
    { key: 'survival', title: 'HAYATTA KALMA' },
    { key: 'harvest', title: 'ÇIKARIM' }
  ];

  branches.forEach((br) => {
    const col = document.createElement('div');
    col.className = 'skill-branch';
    const heading = document.createElement('h4');
    heading.className = 'skill-branch-title';
    heading.textContent = br.title;
    col.appendChild(heading);

    const nodes = CHAR_SKILLS.filter((s) => s.branch === br.key).sort((a, b) => a.tier - b.tier);
    nodes.forEach((sk, idx) => {
      if (idx > 0) {
        const conn = document.createElement('div');
        const prevUnlocked = ownedSkills.has(nodes[idx - 1].id);
        conn.className = `branch-connector ${prevUnlocked ? 'active' : ''}`;
        col.appendChild(conn);
      }

      const unlocked = ownedSkills.has(sk.id);
      const reqMet = !sk.req || ownedSkills.has(sk.req);
      const canBuy = !unlocked && reqMet && (gameState.skillPoints || 0) >= sk.cost;
      const stateCls = unlocked ? 'unlocked' : canBuy ? 'available' : 'locked';

      const card = document.createElement('button');
      card.type = 'button';
      card.className = `tree-card ${stateCls}`;
      card.disabled = !canBuy;
      card.innerHTML = `
        <span class="card-crest">KADEME ${sk.tier}</span>
        <h4>${sk.name}</h4>
        <p>${sk.desc}</p>
        <span class="tree-cost">${unlocked ? 'AÇIK' : `${sk.cost} YP`}</span>
      `;
      card.addEventListener('click', () => {
        if (unlockCharSkill(sk.id)) {
          audio.playExtractSuccess();
          renderCommandScreen();
        }
      });
      col.appendChild(card);
    });

    charGrid.appendChild(col);
  });

  // House & Kingdom Upgrades
  const houseGrid = $('house-upgrade-grid');
  houseGrid.innerHTML = '';
  const upMap = gameState.houseUpgrades || {};

  HOUSE_UPGRADES.forEach((up) => {
    const lvl = upMap[up.id] || 0;
    const maxed = lvl >= up.maxLevel;
    const canAfford = gameState.solari >= up.costSolari && gameState.spice >= up.costSpice;
    const canBuy = !maxed && canAfford;
    const stateCls = maxed ? 'unlocked' : canBuy ? 'available' : 'locked';
    const costLabel = maxed
      ? `MAKS (${lvl}/${up.maxLevel})`
      : `${up.costSolari} Solari${up.costSpice ? ` · ${up.costSpice} Baharat` : ''}`;

    const card = document.createElement('button');
    card.type = 'button';
    card.className = `tree-card ${stateCls}`;
    card.disabled = !canBuy;
    card.innerHTML = `
      <span class="card-crest">SEVİYE ${lvl}/${up.maxLevel}</span>
      <h4>${up.name}</h4>
      <p>${up.desc}</p>
      <span class="tree-cost">${costLabel}</span>
    `;
    card.addEventListener('click', () => {
      if (buyHouseUpgrade(up.id)) {
        audio.playExtractSuccess();
        renderCommandScreen();
      }
    });
    houseGrid.appendChild(card);
  });
}

/* ---------- 3. 3D FIELD OPERATION ---------- */
function startOperation() {
  const sector = getSectorById(gameState.selectedSectorId);
  const waterCost = getEffectiveWaterCost(sector);
  if (gameState.water < waterCost) return;

  disposeActiveWorld();
  showScreen('ops');

  const hasSos = Boolean(getSosHarvesterInSector(sector.id));
  const evHere = gameState.activeEvent && gameState.activeEvent.sectorId === sector.id ? gameState.activeEvent : null;
  const seed = gameState.turn * 997 + SECTORS.findIndex((s) => s.id === sector.id) * 131 + 17;

  $('ops-obj-text').textContent = hasSos
    ? 'SOS kurtar ve tahliye ol'
    : 'Baharat topla ve tahliye ol';

  const abilityMeta = gameState.house?.ability;
  if ($('ability-title')) {
    $('ability-title').textContent = abilityMeta ? abilityMeta.name.split(' ')[0] : 'Yetenek';
  }

  activeWorld = new ArrakisWorld3D($('ops-canvas-wrap'), {
    sector,
    houseId: gameState.house?.id || gameState.selectedHouseId || 'atreides',
    seed,
    event: evHere,
    flareDuration: getEffectiveFlareDuration(),
    hasSos,
    mods: gameState.mods,
    onAlert: (msg) => showAlert(msg),
    onHudUpdate: (hud) => {
      $('ops-spice').textContent = hud.spice;
      $('ops-hp').textContent = hud.hp;
      const hpBar = $('ops-hp-bar');
      if (hpBar) {
        const hpPct = Math.max(0, Math.min(100, Math.round((hud.hp / (hud.maxHp || 100)) * 100)));
        hpBar.style.width = `${hpPct}%`;
      }
      $('ops-timer').textContent = formatTimer(hud.elapsed);
      $('ops-surface').textContent = hud.surface;
      $('ops-worm-state').textContent = hud.wormLabel;
      $('ops-vib-bar').style.width = `${hud.vibration}%`;

      const inDanger = hud.wormStage === 'seismic' || hud.wormStage === 'breach' || hud.spotCaught || hud.hp <= 35;
      $('ops-danger-vignette')?.classList.toggle('active', inDanger);
      $('ops-sandwalk-vignette')?.classList.toggle('active', Boolean(hud.sandwalk));
      renderCompass(hud.compass);

      const swBtn = $('btn-sandwalk');
      swBtn.classList.toggle('active', hud.sandwalk);
      swBtn.setAttribute('aria-pressed', hud.sandwalk ? 'true' : 'false');
      $('sandwalk-state').textContent = hud.sandwalk ? 'AÇIK · SESSİZ' : 'KAPALI · HIZLI';

      $('thumper-count').textContent = `YEM · x${hud.thumpersLeft}`;
      $('btn-thumper').disabled = hud.thumpersLeft <= 0;

      // Active house ability button
      const abBtn = $('btn-ability');
      if (abBtn) {
        const cd = Math.ceil(hud.abilityCooldown || 0);
        abBtn.disabled = cd > 0;
        abBtn.classList.toggle('active', Boolean(hud.abilityActive));
        $('ability-state').textContent = hud.abilityActive ? 'AKTİF' : cd > 0 ? `${cd}s` : 'HAZIR';
      }

      // Live Carryall extraction flare countdown banner
      const exBanner = $('ops-extract-banner');
      if (exBanner) {
        if (hud.extractTimeLeft !== null && hud.extractTimeLeft !== undefined) {
          exBanner.classList.remove('hidden');
          exBanner.textContent = `CARRYALL İNİYOR: ${hud.extractTimeLeft.toFixed(1)}s`;
        } else {
          exBanner.classList.add('hidden');
        }
      }

      const progPill = $('ops-progress-pill');
      if (hud.progress) {
        progPill.classList.remove('hidden');
        $('ops-progress-label').textContent = hud.progress.label;
        $('ops-progress-fill').style.width = `${Math.round(hud.progress.pct * 100)}%`;
      } else {
        progPill.classList.add('hidden');
      }
    },
    onEnd: (result) => {
      disposeActiveWorld();
      finalizeOperation(result);
      if (gameState.screen === 'rewards') {
        renderRewardsScreen();
        showScreen('rewards');
      } else if (gameState.screen === 'command') {
        renderCommandScreen();
        showScreen('command');
      } else if (gameState.screen === 'victory') {
        renderVictoryScreen();
        showScreen('victory');
      } else {
        renderGameOverScreen();
        showScreen('gameover');
      }
    }
  });

  const evText = evHere ? ` · ${evHere.name}!` : '';
  showAlert(`${sector.name} (${TIME_LABELS[sector.time]})${evText}`);
}

/* ---------- 4. REWARDS SCREEN ---------- */
function renderRewardsScreen() {
  const rep = gameState.lastOpReport;
  if (rep) {
    const parts = [
      `${rep.sectorName}: +${rep.spiceGained} Baharat (saha)`,
      `+${rep.passiveSpice} Baharat (filo)`,
      `+${rep.solariGained} Solari`,
      `-${rep.waterSpent} Su`
    ];
    if (rep.waterRecovery > 0) parts.push(`+${rep.waterRecovery} Su (zırh)`);
    parts.push(`+${rep.turnWaterRecovery} Su (tur sonu)`);
    parts.push(`+%${rep.fremenGain} Fremen Güveni`);
    const spEarned = rep.skillPointsGained || rep.skillPointsEarned || 0;
    if (spEarned > 0) parts.push(`+${spEarned} YP`);
    if (rep.opBadge) parts.push(`Unvan: ${rep.opBadge}`);
    $('reward-summary').textContent = `${parts.join(', ')}.${rep.rescuedMsg || ''}`;
  }

  const grid = $('reward-cards');
  grid.innerHTML = '';

  gameState.rewardChoices.forEach((c) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `select-card ${gameState.selectedRewardId === c.id ? 'selected' : ''}`;
    card.innerHTML = `
      <span class="card-crest">${c.tag}</span>
      <h3>${c.name}</h3>
      <p>${c.desc}</p>
    `;
    card.addEventListener('click', () => {
      audio.playClick();
      gameState.selectedRewardId = c.id;
      renderRewardsScreen();
    });
    grid.appendChild(card);
  });

  $('btn-confirm-reward').disabled = !gameState.selectedRewardId;
}

/* ---------- 5. VICTORY & GAME OVER ---------- */
function renderVictoryScreen() {
  const rec = getRecords();
  $('victory-summary').textContent =
    gameState.victoryReason || `${MAX_TURNS}. tur tamamlandı — Arrakis'in hâkimi oldunuz!`;
  $('victory-stats').innerHTML = `
    <div class="go-stat"><span>TUR</span><strong>${gameState.turn}</strong></div>
    <div class="go-stat"><span>TOPLAM BAHARAT</span><strong>${gameState.stats.totalSpiceCollected}</strong></div>
    <div class="go-stat"><span>FREMEN</span><strong>%${gameState.fremen}</strong></div>
  `;
  $('victory-record').textContent =
    `En İyi Tur: ${rec.bestTurn} · En Yüksek Baharat: ${rec.bestSpice} · Toplam Zafer: ${rec.totalWins}`;
}

function renderGameOverScreen() {
  $('gameover-reason').textContent = gameState.lastOpReport?.reason || 'Sefer sona erdi.';
  $('gameover-stats').innerHTML = `
    <div class="go-stat"><span>TUR</span><strong>${gameState.turn}</strong></div>
    <div class="go-stat"><span>OPERASYON</span><strong>${gameState.stats.opsCompleted}</strong></div>
    <div class="go-stat"><span>TOPLAM BAHARAT</span><strong>${gameState.stats.totalSpiceCollected}</strong></div>
  `;
}

/* ---------- MOBILE TOUCH CONTROLS ---------- */
function setupTouchControls() {
  const moveZone = $('touch-move-zone');
  const joyBase = $('joystick-base');
  const joyKnob = $('joystick-knob');
  const lookZone = $('touch-look-zone');

  moveZone.addEventListener('touchstart', (e) => {
    if (!activeWorld || joyState.active) return;
    const t = e.changedTouches[0];
    const rect = moveZone.getBoundingClientRect();
    const pad = 52;
    const localX = Math.max(pad, Math.min(rect.width - pad, t.clientX - rect.left));
    const localY = Math.max(pad, Math.min(rect.height - pad, t.clientY - rect.top));
    joyState.active = true;
    joyState.id = t.identifier;
    joyState.originX = rect.left + localX;
    joyState.originY = rect.top + localY;

    joyBase.style.left = `${localX}px`;
    joyBase.style.top = `${localY}px`;
    joyKnob.style.transform = 'translate(-50%, -50%)';
    joyBase.classList.remove('hidden');
  }, { passive: true });

  moveZone.addEventListener('touchmove', (e) => {
    if (!joyState.active || !activeWorld) return;
    const t = [...e.changedTouches].find((x) => x.identifier === joyState.id);
    if (!t) return;
    e.preventDefault();
    let dx = t.clientX - joyState.originX;
    let dy = t.clientY - joyState.originY;
    const dist = Math.hypot(dx, dy);
    if (dist < 6) {
      joyKnob.style.transform = 'translate(-50%, -50%)';
      activeWorld.setTouchMove(0, 0);
      return;
    }
    if (dist > joyState.maxR) {
      dx = (dx / dist) * joyState.maxR;
      dy = (dy / dist) * joyState.maxR;
    }
    joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    activeWorld.setTouchMove(dx / joyState.maxR, dy / joyState.maxR);
  }, { passive: false });

  const endMove = (e) => {
    const t = [...e.changedTouches].find((x) => x.identifier === joyState.id);
    if (!t) return;
    joyState.active = false;
    joyState.id = null;
    joyBase.classList.add('hidden');
    if (activeWorld) activeWorld.setTouchMove(0, 0);
  };
  moveZone.addEventListener('touchend', endMove);
  moveZone.addEventListener('touchcancel', endMove);

  lookZone.addEventListener('touchstart', (e) => {
    if (!activeWorld || lookState.active) return;
    const t = e.changedTouches[0];
    lookState.active = true;
    lookState.id = t.identifier;
    lookState.lastX = t.clientX;
    lookState.lastY = t.clientY;
  }, { passive: true });

  lookZone.addEventListener('touchmove', (e) => {
    if (!lookState.active || !activeWorld) return;
    const t = [...e.changedTouches].find((x) => x.identifier === lookState.id);
    if (!t) return;
    e.preventDefault();
    const dx = t.clientX - lookState.lastX;
    const dy = t.clientY - lookState.lastY;
    lookState.lastX = t.clientX;
    lookState.lastY = t.clientY;
    activeWorld.rotateCamera(dx, dy);
  }, { passive: false });

  const endLook = (e) => {
    const t = [...e.changedTouches].find((x) => x.identifier === lookState.id);
    if (!t) return;
    lookState.active = false;
    lookState.id = null;
  };
  lookZone.addEventListener('touchend', endLook);
  lookZone.addEventListener('touchcancel', endLook);
}

/* ---------- EVENT BINDING ---------- */
function bindEvents() {
  $('btn-audio-toggle').addEventListener('click', () => {
    audio.ensureContext();
    const muted = audio.toggleMute();
    $('audio-icon').textContent = muted ? '🔇' : '🔊';
  });

  $('btn-start-campaign').addEventListener('click', () => {
    audio.ensureContext();
    audio.playClick();
    renderHouseScreen();
    showScreen('house');
  });

  $('btn-back-title').addEventListener('click', () => {
    audio.playClick();
    renderTitleRecord();
    showScreen('title');
  });

  $('btn-confirm-house').addEventListener('click', () => {
    audio.playClick();
    if (confirmHouse()) {
      applyHouseTheme(gameState.house?.id);
      renderCommandScreen();
      showScreen('command');
    }
  });

  $('btn-open-trees')?.addEventListener('click', openTreesModal);
  $('btn-close-trees')?.addEventListener('click', closeTreesModal);
  $('tab-char-skills')?.addEventListener('click', () => {
    activeTreeTab = 'char';
    audio.playClick();
    renderTreesModal();
  });
  $('tab-house-upgrades')?.addEventListener('click', () => {
    activeTreeTab = 'house';
    audio.playClick();
    renderTreesModal();
  });

  $('btn-buy-harvester').addEventListener('click', () => {
    audio.playClick();
    buyHarvester();
    renderCommandScreen();
  });

  $('btn-pay-tax').addEventListener('click', () => {
    audio.playClick();
    payImperialTax();
    renderCommandScreen();
  });

  $('btn-deploy-op').addEventListener('click', () => {
    audio.playClick();
    startOperation();
  });

  $('btn-sandwalk').addEventListener('click', () => {
    activeWorld?.toggleSandwalk();
  });

  $('btn-thumper').addEventListener('click', () => {
    activeWorld?.deployThumper();
  });

  $('btn-ability')?.addEventListener('click', () => {
    activeWorld?.useHouseAbility?.();
  });

  $('btn-extract').addEventListener('click', () => {
    activeWorld?.extractNow();
  });

  $('btn-confirm-reward').addEventListener('click', () => {
    audio.playClick();
    if (confirmRewardAndAdvanceTurn()) {
      if (gameState.screen === 'gameover') {
        renderGameOverScreen();
        showScreen('gameover');
      } else if (gameState.screen === 'victory') {
        renderVictoryScreen();
        showScreen('victory');
      } else {
        renderCommandScreen();
        showScreen('command');
      }
    }
  });

  $('btn-continue-endless')?.addEventListener('click', () => {
    audio.playClick();
    continueEndless();
    renderCommandScreen();
    showScreen('command');
  });

  $('btn-victory-restart')?.addEventListener('click', () => {
    audio.playClick();
    disposeActiveWorld();
    resetGame();
    applyHouseTheme(null);
    renderHouseScreen();
    showScreen('house');
  });

  $('btn-restart').addEventListener('click', () => {
    audio.playClick();
    disposeActiveWorld();
    resetGame();
    applyHouseTheme(null);
    renderHouseScreen();
    showScreen('house');
  });

  setupTouchControls();
}

bindEvents();
renderTitleRecord();
showScreen('title');
