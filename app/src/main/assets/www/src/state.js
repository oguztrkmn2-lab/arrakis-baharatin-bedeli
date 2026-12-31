/**
 * src/state.js
 * KODLAYICI AJAN — Merkezi Oyun Durumu, Ekonomi, Hanedanlar, Sektörler ve Yetenek Kartları
 */

export const HOUSES = [
  {
    id: 'atreides',
    name: 'Atreides',
    crest: 'KALADAN ŞAHİNİ',
    desc: 'Fremenlerle diplomasi ve disiplinli kum yürüyüşüyle dengeli bir sefer yürütür.',
    bonuses: [
      'Fremen Güveni +%15 (Başlangıç: %55)',
      'Kum Yürüyüşü titreşim azaltması +%15',
      'Biçerdöver arıza riski %20 daha düşük'
    ],
    start: { spice: 90, solari: 210, water: 120, fremen: 55 },
    mods: { sandwalkFactor: 0.85, taxMult: 1.0, thumperExtra: 0, spiceMult: 1.0, breakdownMult: 0.8 },
    ability: { id: 'fremen_call', name: 'Fremen Çağrısı', key: 'G', cooldown: 28, desc: 'Titreşimi -40 düşürür ve solucanı 5 sn dondurur.' }
  },
  {
    id: 'harkonnen',
    name: 'Harkonnen',
    crest: 'GİEDİ PRİME',
    desc: 'Acımasız üretim kotaları, yüksek Solari rezervi ve agresif baharat çıkarımı.',
    bonuses: [
      'Yüksek başlangıç Solari (300) ve Baharat (120)',
      'Saha baharat verimi +%20',
      'İmparatorluk Vergisi kotası +%15 daha sert'
    ],
    start: { spice: 120, solari: 300, water: 100, fremen: 30 },
    mods: { sandwalkFactor: 1.0, taxMult: 1.15, thumperExtra: 0, spiceMult: 1.2, breakdownMult: 1.15 },
    ability: { id: 'overdrive', name: 'Aşırı Yükleme', key: 'G', cooldown: 26, desc: '6 sn +%45 hız ve 2x hızlı toplama (2x titreşim).' }
  },
  {
    id: 'smugglers',
    name: 'Kaçakçılar',
    crest: 'GRİ PAZAR',
    desc: 'Derin çölde gizlilik, çift Thumper donanımı ve düşük vergi sürtünmesi.',
    bonuses: [
      'Her operasyonda +1 ekstra Thumper',
      'İmparatorluk Vergisi kotası -%15',
      'Su maliyeti %15 daha düşük'
    ],
    start: { spice: 75, solari: 250, water: 135, fremen: 45 },
    mods: { sandwalkFactor: 0.92, taxMult: 0.85, thumperExtra: 1, spiceMult: 1.05, waterMult: 0.85, breakdownMult: 0.95 },
    ability: { id: 'smoke_screen', name: 'Kör Edici Duman', key: 'G', cooldown: 24, desc: '8 sn ornitopter spotuna görünmezlik ve titreşim kesme.' }
  }
];

export const TIME_LABELS = {
  day: 'GÜNDÜZ',
  sunset: 'GÜN BATIMI',
  night: 'GECE'
};

export const THREAT_LABELS = {
  low: 'DÜŞÜK',
  medium: 'ORTA',
  high: 'YÜKSEK',
  extreme: 'KRİTİK'
};

