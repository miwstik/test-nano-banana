// Preloads and caches all extracted transparent PNG sprites

const SPRITE_NAMES = [
  // Heroes Isometric
  'hero_knight_iso_front', 'hero_knight_iso_back',
  'hero_hunter_iso_front', 'hero_hunter_iso_back',
  'hero_plague_iso_front', 'hero_plague_iso_back',
  'hero_nun_iso_front', 'hero_nun_iso_back',
  // NPCs
  'npc_hooded_1', 'npc_merchant_talk', 'npc_merchant_desk',
  // Heroes Combat
  'hero_knight_idle', 'hero_knight_atk', 'hero_knight_guard',
  'hero_hunter_idle', 'hero_hunter_atk', 'hero_hunter_aim',
  'hero_plague_idle', 'hero_plague_cast',
  'hero_nun_idle', 'hero_nun_pray', 'hero_nun_cast',
  // Enemies Combat
  'enemy_golgoth_idle', 'enemy_golgoth_atk',
  'enemy_ghoul_idle', 'enemy_ghoul_hood', 'enemy_ghoul_atk',
  'enemy_executioner_idle', 'enemy_executioner_atk',
  'enemy_hound_idle', 'enemy_hound_atk',
  'enemy_wraith_idle',
  // Portraits
  'portrait_knight', 'portrait_hunter', 'portrait_plague', 'portrait_nun',
  'portrait_golgoth', 'portrait_ghoul', 'portrait_ghoul_hood',
  'portrait_executioner', 'portrait_hound', 'portrait_wraith',
  // Town & Isometric Props
  'prop_market_stall', 'prop_chest_1', 'prop_chest_2', 'prop_crates',
  'prop_barrels', 'prop_barrels_broken', 'prop_crate_single',
  'prop_cart_1', 'prop_cart_2', 'prop_bones', 'prop_rubble_1',
  'prop_rubble_2', 'prop_rubble_wall', 'prop_cage_1', 'prop_cage_2',
  'prop_fence_iso', 'prop_fence_flat', 'prop_pillar_post',
  'prop_tree_dead_1', 'prop_tree_dead_2', 'prop_obelisk',
  'prop_lamp_post', 'prop_lamp_wall',
  'prop_fountain', 'prop_clocktower', 'prop_bridge', 'prop_gallows', 'prop_signpost',
  // Architecture & Tiles
  'arch_stone_gate', 'arch_shopfront', 'arch_chapel',
  'arch_ruin_corner', 'arch_door_wall', 'arch_gargoyle',
  'tile_cobble_curb', 'tile_cobble_puddle', 'tile_cobble_alt1',
  'tile_cobble_alt2', 'tile_sewer_grate',
  // Combat Props
  'combat_stained_glass', 'combat_iron_maiden', 'combat_blood_font',
  'combat_pillar', 'combat_chains', 'combat_brazier_1', 'combat_brazier_2',
  'combat_gravestones', 'combat_altar', 'combat_gargoyle_l', 'combat_gargoyle_r',
  'combat_arch', 'combat_fence', 'combat_torch', 'combat_candles',
  // Icons & Items
  'icon_key', 'icon_torch', 'icon_bandage', 'icon_potion',
  'item_torch_lg', 'item_lantern_lg', 'item_censer_lg', 'item_scales_lg',
  'skill_slash', 'skill_strike', 'skill_toxic', 'skill_prayer',
  // VFX
  'vfx_blood', 'vfx_slash', 'vfx_sparks', 'vfx_smoke',
  'vfx_shadow_vortex', 'vfx_shadow_tendrils', 'vfx_poison_cloud',
  'vfx_divine_pillar', 'vfx_shield_block', 'vfx_parry',
];

export const sprites = {};

export function loadAllSprites() {
  return Promise.all(
    SPRITE_NAMES.map(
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
