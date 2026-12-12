// Isometric Exploration Engine — Zoomed-out cinematic camera for iPhone landscape,
// grounded stone perimeter foundations (no floating decors!), real frame-by-frame
// walk & idle animations for heroes and enemies, A* tap-to-move, dynamic torchlight, live minimap.

import { ZONES } from '../data/zones.js';
import { drawAnimFrame, getSprite } from './assets.js';
import { audio } from './audio.js';

const TILE_W = 112;
const TILE_H = 56;

export class ExploreEngine {
  constructor(state, callbacks) {
    this.state = state;
    this.cb = callbacks;

    this.path = [];
    this.pendingEntity = null;
    this.nearEntity = null;
    this.facingLeft = false;
    this.stepTimer = 0;
    this.time = 0;

    this.pos = { x: state.playerPos.x, y: state.playerPos.y };
    this.cam = { x: 0, y: 0, initialized: false };

    this.followers = [
      { x: this.pos.x - 0.55, y: this.pos.y + 0.35, flipLeft: false, moving: false },
      { x: this.pos.x + 0.15, y: this.pos.y + 0.72, flipLeft: false, moving: false },
      { x: this.pos.x - 0.85, y: this.pos.y + 0.85, flipLeft: false, moving: false },
    ];

    this.particles = Array.from({ length: 30 }, () => ({
      x: Math.random() * 1000,
      y: Math.random() * 500,
      vx: -6 - Math.random() * 12,
      vy: -8 - Math.random() * 12,
      size: 1.2 + Math.random() * 2.0,
      alpha: 0.25 + Math.random() * 0.5,
      ember: Math.random() < 0.34,
    }));

    this.resetForZone(state.zoneId, state.playerPos);
  }

  getZone() {
    return ZONES[this.state.zoneId];
  }

  // Zoomed-out camera tailored for iPhone 14 Pro Max landscape (932x430)
  getZoom(canvasW) {
    return Math.min(0.76, Math.max(0.62, canvasW / 1280));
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
      flipLeft: false,
      moving: false,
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
    const zoom = this.getZoom(canvasW);
    const wx = (sx - canvasW * 0.5) / zoom + this.cam.x;
    const wy = (sy - canvasH * 0.43) / zoom + this.cam.y;
    const gx = (wx / (TILE_W * 0.5) + wy / (TILE_H * 0.5)) * 0.5;
    const gy = (wy / (TILE_H * 0.5) - wx / (TILE_W * 0.5)) * 0.5;
    return { x: gx, y: gy };
  }

