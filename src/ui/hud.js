// Gothic HUD & Modals Controller (Merchant + Forge, World Map Fast Travel, Inventory, Camp, Journal, Endings)

import { FORGE_UPGRADES, HERO_TEMPLATES, ITEMS, MERCHANT_STOCK, STATUS_LABELS } from '../data/gameData.js';
import { ZONE_ORDER, ZONES } from '../data/zones.js';
import { audio } from '../engine/audio.js';
import { getObjectives, saveGameState } from '../state/gameState.js';

const QUICK_SLOT_ORDER = ['torch', 'bandage', 'potion', 'holy_censer'];

export class HUDController {
  constructor(app) {
    this.app = app;
    this.combatTab = 'skills'; // 'skills' | 'items'
    this.toastTimer = null;

    this.els = {
      screenTitle: document.getElementById('screen-title'),
      screenGame: document.getElementById('screen-game'),
      btnContinue: document.getElementById('btn-continue'),
      btnNewGame: document.getElementById('btn-new-game'),
      btnNightmare: document.getElementById('btn-nightmare'),

      hudExploreTop: document.getElementById('hud-explore-top'),
      hudCombatTop: document.getElementById('hud-combat-top'),
      hudExploreBottom: document.getElementById('hud-explore-bottom'),
      hudCombatBottom: document.getElementById('hud-combat-bottom'),

      lightVal: document.getElementById('ui-light-val'),
      lightFill: document.getElementById('ui-light-fill'),
      rationsVal: document.getElementById('ui-rations-val'),
      shardsVal: document.getElementById('ui-shards-val'),
      zoneName: document.getElementById('ui-zone-name'),
      minimapBtn: document.getElementById('btn-minimap'),
      contextBtn: document.getElementById('btn-context-action'),
      contextText: document.getElementById('ui-context-text'),

      partyPortraits: document.getElementById('ui-party-portraits'),
      quickSlots: document.getElementById('ui-quick-slots'),
      objectivesList: document.getElementById('ui-objectives-list'),
      chronicleText: document.getElementById('ui-chronicle-text'),

      turnLeft: document.getElementById('ui-turn-left'),
      turnRight: document.getElementById('ui-turn-right'),
      turnNum: document.getElementById('ui-turn-num'),
      combatList: document.getElementById('ui-combat-list'),
      targetName: document.getElementById('ui-target-name'),
      targetHp: document.getElementById('ui-target-hp'),
      targetHpFill: document.getElementById('ui-target-hp-fill'),
      targetStatuses: document.getElementById('ui-target-statuses'),
      targetIntent: document.getElementById('ui-target-intent'),

      modalBackdrop: document.getElementById('modal-backdrop'),
      modalTitle: document.getElementById('modal-title'),
      modalBody: document.getElementById('modal-body'),
      modalClose: document.getElementById('modal-close'),
      toast: document.getElementById('toast-banner'),
      audioBtns: [
        document.getElementById('btn-audio-toggle'),
        document.getElementById('btn-audio-combat'),
      ],
    };

    this._bindStaticEvents();
  }