export const SECTORS = [
  {
    id: 'sihaya',
    name: 'Sihaya Platosu',
    x: 24, y: 34,
    time: 'day',
    spiceRichness: 1.0,
    spiceLabel: 'ORTA (60–110)',
    threat: 'low',
    threatLevel: 0.72,
    waterCost: 14,
    drumZones: 1
  },
  {
    id: 'shield_wall',
    name: 'Kalkan Duvarı',
    x: 52, y: 22,
    time: 'sunset',
    spiceRichness: 1.25,
    spiceLabel: 'ZENGİN (90–145)',
    threat: 'medium',
    threatLevel: 1.0,
    waterCost: 18,
    drumZones: 2
  },
  {
    id: 'harg_pass',
    name: 'Harg Geçidi',
    x: 78, y: 38,
    time: 'night',
    spiceRichness: 1.5,
    spiceLabel: 'ÇOK ZENGİN (120–190)',
    threat: 'high',
    threatLevel: 1.28,
    waterCost: 22,
    drumZones: 2
  },
  {
    id: 'red_chasm',
    name: 'Kızıl Yarık',
    x: 34, y: 72,
    time: 'sunset',
    spiceRichness: 1.35,
    spiceLabel: 'ZENGİN (105–165)',
    threat: 'high',
    threatLevel: 1.22,
    waterCost: 20,
    drumZones: 3
  },
  {
    id: 'deep_bled',
    name: 'Derin Bled',
    x: 68, y: 74,
    time: 'night',
    spiceRichness: 1.8,
    spiceLabel: 'EFSANEVİ (150–240)',
    threat: 'extreme',
    threatLevel: 1.5,
    waterCost: 26,
    drumZones: 3
  }
];

export const TRAIT_POOL = [
  {
    id: 'sandwalk_master',
    name: 'Kum Yürüyüşü Ustası',
    tag: 'GİZLİLİK',
    desc: 'Kum Yürüyüşü açıkken titreşim üretimi %30 daha fazla düşer ve hareket hızı artar.',
    apply: (s) => { s.mods.sandwalkFactor *= 0.7; s.mods.speedMult = (s.mods.speedMult || 1) + 0.08; }
  },
  {
    id: 'spice_sight',
    name: 'Baharat Görüsü',
    tag: 'EKONOMİ',
    desc: 'Saha operasyonlarında ve pasif biçerdöverlerden %25 daha fazla Baharat elde edilir.',
    apply: (s) => { s.mods.spiceMult *= 1.25; }
  },
  {
    id: 'dual_thumper',
    name: 'Çift Frekanslı Thumper',
    tag: 'TAKTİK',
    desc: 'Her operasyona +1 Thumper ile başlarsın ve solucanı %35 daha uzun süre oyalar.',
    apply: (s) => { s.mods.thumperExtra += 1; s.mods.thumperDuration *= 1.35; }
  },
  {
    id: 'harvester_eng',
    name: 'Biçerdöver Mühendisi',
    tag: 'FİLO',
    desc: 'Biçerdöver arıza riski %40 azalır ve kurtarılan her biçerdöver +50 Solari verir.',
    apply: (s) => { s.mods.breakdownMult *= 0.6; s.mods.rescueBonusSolari += 50; }
  },
  {
    id: 'stillsuit_pro',
    name: 'Damıtık Zırh Uzmanı',
    tag: 'HAYATTA KALMA',
    desc: 'Operasyon su maliyeti %25 düşer ve her operasyon sonunda +12 Su geri kazanılır.',
    apply: (s) => { s.mods.waterMult *= 0.75; s.mods.waterRecovery += 12; }
  },
  {
    id: 'fremen_wind',
    name: 'Fremen Rüzgârı',
    tag: 'DİPLOMASİ',
    desc: 'Fremen Güveni +12% artar; saha hareket hızın kalıcı olarak +%12 yükselir.',
    apply: (s) => { s.fremen = Math.min(100, s.fremen + 12); s.mods.speedMult = (s.mods.speedMult || 1) + 0.12; }
  }
];

export const HARVESTER_BASE_COST = 120;
export const TURN_WATER_RECOVERY = 16;
export const OP_FREMEN_GAIN = 3;
export const MAX_TURNS = 12;
export const BASE_FLARE_DURATION = 5.0;

const RECORDS_STORAGE_KEY = 'arrakis_records_v1';

export const SECTOR_EVENTS = [
  {
    id: 'golden_blow',
    name: 'Altın Baharat Patlaması',
    tag: 'VERİM',
    desc: 'Bu sektörde saha baharatı +%35 daha yoğun.',
    spiceMult: 1.35
  },
  {
    id: 'coriolis',
    name: 'Coriolis Kum Fırtınası',
    tag: 'GİZLİLİK',
    desc: 'Yoğun sis görüşü daraltır; adım titreşimi %30 azalır.',
    vibMult: 0.7,
    fogDensity: 1.45
  },
  {
    id: 'sardaukar',
    name: 'Sardaukar Devriyesi',
    tag: 'TEHDİT',
    desc: 'Ornitopter spotları hızlanır; operasyon Solari ödülü +%35.',
    solariMult: 1.35,
    spotlightMult: 1.35
  }
];

