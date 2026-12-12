// Isometric Exploration Engine — Tap-to-move A* pathfinding, 4-hero party formation,
// depth-sorted gothic buildings & props, dynamic torchlight, ash particles, and live minimap

import { ZONES } from '../data/zones.js';
import { getSprite } from './assets.js';
import { audio } from './audio.js';

const TILE_W = 112;
const TILE_H = 56;

export class ExploreEngine {
  constructor(state, callbacks) {
    this.state = state;
    this.cb = callbacks; // { onInteract(entity), onHUDUpdate(), onToast(msg) }

    this.partyTrails = [];
    this.path = [];
    this.pendingEntity = null;
    this.nearEntity = null;
    this.facingBack = false;
    this.stepTimer = 0;
    this.time = 0;

    // Smooth world position of party leader (Aldric)
    this.pos = { x: state.playerPos.x, y: state.playerPos.y };
    this.cam = { x: 0, y: 0, initialized: false };

    // Followers follow smoothly behind leader
    this.followers = [
      { x: this.pos.x - 0.55, y: this.pos.y + 0.35, back: false },
      { x: this.pos.x + 0.15, y: this.pos.y + 0.72, back: false },
      { x: this.pos.x - 0.85, y: this.pos.y + 0.85, back: false },
    ];

    // Atmospheric floating ash & ember particles
    this.particles = Array.from({ length: 34 }, () => ({
      x: Math.random() * 1000,
      y: Math.random() * 500,
      vx: -6 - Math.random() * 14,
      vy: -8 - Math.random() * 14,
      size: 1.2 + Math.random() * 2.2,
      alpha: 0.25 + Math.random() * 0.55,
      ember: Math.random() < 0.32,
    }));

    this.resetForZone(state.zoneId, state.playerPos);
  }

  getZone() {
    return ZONES[this.state.zoneId];
  }

  resetForZone(zoneId, spawn) {
    this.state.zoneId = zoneId;
    const zone = ZONES[zoneId];
    const p = spawn || zone.spawn;
    this.pos = { x: p.x, y: p.y };
    this.state.playerPos = { x: p.x, y: p.y };
    this.path = [];
    this.pendingEntity = null;
    this.cam.initialized = false;

    const offsets = [
      { dx: -0.5, dy: 0.32 },
      { dx: 0.15, dy: 0.65 },
      { dx: -0.78, dy: 0.78 },
    ];
    this.followers = offsets.map((o) => ({
      x: Math.max(0.5, Math.min(zone.width - 1.5, p.x + o.dx)),
      y: Math.max(0.5, Math.min(zone.height - 1.5, p.y + o.dy)),
      back: false,
    }));
    this._updateNearbyEntity();
  }

  isoToScreen(gx, gy) {
    return {
      x: (gx - gy) * (TILE_W * 0.5),
      y: (gx + gy) * (TILE_H * 0.5),
    };
  }

  screenToIso(sx, sy, canvasW, canvasH) {
    const wx = sx - canvasW * 0.5 + this.cam.x;
    const wy = sy - (canvasH * 0.44) + this.cam.y;
    const gx = (wx / (TILE_W * 0.5) + wy / (TILE_H * 0.5)) * 0.5;
    const gy = (wy / (TILE_H * 0.5) - wx / (TILE_W * 0.5)) * 0.5;
    return { x: gx, y: gy };
  }

  isWalkable(gx, gy) {
    const zone = this.getZone();
    if (gx < 0 || gy < 0 || gx >= zone.width || gy >= zone.height) return false;
    if (zone.grid[gy][gx] === 0) return false;
    // Check blocking props
    for (const pr of zone.props) {
      if (pr.blocking && pr.gridX === gx && pr.gridY === gy) return false;
    }
    return true;
  }

  getActiveEntities() {
    const zone = this.getZone();
    return zone.entities.filter((e) => {
      if (e.type === 'loot' && this.state.lootedIds.includes(e.id)) return false;
      if ((e.type === 'enemy' || e.type === 'boss') && this.state.defeatedIds.includes(e.id)) return false;
      return true;
    });
  }

