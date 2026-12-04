// Economy (order 400): money, the Sell Pit sink, sale modifiers and the money
// fountain. Sales credit money as the grain arrives; the HUD roller catches up.
import * as THREE from 'three';
import { CROPS } from '../config/crops';
import type { GameCtx } from '../ctx';
import type { System } from '../registry';
import { clampNum, isObj, numMap } from '../save/sanitize';
import type { EconomyState } from '../ctx';
import type { CropId } from '../state';
import { MAX_MONEY } from '../save/store';
import { money } from '../util';
import { PAL } from '../config/palette';
import { MAT } from '../render/materials';
import { merge, pbox } from '../vehicles/meshes/parts';
import { PIT, PIT_LANE } from '../world/layout';

/** "Park alongside" lanes painted beside the pit: chevrons pointing along the pit. */
function laneGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const { x, z, w, d } = PIT;
  for (const side of [-1, 1]) {
    const lz = z + side * (d / 2 + PIT_LANE.gap + PIT_LANE.w / 2);
    parts.push(pbox(w + 3, 0.02, 0.14, PAL.trim, x, 0.05, lz - side * (PIT_LANE.w / 2), 0, 0));
    parts.push(pbox(w + 3, 0.02, 0.14, PAL.trim, x, 0.05, lz + side * (PIT_LANE.w / 2), 0, 0));
    for (let i = 0; i < 4; i++) {
      const cx = x - w / 2 + 0.4 + i * ((w - 0.8) / 3);
      for (const s of [-1, 1]) parts.push(pbox(0.95, 0.02, 0.22, PAL.gold, cx - 0.25, 0.055, lz + s * 0.32, -s * 0.6, 0));
    }
  }
  return merge(parts);
}

export function economySystem(): System<EconomyState> {
  let ctx: GameCtx;
  let saleMoney = 0;
  let saleUnits = 0;
  let coinAcc = 0;
  let saleCrop: CropId | null = null;
  const pitPos = new THREE.Vector3();
  const sold = { money: 0, units: 0, crop: null as CropId | null, x: 0, z: 0, done: false };

  function paintLanes(): void {
    const m = new THREE.Mesh(laneGeo(), MAT.std);
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    ctx.scene.add(m);
  }

  return {
    id: 'economy',
    order: 400,
    slice: {
      def: () => ({ money: 0, lifetime: 0, harvested: 0, sold: {} }),
      sanitize(raw) {
        const o = isObj(raw) ? raw : {};
        return {
          money: clampNum(o.money, 0, MAX_MONEY, false, 0),
          lifetime: clampNum(o.lifetime, 0, MAX_MONEY, false, 0),
          harvested: clampNum(o.harvested, 0, MAX_MONEY, false, 0),
          sold: numMap(o.sold, Object.keys(CROPS), 0, MAX_MONEY, false),
        };
      },
    },
    // money mid-drain into a pay pad is still the player's: a save never loses it
    save: () => ({ ...ctx.economy.s, money: Math.min(MAX_MONEY, ctx.economy.s.money + ctx.pads.held) }),
    init(c, st) {
      ctx = c;
      ctx.economy.s = st;
      const pit = ctx.world.pit;
      pitPos.set(pit.x, 0.3, pit.z);
      ctx.fx.grain.setMound(ctx.scene, pit.x, pit.z);
      paintLanes();
      ctx.fx.coins.onLand = () => {
        ctx.hud.draft.coinHits++;
        ctx.hud.touch();
        ctx.sfx.coin();
      };
      ctx.storage.addSink({
        id: 'pit',
        x: pit.x,
        z: pit.z,
        radius: 2.5,
        active: () => true,
        accept(units, value, crop, _veh, done) {
          const m = ctx.economy.saleValue(value, crop);
          ctx.economy.earn(m, 'sale');
          saleMoney += m;
          saleUnits += units;
          saleCrop = crop;
          if (crop) st.sold[crop] = (st.sold[crop] ?? 0) + units;
          coinAcc += units / 10;
          if (coinAcc >= 1) {
            const n = Math.min(4, Math.floor(coinAcc));
            coinAcc -= n;
            // the coin fountain bursts from the grain mound
            pitPos.y = ctx.fx.grain.moundTop();
            ctx.fx.coins.toCounter(pitPos, ctx.camera, n, ctx.clock.real);
          }
          sold.money = m;
          sold.units = units;
          sold.crop = crop;
          sold.x = pit.x;
          sold.z = pit.z;
          sold.done = done;
          if (done) {
            const big = saleMoney >= 1000;
            ctx.fx.overlay.text(pit.x, 3.2, pit.z, `+${money(saleMoney)}`, big ? 'big' : 'gold');
            if (big) ctx.sfx.jackpot();
            else ctx.sfx.coin();
            // shake follows the sale size (back-stack react(n))
            ctx.fx.juice.shake(big ? 0.35 : Math.min(0.3, 0.1 + saleMoney / 4000));
            const top = ctx.fx.grain.moundTop();
            ctx.fx.particles.emit('confetti', pit.x, top, pit.z, big ? 30 : 12);
            ctx.fx.particles.emit('sparkle', pit.x, top, pit.z, 16);
            ctx.fx.coins.toCounter(pitPos.set(pit.x, top, pit.z), ctx.camera, big ? 10 : 6, ctx.clock.real);
            ctx.fx.waves.spawn(pit.x, pit.z, 6, 0.7, 0xffd23f, 1.5);
            void saleUnits;
            void saleCrop;
            saleMoney = 0;
            saleUnits = 0;
            coinAcc = 0;
          }
          ctx.bus.emit('sold', sold);
        },
      });
    },
    update() {
      ctx.hud.draft.money = ctx.economy.s.money;
    },
  };
}