export const CHAR_SKILLS = [
  {
    id: 'quiet_step',
    name: 'Gizlilik I',
    branch: 'stealth',
    tier: 1,
    req: null,
    cost: 1,
    desc: 'Temel adım titreşimini %15 azaltır.',
    apply: (s) => { s.mods.baseVibMult = (s.mods.baseVibMult || 1) * 0.85; }
  },
  {
    id: 'desert_ghost',
    name: 'Gizlilik II',
    branch: 'stealth',
    tier: 2,
    req: 'quiet_step',
    cost: 1,
    desc: 'Kum Yürüyüşü titreşimi -%20 ve yetenek bekleme süresi -4 sn.',
    apply: (s) => {
      s.mods.sandwalkFactor *= 0.8;
      s.mods.abilityCdReduction = (s.mods.abilityCdReduction || 0) + 4;
    }
  },
  {
    id: 'water_discipline',
    name: 'Hayatta Kalma I',
    branch: 'survival',
    tier: 1,
    req: null,
    cost: 1,
    desc: 'Operasyon su maliyetini %15 düşürür.',
    apply: (s) => { s.mods.waterMult *= 0.85; }
  },
  {
    id: 'iron_lungs',
    name: 'Hayatta Kalma II',
    branch: 'survival',
    tier: 2,
    req: 'water_discipline',
    cost: 1,
    desc: '+25 maks. can ve her tur +8 Su geri kazanımı.',
    apply: (s) => {
      s.mods.maxHpBonus = (s.mods.maxHpBonus || 0) + 25;
      s.mods.turnWaterBonus = (s.mods.turnWaterBonus || 0) + 8;
    }
  },
  {
    id: 'fast_hands',
    name: 'Çıkarım I',
    branch: 'harvest',
    tier: 1,
    req: null,
    cost: 1,
    desc: 'Baharat ve SOS halka toplama hızını +%25 artırır.',
    apply: (s) => { s.mods.captureMult = (s.mods.captureMult || 1) + 0.25; }
  },
  {
    id: 'master_extractor',
    name: 'Çıkarım II',
    branch: 'harvest',
    tier: 2,
    req: 'fast_hands',
    cost: 1,
    desc: 'Saha baharatı +%20 ve Carryall işaret fişeği -1.0 sn.',
    apply: (s) => {
      s.mods.fieldSpiceMult = (s.mods.fieldSpiceMult || 1) * 1.2;
      s.mods.flareReduction = (s.mods.flareReduction || 0) + 1.0;
    }
  }
];

export const HOUSE_UPGRADES = [
  {
    id: 'sietch_cistern',
    name: 'Sietch Su Ağı',
    desc: 'Her tur +10 Su geri kazanımı sağlar.',
    maxLevel: 3,
    costSolari: 90,
    costSpice: 0,
    apply: (s) => { s.mods.turnWaterBonus = (s.mods.turnWaterBonus || 0) + 10; }
  },
  {
    id: 'choam_logistics',
    name: 'CHOAM Lojistiği',
    desc: 'Biçerdöver maliyeti -%20 ve pasif üretim +%12.',
    maxLevel: 2,
    costSolari: 120,
    costSpice: 0,
    apply: (s) => {
      s.mods.harvesterCostMult = (s.mods.harvesterCostMult || 1) * 0.8;
      s.mods.passiveSpiceMult = (s.mods.passiveSpiceMult || 1) * 1.12;
    }
  },
  {
    id: 'shield_garrison',
    name: 'Kalkan Duvarı Tahkimatı',
    desc: 'İmparatorluk Vergisi kotası çarpanını %12 azaltır.',
    maxLevel: 2,
    costSolari: 110,
    costSpice: 20,
    apply: (s) => {
      s.mods.taxMult = (s.mods.taxMult || 1) * 0.88;
      s.taxQuota = Math.max(40, Math.round(s.taxQuota * 0.88));
    }
  },
  {
    id: 'ornithopter_fleet',
    name: 'Hızlı Carryall Filosu',
    desc: 'Tahliye işaret fişeği süresini 1.2 sn kısaltır.',
    maxLevel: 2,
    costSolari: 130,
    costSpice: 0,
    apply: (s) => { s.mods.flareReduction = (s.mods.flareReduction || 0) + 1.2; }
  },
  {
    id: 'fremen_pact',
    name: 'Fremen İttifakı',
    desc: 'Anında +%12 Fremen Güveni ve biçerdöver arıza riski -%20.',
    maxLevel: 2,
    costSolari: 80,
    costSpice: 25,
    apply: (s) => {
      s.fremen = Math.min(100, s.fremen + 12);
      s.mods.breakdownMult = (s.mods.breakdownMult || 1) * 0.8;
    }
  },
  {
    id: 'deep_scanners',
    name: 'Derin Baharat Tarayıcı',
    desc: 'Tüm baharat verimlerini +%15 artırır.',
    maxLevel: 3,
    costSolari: 150,
    costSpice: 0,
    apply: (s) => { s.mods.spiceMult = (s.mods.spiceMult || 1) * 1.15; }
  }
];

