// Central Game State + Auto-Save (localStorage) + New Game / Nightmare NG+

import { HERO_TEMPLATES, INITIAL_LORE } from '../data/gameData.js';

const SAVE_KEY = 'quartier_des_cendres_save_v1';
const META_KEY = 'quartier_des_cendres_meta_v1';

export function hasSave() {
  try {
    return !!localStorage.getItem(SAVE_KEY);
  } catch {
    return false;
  }
}

export function getMeta() {
  try {
    return JSON.parse(localStorage.getItem(META_KEY)) || { victories: 0, nightmareUnlocked: false };
  } catch {
    return { victories: 0, nightmareUnlocked: false };
  }
}

export function markVictoryMeta() {
  const meta = getMeta();
  meta.victories = (meta.victories || 0) + 1;
  meta.nightmareUnlocked = true;
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {}
}

export function createNewGameState(nightmare = false) {
  const party = HERO_TEMPLATES.map((tpl) => ({
    id: tpl.id,
    name: tpl.name,
    title: tpl.title,
    hp: tpl.maxHp,
    maxHp: tpl.maxHp,
    ap: 2,
    maxAp: tpl.maxAp,
    atk: tpl.atk,
    def: tpl.def,
    spd: tpl.spd,
    crit: tpl.crit,
    portrait: tpl.portrait,
    isoFront: tpl.isoFront,
    isoBack: tpl.isoBack,
    combatIdle: tpl.combatIdle,
    combatAtk: tpl.combatAtk,
    combatGuard: tpl.combatGuard,
    statuses: [], // { id, turns }
  }));

  return {
    version: 1,
    nightmare,
    zoneId: 'rue_basse',
    playerPos: { x: 4, y: 7 },
    light: 86,
    rations: 8,
    shards: 140,
    campBuffFights: 0,
    party,
    inventory: {
      torch: 3,
      bandage: 3,
      potion: 2,
      plague_bomb: 1,
      holy_censer: 0,
      key_iron: 0,
      key_cathedral: 0,
    },
    upgrades: [],
    unlockedZones: ['rue_basse', 'place_fontaine'],
    visitedZones: ['rue_basse'],
    lootedIds: [],
    defeatedIds: [],
    usedShrines: [],
    altarPurified: false,
    bossDefeated: false,
    provisionsFound: 0,
    provisionsTotal: 5,
    lore: [...INITIAL_LORE],
    chronicle: 'Le groupe progresse dans les ruelles embrumées du Quartier des Cendres.',
  };
}

export function saveGameState(state) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('Auto-save failed:', e);
  }
}

export function loadGameState() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.party || parsed.party.length !== 4) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearSave() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {}
}

export function getObjectives(state) {
  return [
    {
      text: `Chercher des provisions (${Math.min(state.provisionsFound, state.provisionsTotal)}/${state.provisionsTotal})`,
      done: state.provisionsFound >= state.provisionsTotal,
    },
    {
      text: `Purifier l’Autel du Crépuscule (${state.altarPurified ? 1 : 0}/1)`,
      done: state.altarPurified,
    },
    {
      text: `Vaincre Golgoth le Déchu (${state.bossDefeated ? 1 : 0}/1)`,
      done: state.bossDefeated,
    },
  ];
}

export function addLoreEntry(state, id) {
  if (state.lore.some((l) => l.id === id)) return;
  const catalog = {
    lore_ghouls: {
      id: 'lore_ghouls',
      title: 'II. Les Veilleurs Déchus',
      text: 'Autrefois gardes de la Rue Basse, ces goules errent encore hallebarde en main, attirées par l’odeur du sang chaud et la lueur des torches.',
    },
    lore_executioner: {
      id: 'lore_executioner',
      title: 'III. Le Bourreau au Fléau',
      text: 'Forgé dans l’acier noir de la Tour de l’Horloge, son encensoir embrasé brise les boucliers les plus épais. La clé qu’il portait ouvre enfin les grilles du Cimetière.',
    },
    lore_wraiths: {
      id: 'lore_wraiths',
      title: 'IV. Chaînes du Cimetière',
      text: 'Les spectres se nourrissent de la flamme des torches. Sans lumière, leurs malédictions brisent la volonté des plus braves.',
    },
    lore_altar: {
      id: 'lore_altar',
      title: 'V. L’Autel Purifié',
      text: 'La flamme dorée de Sœur Lys a dissipé la souillure de l’Autel du Crépuscule. Au nord, les portes de la Cathédrale grondent : Golgoth vous attend.',
    },
  };
  if (catalog[id]) {
    state.lore.push(catalog[id]);
  }
}