  // A* Pathfinding on 8-directional / 4-directional grid
  findPath(startX, startY, goalX, goalY) {
    const sx = Math.round(startX);
    const sy = Math.round(startY);
    let gx = Math.round(goalX);
    let gy = Math.round(goalY);

    if (!this.isWalkable(gx, gy)) {
      // Find nearest walkable neighbor to tapped tile
      let best = null;
      let bestD = Infinity;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = gx + dx;
          const ny = gy + dy;
          if (this.isWalkable(nx, ny)) {
            const d = Math.hypot(nx - startX, ny - startY);
            if (d < bestD) {
              bestD = d;
              best = { x: nx, y: ny };
            }
          }
        }
      }
      if (!best) return [];
      gx = best.x;
      gy = best.y;
    }

    if (sx === gx && sy === gy) return [];

    const key = (x, y) => `${x},${y}`;
    const open = [{ x: sx, y: sy, g: 0, f: Math.abs(gx - sx) + Math.abs(gy - sy) }];
    const cameFrom = new Map();
    const gScore = new Map([[key(sx, sy), 0]]);
    const closed = new Set();

    const dirs = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, 1.4], [-1, 1, 1.4], [1, -1, 1.4], [-1, -1, 1.4],
    ];

    while (open.length > 0) {
      open.sort((a, b) => a.f - b.f);
      const cur = open.shift();
      const ck = key(cur.x, cur.y);
      if (cur.x === gx && cur.y === gy) {
        const res = [];
        let k = ck;
        let node = cur;
        while (cameFrom.has(k)) {
          res.unshift({ x: node.x, y: node.y });
          node = cameFrom.get(k);
          k = key(node.x, node.y);
        }
        return res;
      }
      closed.add(ck);

      for (const [dx, dy, cost] of dirs) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        const nk = key(nx, ny);
        if (closed.has(nk) || !this.isWalkable(nx, ny)) continue;
        // Prevent diagonal corner-cutting
        if (dx !== 0 && dy !== 0 && (!this.isWalkable(cur.x + dx, cur.y) || !this.isWalkable(cur.x, cur.y + dy))) {
          continue;
        }
        const ng = cur.g + cost;
        if (ng < (gScore.get(nk) ?? Infinity)) {
          cameFrom.set(nk, cur);
          gScore.set(nk, ng);
          open.push({ x: nx, y: ny, g: ng, f: ng + Math.hypot(gx - nx, gy - ny) });
        }
      }
    }
    return [];
  }

  handleTap(screenX, screenY, canvasW, canvasH) {
    audio.unlock();
    const entities = this.getActiveEntities();

    // 1. Check if user tapped directly on an interactive entity (generous iPhone touch radius)
    let tappedEntity = null;
    let bestDist = 48;
    for (const ent of entities) {
      const iso = this.isoToScreen(ent.x, ent.y);
      const ex = iso.x - this.cam.x + canvasW * 0.5;
      const ey = iso.y - this.cam.y + canvasH * 0.44 - 16;
      const d = Math.hypot(screenX - ex, screenY - ey);
      if (d < bestDist) {
        bestDist = d;
        tappedEntity = ent;
      }
    }

    if (tappedEntity) {
      audio.play('click');
      const dTiles = Math.hypot(this.pos.x - tappedEntity.x, this.pos.y - tappedEntity.y);
      if (dTiles <= 1.55) {
        this.path = [];
        this.pendingEntity = null;
        this.cb.onInteract(tappedEntity);
        return;
      }
      this.pendingEntity = tappedEntity;
      this.path = this.findPath(this.pos.x, this.pos.y, tappedEntity.x, tappedEntity.y);
      if (this.path.length === 0) {
        // Fallback: already adjacent or blocked
        this.cb.onInteract(tappedEntity);
        this.pendingEntity = null;
      }
      return;
    }

    // 2. Otherwise tap-to-move on isometric grid
    const isoCoords = this.screenToIso(screenX, screenY, canvasW, canvasH);
    const tx = Math.round(isoCoords.x);
    const ty = Math.round(isoCoords.y);
    const newPath = this.findPath(this.pos.x, this.pos.y, tx, ty);
    if (newPath.length > 0) {
      audio.play('click');
      this.pendingEntity = null;
      this.path = newPath;
    }
  }

  triggerNearbyInteraction() {
    if (this.nearEntity) {
      audio.play('click');
      this.cb.onInteract(this.nearEntity);
    }
  }

  update(dt, canvasW, canvasH) {
    this.time += dt;

    // Move along A* path
    if (this.path.length > 0) {
      const next = this.path[0];
      const dx = next.x - this.pos.x;
      const dy = next.y - this.pos.y;
      const dist = Math.hypot(dx, dy);
      const speed = 3.4; // tiles/sec

      if (dist < 0.08) {
        this.pos.x = next.x;
        this.pos.y = next.y;
        this.path.shift();
        this.state.playerPos = { x: Math.round(this.pos.x), y: Math.round(this.pos.y) };

        // Slowly dim torchlight as party explores (except safe Rue Basse merchant corner)
        if (this.state.light > 0) {
          this.state.light = Math.max(0, +(this.state.light - 0.55).toFixed(1));
          this.cb.onHUDUpdate();
        }
      } else {
        const vx = (dx / dist) * speed * dt;
        const vy = (dy / dist) * speed * dt;
        this.pos.x += vx;
        this.pos.y += vy;
        // Isometric facing: moving up-left/up-right (dx + dy < 0) shows back sprite
        this.facingBack = dx + dy < -0.05;

        this.stepTimer -= dt;
        if (this.stepTimer <= 0) {
          audio.play('step');
          this.stepTimer = 0.28;
        }
      }

      // Check if close enough to pending entity or aggro enemy
      if (this.pendingEntity) {
        const dp = Math.hypot(this.pos.x - this.pendingEntity.x, this.pos.y - this.pendingEntity.y);
        if (dp <= 1.25) {
          const ent = this.pendingEntity;
          this.pendingEntity = null;
          this.path = [];
          this.cb.onInteract(ent);
          return;
        }
      }

      // Check proximity trigger for enemies (ambush if walking right into them)
      for (const ent of this.getActiveEntities()) {
        if ((ent.type === 'enemy' || ent.type === 'boss') && Math.hypot(this.pos.x - ent.x, this.pos.y - ent.y) < 0.95) {
          this.path = [];
          this.pendingEntity = null;
          this.cb.onInteract(ent);
          return;
        }
      }
    }

    // Update 3 followers smoothly in tight tactical trail
    const targets = [
      { x: this.pos.x - 0.52, y: this.pos.y + 0.32 },
      { x: this.pos.x + 0.16, y: this.pos.y + 0.66 },
      { x: this.pos.x - 0.76, y: this.pos.y + 0.82 },
    ];
    for (let i = 0; i < this.followers.length; i++) {
      const f = this.followers[i];
      const t = targets[i];
      const dx = t.x - f.x;
      const dy = t.y - f.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.08) {
        const step = Math.min(d, 3.15 * dt);
        f.x += (dx / d) * step;
        f.y += (dy / d) * step;
        f.back = dx + dy < -0.05;
      } else {
        f.back = this.facingBack;
      }
    }

    // Smooth camera follow
    const leaderIso = this.isoToScreen(this.pos.x, this.pos.y);
    if (!this.cam.initialized) {
      this.cam.x = leaderIso.x;
      this.cam.y = leaderIso.y;
      this.cam.initialized = true;
    } else {
      const lerp = 1 - Math.exp(-7 * dt);
      this.cam.x += (leaderIso.x - this.cam.x) * lerp;
      this.cam.y += (leaderIso.y - this.cam.y) * lerp;
    }

    // Update ash/ember particles
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.x < -10) p.x = canvasW + 10;
      if (p.y < -10) p.y = canvasH + 10;
    }

    this._updateNearbyEntity();
  }

  _updateNearbyEntity() {
    let closest = null;
    let bestD = 1.85;
    for (const ent of this.getActiveEntities()) {
      const d = Math.hypot(this.pos.x - ent.x, this.pos.y - ent.y);
      if (d < bestD) {
        bestD = d;
        closest = ent;
      }
    }
    if (closest !== this.nearEntity) {
      this.nearEntity = closest;
      this.cb.onContextChange(closest);
    }
  }

  render(ctx, w, h) {
    const zone = this.getZone();

    // 1. Atmospheric crimson-black twilight sky backdrop
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    if (zone.id === 'cathedrale') {
      sky.addColorStop(0, '#301013');
      sky.addColorStop(0.45, '#190c0f');
      sky.addColorStop(1, '#090708');
    } else if (zone.id === 'cimetiere') {
      sky.addColorStop(0, '#171d20');
      sky.addColorStop(0.5, '#111216');
      sky.addColorStop(1, '#080709');
    } else {
      sky.addColorStop(0, '#2a1314');
      sky.addColorStop(0.45, '#151013');
      sky.addColorStop(1, '#0a0809');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    const originX = w * 0.5 - this.cam.x;
    const originY = h * 0.44 - this.cam.y;

    // 2. Render isometric cobblestone floor tiles
    const tileMap = {
      1: 'tile_cobble_alt1',
      2: 'tile_cobble_puddle',
      3: 'tile_cobble_curb',
      4: 'tile_sewer_grate',
      5: 'tile_cobble_alt2',
    };

    for (let gy = 0; gy < zone.height; gy++) {
      for (let gx = 0; gx < zone.width; gx++) {
        const val = zone.grid[gy][gx];
        if (val === 0) continue;
        const sp = getSprite(tileMap[val] || 'tile_cobble_alt1');
        const p = this.isoToScreen(gx, gy);
        const sx = originX + p.x;
        const sy = originY + p.y;
        if (sp) {
          // Slight overlap (+5px width/height) to ensure zero hairline gaps between cobble diamonds
          const drawW = TILE_W + 7;
          const drawH = (sp.height / sp.width) * drawW;
          ctx.drawImage(sp, sx - drawW * 0.5, sy - drawH * 0.46, drawW, drawH);
        } else {
          ctx.fillStyle = '#332c29';
          ctx.beginPath();
          ctx.moveTo(sx, sy - TILE_H * 0.5);
          ctx.lineTo(sx + TILE_W * 0.5, sy);
          ctx.lineTo(sx, sy + TILE_H * 0.5);
          ctx.lineTo(sx - TILE_W * 0.5, sy);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // 3. Draw glowing green tap-to-move dashed path & target diamond (matching IMG_7067.png!)
    if (this.path.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(128, 255, 152, 0.72)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      const startP = this.isoToScreen(this.pos.x, this.pos.y);
      ctx.moveTo(originX + startP.x, originY + startP.y);
      for (const node of this.path) {
        const np = this.isoToScreen(node.x, node.y);
        ctx.lineTo(originX + np.x, originY + np.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Target green glowing diamond
      const end = this.path[this.path.length - 1];
      const ep = this.isoToScreen(end.x, end.y);
      const ex = originX + ep.x;
      const ey = originY + ep.y;
      const pulse = 0.85 + Math.sin(this.time * 6) * 0.15;
      ctx.strokeStyle = `rgba(130, 255, 155, ${0.9 * pulse})`;
      ctx.fillStyle = 'rgba(100, 240, 130, 0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ex, ey - 15 * pulse);
      ctx.lineTo(ex + 30 * pulse, ey);
      ctx.lineTo(ex, ey + 15 * pulse);
      ctx.lineTo(ex - 30 * pulse, ey);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 4. Draw exit markers on floor
    const activeEntities = this.getActiveEntities();
    for (const ent of activeEntities) {
      if (ent.type === 'exit') {
        const ep = this.isoToScreen(ent.x, ent.y);
        const ex = originX + ep.x;
        const ey = originY + ep.y;
        const locked = ent.requiresKey && !(this.state.inventory[ent.requiresKey] > 0);
        const pulse = 0.75 + Math.sin(this.time * 4) * 0.25;
        ctx.save();
        ctx.strokeStyle = locked ? `rgba(210, 72, 62, ${pulse})` : `rgba(235, 192, 112, ${pulse})`;
        ctx.fillStyle = locked ? 'rgba(180, 42, 42, 0.22)' : 'rgba(225, 175, 92, 0.22)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(ex, ey - 17);
        ctx.lineTo(ex + 34, ey);
        ctx.lineTo(ex, ey + 17);
        ctx.lineTo(ex - 34, ey);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Floating small label
        ctx.font = '700 10px Cinzel, serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = locked ? '#ff9988' : '#ffe3ac';
        ctx.fillText(locked ? '🔒 SCELLÉ' : ent.name.toUpperCase(), ex, ey - 22);
        ctx.restore();
      }
    }

    // 5. Collect all depth-sorted drawables (props, entities, 4 heroes)
    const drawList = [];
    const lightSources = [];

    for (const pr of zone.props) {
      const p = this.isoToScreen(pr.x, pr.y);
      drawList.push({
        depth: pr.x + pr.y,
        kind: 'prop',
        sprite: pr.sprite,
        sx: originX + p.x,
        sy: originY + p.y,
        scale: pr.scale || 1,
      });
      if (pr.light) {
        lightSources.push({ x: originX + p.x, y: originY + p.y - 45, radius: 135, color: '255, 165, 72' });
      }
    }

    for (const ent of activeEntities) {
      if (ent.type === 'exit' || !ent.sprite) continue;
      const p = this.isoToScreen(ent.x, ent.y);
      const sx = originX + p.x;
      const sy = originY + p.y;
      drawList.push({
        depth: ent.x + ent.y + 0.05,
        kind: 'entity',
        entity: ent,
        sprite: ent.sprite,
        sx,
        sy,
        scale: ent.scale || 0.9,
      });
      if (ent.light) {
        lightSources.push({ x: sx, y: sy - 28, radius: 145, color: '255, 175, 85' });
      }
    }

    // Add 4 Heroes (Aldric leader + Corvus, Vesper, Sœur Lys followers)
    const isMoving = this.path.length > 0;
    const bob = isMoving ? Math.abs(Math.sin(this.time * 11)) * 4 : Math.sin(this.time * 2.6) * 1.2;
    const partyPositions = [
      { hero: this.state.party[0], x: this.pos.x, y: this.pos.y, back: this.facingBack, scale: 0.94, bob },
      { hero: this.state.party[1], x: this.followers[0].x, y: this.followers[0].y, back: this.followers[0].back, scale: 0.92, bob: bob * 0.85 },
      { hero: this.state.party[2], x: this.followers[1].x, y: this.followers[1].y, back: this.followers[1].back, scale: 0.92, bob: bob * 0.9 },
      { hero: this.state.party[3], x: this.followers[2].x, y: this.followers[2].y, back: this.followers[2].back, scale: 0.92, bob: bob * 0.8 },
    ];

    const leaderScreen = this.isoToScreen(this.pos.x, this.pos.y);
    const torchRadius = 145 + (this.state.light / 100) * 210 + Math.sin(this.time * 8) * 6;
    lightSources.push({
      x: originX + leaderScreen.x,
      y: originY + leaderScreen.y - 36,
      radius: torchRadius,
      color: '255, 168, 74',
    });

    for (const hp of partyPositions) {
      if (hp.hero.hp <= 0) continue;
      const p = this.isoToScreen(hp.x, hp.y);
      drawList.push({
        depth: hp.x + hp.y + 0.1,
        kind: 'hero',
        sprite: hp.back ? hp.hero.isoBack : hp.hero.isoFront,
        sx: originX + p.x,
        sy: originY + p.y - hp.bob,
        scale: hp.scale,
      });
    }

    drawList.sort((a, b) => a.depth - b.depth);

    // Draw all sorted objects
    for (const item of drawList) {
      const sp = getSprite(item.sprite);
      if (!sp) continue;

      // Ground shadow under characters & entities
      if (item.kind === 'hero' || item.kind === 'entity') {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.beginPath();
        ctx.ellipse(item.sx, item.sy + 3, 20 * item.scale, 9 * item.scale, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      const dw = sp.width * item.scale;
      const dh = sp.height * item.scale;
      ctx.drawImage(sp, item.sx - dw * 0.5, item.sy - dh + 10, dw, dh);

      // Subtle interactive highlight ring/badge for enemies, chests, altar, merchant
      if (item.kind === 'entity') {
        const ent = item.entity;
        const isNear = this.nearEntity && this.nearEntity.id === ent.id;
        if (ent.type === 'enemy' || ent.type === 'boss') {
          ctx.save();
          ctx.fillStyle = ent.type === 'boss' ? '#ff4646' : '#f28b50';
          ctx.font = '700 10px Cinzel, serif';
          ctx.textAlign = 'center';
          ctx.shadowColor = '#000';
          ctx.shadowBlur = 4;
          ctx.fillText(ent.type === 'boss' ? '☠ GOLGOTH LE DÉCHU' : `⚔ ${ent.name}`, item.sx, item.sy - dh + 4);
          ctx.restore();
        } else if (ent.type === 'merchant' || ent.type === 'altar' || isNear) {
          ctx.save();
          ctx.fillStyle = '#ffe5ab';
          ctx.font = '700 9.5px Cinzel, serif';
          ctx.textAlign = 'center';
          ctx.shadowColor = '#000';
          ctx.shadowBlur = 4;
          const icon = ent.type === 'merchant' ? '⚖ ' : ent.type === 'altar' ? '✦ ' : '◆ ';
          ctx.fillText(icon + ent.name, item.sx, item.sy - dh + 4);
          ctx.restore();
        }
      }
    }

    // 6. Warm dynamic lighting glow + atmospheric darkness vignette based on Lumière %
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const ls of lightSources) {
      const flick = 0.93 + Math.sin(this.time * 7 + ls.x) * 0.07;
      const grad = ctx.createRadialGradient(ls.x, ls.y, 4, ls.x, ls.y, ls.radius * flick);
      grad.addColorStop(0, `rgba(${ls.color}, 0.28)`);
      grad.addColorStop(0.5, `rgba(${ls.color}, 0.09)`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(ls.x - ls.radius, ls.y - ls.radius, ls.radius * 2, ls.radius * 2);
    }
    ctx.restore();

    // Darkness fog vignette inversely proportional to Torch Light
    const darkness = 0.42 + (1 - this.state.light / 100) * 0.48;
    const lx = originX + leaderScreen.x;
    const ly = originY + leaderScreen.y - 25;
    const vig = ctx.createRadialGradient(lx, ly, 75, lx, ly, Math.max(w, h) * 0.72);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(0.55, `rgba(10, 6, 8, ${darkness * 0.45})`);
    vig.addColorStop(1, `rgba(6, 4, 6, ${Math.min(0.92, darkness)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // 7. Drifting ash & ember particles
    for (const p of this.particles) {
      ctx.fillStyle = p.ember
        ? `rgba(255, 148, 66, ${p.alpha})`
        : `rgba(195, 185, 178, ${p.alpha * 0.55})`;
      ctx.beginPath();
      ctx.arc(p.x % w, p.y % h, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Live isometric minimap rendering in the top-right gothic frame
  renderMinimap(mctx, mw, mh) {
    const zone = this.getZone();
    mctx.clearRect(0, 0, mw, mh);
    mctx.fillStyle = '#0f0c0e';
    mctx.fillRect(0, 0, mw, mh);

    const tw = 9;
    const th = 4.5;
    const ox = mw * 0.5;
    const oy = 10;

    for (let y = 0; y < zone.height; y++) {
      for (let x = 0; x < zone.width; x++) {
        if (zone.grid[y][x] === 0) continue;
        const mx = ox + (x - y) * (tw * 0.5);
        const my = oy + (x + y) * (th * 0.5);
        mctx.fillStyle = '#3b332e';
        mctx.beginPath();
        mctx.moveTo(mx, my - th * 0.5);
        mctx.lineTo(mx + tw * 0.5, my);
        mctx.lineTo(mx, my + th * 0.5);
        mctx.lineTo(mx - tw * 0.5, my);
        mctx.closePath();
        mctx.fill();
      }
    }

    // Plot entities
    for (const ent of this.getActiveEntities()) {
      const mx = ox + (ent.x - ent.y) * (tw * 0.5);
      const my = oy + (ent.x + ent.y) * (th * 0.5);
      if (ent.type === 'enemy' || ent.type === 'boss') {
        mctx.fillStyle = '#e0423a';
      } else if (ent.type === 'merchant' || ent.type === 'altar') {
        mctx.fillStyle = '#f5cb75';
      } else if (ent.type === 'exit') {
        mctx.fillStyle = '#6ce88a';
      } else {
        mctx.fillStyle = '#a29280';
      }
      mctx.fillRect(mx - 1.8, my - 1.8, 3.6, 3.6);
    }

    // Player glowing square
    const px = ox + (this.pos.x - this.pos.y) * (tw * 0.5);
    const py = oy + (this.pos.x + this.pos.y) * (th * 0.5);
    mctx.strokeStyle = '#ffdf8c';
    mctx.lineWidth = 1.5;
    mctx.strokeRect(px - 3.5, py - 3.5, 7, 7);
    mctx.fillStyle = '#fff5d6';
    mctx.fillRect(px - 1.5, py - 1.5, 3, 3);
  }
}
