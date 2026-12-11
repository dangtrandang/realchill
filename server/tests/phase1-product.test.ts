import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  enqueueOutboxCommand,
  loadOutbox,
  loadWifiFlag,
  saveOutbox,
  saveWifiFlag,
  syncOutbox,
} from '../../web/src/api/outbox.ts';
import { buildApp } from '../src/app.js';
import { advanceWorldTo } from '../src/clock/catchup.js';
import type { EnvConfig } from '../src/config/env.js';
import { loadGameConfig } from '../src/config/yaml-loader.js';
import { openDatabase, withTx } from '../src/db/client.js';
import { bootstrapWorld } from '../src/engine/bootstrap.js';
import {
  craftItem,
  equipGear,
  recruitScavenger,
  repairGear,
  unlockZone,
  upgradeBuilding,
  useItem,
} from '../src/engine/craft.js';
import {
  addInventoryItem,
  advanceExpeditionBoundary,
  claimExpedition,
  dispatchExpedition,
  getActiveExpedition,
  getActiveScavenger,
  replyExpeditionEvent,
} from '../src/engine/expedition.js';
import { rollAndInsertGear } from '../src/engine/gear.js';
import { applyDailyHeartbeat, getBuildingLevels } from '../src/engine/resource-cycle.js';
import { buildCoreWorldState, buildEspState } from '../src/api/state-view.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.resolve(__dirname, '..', '..', 'content', 'world');
const config = loadGameConfig(contentDir);

function createTestEnv(dbPath = ':memory:'): EnvConfig {
  return {
    port: 0,
    dbPath,
    contentDir,
    displayTz: 'Asia/Ho_Chi_Minh',
    ownerPassword: 'test-owner-password-123',
    cookieSecure: false,
    bootstrapDeviceToken: 'esp-boot-token-123',
  };
}

