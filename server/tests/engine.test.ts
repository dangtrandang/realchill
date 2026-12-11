import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { advanceWorldTo } from '../src/clock/catchup.js';
import { loadGameConfig } from '../src/config/yaml-loader.js';
import { openDatabase, withGameplayTx, withTx } from '../src/db/client.js';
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
  claimExpedition,
  dispatchExpedition,
  getActiveExpedition,
  getActiveScavenger,
  replyExpeditionEvent,
} from '../src/engine/expedition.js';
import { computeGearBonuses, rollAndInsertGear } from '../src/engine/gear.js';
import { applyDailyHeartbeat } from '../src/engine/resource-cycle.js';
import { isEligibleBaseDefender } from '../src/extensions/combat-resolver.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.resolve(__dirname, '..', '..', 'content', 'world');
const config = loadGameConfig(contentDir);

describe('Realchill Phase 1 Engine', () => {
  it('increments gameplay revision once per changed transaction and not for no-op gameplay writes', () => {
    const t0 = Date.UTC(2026, 11, 1, 1, 0, 0);
    const db = openDatabase(':memory:');
    withTx(db, () => bootstrapWorld(db, config, { worldSeed: 'revision-test', nowUtcMs: t0 }));
    const revision = () => (db.prepare("SELECT state_rev FROM worlds WHERE id='default'").get() as { state_rev: number }).state_rev;
    const initial = revision();
    withGameplayTx(db, 'default', () => {
      db.prepare("UPDATE base_resources SET water=water-1 WHERE world_id='default'").run();
      db.prepare("UPDATE base_resources SET water=water+1 WHERE world_id='default'").run();
    });
    expect(revision()).toBe(initial);
    withGameplayTx(db, 'default', () => {
      db.prepare("UPDATE base_resources SET water=water-1 WHERE world_id='default'").run();
      db.prepare("UPDATE base_resources SET food=food-1 WHERE world_id='default'").run();
    });
    expect(revision()).toBe(initial + 1);
    db.close();
  });

  it('bootstraps deterministically with the same world_seed', () => {
    const t0 = Date.UTC(2026, 11, 1, 5, 0, 0);
    const db1 = openDatabase(':memory:');
    const db2 = openDatabase(':memory:');

    withTx(db1, () => bootstrapWorld(db1, config, { worldSeed: 'seed-alpha', nowUtcMs: t0 }));
    withTx(db2, () => bootstrapWorld(db2, config, { worldSeed: 'seed-alpha', nowUtcMs: t0 }));

    const s1 = getActiveScavenger(db1, 'default')!;
    const s2 = getActiveScavenger(db2, 'default')!;
    expect(s1.name).toBe(s2.name);
    expect(s1.background_id).toBe(s2.background_id);

    const g1 = db1.prepare('SELECT affixes_json FROM gear_items').all();
    const g2 = db2.prepare('SELECT affixes_json FROM gear_items').all();
    expect(g1).toEqual(g2);
  });

  it('catches up 10 offline days to hibernation floor without killing at base and recovers via solar_grid', () => {
    const t0 = Date.UTC(2026, 11, 1, 0, 0, 0); // 07:00 GMT+7
    const db = openDatabase(':memory:');
    withTx(db, () => bootstrapWorld(db, config, { worldSeed: 'hib-test', nowUtcMs: t0 }));

    // Nhảy qua 10 ngày offline (60 - 6*9 = 6 -> chạm sàn 10 từ ngày thứ 9)
    const t10 = t0 + 10 * 24 * 3600 * 1000;
    withTx(db, () => advanceWorldTo(db, config, 'default', t10));

    const res = db
      .prepare('SELECT water, food, power FROM base_resources WHERE world_id = ?')
      .get('default') as { water: number; food: number; power: number };
    const world = db
      .prepare('SELECT is_hibernating FROM worlds WHERE id = ?')
      .get('default') as { is_hibernating: number };
    const scav = getActiveScavenger(db, 'default')!;

    expect(res.water).toBe(10);
    expect(res.food).toBe(10);
    expect(res.power).toBeGreaterThanOrEqual(10);
    expect(world.is_hibernating).toBe(1);
    expect(scav.status).toBe('IDLE');
    expect(scav.hp).toBe(100);

    // Chỉ có 1 bản ghi OFFLINE_CATCHUP_SUMMARY thay vì 10 bản ghi lẻ
    const summaryCount = (
      db
        .prepare("SELECT COUNT(*) AS cnt FROM event_ledger WHERE event_type = 'OFFLINE_CATCHUP_SUMMARY'")
        .get() as { cnt: number }
    ).cnt;
    expect(summaryCount).toBe(1);

    // Nâng cấp solar_grid Lv2 (+11 power/day vs -8 drain = +3 net) và cấp nước/đồ ăn -> tự thoát ngủ đông
    withTx(db, () => {
      db.prepare('UPDATE base_resources SET power = 15 WHERE world_id = ?').run('default');
      addInventoryItem(db, config, 'default', 'scrap_metal', 20, t10);
      addInventoryItem(db, config, 'default', 'electronic_parts', 10, t10);
      addInventoryItem(db, config, 'default', 'battery_cell', 2, t10);
      // Quyết định #1: power = 15, cost = 10 -> trừ còn 5 (< 10) vẫn hợp lệ!
      upgradeBuilding(db, config, 'default', 'solar_grid', t10);
    });

    const afterUpgrade = db
      .prepare('SELECT power FROM base_resources WHERE world_id = ?')
      .get('default') as { power: number };
    expect(afterUpgrade.power).toBe(5);

    // Chạy 2 chu kỳ Heartbeat: solar_grid Lv2 (+11) kéo power từ 5 -> 16 -> drain 8 -> 10, rồi +11 -> 21 -> drain 8 -> 13 (> 10)!
    withTx(db, () => {
      applyDailyHeartbeat(db, config, 'default', t10 + 24 * 3600_000, '2026-12-12', false);
      applyDailyHeartbeat(db, config, 'default', t10 + 48 * 3600_000, '2026-12-13', false);
    });

    const afterSolarRecovery = db
      .prepare('SELECT power FROM base_resources WHERE world_id = ?')
      .get('default') as { power: number };
    expect(afterSolarRecovery.power).toBe(13);

    // Dùng nước và đồ ăn để water & food vượt 10 -> tự thoát ngủ đông
    withTx(db, () => {
      addInventoryItem(db, config, 'default', 'clean_water', 1, t10);
      addInventoryItem(db, config, 'default', 'canned_food', 1, t10);
      useItem(db, config, 'default', 'clean_water', t10 + 48 * 3600_000 + 1000);
      useItem(db, config, 'default', 'canned_food', t10 + 48 * 3600_000 + 2000);
    });

    const worldRecovered = db
      .prepare('SELECT is_hibernating FROM worlds WHERE id = ?')
      .get('default') as { is_hibernating: number };
    expect(worldRecovered.is_hibernating).toBe(0);
  });

  it('deducts full stamina upfront, caps negative speed_boost at -45%, and times out WAITING_ORDER at 36h', () => {
    const t0 = Date.UTC(2026, 11, 1, 1, 0, 0);
    const db = openDatabase(':memory:');
    withTx(db, () => bootstrapWorld(db, config, { worldSeed: 'rts-seed-99', nowUtcMs: t0 }));

    // Trang bị 3 món đều có speed_boost -20% (tổng -60% -> phải bị cap ở -45%)
    withTx(db, () => {
      const slots: Array<'weapon' | 'armor' | 'accessory'> = ['weapon', 'armor', 'accessory'];
      for (const slot of slots) {
        const g = rollAndInsertGear(db, config, {
          worldId: 'default',
          slot,
          rarity: 'epic',
          rollSeed: `cap-test-${slot}`,
          location: 'STASH',
          nowUtcMs: t0,
        });
        db.prepare('UPDATE gear_items SET affixes_json = ? WHERE id = ?').run(
          JSON.stringify([{ affix_id: 'speed_boost', value: -20 }]),
          g.id
        );
        equipGear(db, 'default', g.id, t0);
      }
    });

    const scavBefore = getActiveScavenger(db, 'default')!;
    const bonuses = computeGearBonuses(db, config, scavBefore);
    expect(bonuses.speed_boost).toBe(-45);

    const exp = withTx(db, () => dispatchExpedition(db, config, 'default', 'old_tenement', t0));
    const scavAfterDispatch = getActiveScavenger(db, 'default')!;
    // Quyết định #2: trừ toàn bộ stamina_cost (15) ngay lúc xuất phát
    expect(scavAfterDispatch.stamina).toBe(85);
    expect(exp.total_duration_sec).toBeLessThan(900);

    // Chạy đến giữa pha EXPLORING; nếu gặp WAITING_ORDER thì kiểm tra timeout 36h
    const tMid = t0 + (exp.travel_out_sec + exp.explore_sec) * 1000;
    withTx(db, () => advanceWorldTo(db, config, 'default', tMid));
    const expMid = getActiveExpedition(db, 'default')!;

    if (expMid.phase === 'WAITING_ORDER') {
      // Nhảy vượt quá 36h timeout -> phải tự rút về và ARRIVED_WAIT_CLAIM
      const tTimeout = tMid + 37 * 3600 * 1000;
      withTx(db, () => advanceWorldTo(db, config, 'default', tTimeout));
      const expDone = getActiveExpedition(db, 'default')!;
      expect(expDone.phase).toBe('ARRIVED_WAIT_CLAIM');
      expect(expDone.chosen_option_id).toBe('SAFE_RETREAT_TIMEOUT');
    } else {
      const tEnd = t0 + (exp.total_duration_sec + 5) * 1000;
      withTx(db, () => advanceWorldTo(db, config, 'default', tEnd));
      const expDone = getActiveExpedition(db, 'default')!;
      expect(expDone.phase).toBe('ARRIVED_WAIT_CLAIM');
    }

    const claimRes = withTx(db, () =>
      claimExpedition(db, config, 'default', exp.id, t0 + 40 * 3600 * 1000)
    );
    expect(Object.keys(claimRes.grantedItems).length).toBeGreaterThan(0);
    expect(getActiveScavenger(db, 'default')!.status).toBe('IDLE');
  });

  it('enforces map_fragment 1-time spend and permanent_unlocks for filter_mask without consuming again', () => {
    const t0 = Date.UTC(2026, 11, 1, 1, 0, 0);
    const db = openDatabase(':memory:');
    withTx(db, () => bootstrapWorld(db, config, { worldSeed: 'unlock-test', nowUtcMs: t0 }));

    withTx(db, () => {
      // Nâng radio_station lên Lv3 và workbench lên Lv2 để chế filter_mask
      db.prepare("UPDATE buildings SET level = 3 WHERE building_id = 'radio_station'").run();
      db.prepare("UPDATE buildings SET level = 2 WHERE building_id = 'workbench'").run();
      addInventoryItem(db, config, 'default', 'map_fragment', 3, t0);
      addInventoryItem(db, config, 'default', 'scrap_metal', 20, t0);
      addInventoryItem(db, config, 'default', 'cloth', 20, t0);
      addInventoryItem(db, config, 'default', 'electronic_parts', 10, t0);

      craftItem(db, config, 'default', 'craft_filter_mask', t0);
      // Nếu xóa vật phẩm trong túi đi vẫn phải giữ quyền mở khóa vĩnh viễn!
      db.prepare("DELETE FROM inventory_stacks WHERE item_id = 'filter_mask'").run();
      unlockZone(db, config, 'default', 'container_port', t0);
    });

    const fragRow = db
      .prepare("SELECT qty FROM inventory_stacks WHERE item_id = 'map_fragment'")
      .get() as { qty: number };
    expect(fragRow.qty).toBe(1); // container_port tốn 2 map_fragment

    // Xuất phát đi container_port (Tầng 3) thành công mà không cần giữ filter_mask trong kho
    const exp = withTx(db, () => dispatchExpedition(db, config, 'default', 'container_port', t0 + 1000));
    expect(exp.zone_id).toBe('container_port');
  });

  it('disables buffs at durability 0 without deleting gear and restores after repair', () => {
    const t0 = Date.UTC(2026, 11, 1, 1, 0, 0);
    const db = openDatabase(':memory:');
    withTx(db, () => bootstrapWorld(db, config, { worldSeed: 'dur-test', nowUtcMs: t0 }));

    const scav = getActiveScavenger(db, 'default')!;
    const gearId = scav.weapon_gear_id!;
    db.prepare('UPDATE gear_items SET durability = 0, affixes_json = ? WHERE id = ?').run(
      JSON.stringify([{ affix_id: 'combat_power', value: 15 }]),
      gearId
    );

    expect(computeGearBonuses(db, config, scav).combat_power).toBe(0);
    expect(isEligibleBaseDefender(scav, [0])).toBe(false);

    withTx(db, () => {
      addInventoryItem(db, config, 'default', 'repair_kit', 1, t0);
      repairGear(db, config, 'default', gearId, 'repair_kit', t0);
    });

    expect(computeGearBonuses(db, config, scav).combat_power).toBe(15);
    expect(isEligibleBaseDefender(scav, [20])).toBe(true);
  });

  it('handles fixed-clock event deadlines, timeout zero, and direct late-reply rejection', () => {
    const t0 = Date.UTC(2026, 11, 1, 1, 0, 0);
    const enc = config.encounters[0]!;
    const choice = enc.choices[0]!;
    const createWaiting = (timeoutMs: number) => {
      const db = openDatabase(':memory:');
      withTx(db, () => bootstrapWorld(db, config, { worldSeed: `deadline-${timeoutMs}`, nowUtcMs: t0 }));
      const exp = withTx(db, () => dispatchExpedition(db, config, 'default', 'old_tenement', t0));
      db.prepare(`UPDATE expeditions SET phase='WAITING_ORDER', pending_event_json=?, waiting_order_deadline_utc_ms=? WHERE id=?`)
        .run(JSON.stringify({ id: enc.id, kind: 'ENCOUNTER', title: enc.title, pages: enc.pages,
          choices: enc.choices.map(({ id, label }) => ({ id, label })) }), timeoutMs > 0 ? t0 + timeoutMs : null, exp.id);
      return { db, exp };
    };

    const before = createWaiting(1000);
    expect(() => withTx(before.db, () => replyExpeditionEvent(before.db, config, 'default', before.exp.id, enc.id, choice.id, t0 + 999))).not.toThrow();
    before.db.close();

    for (const lateBy of [0, 1]) {
      const late = createWaiting(1000);
      const atOrAfter = t0 + 1000 + lateBy;
      withTx(late.db, () => advanceWorldTo(late.db, config, 'default', atOrAfter));
      const timedOut = late.db.prepare('SELECT phase, chosen_option_id FROM expeditions WHERE id=?').get(late.exp.id) as { phase: string; chosen_option_id: string };
      expect(timedOut.phase).toBe('RETURNING');
      expect(timedOut.chosen_option_id).toBe('SAFE_RETREAT_TIMEOUT');
      expect(() => withTx(late.db, () => replyExpeditionEvent(late.db, config, 'default', late.exp.id, enc.id, choice.id, atOrAfter))).toThrow(/quá hạn|chờ trả lời/i);
      late.db.close();
    }

    const infinite = createWaiting(0);
    withTx(infinite.db, () => advanceWorldTo(infinite.db, config, 'default', t0 + 10_000));
    expect((infinite.db.prepare('SELECT phase FROM expeditions WHERE id=?').get(infinite.exp.id) as { phase: string }).phase).toBe('WAITING_ORDER');
    expect(() => withTx(infinite.db, () => replyExpeditionEvent(infinite.db, config, 'default', infinite.exp.id, enc.id, choice.id, t0 + 10_000))).not.toThrow();
    infinite.db.close();
  });

  it('supports an independently recruited reserve and dispatches the selected roster member', () => {
    const now = Date.UTC(2026, 11, 2, 1, 0, 0);
    const db = openDatabase(':memory:');
    try {
      withTx(db, () => bootstrapWorld(db, config, { worldSeed: 'roster-select', nowUtcMs: now }));
      const starter = getActiveScavenger(db, 'default')!;
      const reserve = db.prepare("SELECT id FROM scavengers WHERE world_id = 'default' AND status = 'CANDIDATE'").get() as { id: string };
      withTx(db, () => recruitScavenger(db, config, 'default', reserve.id, now + 1));
      const idle = db.prepare("SELECT id FROM scavengers WHERE world_id = 'default' AND status = 'IDLE'").all() as Array<{ id: string }>;
      expect(idle).toHaveLength(2);
      expect(idle.map((row) => row.id)).toContain(starter.id);

      const expedition = withTx(db, () => dispatchExpedition(db, config, 'default', 'old_tenement', now + 2, reserve.id));
      expect(expedition.scavenger_id).toBe(reserve.id);
      expect(getActiveScavenger(db, 'default')?.id).toBe(reserve.id);
      expect(db.prepare("SELECT id FROM scavengers WHERE id = ? AND status = 'IDLE'").get(starter.id)).toBeTruthy();
    } finally {
      db.close();
    }
  });

  it('handles scavenger death, corpse_beacon creation, recruitment, and gear recovery', () => {
    const t0 = Date.UTC(2026, 11, 1, 1, 0, 0);
    const db = openDatabase(':memory:');
    withTx(db, () => bootstrapWorld(db, config, { worldSeed: 'beacon-test', nowUtcMs: t0 }));

    const scav1 = getActiveScavenger(db, 'default')!;
    const oldWeaponId = scav1.weapon_gear_id!;
    const exp = withTx(db, () => dispatchExpedition(db, config, 'default', 'old_tenement', t0));

    // Ép trạng thái WAITING_ORDER với lựa chọn gây mất 100 HP để kiểm tra quy trình hy sinh + beacon
    db.prepare(
      `UPDATE expeditions SET phase = 'WAITING_ORDER', pending_event_json = ? WHERE id = ?`
    ).run(
      JSON.stringify({
        id: 'enc_t4_lab_console',
        kind: 'ENCOUNTER',
        title: 'Test lethal',
        pages: ['Nguy hiểm.'],
        choices: [{ id: 'extract_core', label: 'Rút lõi' }],
      }),
      exp.id
    );
    db.prepare('UPDATE scavengers SET hp = 10 WHERE id = ?').run(scav1.id);

    withTx(db, () =>
      replyExpeditionEvent(db, config, 'default', exp.id, 'enc_t4_lab_console', 'extract_core', t0 + 1000)
    );

    expect(getActiveScavenger(db, 'default')).toBeUndefined();
    const beacon = db
      .prepare("SELECT * FROM corpse_beacons WHERE status = 'ACTIVE'")
      .get() as { id: string; zone_id: string };
    expect(beacon.zone_id).toBe('old_tenement');

    const gearOnBeacon = db
      .prepare('SELECT location, corpse_beacon_id FROM gear_items WHERE id = ?')
      .get(oldWeaponId) as { location: string; corpse_beacon_id: string };
    expect(gearOnBeacon.location).toBe('CORPSE_BEACON');
    expect(gearOnBeacon.corpse_beacon_id).toBe(beacon.id);

    // Tuyển ứng viên mới và phái tới đúng khu cũ để thu hồi
    const candidates = db
      .prepare("SELECT id FROM scavengers WHERE status = 'CANDIDATE'")
      .all() as Array<{ id: string }>;
    expect(candidates.length).toBe(3);

    withTx(db, () => recruitScavenger(db, config, 'default', candidates[0]!.id, t0 + 2000));
    const exp2 = withTx(db, () => dispatchExpedition(db, config, 'default', 'old_tenement', t0 + 3000));
    withTx(db, () =>
      advanceWorldTo(
        db,
        config,
        'default',
        t0 + 3000 + (exp2.travel_out_sec + exp2.explore_sec) * 1000
      )
    );

    const exp2Wait = getActiveExpedition(db, 'default')!;
    expect(exp2Wait.phase).toBe('WAITING_ORDER');
    const pending2 = JSON.parse(exp2Wait.pending_event_json!) as { id: string };
    expect(pending2.id).toBe(`corpse_beacon_${beacon.id}`);

    withTx(db, () =>
      replyExpeditionEvent(
        db,
        config,
        'default',
        exp2.id,
        pending2.id,
        'reclaim',
        t0 + 3000 + (exp2.travel_out_sec + exp2.explore_sec) * 1000
      )
    );
    withTx(db, () => advanceWorldTo(db, config, 'default', t0 + 5000000));
    const claim2 = withTx(db, () =>
      claimExpedition(db, config, 'default', exp2.id, t0 + 5001000)
    );
    expect(claim2.reclaimedGearIds).toContain(oldWeaponId);

    const recoveredGear = db
      .prepare('SELECT location FROM gear_items WHERE id = ?')
      .get(oldWeaponId) as { location: string };
    expect(recoveredGear.location).toBe('STASH');
  });
});
