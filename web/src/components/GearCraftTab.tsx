import type { ContentMeta, CoreWorldState, GearItem, GearSlot } from '../api/types';
import { GearSlotIcon } from './Icons';

export function GearCraftTab(props: {
  state: CoreWorldState;
  meta: ContentMeta;
  busy: boolean;
  onCommand: (cmd: string, payload: Record<string, unknown>) => Promise<void>;
}) {
  const { state, meta, busy, onCommand } = props;
  const scav = state.scavenger;
  const invMap = new Map<string, number>();
  for (const row of state.inventory) invMap.set(row.item_id, row.qty);

  const wbLv = state.buildings.find((b) => b.building_id === 'workbench')?.level ?? 1;
  const repairDiscountPct =
    meta.buildings.workbench?.levels[String(wbLv)]?.repair_discount_pct ?? 0;
  const repairCostEntries = Object.entries(meta.workbench_repair_cost.ingredients).map(
    ([id, baseQty]) => ({
      id,
      name: meta.items[id]?.name ?? id,
      have: invMap.get(id) ?? 0,
      need: Math.max(1, Math.round(baseQty * (1 - repairDiscountPct / 100))),
    })
  );
  const canWorkbenchRepair = repairCostEntries.every((e) => e.have >= e.need);
  const repairCostText = repairCostEntries.map((e) => `${e.need} ${e.name}`).join(' + ');
  const repairCostTitle = `Cần: ${repairCostEntries
    .map((e) => `${e.name} (${e.have}/${e.need})`)
    .join(', ')}${repairDiscountPct > 0 ? ` · Đã giảm ${repairDiscountPct}%` : ''}`;

  const repairKits = invMap.get('repair_kit') ?? 0;
  const allTapesDecoded = state.decoded_tapes.length >= meta.story_tapes_total;
  const equippedBySlot = new Map<GearSlot, GearItem>();
  const stashGear: GearItem[] = [];

  for (const g of state.gear) {
    if (g.location === 'EQUIPPED') equippedBySlot.set(g.slot, g);
    else if (g.location === 'STASH') stashGear.push(g);
  }

  return (
    <div>
      {/* 3 Ô trang bị đang mặc */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-title">
          <span>Trang Bị Cấp Phát cho {scav ? scav.name : '(Chưa có Scavenger)'}</span>
          <span className="muted">Độ bền = 0 chỉ tạm mất tác dụng, không bị xóa</span>
        </div>

        <div className="grid-3">
          {(['weapon', 'armor', 'accessory'] as const).map((slot) => {
            const gear = equippedBySlot.get(slot);
            const slotLabel =
              slot === 'weapon' ? 'Vũ khí' : slot === 'armor' ? 'Giáp bảo hộ' : 'Phụ kiện';
            return (
              <div key={slot} className="subcard">
                <div className="row-between" style={{ marginBottom: 6 }}>
                  <span className="row-wrap muted" style={{ gap: 6 }}>
                    <GearSlotIcon slot={slot} />
                    {slotLabel}
                  </span>
                  {gear && (
                    <span className={`badge rarity-${gear.rarity}`}>
                      {meta.gear_rarities[gear.rarity]?.label ?? gear.rarity}
                    </span>
                  )}
                </div>

                {gear ? (
                  <div>
                    <strong className={`rarity-${gear.rarity}`}>{gear.name}</strong>
                    <div
                      className="mono muted"
                      style={{
                        margin: '4px 0',
                        color: gear.durability === 0 ? 'var(--red)' : undefined,
                      }}
                    >
                      Độ bền: {gear.durability}/{gear.max_durability}
                      {gear.durability === 0 && ' (HỎNG TẠM THỜI)'}
                    </div>
                    <div style={{ fontSize: 12, marginBottom: 8 }}>
                      {gear.affixes.map((a, idx) => (
                        <div key={idx}>
                          • {a.value > 0 ? `+${a.value}%` : `${a.value}%`}{' '}
                          {meta.affixes[a.affix_id]?.short_label ?? a.affix_id}
                        </div>
                      ))}
                    </div>
                    <div className="row-wrap">
                      <button
                        className="btn"
                        disabled={busy || !scav || scav.status !== 'IDLE'}
                        onClick={() => onCommand('UNEQUIP_GEAR', { slot })}
                      >
                        Tháo về kho
                      </button>
                      {gear.durability < gear.max_durability && (
                        <>
                          <button
                            className="btn btn-primary"
                            disabled={busy || repairKits <= 0}
                            onClick={() =>
                              onCommand('REPAIR_GEAR', { gear_id: gear.id, method: 'repair_kit' })
                            }
                          >
                            Sửa (Kit: {repairKits})
                          </button>
                          <button
                            className="btn"
                            disabled={busy || !canWorkbenchRepair}
                            title={repairCostTitle}
                            onClick={() =>
                              onCommand('REPAIR_GEAR', { gear_id: gear.id, method: 'workbench' })
                            }
                          >
                            Sửa tại bàn ({repairCostText})
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="muted">Ô trống chưa cấp phát</div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid-2" style={{ marginBottom: 14 }}>
        {/* Kho Trang bị STASH */}
        <div className="card">
          <div className="card-title">
            <span>Kho Trang Bị Dự Phòng ({stashGear.length})</span>
          </div>
          {stashGear.length === 0 ? (
            <div className="muted">Chưa có trang bị dự phòng trong kho.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {stashGear.map((g) => (
                <div key={g.id} className="subcard row-between">
                  <div>
                    <span className="row-wrap" style={{ gap: 6 }}>
                      <GearSlotIcon slot={g.slot} />
                      <strong className={`rarity-${g.rarity}`}>{g.name}</strong>
                      <span className="muted mono">
                        ({g.durability}/{g.max_durability})
                      </span>
                    </span>
                    <div className="muted" style={{ marginTop: 2 }}>
                      {g.affixes
                        .map(
                          (a) =>
                            `${a.value > 0 ? `+${a.value}%` : `${a.value}%`} ${
                              meta.affixes[a.affix_id]?.short_label ?? a.affix_id
                            }`
                        )
                        .join(', ')}
                    </div>
                  </div>
                  <div className="row-wrap">
                    <button
                      className="btn btn-primary"
                      disabled={busy || !scav || scav.status !== 'IDLE'}
                      onClick={() => onCommand('EQUIP_GEAR', { gear_id: g.id })}
                    >
                      Trang bị
                    </button>
                    {g.durability < g.max_durability && (
                      <>
                        <button
                          className="btn btn-primary"
                          disabled={busy || repairKits <= 0}
                          onClick={() =>
                            onCommand('REPAIR_GEAR', {
                              gear_id: g.id,
                              method: 'repair_kit',
                            })
                          }
                        >
                          Sửa (Kit: {repairKits})
                        </button>
                        <button
                          className="btn"
                          disabled={busy || !canWorkbenchRepair}
                          title={repairCostTitle}
                          onClick={() =>
                            onCommand('REPAIR_GEAR', {
                              gear_id: g.id,
                              method: 'workbench',
                            })
                          }
                        >
                          Sửa tại bàn ({repairCostText})
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Kho Vật phẩm & Quyền mở khóa vĩnh viễn */}
        <div className="card">
          <div className="card-title">
            <span>Sổ Kiểm Kê Vật Tư &amp; Giấy Phép Tầng</span>
          </div>

          <div className="row-wrap" style={{ marginBottom: 12 }}>
            <span
              className={`stamp ${
                state.permanent_unlocks.includes('filter_mask') ? 'stamp-green' : 'stamp-amber'
              }`}
            >
              Mặt nạ Tầng 3: {state.permanent_unlocks.includes('filter_mask') ? 'ĐÃ CẤP' : 'CHƯA CÓ'}
            </span>
            <span
              className={`stamp ${
                state.permanent_unlocks.includes('rad_suit') ? 'stamp-green' : 'stamp-amber'
              }`}
            >
              Bảo hộ Tầng 4: {state.permanent_unlocks.includes('rad_suit') ? 'ĐÃ CẤP' : 'CHƯA CÓ'}
            </span>
          </div>

          <div className="ledger-notebook">
            {state.inventory.map((row) => {
              const m = meta.items[row.item_id];
              const isStoryTape = row.item_id === 'story_tape';
              const isScavOnly =
                !isStoryTape &&
                m?.usable &&
                m.effects?.base_water === undefined &&
                m.effects?.base_food === undefined;
              const useDisabled =
                busy ||
                (isStoryTape && allTapesDecoded) ||
                Boolean(isScavOnly && (!scav || scav.status !== 'IDLE'));

              return (
                <div key={row.item_id} className="ledger-row">
                  <span>
                    <strong>{m?.name ?? row.item_id}</strong>{' '}
                    <span className="mono muted">({row.item_id})</span>
                  </span>
                  <div className="row-wrap">
                    <span className="badge mono">×{row.qty}</span>
                    {m?.usable && (
                      <button
                        className="btn"
                        disabled={useDisabled}
                        onClick={() => onCommand('USE_ITEM', { item_id: row.item_id })}
                      >
                        {isStoryTape
                          ? allTapesDecoded
                            ? 'Đã giải mã hết'
                            : 'Giải mã băng'
                          : 'Dùng'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {state.decoded_tapes.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <div className="muted" style={{ marginBottom: 6, fontWeight: 700 }}>
                Hồ Sơ Băng Ghi Âm Đã Giải Mã ({state.decoded_tapes.length}/{meta.story_tapes_total})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {state.decoded_tapes.map((t) => (
                  <div key={t.id} className="subcard">
                    <div className="row-between" style={{ marginBottom: 2 }}>
                      <strong>
                        [{t.code}] {t.title}
                      </strong>
                      <span className="mono muted">{t.location}</span>
                    </div>
                    <div style={{ fontSize: 12.5 }}>{t.content}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bàn Chế Tạo */}
      <div className="card">
        <div className="card-title">
          <span>Phiếu Chế Tạo tại Bàn Kỹ Thuật (Hiện tại: Lv{wbLv})</span>
        </div>
        <div className="grid-3">
          {Object.entries(meta.recipes).map(([recipeId, r]) => {
            const hasLevel = wbLv >= r.workbench_level;
            const hasPower = state.resources.power >= (r.power_cost ?? 0);
            const hasIng = Object.entries(r.ingredients).every(
              ([id, qty]) => (invMap.get(id) ?? 0) >= qty
            );
            const canCraft = hasLevel && hasPower && hasIng;

            return (
              <div key={recipeId} className="subcard">
                <div className="row-between" style={{ marginBottom: 6 }}>
                  <strong>{r.name}</strong>
                  <span className={`badge ${hasLevel ? 'badge-green' : 'badge-red'}`}>
                    Bàn Lv{r.workbench_level}
                  </span>
                </div>
                <div className="muted" style={{ marginBottom: 10 }}>
                  {r.power_cost ? (
                    <span style={{ color: hasPower ? 'var(--amber)' : 'var(--red)', fontWeight: 600 }}>
                      {r.power_cost} Điện ·{' '}
                    </span>
                  ) : null}
                  {Object.entries(r.ingredients)
                    .map(([id, qty]) => {
                      const have = invMap.get(id) ?? 0;
                      return `${meta.items[id]?.name ?? id} (${have}/${qty})`;
                    })
                    .join(' · ')}
                </div>
                <button
                  className="btn btn-primary"
                  style={{ width: '100%' }}
                  disabled={busy || !canCraft}
                  onClick={() => onCommand('CRAFT_ITEM', { recipe_id: recipeId })}
                >
                  Chế tạo ×{r.output_qty}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
