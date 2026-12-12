// Turn-based Tactical Combat Engine (Darkest Dungeon / Gothic RPG style matching IMG_7068.png)

import { ENEMY_TEMPLATES, HERO_TEMPLATES, ITEMS, STATUS_LABELS } from '../data/gameData.js';
import { drawAnimFrame, getAnimMeta, getSprite } from './assets.js';
import { audio } from './audio.js';

export class CombatEngine {
  constructor(state, encounter, theme, callbacks) {
    this.state = state;
    this.encounter = encounter;
    this.theme = theme || 'cathedral';
    this.cb = callbacks; // { onCombatEnd(result), onHUDUpdate(), onChronicle(msg) }

    this.time = 0;
    this.round = 1;
    this.busy = false;
    this.ended = false;
    this.shakeTime = 0;
    this.shakeMag = 0;
    this.pendingAllyAction = null; // { kind: 'skill'|'item', data }

    this.vfxList = []; // { sprite, x, y, life, maxLife, scale, additive }
    this.popups = [];  // { text, subtext, x, y, color, life, maxLife, isCrit }
    this.embers = Array.from({ length: 28 }, () => ({
      x: Math.random() * 1000,
      y: Math.random() * 450,
      vx: -10 - Math.random() * 16,
      vy: -14 - Math.random() * 20,
      r: 1.3 + Math.random() * 2.2,
      a: 0.35 + Math.random() * 0.55,
    }));

    // Build combat enemies from encounter template
    const nmMult = state.nightmare ? 1.35 : 1.0;
    this.enemies = encounter.enemies.map((eid, idx) => {
      const tpl = ENEMY_TEMPLATES[eid] || ENEMY_TEMPLATES.ghoul;
      const maxHp = Math.round(tpl.maxHp * nmMult);
      const enemy = {
        uid: `e_${idx}`,
        tplId: eid,
        name: tpl.name,
        hp: maxHp,
        maxHp,
        atk: Math.round(tpl.atk * nmMult),
        def: tpl.def,
        spd: tpl.spd,
        shards: tpl.shards,
        isBoss: !!tpl.isBoss,
        isElite: !!tpl.isElite,
        spriteIdle: tpl.spriteIdle,
        spriteAtk: tpl.spriteAtk,
        portrait: tpl.portrait,
        scale: tpl.scale || 1.0,
        moves: tpl.moves,
        statuses: [],
        nextMove: tpl.moves[0],
        phase2: false,
        anim: { lunge: 0, hurt: 0, pose: 'idle', poseTimer: 0 },
      };
      enemy.nextMove = this._pickEnemyMove(enemy);
      return enemy;
    });

    // Reset temporary combat animations on party
    this.heroAnims = this.state.party.map(() => ({ lunge: 0, hurt: 0, pose: 'idle', poseTimer: 0 }));
    for (const h of this.state.party) {
      h.ap = Math.min(h.maxAp, Math.max(2, h.ap));
      h.statuses = h.statuses.filter((s) => s.id === 'bleed' || s.id === 'poison');
      if (state.campBuffFights > 0) {
        this._addStatus(h, 'buff_atk', 2);
      }
    }

    // Selected enemy defaults to boss if present, otherwise first alive enemy
    const bossIdx = this.enemies.findIndex((e) => e.isBoss);
    this.selectedEnemyIdx = bossIdx >= 0 ? bossIdx : 0;

    // Build initial round turn queue
    this.turnQueue = [];
    this.activeActor = null;
    this.actedIds = new Set();

    if (this.enemies.some((e) => e.isBoss)) {
      audio.play('boss');
      this.cb.onChronicle('GOLGOTH LE DÉCHU dresse sa lame ensanglantée ! Préparez-vous au combat !');
    } else {
      this.cb.onChronicle(`Combat engagé : ${encounter.name} ! Touchez une compétence pour frapper.`);
    }

    this._buildRoundQueue();
    this._advanceTurn();
  }