describe('Realchill Phase 1 Product Completion & E2E Scenarios', () => {
  it('progresses from a fresh Tier 1 world to unlocking and completing Tier 4 without cheating', () => {
    let nowMs = Date.UTC(2026, 11, 1, 1, 0, 0); // 08:00 GMT+7
    const db = openDatabase(':memory:');
    withTx(db, () => bootstrapWorld(db, config, { worldSeed: 'playthrough-t1-to-t4', nowUtcMs: nowMs }));

    const getInv = () => {
      const rows = db
        .prepare("SELECT item_id, qty FROM inventory_stacks WHERE world_id = 'default'")
        .all() as Array<{ item_id: string; qty: number }>;
      const map: Record<string, number> = {};
      for (const r of rows) map[r.item_id] = r.qty;
      return map;
    };

    const getUnlocked = () =>
      new Set(
        (
          db
            .prepare("SELECT zone_id FROM zone_unlocks WHERE world_id = 'default'")
            .all() as Array<{ zone_id: string }>
        ).map((r) => r.zone_id)
      );

    const getPerms = () =>
      new Set(
        (
          db
            .prepare("SELECT unlock_key FROM permanent_unlocks WHERE world_id = 'default'")
            .all() as Array<{ unlock_key: string }>
        ).map((r) => r.unlock_key)
      );

    const canAffordItems = (inv: Record<string, number>, req: Record<string, number>) =>
      Object.entries(req).every(([k, v]) => (inv[k] ?? 0) >= v);

    let tier4Completed = false;
    let expeditionsRun = 0;

    for (let step = 0; step < 300; step++) {
      // Đảm bảo có Scavenger sống
      let scav = getActiveScavenger(db, 'default');
      if (!scav) {
        const cand = db
          .prepare("SELECT id FROM scavengers WHERE world_id = 'default' AND status = 'CANDIDATE' LIMIT 1")
          .get() as { id: string };
        withTx(db, () => recruitScavenger(db, config, 'default', cand.id, nowMs));
        scav = getActiveScavenger(db, 'default')!;
      }

      // Duy trì tài nguyên & sức khỏe Scavenger bằng đồ kiếm được
      for (let fix = 0; fix < 3; fix++) {
        const inv = getInv();
        const res = db
          .prepare("SELECT water, food, power FROM base_resources WHERE world_id = 'default'")
          .get() as { water: number; food: number; power: number };
        scav = getActiveScavenger(db, 'default')!;
        if (res.water <= 22 && (inv.clean_water ?? 0) > 0) {
          withTx(db, () => useItem(db, config, 'default', 'clean_water', nowMs));
        } else if (res.food <= 22 && (inv.canned_food ?? 0) > 0) {
          withTx(db, () => useItem(db, config, 'default', 'canned_food', nowMs));
        } else if (scav.hp < 55 && (inv.herbal_medkit ?? 0) > 0) {
          withTx(db, () => useItem(db, config, 'default', 'herbal_medkit', nowMs));
        } else if (scav.radiation >= 45 && (inv.rad_away ?? 0) > 0) {
          withTx(db, () => useItem(db, config, 'default', 'rad_away', nowMs));
        } else if (scav.stamina < 45 && (inv.stim_coffee ?? 0) > 0) {
          withTx(db, () => useItem(db, config, 'default', 'stim_coffee', nowMs));
        } else {
          break;
        }
      }

      // Mặc trang bị tốt hơn nếu nhặt được
      const stashGear = db
        .prepare(
          "SELECT id, slot, rarity FROM gear_items WHERE world_id = 'default' AND location = 'STASH' ORDER BY CASE rarity WHEN 'epic' THEN 4 WHEN 'rare' THEN 3 WHEN 'uncommon' THEN 2 ELSE 1 END DESC LIMIT 1"
        )
        .get() as { id: string; slot: 'weapon' | 'armor' | 'accessory'; rarity: string } | undefined;
      scav = getActiveScavenger(db, 'default')!;
      if (stashGear) {
        const hasSlot =
          (stashGear.slot === 'weapon' && scav.weapon_gear_id) ||
          (stashGear.slot === 'armor' && scav.armor_gear_id) ||
          (stashGear.slot === 'accessory' && scav.accessory_gear_id);
        if (!hasSlot) {
          withTx(db, () => equipGear(db, 'default', stashGear.id, nowMs));
        }
      }

      // Sửa đồ nếu mòn quá
      const wornGear = db
        .prepare(
          "SELECT id FROM gear_items WHERE world_id = 'default' AND location = 'EQUIPPED' AND durability <= 2 LIMIT 1"
        )
        .get() as { id: string } | undefined;
      if (wornGear && (getInv().repair_kit ?? 0) > 0) {
        withTx(db, () => repairGear(db, config, 'default', wornGear.id, 'repair_kit', nowMs));
      }

      // Thực hiện các bước nâng cấp / chế tạo / mở khóa theo thứ tự ưu tiên tiến trình
      const inv = getInv();
      const levels = getBuildingLevels(db, 'default');
      const perms = getPerms();
      const unlocked = getUnlocked();
      const res = db
        .prepare("SELECT power FROM base_resources WHERE world_id = 'default'")
        .get() as { power: number };

      // 1. Chế giấy phép tầng khi đủ bàn
      if (!perms.has('filter_mask') && (levels.workbench ?? 1) >= 2) {
        const r = config.recipes.craft_filter_mask!;
        if (canAffordItems(inv, r.ingredients)) {
          withTx(db, () => craftItem(db, config, 'default', 'craft_filter_mask', nowMs));
        }
      }
      if (!perms.has('rad_suit') && (levels.workbench ?? 1) >= 3) {
        const r = config.recipes.craft_rad_suit!;
        if (canAffordItems(inv, r.ingredients)) {
          withTx(db, () => craftItem(db, config, 'default', 'craft_rad_suit', nowMs));
        }
      }

      // 2. Nâng công trình (ưu tiên radio_station -> workbench tới Lv3 -> solar_grid tới Lv2)
      const tryUpgrade = (bId: 'radio_station' | 'workbench' | 'solar_grid') => {
        const curLv = levels[bId] ?? 1;
        const nextCfg = config.buildings[bId]?.levels[String(curLv + 1)];
        if (!nextCfg?.upgrade_cost) return false;
        if (res.power < nextCfg.upgrade_cost.power) return false;
        if (!canAffordItems(getInv(), nextCfg.upgrade_cost.items)) return false;
        withTx(db, () => upgradeBuilding(db, config, 'default', bId, nowMs));
        return true;
      };

      if ((levels.radio_station ?? 1) < 4) {
        tryUpgrade('radio_station');
      }
      if ((levels.workbench ?? 1) < 3) {
        tryUpgrade('workbench');
      }
      if ((levels.solar_grid ?? 1) < 2) {
        tryUpgrade('solar_grid');
      }

      // 3. Mở khóa khu mới ngay khi đủ điều kiện
      const permsNow = getPerms();
      const lvNow = getBuildingLevels(db, 'default');
      const invNow = getInv();
      for (const zId of ['research_lab', 'flooded_metro', 'container_port', 'power_substation', 'field_hospital']) {
        if (unlocked.has(zId)) continue;
        const z = config.zones[zId]!;
        if (
          (lvNow.radio_station ?? 1) >= z.unlock.radio_station_level &&
          (invNow.map_fragment ?? 0) >= z.unlock.map_fragments_cost &&
          (!z.unlock.permanent_unlock_required || permsNow.has(z.unlock.permanent_unlock_required))
        ) {
          withTx(db, () => unlockZone(db, config, 'default', zId, nowMs));
          unlocked.add(zId);
        }
      }

      if (unlocked.has('research_lab') && tier4Completed) {
        break;
      }

      // 4. Chọn khu vực thám hiểm phù hợp tiến trình
      const worldRow = db
        .prepare("SELECT is_hibernating FROM worlds WHERE id = 'default'")
        .get() as { is_hibernating: number };
      const resCheck = db
        .prepare("SELECT water, power FROM base_resources WHERE world_id = 'default'")
        .get() as { water: number; power: number };
      const canEnterT34 =
        !worldRow.is_hibernating ||
        (resCheck.water > config.resources.floor_tier3_min_water &&
          resCheck.power > config.resources.floor_tier3_min_power);

      let targetZone = 'old_tenement';
      if (unlocked.has('research_lab') && canEnterT34) {
        targetZone = 'research_lab';
      } else if (unlocked.has('flooded_metro') && canEnterT34) {
        targetZone = unlocked.has('container_port') && step % 2 === 1 ? 'container_port' : 'flooded_metro';
      } else if (unlocked.has('power_substation')) {
        if ((invNow.herbal_medkit ?? 0) === 0 && unlocked.has('field_hospital') && step % 3 === 0) {
          targetZone = 'field_hospital';
        } else {
          targetZone = step % 4 === 3 ? 'abandoned_market' : 'power_substation';
        }
      } else {
        targetZone = (resCheck.water <= 28 || (invNow.canned_food ?? 0) < 2) && step % 2 === 1
          ? 'abandoned_market'
          : 'old_tenement';
      }

      // Nghỉ hồi thể lực nếu chưa đủ cho khu mục tiêu
      scav = getActiveScavenger(db, 'default')!;
      const neededStam = config.zones[targetZone]!.stamina_cost;
      if (scav.stamina < neededStam) {
        nowMs += 4 * 3600 * 1000;
        withTx(db, () => advanceWorldTo(db, config, 'default', nowMs));
        scav = getActiveScavenger(db, 'default')!;
        if (scav.stamina < neededStam) {
          targetZone = 'old_tenement';
          if (scav.stamina < config.zones.old_tenement!.stamina_cost) {
            nowMs += 4 * 3600 * 1000;
            withTx(db, () => advanceWorldTo(db, config, 'default', nowMs));
          }
        }
      }

      // Nếu ngủ đông làm khóa Tầng 3-4 khi đã có quyền vào Tầng 3-4, chờ solar_grid sạc hoặc fallback đi Tầng 1-2 kiếm nước/đồ
      const finalZone = config.zones[targetZone]!;
      if (finalZone.tier >= 3 && !canEnterT34) {
        targetZone = unlocked.has('power_substation') ? 'power_substation' : 'abandoned_market';
      }

      const exp = withTx(db, () => dispatchExpedition(db, config, 'default', targetZone, nowMs));
      expeditionsRun++;

      // Chạy đến giữa pha EXPLORING
      nowMs += (exp.travel_out_sec + exp.explore_sec) * 1000;
      withTx(db, () => advanceWorldTo(db, config, 'default', nowMs));

      const mid = getActiveExpedition(db, 'default');
      if (mid?.phase === 'WAITING_ORDER' && mid.pending_event_json) {
        const pending = JSON.parse(mid.pending_event_json) as {
          id: string;
          kind?: string;
          choices: Array<{ id: string; label: string }>;
        };
        const curScav = getActiveScavenger(db, 'default');
        // Phase 1 progression should not enter the new multi-step NPC trade submenu.
        // Prefer the direct friendly response for NPC encounters; NPC trading is tested separately.
        const choice = pending.kind === 'EXTERNAL_NPC'
          ? pending.choices.find((item) => item.id === 'friendly') ?? pending.choices[pending.choices.length - 1]!
          : curScav && curScav.hp >= 45
            ? pending.choices[0]!
            : pending.choices[pending.choices.length - 1]!;
        withTx(db, () =>
          replyExpeditionEvent(db, config, 'default', mid.id, pending.id, choice.id, nowMs)
        );
      }

      const afterMid = getActiveExpedition(db, 'default');
      if (afterMid && afterMid.phase !== 'ARRIVED_WAIT_CLAIM') {
        nowMs += (exp.return_sec + 5) * 1000;
        withTx(db, () => advanceWorldTo(db, config, 'default', nowMs));
      }

      const arrived = getActiveExpedition(db, 'default');
      if (arrived?.phase === 'ARRIVED_WAIT_CLAIM') {
        withTx(db, () => claimExpedition(db, config, 'default', arrived.id, nowMs));
        if (targetZone === 'research_lab') {
          tier4Completed = true;
        }
      }
    }

    const finalLevels = getBuildingLevels(db, 'default');
    const finalPerms = getPerms();
    const finalUnlocked = getUnlocked();

    expect(expeditionsRun).toBeGreaterThan(5);
    expect(finalLevels.radio_station).toBe(4);
    expect(finalLevels.workbench).toBeGreaterThanOrEqual(3);
    expect(finalPerms.has('filter_mask')).toBe(true);
    expect(finalPerms.has('rad_suit')).toBe(true);
    expect(finalUnlocked.has('flooded_metro')).toBe(true);
    expect(finalUnlocked.has('research_lab')).toBe(true);
    expect(tier4Completed).toBe(true);
  });

  it('applies background modifiers (electrician, field_medic, night_guard) accurately without double counting', () => {
    const t0 = Date.UTC(2026, 11, 1, 1, 0, 0);
    const db = openDatabase(':memory:');
    withTx(db, () => bootstrapWorld(db, config, { worldSeed: 'bg-mod-test', nowUtcMs: t0 }));

    // 1. electrician giảm encounter tại power_substation (-10%), không ảnh hưởng khu khác
    withTx(db, () => {
      db.prepare("UPDATE buildings SET level = 2 WHERE building_id = 'radio_station'").run();
      db.prepare("INSERT OR IGNORE INTO zone_unlocks (world_id, zone_id, unlocked_at_utc_ms) VALUES ('default', 'power_substation', ?)").run(t0);
    });
    const scav = getActiveScavenger(db, 'default')!;
    db.prepare("UPDATE scavengers SET background_id = 'electrician' WHERE id = ?").run(scav.id);

    let elecEncCount = 0;
    let guardEncCount = 0;
    for (let i = 0; i < 40; i++) {
      const ts = t0 + i * 10_000;
      db.prepare("UPDATE scavengers SET background_id = 'electrician', stamina = 100, status = 'IDLE' WHERE id = ?").run(scav.id);
      const exp1 = withTx(db, () => dispatchExpedition(db, config, 'default', 'power_substation', ts));
      withTx(db, () => advanceExpeditionBoundary(db, config, 'default', exp1.id, ts + exp1.travel_out_sec * 1000));
      const row1 = db.prepare('SELECT pending_event_json FROM expeditions WHERE id = ?').get(exp1.id) as { pending_event_json: string | null };
      if (row1.pending_event_json) elecEncCount++;
      db.prepare("UPDATE expeditions SET phase = 'CLAIMED' WHERE id = ?").run(exp1.id);

      db.prepare("UPDATE scavengers SET background_id = 'night_guard', stamina = 100, status = 'IDLE' WHERE id = ?").run(scav.id);
      const exp2 = withTx(db, () => dispatchExpedition(db, config, 'default', 'power_substation', ts + 1000));
      withTx(db, () => advanceExpeditionBoundary(db, config, 'default', exp2.id, ts + 1000 + exp2.travel_out_sec * 1000));
      const row2 = db.prepare('SELECT pending_event_json FROM expeditions WHERE id = ?').get(exp2.id) as { pending_event_json: string | null };
      if (row2.pending_event_json) guardEncCount++;
      db.prepare("UPDATE expeditions SET phase = 'CLAIMED' WHERE id = ?").run(exp2.id);
    }
    expect(elecEncCount).toBeLessThanOrEqual(guardEncCount);

    // 2. field_medic có extra_loot_slots_delta = -1 (1-2 rolls thay vì 2-3 rolls, vẫn >= 1 món)
    db.prepare("UPDATE scavengers SET background_id = 'field_medic', stamina = 100, status = 'IDLE' WHERE id = ?").run(scav.id);
    const expMedic = withTx(db, () => dispatchExpedition(db, config, 'default', 'old_tenement', t0 + 900_000));
    db.prepare("UPDATE expeditions SET phase = 'EXPLORING', pending_event_json = NULL WHERE id = ?").run(expMedic.id);
    withTx(db, () => advanceExpeditionBoundary(db, config, 'default', expMedic.id, t0 + 910_000));
    const afterMedic = db.prepare('SELECT staged_loot_json FROM expeditions WHERE id = ?').get(expMedic.id) as { staged_loot_json: string };
    const stagedMedic = JSON.parse(afterMedic.staged_loot_json) as { items: Record<string, number> };
    expect(Object.keys(stagedMedic.items).length).toBeGreaterThanOrEqual(1);
    db.prepare("UPDATE expeditions SET phase = 'CLAIMED' WHERE id = ?").run(expMedic.id);

    // 3. night_guard (+15% né) giảm sát thương encounter & clamp tổng né ở 55% (với gear 50% -> tối đa 55%, không phải 65%)
    const gearArmor = withTx(db, () =>
      rollAndInsertGear(db, config, {
        worldId: 'default',
        slot: 'armor',
        rarity: 'epic',
        rollSeed: 'evasion-cap-armor',
        location: 'EQUIPPED',
        nowUtcMs: t0,
      })
    );
    db.prepare('UPDATE gear_items SET affixes_json = ? WHERE id = ?').run(
      JSON.stringify([{ affix_id: 'evasion', value: 50 }]),
      gearArmor.id
    );
    db.prepare("UPDATE scavengers SET background_id = 'night_guard', armor_gear_id = ?, hp = 100, stamina = 100, status = 'IDLE' WHERE id = ?").run(
      gearArmor.id,
      scav.id
    );
    const expGuard = withTx(db, () => dispatchExpedition(db, config, 'default', 'old_tenement', t0 + 950_000));
    // enc_t4_lab_console / extract_core: hp_delta = -22. Với cap 55%: round(-22 * 0.45) = -10 => HP còn 90
    db.prepare("UPDATE expeditions SET phase = 'WAITING_ORDER', pending_event_json = ? WHERE id = ?").run(
      JSON.stringify({
        id: 'enc_t4_lab_console',
        kind: 'ENCOUNTER',
        title: 'Test evasion cap',
        pages: ['Test'],
        choices: [{ id: 'extract_core', label: 'Rút lõi' }],
      }),
      expGuard.id
    );
    withTx(db, () =>
      replyExpeditionEvent(db, config, 'default', expGuard.id, 'enc_t4_lab_console', 'extract_core', t0 + 960_000)
    );
    const scavAfterGuard = getActiveScavenger(db, 'default')!;
    expect(scavAfterGuard.hp).toBe(90);
  });

  it('preserves power atomically when craftItem fails due to missing ingredients and discounts workbench repair', () => {
    const t0 = Date.UTC(2026, 11, 1, 1, 0, 0);
    const db = openDatabase(':memory:');
    withTx(db, () => bootstrapWorld(db, config, { worldSeed: 'craft-atomic', nowUtcMs: t0 }));

    // Xóa hết cloth nhưng giữ đủ power -> craft_clean_water (power_cost: 4) phải fail và KHÔNG trừ power
    db.prepare("DELETE FROM inventory_stacks WHERE item_id = 'cloth'").run();
    const powerBefore = (
      db.prepare("SELECT power FROM base_resources WHERE world_id = 'default'").get() as { power: number }
    ).power;

    expect(() => craftItem(db, config, 'default', 'craft_clean_water', t0)).toThrowError(
      /Không đủ vật phẩm: cloth/
    );

    const powerAfter = (
      db.prepare("SELECT power FROM base_resources WHERE world_id = 'default'").get() as { power: number }
    ).power;
    expect(powerAfter).toBe(powerBefore);

    // Kiểm tra giảm giá sửa đồ tại Bàn Chế Tạo Lv3 (giảm 35%: scrap_metal 2 -> 1, cloth 1 -> 1)
    const scav = getActiveScavenger(db, 'default')!;
    db.prepare("UPDATE buildings SET level = 3 WHERE building_id = 'workbench'").run();
    db.prepare('UPDATE gear_items SET durability = 5 WHERE id = ?').run(scav.weapon_gear_id!);
    withTx(db, () => {
      addInventoryItem(db, config, 'default', 'cloth', 1, t0); // total 1 cloth, 6 scrap_metal
      repairGear(db, config, 'default', scav.weapon_gear_id!, 'workbench', t0);
    });
    const scrapLeft = (
      db.prepare("SELECT qty FROM inventory_stacks WHERE item_id = 'scrap_metal'").get() as { qty: number }
    ).qty;
    expect(scrapLeft).toBe(5); // 6 - 1 = 5
  });

  it('decodes story_tape sequentially into Event Ledger without touching morale or allowing extra decodes', () => {
    const t0 = Date.UTC(2026, 11, 1, 1, 0, 0);
    const db = openDatabase(':memory:');
    withTx(db, () => bootstrapWorld(db, config, { worldSeed: 'tape-test', nowUtcMs: t0 }));

    const scavBefore = getActiveScavenger(db, 'default')!;
    withTx(db, () => addInventoryItem(db, config, 'default', 'story_tape', 5, t0));

    for (let i = 0; i < 4; i++) {
      withTx(db, () => useItem(db, config, 'default', 'story_tape', t0 + (i + 1) * 1000));
    }

    const decodedCount = (
      db.prepare("SELECT COUNT(*) AS cnt FROM decoded_tapes WHERE world_id = 'default'").get() as { cnt: number }
    ).cnt;
    expect(decodedCount).toBe(4);

    // Không đụng morale
    const scavAfter = getActiveScavenger(db, 'default')!;
    expect(scavAfter.morale).toBe(scavBefore.morale);

    // Ghi đúng 4 dòng STORY_TAPE_DECODED vào Event Ledger
    const ledgerRows = db
      .prepare("SELECT * FROM event_ledger WHERE world_id = 'default' AND event_type = 'STORY_TAPE_DECODED'")
      .all();
    expect(ledgerRows).toHaveLength(4);

    // Lần thứ 5 từ chối và KHÔNG trừ cuộn băng còn lại
    expect(() =>
      withTx(db, () => useItem(db, config, 'default', 'story_tape', t0 + 9000))
    ).toThrowError(/đã được giải mã/);

    const tapeLeft = (
      db.prepare("SELECT qty FROM inventory_stacks WHERE item_id = 'story_tape'").get() as { qty: number }
    ).qty;
    expect(tapeLeft).toBe(1);
  });

  it('avoids duplicate Heartbeat ledger entries, records food production, and advances clock before time_scale change', async () => {
    const t0 = Date.UTC(2026, 11, 1, 1, 0, 0); // 08:00 GMT+7
    const db = openDatabase(':memory:');
    withTx(db, () => bootstrapWorld(db, config, { worldSeed: 'hb-dedup', nowUtcMs: t0 }));

    const tDay2 = t0 + 24 * 3600 * 1000;
    withTx(db, () => advanceWorldTo(db, config, 'default', tDay2));
    withTx(db, () => advanceWorldTo(db, config, 'default', tDay2 + 1000));
    withTx(db, () => applyDailyHeartbeat(db, config, 'default', tDay2 + 24 * 3600 * 1000, '2026-12-03', true));

    const hbRows = db
      .prepare("SELECT facts_json FROM event_ledger WHERE world_id = 'default' AND event_type = 'DAILY_HEARTBEAT'")
      .all() as Array<{ facts_json: string }>;
    expect(hbRows).toHaveLength(2);
    const parsedFacts = JSON.parse(hbRows[0]!.facts_json) as {
      produced: { power: number; water: number; food: number };
    };
    expect(parsedFacts.produced).toEqual({ power: 6, water: 4, food: 4 });

    // API test: đổi time_scale sau khi trôi 5s -> không làm mất mốc thời gian hay nhảy sai ngày
    const dbApi = openDatabase(':memory:');
    const app = await buildApp({ db: dbApi, config, env: createTestEnv(), logger: false });
    try {
      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { password: 'test-owner-password-123' },
      });
      const cookie = String(login.headers['set-cookie']).split(';')[0]!;

      // Lùi last_advanced_at_utc_ms về 5 giây trước để kiểm tra PATCH /admin/settings có gọi advanceWorldTo trước khi set 100x
      const beforeAdvance = Date.now() - 5000;
      dbApi.prepare("UPDATE worlds SET last_advanced_at_utc_ms = ? WHERE id = 'default'").run(beforeAdvance);

      const patchRes = await app.inject({
        method: 'PATCH',
        url: '/api/v1/admin/settings',
        headers: { cookie },
        payload: { time_scale: 100 },
      });
      expect(patchRes.statusCode).toBe(200);

      const worldRow = dbApi
        .prepare("SELECT time_scale, last_advanced_at_utc_ms, last_heartbeat_day FROM worlds WHERE id = 'default'")
        .get() as { time_scale: number; last_advanced_at_utc_ms: number; last_heartbeat_day: string };
      expect(worldRow.time_scale).toBe(100);
      expect(worldRow.last_advanced_at_utc_ms).toBeGreaterThan(beforeAdvance);
    } finally {
      await app.close();
      dbApi.close();
      db.close();
    }
  });

  it('persists world state, inventory, decoded tapes, and device tokens across server restart on disk SQLite', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'realchill-restart-'));
    const dbPath = path.join(tmpDir, 'game.db');
    const env = createTestEnv(dbPath);

    try {
      // Phiên 1: khởi tạo, tạo token, giải mã story_tape, nâng cấp công trình rồi đóng server + DB
      const db1 = openDatabase(dbPath);
      const app1 = await buildApp({ db: db1, config, env, logger: false });
      let deviceToken = '';
      let revBeforeClose = 0;

      try {
        const login1 = await app1.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          payload: { password: env.ownerPassword },
        });
        const cookie1 = String(login1.headers['set-cookie']).split(';')[0]!;

        const tokRes = await app1.inject({
          method: 'POST',
          url: '/api/v1/admin/device-tokens',
          headers: { cookie: cookie1 },
          payload: { device_id: 'esp-persist-01', device_type: 'ESP32', label: 'Test Persist' },
        });
        expect(tokRes.statusCode).toBe(201);
        deviceToken = (tokRes.json() as { token: string }).token;

        withTx(db1, () => addInventoryItem(db1, config, 'default', 'story_tape', 1, Date.now()));
        const cmdRes = await app1.inject({
          method: 'POST',
          url: '/api/v1/commands',
          headers: { cookie: cookie1 },
          payload: {
            idempotency_key: 'persist-decode-1',
            command_type: 'USE_ITEM',
            payload: { item_id: 'story_tape' },
          },
        });
        expect(cmdRes.statusCode).toBe(200);
        revBeforeClose = cmdRes.json().command_result.resulting_state_rev;
      } finally {
        await app1.close();
        db1.close();
      }

      // Phiên 2: mở lại DB cũ trên đĩa và buildApp mới
      const db2 = openDatabase(dbPath);
      const app2 = await buildApp({ db: db2, config, env, logger: false });
      try {
        const espState = await app2.inject({
          method: 'GET',
          url: '/api/v1/esp/state',
          headers: { authorization: `Bearer ${deviceToken}` },
        });
        expect(espState.statusCode).toBe(200);
        expect(espState.json().protocol_version).toBe(1);
        expect(espState.json().state.rev).toBe(revBeforeClose);

        const login2 = await app2.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          payload: { password: env.ownerPassword },
        });
        const cookie2 = String(login2.headers['set-cookie']).split(';')[0]!;
        const state2 = await app2.inject({
          method: 'GET',
          url: '/api/v1/world/state',
          headers: { cookie: cookie2 },
        });
        expect(state2.statusCode).toBe(200);
        const body2 = state2.json();
        expect(body2.decoded_tapes).toHaveLength(1);
        expect(body2.decoded_tapes[0].id).toBe('tape_01_tram09_log');
        expect(body2.radio_bulletin.headline).toBeTruthy();
      } finally {
        await app2.close();
        db2.close();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('handles offline Outbox reload persistence, sync failure preservation, idempotency, stale protection, and CRISIS priority', async () => {
    // 1. Outbox storage + failure retention + reload persistence
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
    };

    saveWifiFlag(storage, false);
    expect(loadWifiFlag(storage)).toBe(false);

    let queue = loadOutbox(storage);
    queue = enqueueOutboxCommand(queue, {
      idempotency_key: 'esp-out-1',
      command_type: 'USE_ITEM',
      payload: { item_id: 'clean_water' },
      label: 'Uống nước',
    });
    saveOutbox(storage, queue);

    // Giả lập reload simulator -> dữ liệu outbox và cờ wifi vẫn còn
    const reloaded = loadOutbox(storage);
    expect(reloaded).toHaveLength(1);
    expect(reloaded[0]!.client_seq).toBe(1);

    // Đồng bộ thất bại -> không xóa Outbox
    await expect(
      syncOutbox(reloaded, async () => {
        throw new Error('503 Network Down');
      })
    ).rejects.toThrow(/503/);
    expect(loadOutbox(storage)).toHaveLength(1);

    // Bật lại Wi-Fi và đồng bộ thành công -> gọi thật qua API
    const db = openDatabase(':memory:');
    const env = createTestEnv();
    const app = await buildApp({ db, config, env, logger: false });
    try {
      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { password: env.ownerPassword },
      });
      const cookie = String(login.headers['set-cookie']).split(';')[0]!;

      // Tiêu sạch herbal_medkit trước trên Web để test lệnh cũ ESP32 (SKIPPED_STALE)
      await app.inject({
        method: 'POST',
        url: '/api/v1/commands',
        headers: { cookie },
        payload: {
          idempotency_key: 'web-drain-medkit',
          command_type: 'USE_ITEM',
          payload: { item_id: 'herbal_medkit' },
        },
      });
      const waterBefore = (
        db.prepare("SELECT water FROM base_resources WHERE world_id = 'default'").get() as { water: number }
      ).water;

      // Thêm 1 lệnh cũ hết thuốc vào Outbox
      const batch = enqueueOutboxCommand(loadOutbox(storage), {
        idempotency_key: 'esp-out-2-stale',
        command_type: 'USE_ITEM',
        payload: { item_id: 'herbal_medkit' },
      });
      saveOutbox(storage, batch);

      const espState = await app.inject({
        method: 'GET', url: '/api/v1/esp/state',
        headers: { authorization: `Bearer ${env.bootstrapDeviceToken}` },
      });
      const protocolWorldId = espState.json().world_id as string;
      const v1Batch = batch.map((cmd) => ({
        command_id: cmd.idempotency_key,
        client_seq: cmd.client_seq,
        command_type: cmd.command_type,
        payload: cmd.payload,
      }));
      const syncOut = await syncOutbox(loadOutbox(storage), async (cmds) => {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/esp/sync',
          headers: { authorization: `Bearer ${env.bootstrapDeviceToken}` },
          payload: {
            protocol_version: 1, world_id: protocolWorldId,
            commands: cmds.map((cmd) => ({
              command_id: cmd.idempotency_key, client_seq: cmd.client_seq,
              command_type: cmd.command_type, payload: cmd.payload,
            })),
          },
        });
        expect(res.statusCode).toBe(200);
        return res.json();
      });
      saveOutbox(storage, syncOut.remaining);
      expect(loadOutbox(storage)).toHaveLength(0);
      expect(syncOut.result.results.map((result: { status: string }) => result.status)).toEqual(['accepted', 'rejected']);

      // Gửi lại đúng batch đó (replay) -> idempotency giữ nguyên nước không cộng 2 lần
      const replay = await app.inject({
        method: 'POST',
        url: '/api/v1/esp/sync',
        headers: { authorization: `Bearer ${env.bootstrapDeviceToken}` },
        payload: {
          protocol_version: 1, world_id: protocolWorldId,
          commands: v1Batch,
        },
      });
      expect(replay.statusCode).toBe(200);
      const waterAfter = (
        db.prepare("SELECT water FROM base_resources WHERE world_id = 'default'").get() as { water: number }
      ).water;
      expect(waterAfter).toBe(waterBefore + config.items.clean_water!.effects!.base_water!);

      // Kiểm tra CRISIS_PENDING giữ trạng thái và ưu tiên trên ESP32 & Radio Bulletin khi offline 5 ngày
      const now = Date.now();
      db.prepare(
        `INSERT INTO crises (
          id, world_id, threat_system, cause_chain_key, severity, status, title, payload_json, created_at_utc_ms
        ) VALUES ('crisis_test_1', 'default', 'mutant_beast', 'chain_1', 2, 'CRISIS_PENDING', 'Đàn thú áp sát cửa hầm', '{}', ?)`
      ).run(now);

      withTx(db, () => advanceWorldTo(db, config, 'default', now + 5 * 24 * 3600_000));
      const crisisRow = db
        .prepare("SELECT status FROM crises WHERE id = 'crisis_test_1'")
        .get() as { status: string };
      expect(crisisRow.status).toBe('CRISIS_PENDING');

      const espSnap = buildEspState(db, config, 'default', now + 5 * 24 * 3600_000);
      expect(espSnap.alert_priority).toBe('CRISIS');
      expect(espSnap.haptic).toBe('DANGER');
      expect(Buffer.byteLength(JSON.stringify(espSnap), 'utf8')).toBeLessThanOrEqual(3584);

      const coreSnap = buildCoreWorldState(db, config, 'default', now + 5 * 24 * 3600_000);
      expect(coreSnap.radio_bulletin.severity).toBe('ALERT');
      expect(coreSnap.radio_bulletin.headline).toContain('KHẨN');
    } finally {
      await app.close();
      db.close();
    }
  });
});