function createDefaultMods(overrides = {}) {
  return {
    sandwalkFactor: 1.0,
    taxMult: 1.0,
    thumperExtra: 0,
    thumperDuration: 1.0,
    spiceMult: 1.0,
    fieldSpiceMult: 1.0,
    passiveSpiceMult: 1.0,
    waterMult: 1.0,
    waterRecovery: 0,
    turnWaterBonus: 0,
    breakdownMult: 1.0,
    rescueBonusSolari: 0,
    speedMult: 1.0,
    baseVibMult: 1.0,
    abilityCdReduction: 0,
    maxHpBonus: 0,
    captureMult: 1.0,
    flareReduction: 0,
    harvesterCostMult: 1.0,
    ...overrides
  };
}

export function getRecords() {
  const defaults = { bestTurn: 0, bestSpice: 0, bestHouse: null, totalWins: 0 };
  try {
    if (typeof localStorage === 'undefined') return defaults;
    const raw = localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      bestTurn: Number(parsed.bestTurn) || 0,
      bestSpice: Number(parsed.bestSpice) || 0,
      bestHouse: parsed.bestHouse || null,
      totalWins: Number(parsed.totalWins) || 0
    };
  } catch {
    return defaults;
  }
}

export function saveRecord(won = false) {
  const rec = getRecords();
  const totalSpice = gameState.stats?.totalSpiceCollected || 0;
  const houseName = gameState.house?.name || null;

  if (gameState.turn > rec.bestTurn) {
    rec.bestTurn = gameState.turn;
    if (houseName) rec.bestHouse = houseName;
  }
  if (totalSpice > rec.bestSpice) {
    rec.bestSpice = totalSpice;
    if (houseName) rec.bestHouse = houseName;
  }
  if (won) {
    rec.totalWins += 1;
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(rec));
    }
  } catch {
    // ignore storage errors
  }
  return rec;
}

export function createInitialState() {
  return {
    screen: 'title', // title | house | command | ops | rewards | victory | gameover
    turn: 1,
    endlessMode: false,
    selectedHouseId: null,
    house: null,
    spice: 0,
    solari: 0,
    water: 0,
    fremen: 0,
    taxDueTurn: 3,
    taxQuota: 140,
    selectedSectorId: SECTORS[0].id,
    activeEvent: null,
    harvesters: [],
    traits: [],
    skillPoints: 0,
    charSkills: [],
    houseUpgrades: {},
    opBadge: null,
    rewardChoices: [],
    selectedRewardId: null,
    lastOpReport: null,
    stats: {
      opsCompleted: 0,
      harvestersRescued: 0,
      totalSpiceCollected: 0
    },
    log: 'Sefer hazır. Bir hanedan seçerek başlayın.',
    mods: createDefaultMods()
  };
}

export const gameState = createInitialState();

export function resetGame() {
  const fresh = createInitialState();
  Object.keys(fresh).forEach((k) => {
    gameState[k] = fresh[k];
  });
}

export function getSectorById(id) {
  return SECTORS.find((s) => s.id === id) || SECTORS[0];
}

