// Preloads all extracted sprites + animation strips + helper to draw bottom-anchored animation frames

import { ANIM_MANIFEST } from '../data/animManifest.js';

const STATIC_SPRITES = [
  // Heroes Isometric & Combat fallbacks
  'hero_knight_iso_front', 'hero_knight_iso_back',
  'hero_hunter_iso_front', 'hero_hunter_iso_back',
  'hero_plague_iso_front', 'hero_plague_iso_back',
  'hero_nun_iso_front', 'hero_nun_iso_back',
  'hero_knight_idle', 'hero_knight_atk', 'hero_knight_guard',
  'hero_hunter_idle', 'hero_hunter_atk', 'hero_hunter_aim',
  'hero_plague_idle', 'hero_plague_cast',
  'hero_nun_idle', 'hero_nun_pray', 'hero_nun_cast',
  // Enemies fallbacks
  'enemy_golgoth_idle', 'enemy_golgoth_atk',
  'enemy_ghoul_idle', 'enemy_ghoul_hood', 'enemy_ghoul_atk',
  'enemy_executioner_idle', 'enemy_executioner_atk',
  'enemy_hound_idle', 'enemy_hound_atk',
  'enemy_wraith_idle',
  // NPCs
  'npc_hooded_1', 'npc_merchant_talk', 'npc_merchant_desk',
  // Portraits
  'portrait_knight', 'portrait_hunter', 'portrait_plague', 'portrait_nun',
  'portrait_golgoth', 'portrait_ghoul', 'portrait_ghoul_hood',
  'portrait_executioner', 'portrait_hound', 'portrait_wraith',
  // Original Town & Isometric Props
  'prop_market_stall', 'prop_chest_1', 'prop_chest_2', 'prop_crates',
  'prop_barrels', 'prop_barrels_broken', 'prop_crate_single',
  'prop_cart_1', 'prop_cart_2', 'prop_bones', 'prop_rubble_1',
  'prop_rubble_2', 'prop_rubble_wall', 'prop_cage_1', 'prop_cage_2',
  'prop_fence_iso', 'prop_fence_flat', 'prop_pillar_post',
  'prop_tree_dead_1', 'prop_tree_dead_2', 'prop_obelisk',
  'prop_lamp_post', 'prop_lamp_wall',
  'prop_fountain', 'prop_clocktower', 'prop_bridge', 'prop_gallows', 'prop_signpost',
  // Original Architecture & Tiles
  'arch_stone_gate', 'arch_shopfront', 'arch_chapel',
  'arch_ruin_corner', 'arch_door_wall', 'arch_gargoyle',
  'tile_cobble_curb', 'tile_cobble_puddle', 'tile_cobble_alt1',
  'tile_cobble_alt2', 'tile_sewer_grate',
  // Combat Props
  'combat_stained_glass', 'combat_iron_maiden', 'combat_blood_font',
  'combat_pillar', 'combat_chains', 'combat_brazier_1', 'combat_brazier_2',
  'combat_gravestones', 'combat_altar', 'combat_gargoyle_l', 'combat_gargoyle_r',
  'combat_arch', 'combat_fence', 'combat_torch', 'combat_candles',
  // Modular Gothic Building Tileset (IMG_7072)
  'mod_roof_left', 'mod_roof_mid', 'mod_roof_right', 'mod_roof_peak', 'mod_tower_spire', 'mod_gable',
  'mod_wall_left', 'mod_wall_window', 'mod_wall_door', 'mod_wall_right', 'mod_wall_balcony',
  'mod_ruin_left', 'mod_ruin_mid', 'mod_ruin_right',
  'mod_street_horiz', 'mod_street_corner', 'mod_sidewalk', 'mod_pavement_ruin', 'mod_stairs',
  'mod_buttress_l', 'mod_buttress_r', 'mod_arcade',
  'mod_fence_left', 'mod_fence_mid', 'mod_fence_gate', 'mod_scaffold_1', 'mod_scaffold_2',
  // New Ruined Architecture & Props (IMG_7069)
  'dec_belltower', 'dec_iron_gate', 'dec_skull_crypt', 'dec_ruin_balcony', 'dec_stone_bridge',
  'dec_chain_obelisk', 'dec_altar_book', 'dec_pipe_organ', 'dec_confessional', 'dec_pulpit',
  'dec_chain_chest', 'dec_rack', 'dec_skel_cart', 'dec_barrels_cages', 'dec_pillory',
  'dec_street_lamp', 'dec_signpost_dir', 'dec_rubble_pile', 'dec_spike_wall',
  'dec_fence_diag', 'dec_fence_garg', 'dec_bones_large', 'dec_dead_tree',
  // Icons & Items
  'icon_key', 'icon_torch', 'icon_bandage', 'icon_potion',
  'item_torch_lg', 'item_lantern_lg', 'item_censer_lg', 'item_scales_lg',
  'skill_slash', 'skill_strike', 'skill_toxic', 'skill_prayer',
  // VFX
  'vfx_blood', 'vfx_slash', 'vfx_sparks', 'vfx_smoke',
  'vfx_shadow_vortex', 'vfx_shadow_tendrils', 'vfx_poison_cloud',
  'vfx_divine_pillar', 'vfx_shield_block', 'vfx_parry',
];

const ANIM_SPRITES = [];
for (const acts of Object.values(ANIM_MANIFEST)) {
  for (const meta of Object.values(acts)) {
    ANIM_SPRITES.push(meta.sprite);
  }
}

export const sprites = {};

export function loadAllSprites() {
  const all = [...STATIC_SPRITES, ...ANIM_SPRITES];
  return Promise.all(
    all.map(
      (name) =>
        new Promise((resolve) => {
          const img = new Image();
          img.onload = () => {
            sprites[name] = img;
            resolve();
          };
          img.onerror = () => {
            console.warn('Sprite missing:', name);
            resolve();
          };
          img.src = `./sprites/${name}.png`;
        })
    )
  );
}

export function getSprite(name) {
  return sprites[name] || null;
}

export function getAnimMeta(charId, action) {
  const map = { ghoul_hood: 'ghoul' };
  const key = map[charId] || charId;
  const entry = ANIM_MANIFEST[key];
  if (!entry) return null;
  return entry[action] || entry.idle || null;
}

/**
 * Draws a single frame from a bottom-center anchored animation strip.
 * (x, y) is the ground contact point directly beneath the character's feet.
 */
export function drawAnimFrame(ctx, charId, action, frameIndex, x, y, targetHeight, flipX = false) {
  const meta = getAnimMeta(charId, action);
  if (!meta) return false;
  const img = sprites[meta.sprite];
  if (!img) return false;

  const idx = Math.max(0, Math.min(meta.frames - 1, Math.floor(frameIndex) % meta.frames));
  const sx = idx * meta.cellW;
  const scale = targetHeight / meta.cellH;
  const dw = meta.cellW * scale;
  const dh = targetHeight;

  ctx.save();
  ctx.translate(x, y);
  if (flipX) ctx.scale(-1, 1);
  ctx.drawImage(img, sx, 0, meta.cellW, meta.cellH, -dw * 0.5, -dh + 4, dw, dh);
  ctx.restore();
  return true;
}