  _pickEnemyMove(enemy) {
    const pool = enemy.moves;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  _buildRoundQueue() {
    const actors = [];
    this.state.party.forEach((h, i) => {
      if (h.hp > 0) {
        actors.push({ side: 'hero', index: i, uid: h.id, spd: h.spd + Math.random() * 1.2, ref: h });
      }
    });
    this.enemies.forEach((e, i) => {
      if (e.hp > 0) {
        actors.push({ side: 'enemy', index: i, uid: e.uid, spd: e.spd + Math.random() * 1.2, ref: e });
      }
    });
    actors.sort((a, b) => b.spd - a.spd);
    this.turnQueue = actors;
    this.actedIds.clear();
  }

  getActiveHero() {
    if (this.activeActor && this.activeActor.side === 'hero') {
      return this.state.party[this.activeActor.index];
    }
    return null;
  }

  getActiveHeroTemplate() {
    const h = this.getActiveHero();
    if (!h) return null;
    return HERO_TEMPLATES.find((t) => t.id === h.id);
  }

  getSelectedEnemy() {
    if (this.enemies[this.selectedEnemyIdx] && this.enemies[this.selectedEnemyIdx].hp > 0) {
      return this.enemies[this.selectedEnemyIdx];
    }
    const alive = this.enemies.findIndex((e) => e.hp > 0);
    if (alive >= 0) {
      this.selectedEnemyIdx = alive;
      return this.enemies[alive];
    }
    return null;
  }

  _addStatus(unit, id, turns) {
    const existing = unit.statuses.find((s) => s.id === id);
    if (existing) {
      existing.turns = Math.max(existing.turns, turns);
    } else {
      unit.statuses.push({ id, turns });
    }
  }

  _hasStatus(unit, id) {
    return unit.statuses.some((s) => s.id === id);
  }

  _getActorScreenPos(side, index, w, h) {
    const floorY = h * 0.67;
    if (side === 'hero') {
      // 4 heroes spaced on left side (matching IMG_7068.png)
      const startX = w * 0.11;
      const spacing = Math.min(w * 0.098, 92);
      return { x: startX + index * spacing, y: floorY };
    } else {
      const count = this.enemies.length;
      const rightCenter = w * 0.72;
      const spread = count === 1 ? 0 : count === 2 ? Math.min(w * 0.16, 130) : Math.min(w * 0.125, 114);
      const offset = (index - (count - 1) / 2) * spread;
      const e = this.enemies[index];
      return { x: rightCenter + offset, y: floorY + (e && e.isBoss ? 6 : 0) };
    }
  }

  _spawnVfx(sprite, x, y, scale = 1.15, additive = false) {
    this.vfxList.push({ sprite, x, y, scale, additive, life: 0.48, maxLife: 0.48 });
  }

  _spawnPopup(text, x, y, color = '#fff2d6', isCrit = false, subtext = '') {
    this.popups.push({
      text,
      subtext,
      x: x + (Math.random() - 0.5) * 18,
      y,
      color,
      isCrit,
      life: isCrit ? 1.25 : 0.95,
      maxLife: isCrit ? 1.25 : 0.95,
    });
  }

  _triggerShake(mag = 7, dur = 0.22) {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeTime = Math.max(this.shakeTime, dur);
  }

  async _advanceTurn() {
    if (this.ended) return;
    if (this._checkVictoryOrDefeat()) return;

    // Pick next alive un-acted actor
    let next = null;
    while (this.turnQueue.length > 0) {
      const cand = this.turnQueue.shift();
      if (cand.ref.hp > 0) {
        next = cand;
        break;
      }
    }

    if (!next) {
      // Start new round!
      this.round += 1;
      // Torch dims slightly each combat round
      this.state.light = Math.max(0, +(this.state.light - 3).toFixed(1));
      this._buildRoundQueue();
      this.cb.onHUDUpdate();
      this._advanceTurn();
      return;
    }

    this.activeActor = next;
    this.pendingAllyAction = null;
    const unit = next.ref;

    // Tick start-of-turn DoTs (Bleed, Poison) & decrement durations
    const pos = this._getActorScreenPos(next.side, next.index, this._lastW || 932, this._lastH || 430);
    let diedFromDot = false;

    for (const st of [...unit.statuses]) {
      if (st.id === 'bleed') {
        const dmg = next.side === 'enemy' ? 9 : 7;
        unit.hp = Math.max(0, unit.hp - dmg);
        this._spawnPopup(`-${dmg}`, pos.x, pos.y - 78, '#e83838', false, 'SAIGNEMENT');
        this._spawnVfx('vfx_blood', pos.x, pos.y - 50, 0.8);
        audio.play('hit');
      } else if (st.id === 'poison') {
        const dmg = next.side === 'enemy' ? 10 : 7;
        unit.hp = Math.max(0, unit.hp - dmg);
        this._spawnPopup(`-${dmg}`, pos.x, pos.y - 92, '#6be058', false, 'POISON');
        this._spawnVfx('vfx_poison_cloud', pos.x, pos.y - 50, 0.75, true);
        audio.play('poison');
      }
    }

    if (unit.hp <= 0) {
      diedFromDot = true;
    }

    // Check Stun
    const isStunned = this._hasStatus(unit, 'stun');

    // Decrement status timers
    unit.statuses.forEach((s) => (s.turns -= 1));
    unit.statuses = unit.statuses.filter((s) => s.turns > 0);

    if (diedFromDot) {
      this.cb.onChronicle(`${unit.name} succombe à ses blessures !`);
      this.actedIds.add(next.uid);
      this.cb.onHUDUpdate();
      if (!this._checkVictoryOrDefeat()) {
        this.busy = true;
        setTimeout(() => {
          this.busy = false;
          this._advanceTurn();
        }, 520);
      }
      return;
    }

    if (isStunned) {
      this._spawnPopup('ÉTOURDI', pos.x, pos.y - 84, '#f5c742', false);
      this.cb.onChronicle(`${unit.name} est étourdi et perd son tour !`);
      this.actedIds.add(next.uid);
      this.cb.onHUDUpdate();
      this.busy = true;
      setTimeout(() => {
        this.busy = false;
        this._advanceTurn();
      }, 650);
      return;
    }

    if (next.side === 'hero') {
      // Regenerate +1 AP at start of hero's turn
      unit.ap = Math.min(unit.maxAp, unit.ap + 1);
      this.busy = false;
      this.cb.onHUDUpdate();
      this.cb.onChronicle(`Tour de ${unit.name} (${unit.ap} AP) — Choisissez une action.`);
    } else {
      // Enemy AI turn
      this.busy = true;
      this.cb.onHUDUpdate();
      setTimeout(() => this._executeEnemyTurn(next), 520);
    }
  }

  // Player executes a skill
  useHeroSkill(skillId, allyIdx = null) {
    if (this.busy || this.ended) return;
    const hero = this.getActiveHero();
    const tpl = this.getActiveHeroTemplate();
    if (!hero || !tpl) return;
    const skill = tpl.skills.find((s) => s.id === skillId);
    if (!skill) return;
    if (hero.ap < skill.cost) {
      audio.play('click');
      this.cb.onChronicle(`Pas assez d’AP pour ${skill.name} (${skill.cost} AP requis).`);
      return;
    }

    if (skill.target === 'ally' && allyIdx === null) {
      this.pendingAllyAction = { kind: 'skill', data: skill };
      this.cb.onChronicle(`Touchez le portrait d’un héros pour utiliser ${skill.name}.`);
      this.cb.onHUDUpdate();
      return;
    }

    this.pendingAllyAction = null;
    this.busy = true;
    hero.ap -= skill.cost;

    const hIdx = this.activeActor.index;
    const anim = this.heroAnims[hIdx];
    anim.lunge = 1.0;
    anim.pose = skill.target === 'self' ? 'guard' : 'atk';
    anim.poseTimer = 0.55;

    audio.play(skill.sfx || 'slash');

    const w = this._lastW || 932;
    const h = this._lastH || 430;
    const lightCritBonus = this.state.light >= 60 ? 0.1 : 0;
    const atkBuff = this._hasStatus(hero, 'buff_atk') ? 1.25 : 1.0;
    const cursePen = this._hasStatus(hero, 'curse') ? 0.72 : 1.0;

    if (skill.lightGain) {
      this.state.light = Math.min(100, this.state.light + skill.lightGain);
    }

    if (skill.target === 'self') {
      const p = this._getActorScreenPos('hero', hIdx, w, h);
      if (skill.heal) {
        hero.hp = Math.min(hero.maxHp, hero.hp + skill.heal);
        this._spawnPopup(`+${skill.heal} SOIN`, p.x, p.y - 84, '#6cf27c');
      }
      if (skill.applyStatus) {
        this._addStatus(hero, skill.applyStatus.id, skill.applyStatus.turns);
      }
      this._spawnVfx(skill.vfx || 'vfx_shield_block', p.x, p.y - 45, 1.0);
      this.cb.onChronicle(`${hero.name} utilise ${skill.name} !`);
    } else if (skill.target === 'ally') {
      const ally = this.state.party[allyIdx] || hero;
      const p = this._getActorScreenPos('hero', allyIdx, w, h);
      if (skill.heal) {
        const healAmt = ally.hp <= 0 ? Math.round(skill.heal * 0.7) : skill.heal;
        ally.hp = Math.min(ally.maxHp, ally.hp + healAmt);
        this._spawnPopup(`+${healAmt} SOIN`, p.x, p.y - 84, '#6cf27c');
      }
      if (skill.cleanse) {
        ally.statuses = ally.statuses.filter((s) => !['bleed', 'poison', 'curse'].includes(s.id));
        this._spawnPopup('PURIFIÉ', p.x, p.y - 104, '#ffe694');
      }
      this._spawnVfx(skill.vfx || 'vfx_divine_pillar', p.x, p.y - 52, 1.15, true);
      this.cb.onChronicle(`${hero.name} soigne ${ally.name} avec ${skill.name} !`);
    } else if (skill.target === 'all_allies') {
      this.state.party.forEach((ally, idx) => {
        if (ally.hp <= 0) return;
        const p = this._getActorScreenPos('hero', idx, w, h);
        if (skill.heal) {
          const crit = Math.random() < hero.crit;
          const val = Math.round(skill.heal * (crit ? 1.35 : 1.0));
          ally.hp = Math.min(ally.maxHp, ally.hp + val);
          this._spawnPopup(`+${val} SOIN`, p.x, p.y - 84, '#6cf27c', crit);
        }
        if (skill.applyStatus) {
          this._addStatus(ally, skill.applyStatus.id, skill.applyStatus.turns);
          this._spawnPopup('+ATK', p.x, p.y - 102, '#ffd878');
        }
        this._spawnVfx(skill.vfx || 'vfx_divine_pillar', p.x, p.y - 55, 1.1, true);
      });
      this.cb.onChronicle(`${hero.name} invoque ${skill.name} sur le groupe !`);
    } else {
      // Enemy or All Enemies
      const targets =
        skill.target === 'all_enemies'
          ? this.enemies.map((e, i) => ({ e, i })).filter((x) => x.e.hp > 0)
          : [{ e: this.getSelectedEnemy(), i: this.selectedEnemyIdx }].filter((x) => x.e && x.e.hp > 0);

      let logSummary = [];
      for (const { e, i } of targets) {
        const ep = this._getActorScreenPos('enemy', i, w, h);
        const effDef = skill.pierce ? 0 : this._hasStatus(e, 'armor_break') ? e.def * 0.65 : e.def;
        let critChance = hero.crit + (skill.critBonus || 0) + lightCritBonus;
        if (skill.bleedBonusCrit && this._hasStatus(e, 'bleed')) critChance += skill.bleedBonusCrit;
        const isCrit = Math.random() < critChance;

        let raw = hero.atk * (skill.power || 1.0) * atkBuff * cursePen;
        if (skill.detonateDots) {
          const dotTurns = e.statuses
            .filter((s) => s.id === 'poison' || s.id === 'bleed')
            .reduce((acc, s) => acc + s.turns, 0);
          raw += dotTurns * 14;
        }
        const variance = 0.9 + Math.random() * 0.2;
        let dmg = Math.max(5, Math.round((raw - effDef * 0.55) * variance * (isCrit ? 1.55 : 1.0)));

        e.hp = Math.max(0, e.hp - dmg);
        e.anim.hurt = 1.0;

        let sub = '';
        if (skill.applyStatus && e.hp > 0) {
          const resist = e.isBoss && skill.applyStatus.id === 'stun' ? 0.5 : 0;
          if (Math.random() < skill.applyStatus.chance - resist) {
            this._addStatus(e, skill.applyStatus.id, skill.applyStatus.turns);
            sub = STATUS_LABELS[skill.applyStatus.id]?.name.toUpperCase() || '';
          }
        }

        if (isCrit) {
          audio.play('crit');
          this._triggerShake(9, 0.26);
        } else {
          this._triggerShake(4, 0.14);
        }

        const addGlow = ['vfx_poison_cloud', 'vfx_shadow_vortex', 'vfx_shadow_tendrils', 'vfx_divine_pillar'].includes(skill.vfx);
        this._spawnVfx(skill.vfx || 'vfx_slash', ep.x, ep.y - (e.isBoss ? 86 : 52), e.isBoss ? 1.45 : 1.05, addGlow);
        this._spawnPopup(
          isCrit ? `-${dmg} CRIT!` : `-${dmg}`,
          ep.x,
          ep.y - (e.isBoss ? 128 : 82),
          isCrit ? '#ffbc42' : '#fff0d8',
          isCrit,
          sub
        );

        // Check Golgoth Phase 2 enrage
        if (e.isBoss && !e.phase2 && e.hp > 0 && e.hp <= e.maxHp * 0.5) {
          e.phase2 = true;
          e.atk = Math.round(e.atk * 1.2);
          this._addStatus(e, 'buff_atk', 99);
          audio.play('boss');
          this._triggerShake(11, 0.35);
          this._spawnPopup('FUREUR DU DÉCHU !', ep.x, ep.y - 154, '#ff4b4b', true);
        }

        logSummary.push(`${e.name} (${dmg}${isCrit ? ' CRIT!' : ''})`);
      }

      if (skill.selfHeal) {
        const hp = this._getActorScreenPos('hero', hIdx, w, h);
        hero.hp = Math.min(hero.maxHp, hero.hp + skill.selfHeal);
        this._spawnPopup(`+${skill.selfHeal} SOIN`, hp.x, hp.y - 80, '#6cf27c');
      }
      if (skill.minorPartyHeal) {
        const injured = [...this.state.party].filter((a) => a.hp > 0).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
        if (injured) {
          const idx = this.state.party.indexOf(injured);
          const ip = this._getActorScreenPos('hero', idx, w, h);
          injured.hp = Math.min(injured.maxHp, injured.hp + skill.minorPartyHeal);
          this._spawnPopup(`+${skill.minorPartyHeal}`, ip.x, ip.y - 82, '#6cf27c');
        }
      }

      this.cb.onChronicle(`${hero.name} utilise ${skill.name} sur ${logSummary.join(', ')}.`);
    }

    this.actedIds.add(this.activeActor.uid);
    this.cb.onHUDUpdate();

    setTimeout(() => {
      if (!this._checkVictoryOrDefeat()) {
        this._advanceTurn();
      }
    }, 640);
  }

  useHeroGuard() {
    if (this.busy || this.ended) return;
    const hero = this.getActiveHero();
    if (!hero) return;
    this.busy = true;
    this.pendingAllyAction = null;

    const hIdx = this.activeActor.index;
    const anim = this.heroAnims[hIdx];
    anim.pose = 'guard';
    anim.poseTimer = 0.6;
    audio.play('guard');

    this._addStatus(hero, 'guard', 2);
    hero.ap = Math.min(hero.maxAp, hero.ap + 1);
    const p = this._getActorScreenPos('hero', hIdx, this._lastW || 932, this._lastH || 430);
    this._spawnVfx('vfx_shield_block', p.x, p.y - 50, 1.0);
    this._spawnPopup('GARDE +1 AP', p.x, p.y - 84, '#6ec5ff');
    this.cb.onChronicle(`${hero.name} se met en Garde (-45% dégâts, +1 AP).`);

    this.actedIds.add(this.activeActor.uid);
    this.cb.onHUDUpdate();
    setTimeout(() => this._advanceTurn(), 540);
  }

  useCombatItem(itemId, allyIdx = null) {
    if (this.busy || this.ended) return;
    const hero = this.getActiveHero();
    if (!hero) return;
    if (!(this.state.inventory[itemId] > 0)) return;
    const item = ITEMS[itemId];
    if (!item || !item.usableCombat) return;

    if ((itemId === 'bandage' || itemId === 'potion') && allyIdx === null) {
      this.pendingAllyAction = { kind: 'item', data: item };
      this.cb.onChronicle(`Touchez un héros pour appliquer ${item.name}.`);
      this.cb.onHUDUpdate();
      return;
    }

    this.pendingAllyAction = null;
    this.busy = true;
    this.state.inventory[itemId] -= 1;

    const w = this._lastW || 932;
    const h = this._lastH || 430;

    if (itemId === 'torch') {
      this.state.light = Math.min(100, this.state.light + 35);
      audio.play('torch');
      const p = this._getActorScreenPos('hero', this.activeActor.index, w, h);
      this._spawnPopup('+35% LUMIÈRE', p.x, p.y - 88, '#ffb84d');
      this.cb.onChronicle(`${hero.name} enflamme une Torche (+35% Lumière).`);
    } else if (itemId === 'bandage') {
      const ally = this.state.party[allyIdx] || hero;
      ally.hp = Math.min(ally.maxHp, ally.hp + 22);
      ally.statuses = ally.statuses.filter((s) => s.id !== 'bleed');
      audio.play('heal');
      const p = this._getActorScreenPos('hero', allyIdx, w, h);
      this._spawnPopup('+22 PV', p.x, p.y - 84, '#6cf27c', false, 'SAIGNEMENT STOP');
      this.cb.onChronicle(`${hero.name} panse ${ally.name} (+22 PV).`);
    } else if (itemId === 'potion') {
      const ally = this.state.party[allyIdx] || hero;
      ally.hp = Math.min(ally.maxHp, ally.hp + 46);
      ally.ap = Math.min(ally.maxAp, ally.ap + 1);
      audio.play('heal');
      const p = this._getActorScreenPos('hero', allyIdx, w, h);
      this._spawnVfx('vfx_divine_pillar', p.x, p.y - 50, 1.05, true);
      this._spawnPopup('+46 PV / +1 AP', p.x, p.y - 88, '#6cf27c');
      this.cb.onChronicle(`${ally.name} boit un Élixir d’Alchimie !`);
    } else if (itemId === 'holy_censer') {
      this.state.light = Math.min(100, this.state.light + 20);
      audio.play('heal');
      this.state.party.forEach((ally, i) => {
        if (ally.hp <= 0) return;
        ally.hp = Math.min(ally.maxHp, ally.hp + 24);
        const p = this._getActorScreenPos('hero', i, w, h);
        this._spawnVfx('vfx_divine_pillar', p.x, p.y - 52, 1.0, true);
        this._spawnPopup('+24 SOIN', p.x, p.y - 82, '#6cf27c');
      });
      this.cb.onChronicle(`${hero.name} brûle de l’Encens Sacré (+24 PV au groupe, +20% Lumière).`);
    } else if (itemId === 'plague_bomb') {
      audio.play('poison');
      this._triggerShake(7, 0.22);
      this.enemies.forEach((e, i) => {
        if (e.hp <= 0) return;
        e.hp = Math.max(0, e.hp - 26);
        e.anim.hurt = 1.0;
        this._addStatus(e, 'poison', 3);
        const ep = this._getActorScreenPos('enemy', i, w, h);
        this._spawnVfx('vfx_poison_cloud', ep.x, ep.y - 54, 1.25, true);
        this._spawnPopup('-26', ep.x, ep.y - 88, '#72ef62', false, 'POISON');
      });
      this.cb.onChronicle(`${hero.name} lance une Bombe de Peste sur tous les ennemis !`);
    }

    this.actedIds.add(this.activeActor.uid);
    this.cb.onHUDUpdate();
    setTimeout(() => {
      if (!this._checkVictoryOrDefeat()) {
        this._advanceTurn();
      }
    }, 620);
  }

  attemptFlee() {
    if (this.busy || this.ended) return;
    if (this.enemies.some((e) => e.isBoss)) {
      audio.play('boss');
      this.cb.onChronicle('Impossible de fuir devant Golgoth le Déchu !');
      return;
    }
    audio.play('step');
    this.ended = true;
    this.cb.onCombatEnd({ outcome: 'flee' });
  }

  handleAllyPortraitTap(idx) {
    if (!this.pendingAllyAction) return false;
    const action = this.pendingAllyAction;
    if (action.kind === 'skill') {
      this.useHeroSkill(action.data.id, idx);
    } else if (action.kind === 'item') {
      this.useCombatItem(action.data.id, idx);
    }
    return true;
  }

  handleCanvasTap(sx, sy, w, h) {
    if (this.ended) return;
    // Allow tapping any alive enemy to switch target
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.hp <= 0) continue;
      const p = this._getActorScreenPos('enemy', i, w, h);
      const rad = e.isBoss ? 82 : 54;
      if (Math.hypot(sx - p.x, sy - (p.y - rad * 0.65)) < rad) {
        this.selectedEnemyIdx = i;
        audio.play('click');
        this.cb.onHUDUpdate();
        return;
      }
    }
    // Also allow tapping ally sprite directly if pending ally heal
    if (this.pendingAllyAction) {
      for (let i = 0; i < this.state.party.length; i++) {
        const p = this._getActorScreenPos('hero', i, w, h);
        if (Math.hypot(sx - p.x, sy - (p.y - 46)) < 44) {
          this.handleAllyPortraitTap(i);
          return;
        }
      }
    }
  }

  _executeEnemyTurn(actor) {
    if (this.ended) return;
    const enemy = actor.ref;
    const move = enemy.nextMove || this._pickEnemyMove(enemy);
    const aliveHeroes = this.state.party.map((h, i) => ({ h, i })).filter((x) => x.h.hp > 0);
    if (aliveHeroes.length === 0) {
      this._checkVictoryOrDefeat();
      return;
    }

    enemy.anim.lunge = 1.0;
    enemy.anim.pose = 'atk';
    enemy.anim.poseTimer = 0.55;
    audio.play(move.sfx || 'slash');

    const w = this._lastW || 932;
    const h = this._lastH || 430;

    // Darkness increases enemy damage!
    const darkMult = this.state.light < 25 ? 1.25 : this.state.light < 60 ? 1.1 : 1.0;
    const curseMult = this._hasStatus(enemy, 'curse') ? 0.7 : 1.0;

    let targets;
    if (move.aoe) {
      targets = aliveHeroes;
    } else {
      // Guarding heroes (Aldric) draw aggro 70% of the time!
      const guards = aliveHeroes.filter((x) => this._hasStatus(x.h, 'guard'));
      if (guards.length > 0 && Math.random() < 0.72) {
        targets = [guards[0]];
      } else {
        targets = [aliveHeroes[Math.floor(Math.random() * aliveHeroes.length)]];
      }
    }

    if (move.lightDrain) {
      this.state.light = Math.max(0, this.state.light - move.lightDrain);
    }

    const hitLogs = [];
    for (const { h: hero, i } of targets) {
      const hpPos = this._getActorScreenPos('hero', i, w, h);
      const guarding = this._hasStatus(hero, 'guard');
      const broken = this._hasStatus(hero, 'armor_break');
      const effDef = broken ? hero.def * 0.6 : hero.def;
      const isCrit = Math.random() < (this.state.light < 25 ? 0.18 : 0.08);

      let dmg = Math.max(
        4,
        Math.round((enemy.atk * move.power * darkMult * curseMult - effDef * 0.5) * (0.9 + Math.random() * 0.2) * (isCrit ? 1.45 : 1.0))
      );
      if (guarding) dmg = Math.max(2, Math.round(dmg * 0.55));

      hero.hp = Math.max(0, hero.hp - dmg);
      this.heroAnims[i].hurt = 1.0;

      let sub = guarding ? 'PARÉ' : '';
      if (move.status && hero.hp > 0 && Math.random() < move.status.chance) {
        this._addStatus(hero, move.status.id, move.status.turns);
        sub = STATUS_LABELS[move.status.id]?.name.toUpperCase() || sub;
      }

      this._triggerShake(isCrit ? 8 : 5, 0.2);
      const addGlow = ['vfx_poison_cloud', 'vfx_shadow_vortex', 'vfx_shadow_tendrils'].includes(move.vfx);
      this._spawnVfx(guarding ? 'vfx_shield_block' : (move.vfx || 'vfx_slash'), hpPos.x, hpPos.y - 46, 0.95, addGlow);
      this._spawnPopup(
        isCrit ? `-${dmg} CRIT!` : `-${dmg}`,
        hpPos.x,
        hpPos.y - 84,
        isCrit ? '#ff5944' : '#ffb9a6',
        isCrit,
        sub
      );
      hitLogs.push(`${hero.name} (-${dmg})`);
    }

    // Telegraph next move for strategic play
    enemy.nextMove = this._pickEnemyMove(enemy);

    this.cb.onChronicle(`${enemy.name} lance ${move.name} sur ${hitLogs.join(', ')} !`);
    this.actedIds.add(actor.uid);
    this.cb.onHUDUpdate();

    setTimeout(() => {
      if (!this._checkVictoryOrDefeat()) {
        this._advanceTurn();
      }
    }, 760);
  }

  _checkVictoryOrDefeat() {
    if (this.ended) return true;
    const enemiesAlive = this.enemies.some((e) => e.hp > 0);
    const heroesAlive = this.state.party.some((h) => h.hp > 0);

    if (!enemiesAlive) {
      this.ended = true;
      audio.play('victory');
      const totalShards =
        (this.encounter.rewardShards || 0) +
        Math.round(
          this.enemies.reduce((s, e) => s + e.shards, 0) * (this.state.light < 25 ? 1.5 : this.state.light < 60 ? 1.2 : 1.0)
        );
      setTimeout(() => {
        this.cb.onCombatEnd({ outcome: 'victory', shards: totalShards });
      }, 650);
      return true;
    }

    if (!heroesAlive) {
      this.ended = true;
      audio.play('boss');
      setTimeout(() => {
        this.cb.onCombatEnd({ outcome: 'defeat' });
      }, 750);
      return true;
    }
    return false;
  }

  update(dt) {
    this.time += dt;
    if (this.shakeTime > 0) this.shakeTime = Math.max(0, this.shakeTime - dt);

    for (const a of this.heroAnims) {
      a.lunge = Math.max(0, a.lunge - dt * 3.4);
      a.hurt = Math.max(0, a.hurt - dt * 3.2);
      if (a.poseTimer > 0) {
        a.poseTimer -= dt;
        if (a.poseTimer <= 0) a.pose = 'idle';
      }
    }
    for (const e of this.enemies) {
      e.anim.lunge = Math.max(0, e.anim.lunge - dt * 3.2);
      e.anim.hurt = Math.max(0, e.anim.hurt - dt * 3.2);
      if (e.anim.poseTimer > 0) {
        e.anim.poseTimer -= dt;
        if (e.anim.poseTimer <= 0) e.anim.pose = 'idle';
      }
    }

    for (const v of this.vfxList) v.life -= dt;
    this.vfxList = this.vfxList.filter((v) => v.life > 0);

    for (const p of this.popups) {
      p.life -= dt;
      p.y -= 28 * dt;
    }
    this.popups = this.popups.filter((p) => p.life > 0);

    for (const em of this.embers) {
      em.x += em.vx * dt;
      em.y += em.vy * dt;
      if (em.x < -10) em.x = (this._lastW || 932) + 10;
      if (em.y < -10) em.y = (this._lastH || 430) * 0.78;
    }
  }

  render(ctx, w, h) {
    this._lastW = w;
    this._lastH = h;
    ctx.save();

    // Camera screen shake
    if (this.shakeTime > 0) {
      const mag = this.shakeMag * (this.shakeTime / 0.25);
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 1.4);
    }

    this._renderArenaBackdrop(ctx, w, h);

    // Render 4 Heroes on Left with real frame-by-frame Idle / Attack / Hurt animations
    const activeHeroIdx = this.activeActor && this.activeActor.side === 'hero' ? this.activeActor.index : -1;
    this.state.party.forEach((hero, i) => {
      const pos = this._getActorScreenPos('hero', i, w, h);
      const anim = this.heroAnims[i];
      const lungeX = anim.lunge * 28;
      const hurtX = anim.hurt > 0 ? Math.sin(anim.hurt * 28) * 5 : 0;
      const x = pos.x + lungeX + hurtX;
      const y = pos.y;

      // Active hero radiant golden ring on floor
      if (i === activeHeroIdx && hero.hp > 0) {
        const pulse = 0.8 + Math.sin(this.time * 6) * 0.2;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 212, 118, ${pulse})`;
        ctx.fillStyle = 'rgba(255, 195, 92, 0.18)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(x, y + 4, 34, 11, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.fillStyle = 'rgba(0,0,0,0.52)';
        ctx.beginPath();
        ctx.ellipse(x, y + 4, 28, 9, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Determine current animation state & frame index
      let act = 'idle';
      let fIdx = Math.floor(this.time * 4.8 + i * 1.3);
      if (anim.pose === 'atk' && anim.poseTimer > 0) {
        act = 'attack';
        const meta = getAnimMeta(hero.id, 'attack');
        const prog = 1 - anim.poseTimer / 0.55;
        fIdx = Math.min((meta?.frames || 5) - 1, Math.floor(prog * (meta?.frames || 5)));
      } else if (anim.hurt > 0.05) {
        act = 'hurt';
        const meta = getAnimMeta(hero.id, 'hurt');
        const prog = 1 - anim.hurt;
        fIdx = Math.min((meta?.frames || 3) - 1, Math.floor(prog * (meta?.frames || 3)));
      }

      const targetH = Math.round(h * (hero.id === 'knight' ? 0.28 : 0.265));
      ctx.save();
      if (hero.hp <= 0) ctx.globalAlpha = 0.28;
      if (anim.hurt > 0.45) ctx.filter = 'brightness(1.65) saturate(1.35)';
      const drawn = drawAnimFrame(ctx, hero.id, act, fIdx, x, y + 5, targetH, false);
      if (!drawn) {
        const sp = getSprite(hero.combatIdle);
        if (sp) {
          const sc = targetH / sp.height;
          ctx.drawImage(sp, x - sp.width * sc * 0.5, y - targetH + 8, sp.width * sc, targetH);
        }
      }
      ctx.restore();

      if (hero.hp > 0) {
        this._drawUnitBars(ctx, x, y + 14, 54, hero.hp / hero.maxHp, hero.ap / hero.maxAp, hero.statuses, false);
      }
    });

    // Render Enemies on Right with real frame-by-frame Idle / Attack / Hurt animations (flipped left!)
    const enemyDrawOrder = this.enemies.map((e, i) => ({ e, i })).sort((a, b) => (a.e.isBoss ? -1 : 1));
    for (const { e, i } of enemyDrawOrder) {
      if (e.hp <= 0) continue;
      const pos = this._getActorScreenPos('enemy', i, w, h);
      const anim = e.anim;
      const lungeX = -anim.lunge * 32;
      const hurtX = anim.hurt > 0 ? Math.sin(anim.hurt * 30) * 6 : 0;
      const x = pos.x + lungeX + hurtX;
      const y = pos.y;
      const isSelected = i === this.selectedEnemyIdx;

      if (isSelected) {
        const pulse = 0.8 + Math.sin(this.time * 7) * 0.2;
        ctx.save();
        ctx.strokeStyle = `rgba(245, 86, 68, ${pulse})`;
        ctx.fillStyle = 'rgba(215, 45, 40, 0.22)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.ellipse(x, y + 5, e.isBoss ? 64 : 38, e.isBoss ? 18 : 11, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.beginPath();
        ctx.ellipse(x, y + 5, e.isBoss ? 58 : 32, e.isBoss ? 15 : 9, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      let act = 'idle';
      let fIdx = Math.floor(this.time * 4.5 + i * 1.7);
      if (anim.pose === 'atk' && anim.poseTimer > 0) {
        act = 'attack';
        const meta = getAnimMeta(e.tplId, 'attack');
        const prog = 1 - anim.poseTimer / 0.55;
        fIdx = Math.min((meta?.frames || 5) - 1, Math.floor(prog * (meta?.frames || 5)));
      } else if (anim.hurt > 0.05) {
        act = 'hurt';
        const meta = getAnimMeta(e.tplId, 'hurt');
        const prog = 1 - anim.hurt;
        fIdx = Math.min((meta?.frames || 3) - 1, Math.floor(prog * (meta?.frames || 3)));
      }

      const targetH = e.isBoss ? h * 0.48 : e.isElite ? h * 0.34 : e.tplId === 'hound' ? h * 0.23 : h * 0.29;
      ctx.save();
      if (anim.hurt > 0.45) ctx.filter = 'brightness(1.75) saturate(1.4)';
      // Flip horizontally so right-facing animation strips face LEFT toward our heroes!
      const drawn = drawAnimFrame(ctx, e.tplId, act, fIdx, x, y + 6, targetH, true);
      if (!drawn) {
        const sp = getSprite(e.spriteIdle);
        if (sp) {
          const sc = targetH / sp.height;
          ctx.drawImage(sp, x - sp.width * sc * 0.5, y - targetH + 10, sp.width * sc, targetH);
        }
      }
      ctx.restore();

      this._drawUnitBars(ctx, x, y + 14, e.isBoss ? 88 : 56, e.hp / e.maxHp, null, e.statuses, true);
    }

    // Sprite VFX overlays
    for (const v of this.vfxList) {
      const sp = getSprite(v.sprite);
      if (!sp) continue;
      const t = v.life / v.maxLife;
      ctx.save();
      ctx.globalAlpha = Math.min(1, t * 1.45);
      if (v.additive) ctx.globalCompositeOperation = 'lighter';
      const sc = v.scale * (0.9 + (1 - t) * 0.35);
      const dw = sp.width * sc;
      const dh = sp.height * sc;
      ctx.drawImage(sp, v.x - dw * 0.5, v.y - dh * 0.5, dw, dh);
      ctx.restore();
    }

    // Floating Damage & Crit Popups
    for (const p of this.popups) {
      const alpha = Math.min(1, (p.life / p.maxLife) * 1.6);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.font = p.isCrit ? '900 26px Cinzel, serif' : '800 18px Cinzel, serif';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#120808';
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);

      if (p.subtext) {
        ctx.font = '700 10px Inter, sans-serif';
        ctx.lineWidth = 3;
        ctx.strokeText(p.subtext, p.x, p.y + 15);
        ctx.fillStyle = '#f5d7b0';
        ctx.fillText(p.subtext, p.x, p.y + 15);
      }
      ctx.restore();
    }

    // Floating crimson embers
    for (const em of this.embers) {
      ctx.fillStyle = `rgba(255, 138, 58, ${em.a})`;
      ctx.beginPath();
      ctx.arc(em.x, em.y, em.r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  _drawUnitBars(ctx, cx, y, barW, hpRatio, apRatio, statuses, isEnemy) {
    const x = cx - barW * 0.5;
    ctx.fillStyle = '#0c0809';
    ctx.fillRect(x - 1, y - 1, barW + 2, 7);
    ctx.fillStyle = isEnemy ? '#c92a2a' : '#c62e29';
    ctx.fillRect(x, y, Math.max(0, barW * hpRatio), 5);
    ctx.strokeStyle = '#5a4536';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 1, y - 1, barW + 2, 7);

    if (apRatio !== null) {
      ctx.fillStyle = '#0a090c';
      ctx.fillRect(x - 1, y + 7, barW + 2, 4);
      ctx.fillStyle = '#389ee0';
      ctx.fillRect(x, y + 8, Math.max(0, barW * apRatio), 2.5);
    }

    if (statuses.length > 0) {
      const sy = apRatio !== null ? y + 14 : y + 9;
      statuses.slice(0, 4).forEach((st, idx) => {
        const meta = STATUS_LABELS[st.id] || { short: '?', color: '#666' };
        const px = x + idx * 13;
        ctx.fillStyle = meta.color;
        ctx.fillRect(px, sy, 11, 11);
        ctx.strokeStyle = '#000';
        ctx.strokeRect(px, sy, 11, 11);
        ctx.fillStyle = '#fff';
        ctx.font = '800 8px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(meta.short, px + 5.5, sy + 8.5);
      });
    }
  }

  _renderArenaBackdrop(ctx, w, h) {
    const floorTop = h * 0.57;

    // 1. Dramatic Gothic Twilight Sky
    const sky = ctx.createLinearGradient(0, 0, 0, floorTop);
    if (this.theme === 'cemetery') {
      sky.addColorStop(0, '#101620');
      sky.addColorStop(0.55, '#242230');
      sky.addColorStop(1, '#341c24');
    } else if (this.theme === 'street' || this.theme === 'plaza') {
      sky.addColorStop(0, '#1a0e13');
      sky.addColorStop(0.55, '#4b201e');
      sky.addColorStop(1, '#261416');
    } else {
      sky.addColorStop(0, '#1e0b0f');
      sky.addColorStop(0.5, '#68221e');
      sky.addColorStop(1, '#2d1414');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, floorTop + 10);

    // 2. Distant gothic city silhouettes
    ctx.fillStyle = '#150f13';
    ctx.beginPath();
    ctx.moveTo(0, floorTop);
    ctx.lineTo(0, floorTop * 0.32);
    ctx.lineTo(w * 0.12, floorTop * 0.18);
    ctx.lineTo(w * 0.24, floorTop * 0.42);
    ctx.lineTo(w * 0.38, floorTop * 0.28);
    ctx.lineTo(w * 0.52, floorTop * 0.44);
    ctx.lineTo(w * 0.68, floorTop * 0.22);
    ctx.lineTo(w * 0.84, floorTop * 0.34);
    ctx.lineTo(w, floorTop * 0.2);
    ctx.lineTo(w, floorTop);
    ctx.closePath();
    ctx.fill();

    // 3. Perspective Stone Arena Floor (grounded flush underneath the back wall!)
    const floorGrad = ctx.createLinearGradient(0, floorTop, 0, h);
    floorGrad.addColorStop(0, '#27201e');
    floorGrad.addColorStop(0.45, '#392f2b');
    floorGrad.addColorStop(1, '#161211');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, floorTop, w, h - floorTop);

    // Grounded sidewalk curb strip across the back of the floor
    ctx.fillStyle = '#1f1918';
    ctx.fillRect(0, floorTop - 4, w, 10);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, floorTop + 5, w, 5);

    ctx.strokeStyle = 'rgba(12, 9, 9, 0.55)';
    ctx.lineWidth = 1.2;
    for (let r = 0; r < 5; r++) {
      const ry = floorTop + 8 + r * r * 6 + r * 11;
      ctx.beginPath();
      ctx.moveTo(0, ry);
      ctx.lineTo(w, ry);
      ctx.stroke();
    }
    for (let c = -6; c <= 6; c++) {
      ctx.beginPath();
      ctx.moveTo(w * 0.5 + c * 62, floorTop + 4);
      ctx.lineTo(w * 0.5 + c * 145, h);
      ctx.stroke();
    }

    // Helper: draw grounded sprite flush with baseY + optional contact shadow
    const drawGrounded = (name, cx, baseY, scale, alpha = 1, shadow = false) => {
      const sp = getSprite(name);
      if (!sp) return null;
      const dw = sp.width * scale;
      const dh = sp.height * scale;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (shadow) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.beginPath();
        ctx.ellipse(cx, baseY + 2, dw * 0.42, 7, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.drawImage(sp, cx - dw * 0.5, baseY - dh, dw, dh);
      ctx.restore();
      return { dw, dh };
    };

    const s = Math.min(1.12, h / 390);
    const wallY = floorTop + 4;

    if (this.theme === 'street') {
      // Snapped continuous modular gothic town facade! (Zero floating objects!)
      const wallScale = s * 1.15;
      const wallH = 100 * wallScale;
      const modules = [
        'mod_wall_left', 'mod_wall_window', 'mod_wall_door', 'mod_wall_window',
        'mod_wall_right', 'mod_ruin_left', 'mod_ruin_mid', 'mod_wall_window', 'mod_wall_right',
      ];
      let curX = 0;
      modules.forEach((m, idx) => {
        const sp = getSprite(m);
        if (!sp) return;
        const dw = sp.width * wallScale;
        const dh = sp.height * wallScale;
        ctx.drawImage(sp, curX - 2, wallY - dh, dw + 4, dh);
        // Snap slate roof seamlessly on top of intact facade modules!
        if (idx <= 4) {
          const rName = idx === 0 ? 'mod_roof_left' : idx === 4 ? 'mod_roof_right' : 'mod_roof_mid';
          const rsp = getSprite(rName);
          if (rsp) {
            const rw = rsp.width * wallScale * 0.85;
            const rh = rsp.height * wallScale * 0.85;
            ctx.drawImage(rsp, curX + dw * 0.5 - rw * 0.5, wallY - wallH - rh + 12, rw, rh);
          }
        }
        curX += dw - 3;
      });
      // Street lamps & grounded props flush on curb
      drawGrounded('dec_street_lamp', w * 0.24, wallY + 6, s * 0.85, 0.96, true);
      drawGrounded('dec_street_lamp', w * 0.76, wallY + 6, s * 0.85, 0.96, true);
      drawGrounded('combat_brazier_2', w * 0.5, wallY + 10, s * 0.72, 0.96, true);
    } else if (this.theme === 'docks' || this.theme === 'plaza') {
      // Industrial Harbor & Infected Docks arena (IMG_7084)
      drawGrounded('ind_factory', w * 0.14, wallY + 4, s * 1.15, 0.94);
      drawGrounded('ind_chimney', w * 0.28, wallY + 2, s * 1.15, 0.92);
      drawGrounded('ind_pipes', w * 0.44, wallY + 4, s * 1.1, 0.9);
      drawGrounded('ind_warehouse', w * 0.64, wallY + 4, s * 1.15, 0.94);
      drawGrounded('ind_crane', w * 0.86, wallY + 6, s * 1.12, 0.95);
      drawGrounded('ind_toxic_barrels', w * 0.35, wallY + 12, s * 0.85, 0.96, true);
      drawGrounded('ind_signpost', w * 0.76, wallY + 10, s * 0.85, 0.96, true);
      drawGrounded('cat_brazier', w * 0.52, wallY + 12, s * 0.82, 0.96, true);
    } else if (this.theme === 'cemetery') {
      // Continuous wrought-iron cemetery fence + 3D Mausoleum center + Weeping Angel & Knight statues
      const fs = s * 1.15;
      drawGrounded('mod_fence_left', w * 0.08, wallY, fs, 0.9);
      drawGrounded('mod_fence_mid', w * 0.22, wallY, fs, 0.9);
      drawGrounded('mod_fence_mid', w * 0.78, wallY, fs, 0.9);
      drawGrounded('mod_fence_gate', w * 0.92, wallY, fs, 0.9);
      drawGrounded('cat_mausoleum', w * 0.5, wallY + 4, s * 1.25, 0.96);
      drawGrounded('cat_statue_angel', w * 0.33, wallY + 8, s * 0.9, 0.94, true);
      drawGrounded('cat_statue_knight', w * 0.67, wallY + 8, s * 0.9, 0.94, true);
      drawGrounded('cat_brazier', w * 0.14, wallY + 12, s * 0.85, 0.96, true);
      drawGrounded('cat_brazier', w * 0.86, wallY + 12, s * 0.85, 0.96, true);
    } else {
      // Monumental Symmetrical Gothic Cathedral Chancel (Rose window, vaulted pillars, organ, altar, pulpit)
      const ws = s * 1.15;
      drawGrounded('mod_arcade', w * 0.16, wallY, ws * 1.35, 0.88);
      drawGrounded('mod_arcade', w * 0.84, wallY, ws * 1.35, 0.88);
      drawGrounded('mod_buttress_l', w * 0.31, wallY, ws * 1.35, 0.9);
      drawGrounded('mod_buttress_r', w * 0.69, wallY, ws * 1.35, 0.9);
      drawGrounded('combat_stained_glass', w * 0.5, wallY - 12 * s, s * 1.55, 0.92);
      drawGrounded('cat_organ', w * 0.13, wallY + 6, s * 1.05, 0.95, true);
      drawGrounded('cat_altar', w * 0.5, wallY + 10, s * 1.05, 0.97, true);
      drawGrounded('cat_pulpit', w * 0.87, wallY + 6, s * 1.0, 0.95, true);
      drawGrounded('cat_brazier', w * 0.28, wallY + 12, s * 0.88, 0.96, true);
      drawGrounded('cat_brazier', w * 0.72, wallY + 12, s * 0.88, 0.96, true);
    }

    // 5. Warm firelight flicker glow & dark atmospheric vignette
    const flick = 0.92 + Math.sin(this.time * 9) * 0.08;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const warm = ctx.createRadialGradient(w * 0.5, floorTop, 20, w * 0.5, floorTop, w * 0.5 * flick);
    warm.addColorStop(0, 'rgba(255, 136, 54, 0.18)');
    warm.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    const edgeVig = ctx.createRadialGradient(w * 0.5, h * 0.46, w * 0.28, w * 0.5, h * 0.46, w * 0.66);
    edgeVig.addColorStop(0, 'rgba(0,0,0,0)');
    edgeVig.addColorStop(1, 'rgba(6, 4, 5, 0.58)');
    ctx.fillStyle = edgeVig;
    ctx.fillRect(0, 0, w, h);
  }
}