export function rollSectorEvent() {
  const ev = SECTOR_EVENTS[Math.floor(Math.random() * SECTOR_EVENTS.length)];
  const sec = SECTORS[Math.floor(Math.random() * SECTORS.length)];
  gameState.activeEvent = { ...ev, sectorId: sec.id };
  return gameState.activeEvent;
}

export function getEffectiveWaterCost(sector) {
  return Math.max(6, Math.round(sector.waterCost * (gameState.mods.waterMult || 1)));
}

export function getHarvesterCost() {
  const base = HARVESTER_BASE_COST + Math.max(0, gameState.harvesters.length - 1) * 45;
  return Math.max(40, Math.round(base * (gameState.mods.harvesterCostMult || 1)));
}

export function getEffectiveFlareDuration() {
  return Math.max(2.6, Number((BASE_FLARE_DURATION - (gameState.mods.flareReduction || 0)).toFixed(2)));
}

export function selectHouse(houseId) {
  const house = HOUSES.find((h) => h.id === houseId);
  if (!house) return false;
  gameState.selectedHouseId = houseId;
  return true;
}

export function confirmHouse() {
  const house = HOUSES.find((h) => h.id === gameState.selectedHouseId);
  if (!house) return false;
  gameState.house = house;
  gameState.spice = house.start.spice;
  gameState.solari = house.start.solari;
  gameState.water = house.start.water;
  gameState.fremen = house.start.fremen;
  gameState.turn = 1;
  gameState.endlessMode = false;
  gameState.taxDueTurn = 3;
  gameState.taxQuota = Math.round(140 * house.mods.taxMult);
  gameState.mods = createDefaultMods({
    sandwalkFactor: house.mods.sandwalkFactor,
    taxMult: house.mods.taxMult,
    thumperExtra: house.mods.thumperExtra || 0,
    spiceMult: house.mods.spiceMult || 1.0,
    waterMult: house.mods.waterMult || 1.0,
    breakdownMult: house.mods.breakdownMult || 1.0
  });
  gameState.harvesters = [
    {
      id: 'H-01',
      name: 'Biçerdöver Alpha',
      sectorId: SECTORS[0].id,
      status: 'active', // active | broken
      yieldPerTurn: 28
    }
  ];
  gameState.traits = [];
  gameState.skillPoints = 0;
  gameState.charSkills = [];
  gameState.houseUpgrades = {};
  gameState.opBadge = null;
  gameState.selectedSectorId = SECTORS[0].id;
  rollSectorEvent();
  const evSec = getSectorById(gameState.activeEvent.sectorId);
  gameState.log = `${house.name} Hanedanı Arrakis komutasını devraldı. İlk vergi 3. turda. Olay: ${gameState.activeEvent.name} (${evSec.name}).`;
  gameState.screen = 'command';
  return true;
}

export function unlockCharSkill(id) {
  const skill = CHAR_SKILLS.find((s) => s.id === id);
  if (!skill) return false;
  if (gameState.charSkills.includes(id)) {
    gameState.log = `${skill.name} zaten açık.`;
    return false;
  }
  if (skill.req && !gameState.charSkills.includes(skill.req)) {
    const reqSkill = CHAR_SKILLS.find((s) => s.id === skill.req);
    gameState.log = `Önce ${reqSkill ? reqSkill.name : skill.req} açılmalı.`;
    return false;
  }
  if (gameState.skillPoints < skill.cost) {
    gameState.log = `Yetersiz Yetenek Puanı (${gameState.skillPoints}/${skill.cost}).`;
    return false;
  }
  gameState.skillPoints -= skill.cost;
  gameState.charSkills.push(id);
  skill.apply(gameState);
  gameState.log = `Yetenek açıldı: ${skill.name} — ${skill.desc}`;
  return true;
}

