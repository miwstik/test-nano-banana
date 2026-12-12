// Quartier des Cendres — Main Entry Point & Game Loop (iPhone 14 Pro Max Landscape PWA)

import './styles/main.css';
import { ZONES } from './data/zones.js';
import { loadAllSprites } from './engine/assets.js';
import { audio } from './engine/audio.js';
import { CombatEngine } from './engine/combatEngine.js';
import { ExploreEngine } from './engine/exploreEngine.js';
import {
  addLoreEntry,
  createNewGameState,
  getMeta,
  hasSave,
  loadGameState,
  markVictoryMeta,
  saveGameState,
} from './state/gameState.js';
import { HUDController } from './ui/hud.js';

class GameApp {
  constructor() {
    this.mode = 'title'; // 'title' | 'explore' | 'combat'
    this.state = null;
    this.explore = null;
    this.combat = null;
    this.activeEncounter = null;

    this.canvas = document.getElementById('game-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.minimapCanvas = document.getElementById('minimap-canvas');
    this.minimapCtx = this.minimapCanvas.getContext('2d');

    this.hud = new HUDController(this);
    this.hud.syncAudioIcons(audio.muted);

    this.lastTime = performance.now();
    this.canvasW = window.innerWidth;
    this.canvasH = window.innerHeight;
  }

  async init() {
    this._registerServiceWorker();
    this._bindCanvasInput();
    this._handleResize();
    window.addEventListener('resize', () => this._handleResize());
    window.addEventListener('orientationchange', () => setTimeout(() => this._handleResize(), 120));

    await loadAllSprites();

    const meta = getMeta();
    this.hud.showTitle(hasSave(), !!meta.nightmareUnlocked);
    requestAnimationFrame((t) => this._loop(t));
  }

  _registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      if (import.meta.env.PROD) {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      } else {
        navigator.serviceWorker.getRegistrations().then((regs) => {
          regs.forEach((r) => r.unregister());
        }).catch(() => {});
      }
    }
  }

  _handleResize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.canvasW = window.innerWidth;
    this.canvasH = window.innerHeight;
    this.canvas.width = Math.floor(this.canvasW * dpr);
    this.canvas.height = Math.floor(this.canvasH * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  _bindCanvasInput() {
    let downX = 0;
    let downY = 0;
    this.canvas.addEventListener('pointerdown', (e) => {
      audio.unlock();
      const rect = this.canvas.getBoundingClientRect();
      downX = e.clientX - rect.left;
      downY = e.clientY - rect.top;
    });

    this.canvas.addEventListener('pointerup', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (Math.hypot(x - downX, y - downY) > 34) return; // ignore accidental drags

      if (this.mode === 'explore' && this.explore) {
        this.explore.handleTap(x, y, this.canvasW, this.canvasH);
      } else if (this.mode === 'combat' && this.combat) {
        this.combat.handleCanvasTap(x, y, this.canvasW, this.canvasH);
      }
    });
  }

  startNewGame(nightmare = false) {
    this.state = createNewGameState(nightmare);
    saveGameState(this.state);
    this._enterExplore();
    this.hud.showToast(nightmare ? 'Mode Cauchemar activé !' : 'Expédition lancée');
  }

  continueGame() {
    const loaded = loadGameState();
    this.state = loaded || createNewGameState(false);
    this._enterExplore();
  }

  returnToTitle() {
    if (this.state) saveGameState(this.state);
    this.mode = 'title';
    const meta = getMeta();
    this.hud.showTitle(hasSave(), !!meta.nightmareUnlocked);
  }

  _enterExplore() {
    this.mode = 'explore';
    this.combat = null;
    this.explore = new ExploreEngine(this.state, {
      onInteract: (ent) => this._handleEntityInteraction(ent),
      onContextChange: (ent) => this.hud.setContextAction(ent),
      onHUDUpdate: () => this.hud.renderTopExplore(),
      onToast: (m) => this.hud.showToast(m),
    });
    this.hud.showGame('explore');
  }

  travelToZone(zoneId, spawn) {
    if (!ZONES[zoneId]) return;
    this.state.zoneId = zoneId;
    if (!this.state.visitedZones.includes(zoneId)) {
      this.state.visitedZones.push(zoneId);
    }
    if (!this.state.unlockedZones.includes(zoneId)) {
      this.state.unlockedZones.push(zoneId);
    }
    this.explore.resetForZone(zoneId, spawn);
    this.hud.setChronicle(`Le groupe pénètre dans : ${ZONES[zoneId].name}.`);
    this.hud.showToast(ZONES[zoneId].shortName);
    saveGameState(this.state);
    this.hud.renderAll();
  }

  _handleEntityInteraction(ent) {
    const s = this.state;

    if (ent.type === 'merchant') {
      this.hud.openModal('merchant');
      return;
    }

    if (ent.type === 'exit') {
      if (ent.requiresKey && !(s.inventory[ent.requiresKey] > 0)) {
        audio.play('guard');
        this.hud.showToast('Passage verrouillé');
        this.hud.setChronicle(ent.lockedMsg || 'Ce passage nécessite une clé.');
        return;
      }
      audio.play('step');
      this.travelToZone(ent.targetZone, ent.targetSpawn);
      return;
    }

    if (ent.type === 'loot') {
      if (s.lootedIds.includes(ent.id)) return;
      s.lootedIds.push(ent.id);
      const loot = ent.loot || {};
      const parts = [];
      if (loot.rations) {
        s.rations += loot.rations;
        parts.push(`+${loot.rations} Rations`);
      }
      if (loot.shards) {
        s.shards += loot.shards;
        parts.push(`+${loot.shards} Éclats`);
      }
      if (loot.items) {
        for (const [k, v] of Object.entries(loot.items)) {
          s.inventory[k] = (s.inventory[k] || 0) + v;
          parts.push(`+${v} objet`);
        }
      }
      if (ent.isProvision) {
        s.provisionsFound += 1;
      }
      audio.play('loot');
      this.hud.setChronicle(`Fouille (${ent.name}) : ${parts.join(', ')}.`);
      this.hud.showToast(parts.join(' • '));
      saveGameState(s);
      this.explore._updateNearbyEntity();
      this.hud.renderAll();
      return;
    }

    if (ent.type === 'shrine_light') {
      if (s.usedShrines.includes(ent.id)) {
        this.hud.showToast('Ce brasero brille déjà de tout son feu.');
        return;
      }
      s.usedShrines.push(ent.id);
      s.light = Math.min(100, s.light + (ent.bonusHeal ? 40 : 30));
      if (ent.bonusHeal) {
        s.party.forEach((h) => {
          if (h.hp > 0) h.hp = Math.min(h.maxHp, h.hp + ent.bonusHeal);
        });
      }
      audio.play('torch');
      this.hud.setChronicle(`Vous ravivez ${ent.name}. La lumière repousse la brume.`);
      this.hud.showToast(ent.bonusHeal ? '+40% Lumière & +20 PV !' : '+30% Lumière !');
      saveGameState(s);
      this.hud.renderAll();
      return;
    }

    if (ent.type === 'altar') {
      if (s.altarPurified) {
        this.hud.showToast('L’Autel du Crépuscule est déjà purifié.');
        return;
      }
      this._startCombat(ent);
      return;
    }

    if (ent.type === 'enemy' || ent.type === 'boss') {
      this._startCombat(ent);
    }
  }

  _startCombat(encounter) {
    this.activeEncounter = encounter;
    this.mode = 'combat';
    const zone = ZONES[this.state.zoneId];
    this.combat = new CombatEngine(this.state, encounter, zone.combatTheme, {
      onHUDUpdate: () => this.hud.renderAll(),
      onChronicle: (msg) => this.hud.setChronicle(msg),
      onCombatEnd: (res) => this._handleCombatEnd(res),
    });
    this.hud.showGame('combat');
  }

  _handleCombatEnd(result) {
    const s = this.state;
    const enc = this.activeEncounter;
    this.combat = null;

    if (s.campBuffFights > 0 && result.outcome === 'victory') {
      s.campBuffFights -= 1;
    }

    if (result.outcome === 'flee') {
      // Step slightly back from enemy
      this.mode = 'explore';
      this.explore.pos.y = Math.min(ZONES[s.zoneId].height - 2, this.explore.pos.y + 1);
      this.hud.showGame('explore');
      this.hud.setChronicle('Le groupe se replie dans la brume.');
      saveGameState(s);
      return;
    }

    if (result.outcome === 'defeat') {
      this.mode = 'explore';
      this.hud.showGame('explore');
      this.hud.openEndModal('defeat');
      return;
    }

    // Victory!
    s.shards += result.shards || 0;
    if (enc.type === 'enemy' || enc.type === 'boss') {
      if (!s.defeatedIds.includes(enc.id)) s.defeatedIds.push(enc.id);
    }
    if (enc.rewardItems) {
      for (const [k, v] of Object.entries(enc.rewardItems)) {
        s.inventory[k] = (s.inventory[k] || 0) + v;
      }
      if (enc.rewardItems.key_iron && !s.unlockedZones.includes('cimetiere')) {
        s.unlockedZones.push('cimetiere');
      }
      if (enc.rewardItems.key_cathedral && !s.unlockedZones.includes('cathedrale')) {
        s.unlockedZones.push('cathedrale');
      }
    }
    if (enc.loreId) {
      addLoreEntry(s, enc.loreId);
    }

    // Revive any fallen heroes at 20% HP after winning so adventure stays fun & smooth
    s.party.forEach((h) => {
      if (h.hp <= 0) h.hp = Math.max(12, Math.round(h.maxHp * 0.22));
      h.statuses = [];
    });

    if (enc.type === 'altar') {
      s.altarPurified = true;
      s.light = 100;
      addLoreEntry(s, 'lore_altar');
      if (!s.unlockedZones.includes('cathedrale')) s.unlockedZones.push('cathedrale');
      this.hud.showToast('Autel purifié ! Clé de la Cathédrale obtenue !');
      this.hud.setChronicle('L’Autel du Crépuscule rayonne ! Les portes de la Cathédrale au nord s’ouvrent.');
    } else if (enc.type === 'boss') {
      s.bossDefeated = true;
      markVictoryMeta();
      saveGameState(s);
      this.mode = 'explore';
      this.hud.showGame('explore');
      this.hud.openEndModal('victory');
      return;
    } else {
      const msg = enc.victoryToast || `Victoire ! +${result.shards} Éclats`;
      this.hud.showToast(msg);
      this.hud.setChronicle(`${enc.name} vaincu ! Vous récoltez ${result.shards} Éclats.`);
    }

    saveGameState(s);
    this.mode = 'explore';
    this.explore._updateNearbyEntity();
    this.hud.showGame('explore');
  }

  reviveAtHub() {
    const s = this.state;
    s.zoneId = 'rue_basse';
    s.light = Math.max(60, s.light);
    s.party.forEach((h) => {
      h.hp = Math.round(h.maxHp * 0.75);
      h.ap = 2;
      h.statuses = [];
    });
    saveGameState(s);
    this.explore.resetForZone('rue_basse', ZONES.rue_basse.spawn);
    this.hud.setChronicle('De retour à la Rue Basse. Visitez le Marchand d’Ombres pour vous renforcer.');
    this.hud.renderAll();
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.mode === 'explore' && this.explore) {
      this.explore.update(dt, this.canvasW, this.canvasH);
      this.explore.render(this.ctx, this.canvasW, this.canvasH);
      this.explore.renderMinimap(this.minimapCtx, this.minimapCanvas.width, this.minimapCanvas.height);
    } else if (this.mode === 'combat' && this.combat) {
      this.combat.update(dt);
      this.combat.render(this.ctx, this.canvasW, this.canvasH);
    }

    requestAnimationFrame((t) => this._loop(t));
  }
}

const app = new GameApp();
app.init();