  isWalkable(gx, gy) {
    const zone = this.getZone();
    if (gx < 0 || gy < 0 || gx >= zone.width || gy >= zone.height) return false;
    const val = zone.grid[gy][gx];
    // 0 = void, 6 = raised non-walkable building plinth, 7 = toxic canal water
    if (val === 0 || val === 6 || val === 7) return false;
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

  findPath(startX, startY, goalX, goalY) {
    const sx = Math.round(startX);
    const sy = Math.round(startY);
    let gx = Math.round(goalX);
    let gy = Math.round(goalY);

    if (!this.isWalkable(gx, gy)) {
      let best = null;
      let bestD = Infinity;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = gx + dx;
          const ny = gy + dy;
          if (this.isWalkable(nx, ny)) {
            const d = Math.hypot(nx - goalX, ny - goalY);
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
    const zoom = this.getZoom(canvasW);
    const entities = this.getActiveEntities();

    // 1. Direct tap on interactive entity (accounting for camera zoom!)
    let tappedEntity = null;
    let bestDist = 44;
    for (const ent of entities) {
      const iso = this.isoToScreen(ent.x, ent.y);
      const ex = (iso.x - this.cam.x) * zoom + canvasW * 0.5;
      const ey = (iso.y - this.cam.y - 24) * zoom + canvasH * 0.43;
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
        this.cb.onInteract(tappedEntity);
        this.pendingEntity = null;
      }
      return;
    }

    // 2. Tap-to-move on isometric grid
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

    if (this.path.length > 0) {
      const next = this.path[0];
      const dx = next.x - this.pos.x;
      const dy = next.y - this.pos.y;
      const dist = Math.hypot(dx, dy);
      const speed = 3.5;

      if (dist < 0.08) {
        this.pos.x = next.x;
        this.pos.y = next.y;
        this.path.shift();
        this.state.playerPos = { x: Math.round(this.pos.x), y: Math.round(this.pos.y) };

        if (this.state.light > 0) {
          this.state.light = Math.max(0, +(this.state.light - 0.5).toFixed(1));
          this.cb.onHUDUpdate();
        }
      } else {
        const vx = (dx / dist) * speed * dt;
        const vy = (dy / dist) * speed * dt;
        this.pos.x += vx;
        this.pos.y += vy;
        // Screen-space horizontal direction: isoX = (dx - dy)
        const screenDx = dx - dy;
        if (Math.abs(screenDx) > 0.05) {
          this.facingLeft = screenDx < 0;
        }

        this.stepTimer -= dt;
        if (this.stepTimer <= 0) {
          audio.play('step');
          this.stepTimer = 0.27;
        }
      }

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

      for (const ent of this.getActiveEntities()) {
        if ((ent.type === 'enemy' || ent.type === 'boss') && Math.hypot(this.pos.x - ent.x, this.pos.y - ent.y) < 0.95) {
          this.path = [];
          this.pendingEntity = null;
          this.cb.onInteract(ent);
          return;
        }
      }
    }

    const targets = [
      { x: this.pos.x - 0.52, y: this.pos.y + 0.34 },
      { x: this.pos.x + 0.16, y: this.pos.y + 0.66 },
      { x: this.pos.x - 0.78, y: this.pos.y + 0.82 },
    ];
    for (let i = 0; i < this.followers.length; i++) {
      const f = this.followers[i];
      const t = targets[i];
      const dx = t.x - f.x;
      const dy = t.y - f.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.08) {
        const step = Math.min(d, 3.25 * dt);
        f.x += (dx / d) * step;
        f.y += (dy / d) * step;
        f.moving = true;
        const sdx = dx - dy;
        if (Math.abs(sdx) > 0.05) f.flipLeft = sdx < 0;
      } else {
        f.moving = false;
        f.flipLeft = this.facingLeft;
      }
    }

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
    const zoom = this.getZoom(w);

    // 1. Atmospheric twilight sky backdrop
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    if (zone.id === 'cathedrale') {
      sky.addColorStop(0, '#2c0f12');
      sky.addColorStop(0.5, '#160b0e');
      sky.addColorStop(1, '#090708');
    } else if (zone.id === 'cimetiere') {
      sky.addColorStop(0, '#141a1e');
      sky.addColorStop(0.5, '#0f1014');
      sky.addColorStop(1, '#080709');
    } else {
      sky.addColorStop(0, '#241213');
      sky.addColorStop(0.5, '#140f12');
      sky.addColorStop(1, '#090708');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Enter zoomed camera world space!
    ctx.save();
    ctx.translate(w * 0.5, h * 0.43);
    ctx.scale(zoom, zoom);
    ctx.translate(-this.cam.x, -this.cam.y);

    // 2. Render isometric floor tiles (crisp tile85_* set + animated toxic green canal water + wooden docks)
    const tileMap = {
      1: 'tile85_flagstone',
      2: 'tile85_puddle',
      3: 'tile85_road_1',
      4: 'tile85_grate',
      5: 'tile85_dirt',
      6: 'tile85_corner_2',
    };

    for (let gy = 0; gy < zone.height; gy++) {
      for (let gx = 0; gx < zone.width; gx++) {
        const val = zone.grid[gy][gx];
        if (val === 0) continue;
        const p = this.isoToScreen(gx, gy);

        // Tile 7: Recessed Toxic Green Canal Water (boats, sluice & sewer outfall sit IN this water!)
        if (val === 7) {
          const wy = p.y + 8; // Recessed slightly below stone quay level!
          // Stone quay bank walls visible along NW/NE edges of canal
          ctx.fillStyle = '#25211e';
          ctx.beginPath();
          ctx.moveTo(p.x, p.y - TILE_H * 0.5);
          ctx.lineTo(p.x + TILE_W * 0.5, p.y);
          ctx.lineTo(p.x + TILE_W * 0.5, wy);
          ctx.lineTo(p.x, wy + TILE_H * 0.5);
          ctx.lineTo(p.x - TILE_W * 0.5, wy);
          ctx.lineTo(p.x - TILE_W * 0.5, p.y);
          ctx.closePath();
          ctx.fill();

          // Murky animated green-teal canal water diamond (blending seamlessly with ind_sluice!)
          const ripple = Math.sin(this.time * 2.2 + gx * 1.1 + gy * 0.9) * 0.06;
          ctx.fillStyle = `rgba(56, 86, 72, ${0.93 + ripple})`;
          ctx.beginPath();
          ctx.moveTo(p.x, wy - TILE_H * 0.5);
          ctx.lineTo(p.x + TILE_W * 0.5 + 1, wy);
          ctx.lineTo(p.x, wy + TILE_H * 0.5 + 1);
          ctx.lineTo(p.x - TILE_W * 0.5 - 1, wy);
          ctx.closePath();
          ctx.fill();

          // Subtle luminous toxic sheen ripple lines
          ctx.strokeStyle = `rgba(138, 192, 152, ${0.24 + ripple})`;
          ctx.lineWidth = 1.4;
          const rOff = ((this.time * 12 + gy * 17) % 24) - 12;
          ctx.beginPath();
          ctx.moveTo(p.x - 16, wy + rOff * 0.35);
          ctx.lineTo(p.x + 14, wy + rOff * 0.35 - 5);
          ctx.stroke();
          continue;
        }

        // Tile 8: Walkable Wooden Dock / Bridge Planks over the canal!
        if (val === 8) {
          // Dark water visible underneath the wooden bridge
          ctx.fillStyle = '#244236';
          ctx.beginPath();
          ctx.moveTo(p.x, p.y - TILE_H * 0.5 + 8);
          ctx.lineTo(p.x + TILE_W * 0.5, p.y + 8);
          ctx.lineTo(p.x, p.y + TILE_H * 0.5 + 8);
          ctx.lineTo(p.x - TILE_W * 0.5, p.y + 8);
          ctx.closePath();
          ctx.fill();

          // Wooden timber deck diamond
          ctx.fillStyle = '#5a412d';
          ctx.beginPath();
          ctx.moveTo(p.x, p.y - TILE_H * 0.5);
          ctx.lineTo(p.x + TILE_W * 0.5, p.y);
          ctx.lineTo(p.x, p.y + TILE_H * 0.5);
          ctx.lineTo(p.x - TILE_W * 0.5, p.y);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#2d1e14';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          // Plank grain seams
          ctx.strokeStyle = 'rgba(28, 18, 12, 0.55)';
          ctx.lineWidth = 1;
          for (const f of [-0.5, 0, 0.5]) {
            ctx.beginPath();
            ctx.moveTo(p.x + f * 26 - 24, p.y + f * 13 + 12);
            ctx.lineTo(p.x + f * 26 + 24, p.y + f * 13 - 12);
            ctx.stroke();
          }
          continue;
        }

        const sp = getSprite(tileMap[val] || 'tile85_flagstone');
        if (sp) {
          const drawW = TILE_W + 4;
          const drawH = (sp.height / sp.width) * drawW;
          ctx.save();
          if (val === 6) {
            ctx.filter = 'brightness(0.64) saturate(0.85)';
          }
          ctx.drawImage(sp, p.x - drawW * 0.5, p.y - drawH * 0.43, drawW, drawH);
          ctx.restore();
        }
      }
    }

    // 3. Glowing green tap-to-move dashed path & target diamond
    if (this.path.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(128, 255, 152, 0.78)';
      ctx.lineWidth = 2.8;
      ctx.setLineDash([8, 7]);
      ctx.beginPath();
      const startP = this.isoToScreen(this.pos.x, this.pos.y);
      ctx.moveTo(startP.x, startP.y);
      for (const node of this.path) {
        const np = this.isoToScreen(node.x, node.y);
        ctx.lineTo(np.x, np.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      const end = this.path[this.path.length - 1];
      const ep = this.isoToScreen(end.x, end.y);
      const pulse = 0.85 + Math.sin(this.time * 6) * 0.15;
      ctx.strokeStyle = `rgba(130, 255, 155, ${0.95 * pulse})`;
      ctx.fillStyle = 'rgba(100, 240, 130, 0.2)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(ep.x, ep.y - 17 * pulse);
      ctx.lineTo(ep.x + 34 * pulse, ep.y);
      ctx.lineTo(ep.x, ep.y + 17 * pulse);
      ctx.lineTo(ep.x - 34 * pulse, ep.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 4. Exit floor beacons (subtle glowing diamond + clean badge placed slightly toward street center)
    const activeEntities = this.getActiveEntities();
    for (const ent of activeEntities) {
      if (ent.type === 'exit') {
        const ep = this.isoToScreen(ent.x, ent.y);
        const locked = ent.requiresKey && !(this.state.inventory[ent.requiresKey] > 0);
        const pulse = 0.75 + Math.sin(this.time * 4) * 0.25;
        ctx.save();
        ctx.strokeStyle = locked ? `rgba(220, 74, 62, ${pulse})` : `rgba(242, 198, 114, ${pulse})`;
        ctx.fillStyle = locked ? 'rgba(180, 42, 42, 0.24)' : 'rgba(225, 175, 92, 0.24)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(ep.x, ep.y - 18);
        ctx.lineTo(ep.x + 36, ep.y);
        ctx.lineTo(ep.x, ep.y + 18);
        ctx.lineTo(ep.x - 36, ep.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.font = '700 12px Cinzel, serif';
        ctx.textAlign = 'center';
        ctx.shadowColor = '#000';
        ctx.shadowBlur = 5;
        ctx.fillStyle = locked ? '#ff9b8a' : '#ffe6b0';
        ctx.fillText(locked ? '🔒 SCELLÉ' : ent.name.toUpperCase(), ep.x, ep.y + 30);
        ctx.restore();
      }
    }

    // 5. Depth-sorted drawables (buildings/props, animated entities, animated 4-hero party)
    const drawList = [];
    const lightSources = [];

    for (const pr of zone.props) {
      const p = this.isoToScreen(pr.x, pr.y);
      drawList.push({
        depth: pr.x + pr.y,
        kind: 'prop',
        sprite: pr.sprite,
        sx: p.x,
        sy: p.y,
        scale: pr.scale || 1,
        flipX: !!pr.flipX,
        shadow: pr.shadow === undefined ? 0.65 : pr.shadow,
      });
      if (pr.light) {
        lightSources.push({ x: p.x, y: p.y - 48, radius: 155, color: '255, 168, 76' });
      }
    }

    for (const ent of activeEntities) {
      if (ent.type === 'exit' || !ent.sprite) continue;
      const p = this.isoToScreen(ent.x, ent.y);
      drawList.push({
        depth: ent.x + ent.y + 0.06,
        kind: 'entity',
        entity: ent,
        sprite: ent.sprite,
        animCharId: ent.animCharId || null,
        sx: p.x,
        sy: p.y,
        scale: ent.scale || 0.9,
        flipX: false,
        shadow: 0.7,
      });
      if (ent.light) {
        lightSources.push({ x: p.x, y: p.y - 32, radius: 160, color: '255, 178, 88' });
      }
    }

    // Add 4 Heroes with real 4-frame walk/idle animations!
    const leaderMoving = this.path.length > 0;
    const partyList = [
      { hero: this.state.party[0], x: this.pos.x, y: this.pos.y, flipLeft: this.facingLeft, moving: leaderMoving, h: 86 },
      { hero: this.state.party[1], x: this.followers[0].x, y: this.followers[0].y, flipLeft: this.followers[0].flipLeft, moving: this.followers[0].moving, h: 82 },
      { hero: this.state.party[2], x: this.followers[1].x, y: this.followers[1].y, flipLeft: this.followers[1].flipLeft, moving: this.followers[1].moving, h: 82 },
      { hero: this.state.party[3], x: this.followers[2].x, y: this.followers[2].y, flipLeft: this.followers[2].flipLeft, moving: this.followers[2].moving, h: 80 },
    ];

    const leaderScreen = this.isoToScreen(this.pos.x, this.pos.y);
    const torchRadius = 190 + (this.state.light / 100) * 250 + Math.sin(this.time * 8) * 8;
    lightSources.push({
      x: leaderScreen.x,
      y: leaderScreen.y - 40,
      radius: torchRadius,
      color: '255, 172, 78',
    });

    partyList.forEach((hp, idx) => {
      if (hp.hero.hp <= 0) return;
      const p = this.isoToScreen(hp.x, hp.y);
      drawList.push({
        depth: hp.x + hp.y + 0.12,
        kind: 'hero',
        charId: hp.hero.id,
        action: hp.moving ? 'walk' : 'idle',
        frameIdx: Math.floor(this.time * (hp.moving ? 8.5 : 4.2) + idx),
        flipLeft: hp.flipLeft,
        targetH: hp.h,
        sx: p.x,
        sy: p.y,
      });
    });

    drawList.sort((a, b) => a.depth - b.depth);
    const floatingLabels = [];

    for (const item of drawList) {
      if (item.kind === 'hero') {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.beginPath();
        ctx.ellipse(item.sx, item.sy + 3, 22, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        drawAnimFrame(ctx, item.charId, item.action, item.frameIdx, item.sx, item.sy + 4, item.targetH, item.flipLeft);
        continue;
      }

      if (item.kind === 'entity' && item.animCharId) {
        const isBoss = item.entity.type === 'boss';
        const targetH = isBoss ? 128 : 88;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.54)';
        ctx.beginPath();
        ctx.ellipse(item.sx, item.sy + 4, isBoss ? 42 : 24, isBoss ? 15 : 10, 0, 0, Math.PI * 2);
        ctx.fill();
        const fIdx = Math.floor(this.time * 4.5 + item.sx);
        drawAnimFrame(ctx, item.animCharId, 'idle', fIdx, item.sx, item.sy + 5, targetH, true);

        floatingLabels.push({
          text: isBoss ? '☠ GOLGOTH LE DÉCHU' : `⚔ ${item.entity.name}`,
          x: item.sx,
          y: item.sy - targetH - 4,
          color: isBoss ? '#ff4f4f' : '#f49052',
        });
        continue;
      }

      const sp = getSprite(item.sprite);
      if (!sp) continue;

      const dw = sp.width * item.scale;
      const dh = sp.height * item.scale;

      // Ground contact shadow ONLY on standalone objects (never circular blobs under flat facades/walls!)
      if (item.shadow) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
        ctx.beginPath();
        ctx.ellipse(
          item.sx,
          item.sy + 4,
          Math.min(dw * 0.36, 52) * item.shadow,
          Math.min(dw * 0.16, 20) * item.shadow,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }

      ctx.save();
      ctx.translate(item.sx, item.sy + 14);
      if (item.flipX) ctx.scale(-1, 1);
      ctx.drawImage(sp, -dw * 0.5, -dh, dw, dh);
      ctx.restore();

      if (item.kind === 'entity') {
        const ent = item.entity;
        if (ent.type === 'merchant' || ent.type === 'altar') {
          const icon = ent.type === 'merchant' ? '⚖ ' : '✦ ';
          floatingLabels.push({
            text: icon + ent.name,
            x: item.sx,
            y: item.sy - dh + 4,
            color: '#ffe5ab',
          });
        }
      }
    }

    // Draw world labels in a clean top pass so tents/characters never clip them
    ctx.save();
    ctx.font = '700 12px Cinzel, serif';
    ctx.textAlign = 'center';
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 5;
    for (const lb of floatingLabels) {
      ctx.fillStyle = lb.color;
      ctx.fillText(lb.text, lb.x, lb.y);
    }
    ctx.restore();

    // 6. Warm dynamic lighting glow in world space
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const ls of lightSources) {
      const flick = 0.93 + Math.sin(this.time * 7 + ls.x) * 0.07;
      const grad = ctx.createRadialGradient(ls.x, ls.y, 6, ls.x, ls.y, ls.radius * flick);
      grad.addColorStop(0, `rgba(${ls.color}, 0.28)`);
      grad.addColorStop(0.5, `rgba(${ls.color}, 0.09)`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(ls.x - ls.radius, ls.y - ls.radius, ls.radius * 2, ls.radius * 2);
    }
    ctx.restore();

    ctx.restore(); // Exit zoomed camera space back to screen space!

    // 7. Screen-space darkness fog vignette inversely proportional to Lumière %
    const darkness = 0.36 + (1 - this.state.light / 100) * 0.48;
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.42, 95, w * 0.5, h * 0.42, Math.max(w, h) * 0.68);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(0.58, `rgba(10, 6, 8, ${darkness * 0.42})`);
    vig.addColorStop(1, `rgba(6, 4, 6, ${Math.min(0.9, darkness)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // 8. Drifting ash & ember particles
    for (const p of this.particles) {
      ctx.fillStyle = p.ember
        ? `rgba(255, 148, 66, ${p.alpha})`
        : `rgba(195, 185, 178, ${p.alpha * 0.5})`;
      ctx.beginPath();
      ctx.arc(p.x % w, p.y % h, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * Renders continuous dark gothic masonry walls along the upper NW (gx=0) and NE (gy=0)
   * outer edges of the isometric city block so facades, chapels, gates, and fences visually
   * unite into one grounded architectural boundary instead of isolated cutouts against void.
   */
  _renderIsoPerimeterWalls(ctx, zone) {
    const wallH = 68;
    ctx.save();

    // Helper to draw one isometric stone wall segment between two grid vertices
    const drawWallSeg = (x0, y0, x1, y1, shade) => {
      const p0 = this.isoToScreen(x0, y0);
      const p1 = this.isoToScreen(x1, y1);
      // Main vertical stone masonry face
      const grad = ctx.createLinearGradient(0, p0.y - wallH, 0, p1.y);
      grad.addColorStop(0, shade === 'nw' ? '#3a302b' : '#2e2623');
      grad.addColorStop(0.65, shade === 'nw' ? '#2a221f' : '#211b19');
      grad.addColorStop(1, '#181312');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p1.x, p1.y - wallH);
      ctx.lineTo(p0.x, p0.y - wallH);
      ctx.closePath();
      ctx.fill();

      // Subtle weathered mortar courses & stone cap ledge
      ctx.strokeStyle = 'rgba(12, 9, 9, 0.55)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Top stone coping ledge
      ctx.strokeStyle = shade === 'nw' ? 'rgba(128, 108, 92, 0.45)' : 'rgba(98, 82, 70, 0.38)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y - wallH);
      ctx.lineTo(p1.x, p1.y - wallH);
      ctx.stroke();

      // Horizontal ashlar stone lines
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.lineWidth = 1;
      for (const frac of [0.33, 0.66]) {
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y - wallH * frac);
        ctx.lineTo(p1.x, p1.y - wallH * frac);
        ctx.stroke();
      }
    };

    // NW outer wall flush directly behind the NW street facades & fences
    if (zone.perimeterWalls.nw) {
      let runStart = null;
      for (let gy = 0; gy <= zone.height; gy++) {
        const hasTile = gy < zone.height && zone.grid[gy][0] !== 0 && zone.grid[gy][0] !== 7;
        const isExit = zone.entities.some((e) => e.type === 'exit' && e.x === 0 && Math.abs(e.y - gy) <= 1);
        if (hasTile && !isExit) {
          if (runStart === null) runStart = gy;
        } else if (runStart !== null) {
          drawWallSeg(0.18, Math.max(0.15, runStart - 0.3), 0.18, gy - 0.45, 'nw');
          runStart = null;
        }
      }
    }

    // NE outer wall flush directly behind the NE iron gates & fences (leaving doorway/canal gap!)
    if (zone.perimeterWalls.ne) {
      let runStart = null;
      for (let gx = 0; gx <= zone.width; gx++) {
        const hasTile = gx < zone.width && zone.grid[0][gx] !== 0 && zone.grid[0][gx] !== 7;
        const isExit = zone.entities.some((e) => e.type === 'exit' && e.y === 0 && Math.abs(e.x - gx) <= 1);
        if (hasTile && !isExit) {
          if (runStart === null) runStart = gx;
        } else if (runStart !== null) {
          drawWallSeg(Math.max(0.18, runStart - 0.3), 0.15, gx - 0.45, 0.15, 'ne');
          runStart = null;
        }
      }
    }

    ctx.restore();
  }

  renderMinimap(mctx, mw, mh) {
    const zone = this.getZone();
    mctx.clearRect(0, 0, mw, mh);
    mctx.fillStyle = '#0f0c0e';
    mctx.fillRect(0, 0, mw, mh);

    const tw = 8.4;
    const th = 4.2;
    const ox = mw * 0.5;
    const oy = 9;

    for (let y = 0; y < zone.height; y++) {
      for (let x = 0; x < zone.width; x++) {
        const v = zone.grid[y][x];
        if (v === 0) continue;
        const mx = ox + (x - y) * (tw * 0.5);
        const my = oy + (x + y) * (th * 0.5);
        mctx.fillStyle = v === 6 ? '#201b1c' : v === 7 ? '#25523b' : v === 8 ? '#6d4e34' : '#433933';
        mctx.beginPath();
        mctx.moveTo(mx, my - th * 0.5);
        mctx.lineTo(mx + tw * 0.5, my);
        mctx.lineTo(mx, my + th * 0.5);
        mctx.lineTo(mx - tw * 0.5, my);
        mctx.closePath();
        mctx.fill();
      }
    }

    for (const ent of this.getActiveEntities()) {
      const mx = ox + (ent.x - ent.y) * (tw * 0.5);
      const my = oy + (ent.x + ent.y) * (th * 0.5);
      if (ent.type === 'enemy' || ent.type === 'boss') mctx.fillStyle = '#e0423a';
      else if (ent.type === 'merchant' || ent.type === 'altar') mctx.fillStyle = '#f5cb75';
      else if (ent.type === 'exit') mctx.fillStyle = '#6ce88a';
      else mctx.fillStyle = '#a29280';
      mctx.fillRect(mx - 1.8, my - 1.8, 3.6, 3.6);
    }

    const px = ox + (this.pos.x - this.pos.y) * (tw * 0.5);
    const py = oy + (this.pos.x + this.pos.y) * (th * 0.5);
    mctx.strokeStyle = '#ffdf8c';
    mctx.lineWidth = 1.5;
    mctx.strokeRect(px - 3.5, py - 3.5, 7, 7);
    mctx.fillStyle = '#fff5d6';
    mctx.fillRect(px - 1.5, py - 1.5, 3, 3);
  }
}