export function buyHouseUpgrade(id) {
  const upg = HOUSE_UPGRADES.find((u) => u.id === id);
  if (!upg) return false;
  const curLevel = gameState.houseUpgrades[id] || 0;
  if (curLevel >= upg.maxLevel) {
    gameState.log = `${upg.name} maksimum seviyede.`;
    return false;
  }
  if (gameState.solari < upg.costSolari || gameState.spice < upg.costSpice) {
    const parts = [];
    if (upg.costSolari > 0) parts.push(`${upg.costSolari} Solari`);
    if (upg.costSpice > 0) parts.push(`${upg.costSpice} Baharat`);
    gameState.log = `Yetersiz kaynak! ${upg.name} için ${parts.join(' + ')} gerekli.`;
    return false;
  }
  gameState.solari -= upg.costSolari;
  gameState.spice -= upg.costSpice;
  gameState.houseUpgrades[id] = curLevel + 1;
  upg.apply(gameState);
  gameState.log = `${upg.name} (Sv ${curLevel + 1}/${upg.maxLevel}) satın alındı.`;
  return true;
}

export function continueEndless() {
  gameState.endlessMode = true;
  gameState.screen = 'command';
  gameState.log = `Sonsuz Sefer başlatıldı! Tur ${gameState.turn} — Arrakis sizin.`;
  return true;
}

export function buyHarvester() {
  const cost = getHarvesterCost();
  if (gameState.solari < cost) {
    gameState.log = `Yetersiz Solari! Yeni biçerdöver için ${cost} Solari gerekli.`;
    return false;
  }
  gameState.solari -= cost;
  const idx = gameState.harvesters.length + 1;
  const sector = getSectorById(gameState.selectedSectorId);
  gameState.harvesters.push({
    id: `H-${String(idx).padStart(2, '0')}`,
    name: `Biçerdöver #${idx}`,
    sectorId: sector.id,
    status: 'active',
    yieldPerTurn: 24 + Math.round(sector.spiceRichness * 10)
  });
  gameState.log = `Biçerdöver #${idx} ${sector.name} sektörüne konuşlandırıldı.`;
  return true;
}

export function getSosHarvesterInSector(sectorId) {
  return gameState.harvesters.find((h) => h.sectorId === sectorId && h.status === 'broken') || null;
}

export function getFremenBonus() {
  if (gameState.fremen >= 80) return { spiceMult: 1.15, waterMult: 0.85, breakdownMult: 0.8 };
  if (gameState.fremen >= 60) return { spiceMult: 1.1, waterMult: 0.9, breakdownMult: 1.0 };
  if (gameState.fremen < 30) return { spiceMult: 0.92, waterMult: 1.1, breakdownMult: 1.1 };
  return { spiceMult: 1.0, waterMult: 1.0, breakdownMult: 1.0 };
}

export function payImperialTax() {
  if (gameState.spice < gameState.taxQuota) {
    gameState.log = `Vergi için yetersiz Baharat (${gameState.spice}/${gameState.taxQuota}).`;
    return false;
  }
  const turnsLeft = Math.max(0, gameState.taxDueTurn - gameState.turn);
  const earlyBonus = turnsLeft * 15;
  gameState.spice -= gameState.taxQuota;
  // Lore: Padishah / CHOAM vergisini beslemek Fremen güvenini biraz sarsar
  gameState.fremen = Math.max(0, gameState.fremen - 3);
  gameState.solari += 65 + earlyBonus;
  gameState.taxDueTurn += 3;
  gameState.taxQuota = Math.round(gameState.taxQuota * 1.38);
  gameState.log = `İmparatorluk Vergisi ödendi! +${65 + earlyBonus} Solari (Fremen -%3). Yeni kota: ${gameState.taxQuota} Baharat (Tur ${gameState.taxDueTurn}).`;
  return true;
}

export function rollRewardChoices() {
  const levelMap = new Map(gameState.traits.map((t) => [t.id, t.level || 1]));
  const available = TRAIT_POOL.filter((t) => (levelMap.get(t.id) || 0) < 2);
  let source = [...available];

  // Tüm kartlar seviye 2'ye ulaştığında tek seferlik ikmal kartları sun
  if (source.length < 3) {
    source.push(
      { id: 'supply_solari', name: 'CHOAM İkmal Sandığı', tag: 'İKMAL', desc: 'Anında +90 Solari kazandırır.', apply: (s) => { s.solari += 90; } },
      { id: 'supply_water', name: 'Sietch Su Desteği', tag: 'İKMAL', desc: 'Anında +32 Su kazandırır.', apply: (s) => { s.water += 32; } },
      { id: 'supply_fremen', name: 'Fremen Konseyi Hediyesi', tag: 'İKMAL', desc: 'Anında +%12 Fremen Güveni kazandırır.', apply: (s) => { s.fremen = Math.min(100, s.fremen + 12); } }
    );
  }

  for (let i = source.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [source[i], source[j]] = [source[j], source[i]];
  }
  gameState.rewardChoices = source.slice(0, 3);
  gameState.selectedRewardId = null;
}