  _bindStaticEvents() {
    this.els.btnContinue.addEventListener('click', () => {
      audio.unlock();
      audio.play('click');
      this.app.continueGame();
    });
    this.els.btnNewGame.addEventListener('click', () => {
      audio.unlock();
      audio.play('click');
      this.app.startNewGame(false);
    });
    this.els.btnNightmare.addEventListener('click', () => {
      audio.unlock();
      audio.play('boss');
      this.app.startNewGame(true);
    });

    this.els.audioBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.unlock();
        const muted = audio.toggleMute();
        this.syncAudioIcons(muted);
      });
    });

    this.els.minimapBtn.addEventListener('click', () => {
      audio.play('click');
      this.openModal('map');
    });

    this.els.contextBtn.addEventListener('click', () => {
      if (this.app.explore) {
        this.app.explore.triggerNearbyInteraction();
      }
    });

    document.querySelectorAll('.menu-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.play('click');
        this.openModal(btn.dataset.modal);
      });
    });

    document.querySelectorAll('.combat-util-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!this.app.combat || this.app.combat.busy) return;
        const tab = btn.dataset.combatTab;
        audio.play('click');
        if (tab === 'guard') {
          this.app.combat.useHeroGuard();
          return;
        }
        if (tab === 'flee') {
          this.app.combat.attemptFlee();
          return;
        }
        if (tab === 'items') {
          this.combatTab = this.combatTab === 'items' ? 'skills' : 'items';
          this.renderCombatBottom();
        }
      });
    });

    this.els.modalClose.addEventListener('click', () => {
      audio.play('click');
      this.closeModal();
    });

    this.els.modalBackdrop.addEventListener('click', (e) => {
      if (e.target === this.els.modalBackdrop) {
        audio.play('click');
        this.closeModal();
      }
    });
  }

  syncAudioIcons(muted) {
    this.els.audioBtns.forEach((b) => {
      b.textContent = muted ? '🔇' : '🔊';
    });
  }

  showTitle(canContinue, nightmareUnlocked) {
    this.els.screenTitle.classList.add('active');
    this.els.screenGame.classList.remove('active');
    this.els.btnContinue.classList.toggle('hidden', !canContinue);
    this.els.btnNightmare.classList.toggle('hidden', !nightmareUnlocked);
  }

  showGame(mode) {
    this.els.screenTitle.classList.remove('active');
    this.els.screenGame.classList.add('active');
    const isCombat = mode === 'combat';
    this.els.hudExploreTop.classList.toggle('hidden', isCombat);
    this.els.hudExploreBottom.classList.toggle('hidden', isCombat);
    this.els.hudCombatTop.classList.toggle('hidden', !isCombat);
    this.els.hudCombatBottom.classList.toggle('hidden', !isCombat);
    if (isCombat) {
      this.els.contextBtn.classList.add('hidden');
      this.combatTab = 'skills';
    }
    this.renderAll();
  }

  setContextAction(entity) {
    if (!entity || this.app.mode !== 'explore') {
      this.els.contextBtn.classList.add('hidden');
      return;
    }
    this.els.contextText.textContent = entity.actionLabel || entity.name;
    this.els.contextBtn.classList.remove('hidden');
  }

  setChronicle(msg) {
    if (this.app.state) this.app.state.chronicle = msg;
    this.els.chronicleText.textContent = msg;
  }

  showToast(msg) {
    this.els.toast.textContent = msg;
    this.els.toast.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.els.toast.classList.add('hidden');
    }, 2600);
  }

  renderAll() {
    const state = this.app.state;
    if (!state) return;
    this.renderTopExplore();
    this.renderPartyPortraits();
    if (this.app.mode === 'explore') {
      this.renderQuickSlots();
      this.renderObjectives();
    } else if (this.app.mode === 'combat') {
      this.renderCombatTop();
      this.renderCombatBottom();
    }
    this.els.chronicleText.textContent = state.chronicle;
  }

  renderTopExplore() {
    const s = this.app.state;
    const zone = ZONES[s.zoneId];
    const lightInt = Math.round(s.light);
    this.els.lightVal.textContent = `${lightInt}%`;
    this.els.lightFill.style.width = `${lightInt}%`;
    this.els.rationsVal.textContent = s.rations;
    this.els.shardsVal.textContent = s.shards;
    this.els.zoneName.textContent = zone ? zone.name : 'QUARTIER DES CENDRES';

    const keyCount = (s.inventory.key_iron || 0) + (s.inventory.key_cathedral || 0);
    const keyBadge = document.getElementById('ui-keys-badge');
    const keyVal = document.getElementById('ui-keys-val');
    if (keyBadge && keyVal) {
      keyBadge.classList.toggle('hidden', keyCount <= 0);
      keyVal.textContent = keyCount;
    }
  }

  renderPartyPortraits() {
    const s = this.app.state;
    const combat = this.app.mode === 'combat' ? this.app.combat : null;
    const activeHero = combat ? combat.getActiveHero() : null;
    const selectingAlly = combat && !!combat.pendingAllyAction;

    this.els.partyPortraits.innerHTML = '';
    s.party.forEach((h, idx) => {
      const card = document.createElement('div');
      card.className = 'hero-card';
      if (h.hp <= 0) card.classList.add('dead');
      if (activeHero && activeHero.id === h.id) card.classList.add('active-turn');
      if (selectingAlly) card.classList.add('selectable-ally');

      const statusHtml = h.statuses
        .slice(0, 3)
        .map((st) => {
          const m = STATUS_LABELS[st.id] || { short: '?' };
          return `<span class="status-pip ${st.id}">${m.short}</span>`;
        })
        .join('');

      card.innerHTML = `
        <div class="hero-portrait-wrap">
          <img src="./sprites/${h.portrait}.png" alt="${h.name}" />
          <div class="hero-status-strip">${statusHtml}</div>
          <div class="hero-hp-overlay">${h.hp}/${h.maxHp}</div>
        </div>
        <div class="hero-bars">
          <div class="mini-bar"><div class="mini-bar-hp" style="width:${(h.hp / h.maxHp) * 100}%"></div></div>
          <div class="mini-bar"><div class="mini-bar-ap" style="width:${(h.ap / h.maxAp) * 100}%"></div></div>
        </div>
      `;

      card.addEventListener('click', () => {
        audio.play('click');
        if (combat && combat.pendingAllyAction) {
          combat.handleAllyPortraitTap(idx);
        } else if (this.app.mode === 'explore') {
          this.openHeroInspect(idx);
        }
      });

      this.els.partyPortraits.appendChild(card);
    });
  }

  renderQuickSlots() {
    const s = this.app.state;
    this.els.quickSlots.innerHTML = '';

    // 4 big 2x2 tactile quick-use consumable slots (Torch, Bandage, Elixir, Censer)
    QUICK_SLOT_ORDER.forEach((id) => {
      const item = ITEMS[id];
      const qty = s.inventory[id] || 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-slot' + (qty > 0 ? '' : ' empty');
      btn.title = item.name;
      btn.innerHTML = `
        <img src="./sprites/${item.icon}.png" alt="${item.name}" />
        <span class="quick-slot-qty">${qty > 0 ? 'x' + qty : '0'}</span>
      `;
      if (qty > 0) {
        btn.addEventListener('click', () => this.useExploreItem(id));
      }
      this.els.quickSlots.appendChild(btn);
    });
  }

  renderObjectives() {
    const objs = getObjectives(this.app.state);
    this.els.objectivesList.innerHTML = objs
      .map((o) => `<li class="${o.done ? 'done' : ''}">- ${o.text}</li>`)
      .join('');
  }

  useExploreItem(itemId) {
    const s = this.app.state;
    const item = ITEMS[itemId];
    if (!item || !(s.inventory[itemId] > 0)) return;
    if (!item.usableExplore) {
      audio.play('click');
      this.showToast(`${item.name} : ${item.desc}`);
      return;
    }

    if (itemId === 'torch') {
      s.inventory.torch -= 1;
      s.light = Math.min(100, s.light + 35);
      audio.play('torch');
      this.setChronicle('Une Torche s’embrase dans la brume (+35% Lumière).');
      this.showToast('+35% Lumière');
    } else if (itemId === 'bandage' || itemId === 'potion') {
      // Heal the most injured living hero automatically for snappy mobile UX
      const injured = [...s.party]
        .filter((h) => h.hp > 0 && (h.hp < h.maxHp || h.statuses.length > 0))
        .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (!injured) {
        this.showToast('Tous les héros sont déjà en pleine santé.');
        return;
      }
      s.inventory[itemId] -= 1;
      const amt = itemId === 'potion' ? 46 : 22;
      injured.hp = Math.min(injured.maxHp, injured.hp + amt);
      if (itemId === 'bandage') injured.statuses = injured.statuses.filter((st) => st.id !== 'bleed');
      audio.play('heal');
      this.setChronicle(`${injured.name} utilise ${item.name} (+${amt} PV).`);
      this.showToast(`${injured.name} +${amt} PV`);
    } else if (itemId === 'holy_censer') {
      s.inventory.holy_censer -= 1;
      s.light = Math.min(100, s.light + 20);
      s.party.forEach((h) => {
        if (h.hp > 0) h.hp = Math.min(h.maxHp, h.hp + 24);
      });
      audio.play('heal');
      this.setChronicle('L’Encens Sacré enveloppe le groupe (+24 PV à tous, +20% Lumière).');
      this.showToast('Groupe soigné +24 PV');
    }

    saveGameState(s);
    this.renderAll();
  }

  // ==================== COMBAT HUD ====================

  renderCombatTop() {
    const c = this.app.combat;
    if (!c) return;
    this.els.turnNum.textContent = c.round;

    const buildSlot = (portrait, isEnemy, uid, dead) => {
      const active = c.activeActor && c.activeActor.uid === uid;
      const acted = c.actedIds.has(uid);
      const cls = ['turn-slot', isEnemy ? 'enemy' : 'hero', active ? 'active' : '', acted ? 'acted' : '', dead ? 'dead' : ''].join(' ');
      return `<div class="${cls}"><img src="./sprites/${portrait}.png" alt="" /></div>`;
    };

    this.els.turnLeft.innerHTML = this.app.state.party
      .map((h) => buildSlot(h.portrait, false, h.id, h.hp <= 0))
      .join('');
    this.els.turnRight.innerHTML = c.enemies
      .map((e) => buildSlot(e.portrait, true, e.uid, e.hp <= 0))
      .join('');
  }

  renderCombatBottom() {
    const c = this.app.combat;
    if (!c) return;

    const itemsToggle = document.getElementById('btn-combat-items-toggle');
    if (itemsToggle) {
      const showingItems = this.combatTab === 'items';
      itemsToggle.classList.toggle('active', showingItems);
      itemsToggle.textContent = showingItems ? '⚔ COMP.' : '🎒 OBJETS';
    }

    const hero = c.getActiveHero();
    const tpl = c.getActiveHeroTemplate();
    this.els.combatList.innerHTML = '';

    if (!hero || c.busy) {
      this.els.combatList.innerHTML = `<div style="grid-column:1/-1;grid-row:1/-1;display:flex;align-items:center;justify-content:center;color:#b29f88;font-family:var(--font-display);font-size:12px;letter-spacing:0.08em;">ACTION EN COURS...</div>`;
    } else if (this.combatTab === 'items') {
      const usable = Object.keys(ITEMS).filter(
        (id) => ITEMS[id].usableCombat && (this.app.state.inventory[id] || 0) > 0
      );
      if (usable.length === 0) {
        this.els.combatList.innerHTML = `<div style="grid-column:1/-1;grid-row:1/-1;display:flex;align-items:center;justify-content:center;color:#9e8f7d;font-size:13px;">Aucun objet de combat disponible.</div>`;
      } else {
        usable.slice(0, 4).forEach((id) => {
          const it = ITEMS[id];
          const qty = this.app.state.inventory[id];
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'skill-card-btn';
          btn.innerHTML = `
            <img class="skill-icon" src="./sprites/${it.icon}.png" alt="" />
            <div class="skill-text-col">
              <span class="skill-name">${it.name}</span>
              <div class="skill-sub-row">
                <span class="skill-tag">${it.desc.slice(0, 22)}</span>
                <span class="skill-cost">x${qty}</span>
              </div>
            </div>
          `;
          btn.addEventListener('click', () => c.useCombatItem(id));
          this.els.combatList.appendChild(btn);
        });
      }
    } else if (tpl) {
      tpl.skills.forEach((sk) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'skill-card-btn';
        if (c.pendingAllyAction && c.pendingAllyAction.kind === 'skill' && c.pendingAllyAction.data.id === sk.id) {
          btn.classList.add('selected');
        }
        btn.disabled = hero.ap < sk.cost;
        btn.innerHTML = `
          <img class="skill-icon" src="./sprites/${sk.icon}.png" alt="" />
          <div class="skill-text-col">
            <span class="skill-name">${sk.name}</span>
            <div class="skill-sub-row">
              <span class="skill-tag">${sk.tag}</span>
              <span class="skill-cost ${sk.cost === 0 ? 'free' : ''}">${sk.cost > 0 ? sk.cost + ' AP' : '0 AP'}</span>
            </div>
          </div>
        `;
        btn.addEventListener('click', () => c.useHeroSkill(sk.id));
        this.els.combatList.appendChild(btn);
      });
    }

    // Target / Boss info panel on right
    const target = c.getSelectedEnemy();
    if (target) {
      this.els.targetName.textContent = target.name.toUpperCase();
      this.els.targetHp.textContent = `${target.hp} / ${target.maxHp}`;
      this.els.targetHpFill.style.width = `${(target.hp / target.maxHp) * 100}%`;
      this.els.targetStatuses.innerHTML = target.statuses
        .map((st) => {
          const m = STATUS_LABELS[st.id] || { name: st.id };
          return `<span class="target-status-chip">${m.name} (${st.turns})</span>`;
        })
        .join('');
      const move = target.nextMove;
      this.els.targetIntent.textContent = move
        ? `Intention : ${move.name}${move.aoe ? ' (Zone)' : ''}`
        : '';
    }
  }

  // ==================== MODALS ====================

  openModal(kind) {
    this.els.modalBackdrop.classList.remove('hidden');
    if (kind === 'merchant') this._renderMerchantModal();
    else if (kind === 'map') this._renderWorldMapModal();
    else if (kind === 'inventory') this._renderInventoryModal();
    else if (kind === 'camp') this._renderCampModal();
    else if (kind === 'journal') this._renderJournalModal();
  }

  closeModal() {
    this.els.modalBackdrop.classList.add('hidden');
  }

  openHeroInspect(idx) {
    const h = this.app.state.party[idx];
    const tpl = HERO_TEMPLATES.find((t) => t.id === h.id);
    this.els.modalTitle.textContent = `${h.name.toUpperCase()} — ${h.title.toUpperCase()}`;
    this.els.modalBody.innerHTML = `
      <div style="display:flex;gap:12px;align-items:center;margin-bottom:10px;">
        <img src="./sprites/${h.portrait}.png" style="width:54px;height:54px;border:1.5px solid var(--border-gold);" />
        <div style="font-size:13px;">
          <div><strong>PV :</strong> ${h.hp} / ${h.maxHp} &nbsp;|&nbsp; <strong>ATK :</strong> ${h.atk} &nbsp;|&nbsp; <strong>DEF :</strong> ${h.def} &nbsp;|&nbsp; <strong>VIT :</strong> ${h.spd} &nbsp;|&nbsp; <strong>CRIT :</strong> ${Math.round(h.crit * 100)}%</div>
          <div style="color:var(--text-muted);margin-top:3px;">Appuyez sur un objet rapide en bas pour soigner le groupe.</div>
        </div>
      </div>
      <div class="modal-grid">
        ${tpl.skills
          .map(
            (sk) => `
          <div class="modal-card">
            <img class="modal-card-icon" src="./sprites/${sk.icon}.png" />
            <div class="modal-card-info">
              <div class="modal-card-title">${sk.name} (${sk.cost} AP)</div>
              <div class="modal-card-desc">${sk.desc}</div>
            </div>
          </div>`
          )
          .join('')}
      </div>
    `;
    this.els.modalBackdrop.classList.remove('hidden');
  }

  _renderMerchantModal() {
    const s = this.app.state;
    this.els.modalTitle.textContent = `MARCHAND D'OMBRES — ${s.shards} ÉCLATS`;
    this.els.modalBody.innerHTML = `
      <p style="margin:0 0 10px;color:#d6c7b0;font-style:italic;">« Des torches pour repousser la brume, de l'acier pour fendre la chair de Golgoth... Tout se paie en Éclats. »</p>
      <div class="panel-heading">PROVISIONS & ALCHIMIE</div>
      <div class="modal-grid" id="merchant-items" style="margin-bottom:12px;"></div>
      <div class="panel-heading">FORGE DES CENDRES (AMÉLIORATIONS PERMANENTES)</div>
      <div class="modal-grid" id="merchant-forge"></div>
    `;

    const itemsWrap = this.els.modalBody.querySelector('#merchant-items');
    MERCHANT_STOCK.forEach((entry) => {
      const card = document.createElement('div');
      card.className = 'modal-card';
      const icon = entry.type === 'item' ? ITEMS[entry.itemId].icon : 'item_scales_lg';
      card.innerHTML = `
        <img class="modal-card-icon" src="./sprites/${icon}.png" />
        <div class="modal-card-info">
          <div class="modal-card-title">${entry.label}</div>
          <div class="modal-card-desc">${entry.price} Éclats</div>
        </div>
        <button class="modal-action-btn" ${s.shards < entry.price ? 'disabled' : ''}>ACHETER</button>
      `;
      card.querySelector('button').addEventListener('click', () => {
        if (s.shards < entry.price) return;
        s.shards -= entry.price;
        if (entry.type === 'ration') {
          s.rations += entry.qty;
        } else {
          s.inventory[entry.itemId] = (s.inventory[entry.itemId] || 0) + 1;
        }
        audio.play('loot');
        saveGameState(s);
        this.renderAll();
        this._renderMerchantModal();
      });
      itemsWrap.appendChild(card);
    });

    const forgeWrap = this.els.modalBody.querySelector('#merchant-forge');
    FORGE_UPGRADES.forEach((up) => {
      const owned = s.upgrades.includes(up.id);
      const locked = up.req && !s.upgrades.includes(up.req);
      const card = document.createElement('div');
      card.className = 'modal-card' + (owned ? ' highlight' : '');
      card.innerHTML = `
        <div class="modal-card-info">
          <div class="modal-card-title">${up.name}</div>
          <div class="modal-card-desc">${up.desc}</div>
        </div>
        <button class="modal-action-btn" ${owned || locked || s.shards < up.price ? 'disabled' : ''}>
          ${owned ? 'ACQUIS' : locked ? 'VERROUILLÉ' : up.price + ' ÉCL.'}
        </button>
      `;
      card.querySelector('button').addEventListener('click', () => {
        if (owned || locked || s.shards < up.price) return;
        s.shards -= up.price;
        s.upgrades.push(up.id);
        s.party.forEach((h) => {
          h.atk += up.atkBonus;
          h.maxHp += up.hpBonus;
          h.hp = Math.min(h.maxHp, h.hp + up.hpBonus);
        });
        audio.play('guard');
        this.showToast(`Forge : ${up.name} !`);
        saveGameState(s);
        this.renderAll();
        this._renderMerchantModal();
      });
      forgeWrap.appendChild(card);
    });
  }

  _renderWorldMapModal() {
    const s = this.app.state;
    this.els.modalTitle.textContent = 'CARTE DU QUARTIER DES CENDRES';
    this.els.modalBody.innerHTML = `<div class="world-map-grid" id="world-map-nodes"></div>`;
    const grid = this.els.modalBody.querySelector('#world-map-nodes');

    ZONE_ORDER.forEach((zid) => {
      const z = ZONES[zid];
      const unlocked = s.unlockedZones.includes(zid);
      const isCurrent = s.zoneId === zid;
      const card = document.createElement('div');
      card.className = `zone-map-card ${isCurrent ? 'current' : ''} ${unlocked ? '' : 'locked'}`;
      card.innerHTML = `
        <div class="modal-card-title">${z.shortName.toUpperCase()} ${isCurrent ? '• VOUS ÊTES ICI' : ''}</div>
        <div class="modal-card-desc">${z.desc}</div>
        <div style="margin-top:6px;">
          <button class="modal-action-btn" ${!unlocked || isCurrent ? 'disabled' : ''}>
            ${isCurrent ? 'POSITION ACTUELLE' : unlocked ? 'VOYAGE RAPIDE' : '🔒 VERROUILLÉ'}
          </button>
        </div>
      `;
      card.querySelector('button').addEventListener('click', () => {
        if (!unlocked || isCurrent) return;
        audio.play('step');
        this.closeModal();
        this.app.travelToZone(zid, z.spawn);
      });
      grid.appendChild(card);
    });
  }

  _renderInventoryModal() {
    const s = this.app.state;
    this.els.modalTitle.textContent = `INVENTAIRE — ${s.shards} ÉCLATS • ${s.rations} RATIONS`;
    const entries = Object.keys(ITEMS).filter((id) => (s.inventory[id] || 0) > 0);
    if (entries.length === 0) {
      this.els.modalBody.innerHTML = `<p style="color:var(--text-muted);">Votre besace est vide.</p>`;
      return;
    }
    this.els.modalBody.innerHTML = `<div class="modal-grid" id="inv-grid"></div>`;
    const grid = this.els.modalBody.querySelector('#inv-grid');
    entries.forEach((id) => {
      const it = ITEMS[id];
      const qty = s.inventory[id];
      const card = document.createElement('div');
      card.className = 'modal-card';
      card.innerHTML = `
        <img class="modal-card-icon" src="./sprites/${it.icon}.png" />
        <div class="modal-card-info">
          <div class="modal-card-title">${it.name} (x${qty})</div>
          <div class="modal-card-desc">${it.desc}</div>
        </div>
        ${it.usableExplore ? `<button class="modal-action-btn">UTILISER</button>` : ''}
      `;
      const btn = card.querySelector('button');
      if (btn) {
        btn.addEventListener('click', () => {
          this.useExploreItem(id);
          this._renderInventoryModal();
        });
      }
      grid.appendChild(card);
    });
  }

  _renderCampModal() {
    const s = this.app.state;
    const cost = 3;
    this.els.modalTitle.textContent = 'CAMPEMENT DE FORTUNE';
    this.els.modalBody.innerHTML = `
      <div style="display:flex;gap:14px;align-items:center;">
        <img src="./sprites/combat_brazier_1.png" style="width:62px;height:62px;object-fit:contain;" />
        <div>
          <p style="margin:0 0 8px;">Allumez un feu d'abri entre les ruines pour panser le groupe et retrouver courage.</p>
          <ul style="margin:0 0 12px;padding-left:18px;color:#e4d3b8;font-size:13px;">
            <li>Coût : <strong>${cost} Rations</strong> (vous en avez <strong>${s.rations}</strong>)</li>
            <li>Restaure <strong>60% des PV</strong> et réanime les héros tombés</li>
            <li>Purge tous les statuts négatifs et ajoute <strong>+25% Lumière</strong></li>
            <li>Confère <strong>Ferveur (+25% ATK)</strong> pour les 2 prochains combats</li>
          </ul>
          <button id="btn-do-camp" class="gothic-btn gothic-btn-gold" ${s.rations < cost ? 'disabled' : ''}>
            SE REPOSER (-${cost} RATIONS)
          </button>
        </div>
      </div>
    `;
    this.els.modalBody.querySelector('#btn-do-camp').addEventListener('click', () => {
      if (s.rations < cost) return;
      s.rations -= cost;
      s.light = Math.min(100, s.light + 25);
      s.campBuffFights = 2;
      s.party.forEach((h) => {
        const heal = Math.round(h.maxHp * 0.6);
        h.hp = Math.min(h.maxHp, (h.hp <= 0 ? Math.round(h.maxHp * 0.4) : h.hp + heal));
        h.ap = 2;
        h.statuses = [];
      });
      audio.play('heal');
      saveGameState(s);
      this.setChronicle('Le groupe se repose autour des braises. Vos forces et votre flamme renaissent.');
      this.showToast('Campement : PV restaurés & +25% ATK !');
      this.closeModal();
      this.renderAll();
    });
  }

  _renderJournalModal() {
    const s = this.app.state;
    this.els.modalTitle.textContent = 'CARNET D’EXPÉDITION';
    const objs = getObjectives(s);
    this.els.modalBody.innerHTML = `
      <div class="panel-heading">OBJECTIFS DE LA QUÊTE</div>
      <ul style="margin:0 0 12px;padding-left:18px;">
        ${objs.map((o) => `<li style="color:${o.done ? '#7ea372' : '#efe3cd'}">${o.text} ${o.done ? '✓' : ''}</li>`).join('')}
      </ul>
      <div class="panel-heading">CHRONIQUES DÉCOUVERTES</div>
      ${s.lore
        .map(
          (l) => `
        <div style="margin-bottom:10px;padding:8px;background:rgba(10,8,9,0.75);border-left:2px solid var(--border-gold);">
          <div style="font-family:var(--font-display);font-size:12px;color:var(--text-gold);margin-bottom:3px;">${l.title}</div>
          <div style="font-size:13px;color:#d8cbb6;">${l.text}</div>
        </div>`
        )
        .join('')}
      <div style="margin-top:12px;display:flex;justify-content:flex-end;">
        <button id="btn-back-title" class="modal-action-btn">MENU PRINCIPAL</button>
      </div>
    `;
    this.els.modalBody.querySelector('#btn-back-title').addEventListener('click', () => {
      audio.play('click');
      this.closeModal();
      this.app.returnToTitle();
    });
  }

  openEndModal(type) {
    this.els.modalBackdrop.classList.remove('hidden');
    if (type === 'victory') {
      this.els.modalTitle.textContent = 'VICTOIRE — L’AUBE SUR LES CENDRES';
      this.els.modalBody.innerHTML = `
        <div style="text-align:center;padding:8px 4px;">
          <img src="./sprites/portrait_golgoth.png" style="width:68px;height:68px;border:2px solid var(--border-gold);filter:grayscale(0.7);margin-bottom:8px;" />
          <p style="font-size:16px;color:#f7e2bc;margin:0 0 8px;"><strong>GOLGOTH LE DÉCHU EST TERRASSÉ !</strong></p>
          <p style="color:#d5c6b0;margin:0 0 16px;">Sa cage d'acier s'effondre sur les dalles de la cathédrale. La brume rouge se dissipe lentement au-dessus du Quartier des Cendres. Le <strong>Mode Cauchemar (NG+)</strong> est désormais débloqué !</p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
            <button id="btn-end-keep" class="gothic-btn gothic-btn-gold">CONTINUER L'EXPLORATION</button>
            <button id="btn-end-ng" class="gothic-btn gothic-btn-crimson">LANCER MODE CAUCHEMAR</button>
          </div>
        </div>
      `;
      this.els.modalBody.querySelector('#btn-end-keep').addEventListener('click', () => {
        audio.play('click');
        this.closeModal();
      });
      this.els.modalBody.querySelector('#btn-end-ng').addEventListener('click', () => {
        audio.play('boss');
        this.closeModal();
        this.app.startNewGame(true);
      });
    } else {
      this.els.modalTitle.textContent = 'DÉFAITE — LA FLAMME S’ÉTEINT';
      this.els.modalBody.innerHTML = `
        <div style="text-align:center;padding:8px 4px;">
          <p style="font-size:15px;color:#f2a89b;margin:0 0 10px;">Le groupe a succombé dans les ténèbres, mais le Marchand d'Ombres vous a tirés hors des ruines.</p>
          <p style="color:var(--text-muted);font-size:13px;margin:0 0 16px;">Vos améliorations, clés et objets sont conservés. Vous repartez de la Rue Basse avec 75% de vos PV.</p>
          <button id="btn-revive" class="gothic-btn gothic-btn-gold">REPRENDRE À LA RUE BASSE</button>
        </div>
      `;
      this.els.modalBody.querySelector('#btn-revive').addEventListener('click', () => {
        audio.play('heal');
        this.closeModal();
        this.app.reviveAtHub();
      });
    }
  }
}