export function finalizeOperation(result) {
  const sector = getSectorById(result.sectorId || gameState.selectedSectorId);
  const fBonus = getFremenBonus();
  const waterCost = Math.max(6, Math.round(getEffectiveWaterCost(sector) * fBonus.waterMult));

  if (result.dead) {
    gameState.lastOpReport = {
      success: false,
      reason: result.reason || 'Shai-Hulud saldırısı sonucu operasyon kaybedildi.',
      spiceGained: 0,
      passiveSpice: 0,
      rescued: false
    };
    saveRecord(false);
    gameState.screen = 'gameover';
    return;
  }

  // Anında Tahliye (F spam) exploit koruması: hedef veya yeterli süre yoksa ücretsiz ödül/kart verilmez
  if (result.aborted) {
    gameState.water = Math.max(0, gameState.water - Math.ceil(waterCost * 0.5));
    gameState.log = `${sector.name} operasyonu iptal edildi (-${Math.ceil(waterCost * 0.5)} Su, ödül kazanılmadı).`;
    gameState.screen = 'command';
    return;
  }

  // Water cost + recovery
  const waterRecovery = gameState.mods.waterRecovery || 0;
  gameState.water = Math.max(0, gameState.water - waterCost + waterRecovery);

  // Active sector event modifier (if matching this sector)
  const ev = gameState.activeEvent && gameState.activeEvent.sectorId === sector.id
    ? gameState.activeEvent
    : null;
  const eventSpiceMult = ev?.spiceMult || 1.0;
  const eventSolariMult = ev?.solariMult || 1.0;

  // Field spice + Solari bonus (Fremen, skill, upgrade & event bonuses applied)
  const baseSpiceMult = (gameState.mods.spiceMult || 1) * fBonus.spiceMult;
  const fieldSpiceMult = baseSpiceMult * (gameState.mods.fieldSpiceMult || 1) * eventSpiceMult;
  const passiveSpiceMult = baseSpiceMult * (gameState.mods.passiveSpiceMult || 1);

  const spiceGained = Math.round(result.spiceCollected * fieldSpiceMult);
  let solariGained = Math.round((25 + Math.round(spiceGained * 0.45)) * eventSolariMult);
  let rescuedMsg = '';
  let rescuedActually = false;

  if (result.harvesterRescued) {
    const h = getSosHarvesterInSector(sector.id);
    if (h) {
      h.status = 'active';
      rescuedActually = true;
      solariGained += 45 + (gameState.mods.rescueBonusSolari || 0);
      gameState.fremen = Math.min(100, gameState.fremen + 6);
      gameState.stats.harvestersRescued += 1;
      rescuedMsg = ` ${h.name} kurtarıldı (+%6 Fremen, +1 Yetenek Puanı)!`;
    }
  }

  // Passive Harvester production (multiple SOS allowed on larger fleets, disabled on Turn 1)
  let passiveSpice = 0;
  const newSosList = [];
  gameState.harvesters.forEach((h) => {
    if (h.status === 'active') {
      passiveSpice += Math.round(h.yieldPerTurn * passiveSpiceMult);
      const breakChance = 0.22 * (gameState.mods.breakdownMult || 1) * fBonus.breakdownMult;
      if (gameState.turn >= 2 && Math.random() < breakChance) {
        h.status = 'broken';
        newSosList.push(`${h.name} (${getSectorById(h.sectorId).name})`);
      }
    }
  });

  // Skill points (+1 per op, +1 bonus if SOS rescued)
  const skillPointsGained = 1 + (rescuedActually ? 1 : 0);
  gameState.skillPoints = (gameState.skillPoints || 0) + skillPointsGained;

  // Operation badge
  const opBadge = !result.wormWoke
    ? 'Gölge Yürüyüşü'
    : (result.spiceCollected > 0 ? 'Solucan Dansçısı' : 'Çöl Yolcusu');
  gameState.opBadge = opBadge;

  gameState.spice += spiceGained + passiveSpice;
  gameState.solari += solariGained;
  gameState.stats.opsCompleted += 1;
  gameState.stats.totalSpiceCollected += spiceGained + passiveSpice;
  gameState.fremen = Math.min(100, gameState.fremen + OP_FREMEN_GAIN);

  const turnWaterRecovery = TURN_WATER_RECOVERY + (gameState.mods.turnWaterBonus || 0);
  gameState.lastOpReport = {
    success: true,
    sectorName: sector.name,
    eventName: ev ? ev.name : null,
    spiceGained,
    passiveSpice,
    solariGained,
    waterSpent: waterCost,
    waterRecovery,
    turnWaterRecovery,
    fremenGain: OP_FREMEN_GAIN,
    skillPointsGained,
    opBadge,
    rescued: rescuedActually || Boolean(result.harvesterRescued),
    rescuedMsg,
    newSosName: newSosList.join(', ') || null
  };

  rollRewardChoices();
  gameState.screen = 'rewards';
}

export function confirmRewardAndAdvanceTurn() {
  const chosen = gameState.rewardChoices.find((c) => c.id === gameState.selectedRewardId);
  if (!chosen) return false;

  if (!chosen.id.startsWith('supply_')) {
    const existing = gameState.traits.find((t) => t.id === chosen.id);
    if (existing) {
      existing.level = Math.min(2, (existing.level || 1) + 1);
    } else {
      gameState.traits.push({ id: chosen.id, name: chosen.name, tag: chosen.tag, desc: chosen.desc, level: 1 });
    }
  }
  chosen.apply(gameState);

  // Advance turn & check Imperial Tax deadline
  gameState.turn += 1;
  const turnWater = TURN_WATER_RECOVERY + (gameState.mods.turnWaterBonus || 0);
  gameState.water += turnWater; // Stillsuit, dew collector & upgrades baseline per turn

  let taxAutoPaid = false;
  if (gameState.turn > gameState.taxDueTurn) {
    if (gameState.spice >= gameState.taxQuota) {
      gameState.spice -= gameState.taxQuota;
      gameState.taxDueTurn += 3;
      gameState.taxQuota = Math.round(gameState.taxQuota * 1.38);
      taxAutoPaid = true;
    } else {
      gameState.lastOpReport = {
        success: false,
        reason: `İmparatorluk Vergisi ödenemedi (${gameState.spice}/${gameState.taxQuota} Baharat). CHOAM imtiyazınız iptal edildi.`
      };
      saveRecord(false);
      gameState.screen = 'gameover';
      return true;
    }
  }

  // Victory check (12-turn track OR Fremen 100% by Turn 9+)
  const wonByTurns = gameState.turn > MAX_TURNS;
  const wonByFremen = gameState.turn >= 9 && gameState.fremen >= 100;
  if (!gameState.endlessMode && (wonByTurns || wonByFremen)) {
    saveRecord(true);
    gameState.log = wonByFremen
      ? `Zafer! Fremenlerin tam güvenini kazandınız (Tur ${gameState.turn - 1}). Arrakis sizin!`
      : `Zafer! ${MAX_TURNS} tur boyunca İmparatorluk kotasını karşıladınız. Arrakis sizin!`;
    gameState.screen = 'victory';
    return true;
  }

  rollSectorEvent();
  const evSec = getSectorById(gameState.activeEvent.sectorId);
  const evNote = ` Olay: ${gameState.activeEvent.name} (${evSec.name}).`;

  if (taxAutoPaid) {
    gameState.log = `İmparatorluk Vergisi otomatik tahsil edildi. Tur ${gameState.turn} başladı.${evNote}`;
  } else {
    const sosNote = gameState.lastOpReport?.newSosName
      ? ` ⚠ SOS: ${gameState.lastOpReport.newSosName} arızalandı!`
      : '';
    gameState.log = `${chosen.name} kazanıldı. Tur ${gameState.turn} hazır.${sosNote}${evNote}`;
  }

  gameState.screen = 'command';
  return true;
}
