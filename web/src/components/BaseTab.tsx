import { useEffect, useState } from 'react';
import { getLedger } from '../api/client';
import type { ContentMeta, CoreWorldState, LedgerItem } from '../api/types';
import { ART, BuildingIcon } from './Icons';

function StatBar(props: {
  label: string;
  value: number;
  max: number;
  color: string;
  note?: string;
}) {
  const pct = Math.min(100, Math.max(0, (props.value / Math.max(1, props.max)) * 100));
  return (
    <div className="bar-row">
      <div className="bar-head">
        <span>
          {props.label} {props.note && <span className="muted">({props.note})</span>}
        </span>
        <span className="mono">
          {props.value} / {props.max}
        </span>
      </div>
      <div className="bar-track">
        <div className="bar-fill" style={{ width: `${pct}%`, background: props.color }} />
      </div>
    </div>
  );
}

function LevelDots({ level, max }: { level: number; max: number }) {
  return (
    <span className="level-dots" title={`Cấp ${level}/${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={`level-dot ${i < level ? 'filled' : ''}`} />
      ))}
    </span>
  );
}

export function BaseTab(props: {
  state: CoreWorldState;
  meta: ContentMeta;
  busy: boolean;
  onCommand: (cmd: string, payload: Record<string, unknown>) => Promise<void>;
}) {
  const { state, meta, busy, onCommand } = props;
  const { resources, buildings, scavenger, candidates, inventory, world, radio_bulletin: bulletin } = state;
  const [showFullLedger, setShowFullLedger] = useState(false);
  const [extraLedger, setExtraLedger] = useState<LedgerItem[] | null>(null);
  const [loadingLedger, setLoadingLedger] = useState(false);

  const invMap = new Map<string, number>();
  for (const row of inventory) invMap.set(row.item_id, row.qty);

  const ledgerList = showFullLedger && extraLedger ? extraLedger : state.recent_ledger;
  const latestSeq = state.recent_ledger[0]?.seq ?? 0;

  useEffect(() => {
    if (!showFullLedger) return;
    let active = true;
    setLoadingLedger(true);
    void getLedger(undefined, 50)
      .then((res) => {
        if (active) setExtraLedger(res.items);
      })
      .finally(() => {
        if (active) setLoadingLedger(false);
      });
    return () => {
      active = false;
    };
  }, [showFullLedger, state.world.state_rev, latestSeq]);

  function handleToggleFullLedger() {
    setShowFullLedger((prev) => !prev);
  }

  return (
    <div>
      {world.is_hibernating && (
        <div className="banner banner-warn">
          <strong>CHẾ ĐỘ NGỦ ĐÔNG (REALCHILL):</strong> Tài nguyên đã chạm sàn bảo vệ ({meta.resources.floor}).
          Lưới Pin (`solar_grid`) vẫn tiếp tục sạc điện để phục hồi; Máy lọc nước chạy khi Điện &gt; {meta.resources.floor};
          Vườn thủy canh chạy khi Điện &amp; Nước &gt; {meta.resources.floor}. Cần Nước &amp; Điện &gt; 20 để mở lại Tầng 3–4.
        </div>
      )}

      {/* Bản Tin Radio Trạm 09 (Dữ liệu thực từ Server) */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-title">
          <span>Bản Tin Radio Trạm 09 — Ngày {bulletin.day_key}</span>
          <span
            className={`stamp ${
              bulletin.severity === 'ALERT'
                ? 'stamp-red'
                : bulletin.severity === 'WARN'
                  ? 'stamp-amber'
                  : 'stamp-green'
            }`}
          >
            {bulletin.severity === 'ALERT'
              ? 'CẢNH BÁO KHẨN'
              : bulletin.severity === 'WARN'
                ? 'LƯU Ý'
                : 'BÌNH THƯỜNG'}{' '}
            · {bulletin.generated_hm}
          </span>
        </div>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>{bulletin.headline}</div>
        <div className="ledger-notebook">
          {bulletin.lines.map((line, i) => (
            <div key={i} className="ledger-row" style={{ fontSize: 12.5 }}>
              <span>• {line}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid-2" style={{ marginBottom: 14 }}>
        {/* Hồ sơ Căn cứ Trạm 09 + Ảnh tư liệu */}
        <div className="card">
          <div className="card-title">
            <span>Phiếu Kiểm Kê Trạm 09</span>
            <span className="mono">Ngày {world.last_heartbeat_day}</span>
          </div>

          <div className="hero-split">
            <div className="archive-photo" style={{ width: 132 }}>
              <img src={ART.station09} alt="Trạm 09" style={{ height: 122 }} />
              <div className="archive-caption">HẦM TRẠM 09</div>
            </div>

            <div style={{ flex: 1, minWidth: 0 }}>
              <StatBar
                label="Nước sạch"
                value={resources.water}
                max={resources.water_max}
                color="var(--blue)"
                note={`-${meta.resources.daily_drain.water}/ngày`}
              />
              <StatBar
                label="Lương thực"
                value={resources.food}
                max={resources.food_max}
                color="var(--green)"
                note={`-${meta.resources.daily_drain.food}/ngày`}
              />
              <StatBar
                label="Điện năng"
                value={resources.power}
                max={resources.power_max}
                color="var(--amber)"
                note={`-${meta.resources.daily_drain.power}/ngày`}
              />
              <StatBar
                label="Phòng thủ"
                value={resources.defense}
                max={resources.defense_max}
                color="var(--purple)"
              />
            </div>
          </div>

          <div className="row-wrap" style={{ marginTop: 12 }}>
            {(['clean_water', 'canned_food'] as const).map((itemId) => {
              const qty = invMap.get(itemId) ?? 0;
              const itemMeta = meta.items[itemId];
              return (
                <button
                  key={itemId}
                  className="btn"
                  disabled={busy || qty <= 0}
                  onClick={() => onCommand('USE_ITEM', { item_id: itemId })}
                >
                  Cấp {itemMeta?.name ?? itemId} ({qty})
                </button>
              );
            })}
          </div>
        </div>

        {/* Hồ sơ Nhân sự Thực địa + Chân dung */}
        <div className="card">
          <div className="card-title">
            <span>Hồ Sơ Thực Địa (`Scavenger`)</span>
            {scavenger && (
              <span
                className={`stamp ${
                  scavenger.status === 'IDLE' ? 'stamp-green' : 'stamp-amber'
                }`}
              >
                ĐỜI {scavenger.generation_no} · {scavenger.status === 'IDLE' ? 'TRỰC TRẠM' : 'ĐI ĐƯỜNG'}
              </span>
            )}
          </div>

          {scavenger ? (
            <div>
              <div className="hero-split">
                <div className="archive-photo" style={{ width: 120 }}>
                  <img src={ART.scavenger} alt={scavenger.name} style={{ height: 122 }} />
                  <div className="archive-caption">{scavenger.name.toUpperCase()}</div>
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ marginBottom: 8 }}>
                    <strong style={{ fontSize: 16 }}>{scavenger.name}</strong>
                    <div className="muted">
                      {meta.backgrounds[scavenger.background_id]?.name ?? scavenger.background_id} —{' '}
                      {meta.backgrounds[scavenger.background_id]?.tone_hint}
                    </div>
                  </div>
                  <StatBar label="Sinh lực (HP)" value={scavenger.hp} max={100} color="var(--red)" />
                  <StatBar
                    label="Thể lực"
                    value={Math.round(scavenger.stamina)}
                    max={100}
                    color="var(--green)"
                  />
                  <StatBar
                    label="Nhiễm xạ"
                    value={Math.round(scavenger.radiation)}
                    max={100}
                    color="var(--blue)"
                  />
                  <StatBar label="Tinh thần" value={scavenger.morale} max={100} color="var(--amber)" />
                </div>
              </div>

              {scavenger.gear_bonuses && (
                <div className="row-wrap" style={{ marginTop: 10 }}>
                  {Object.entries(scavenger.gear_bonuses)
                    .filter(([, val]) => val !== 0)
                    .map(([k, val]) => (
                      <span key={k} className="badge badge-blue">
                        {val > 0 ? `+${val}%` : `${val}%`} {meta.affixes[k]?.short_label ?? k}
                      </span>
                    ))}
                </div>
              )}

              <div className="row-wrap" style={{ marginTop: 10 }}>
                {(['herbal_medkit', 'rad_away', 'stim_coffee'] as const).map((itemId) => {
                  const qty = invMap.get(itemId) ?? 0;
                  return (
                    <button
                      key={itemId}
                      className="btn"
                      disabled={busy || qty <= 0 || scavenger.status !== 'IDLE'}
                      onClick={() => onCommand('USE_ITEM', { item_id: itemId })}
                    >
                      {meta.items[itemId]?.name ?? itemId} ({qty})
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div>
              <div className="banner banner-danger">
                Scavenger đời trước đã hy sinh. Chọn 1 ứng viên bên dưới để ký lệnh tiếp nhận!
              </div>
              <div className="grid-3">
                {candidates.map((c) => (
                  <div key={c.id} className="subcard">
                    <div style={{ fontWeight: 700 }}>{c.name}</div>
                    <div className="muted" style={{ marginBottom: 8 }}>
                      Đời {c.generation_no} ·{' '}
                      {meta.backgrounds[c.background_id]?.name ?? c.background_id}
                    </div>
                    <button
                      className="btn btn-primary"
                      style={{ width: '100%' }}
                      disabled={busy}
                      onClick={() => onCommand('RECRUIT_SCAVENGER', { candidate_id: c.id })}
                    >
                      Tuyển dụng
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 5 Công trình */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-title">
          <span>Hồ Sơ Công Trình Kỹ Thuật (Lv 1 → Lv 4)</span>
          <span className="muted">Nâng cấp không làm tăng tần suất tấn công căn cứ</span>
        </div>
        <div className="grid-3">
          {buildings.map((b) => {
            const bMeta = meta.buildings[b.building_id];
            const curCfg = bMeta?.levels[String(b.level)];
            const nextCfg = bMeta?.levels[String(b.level + 1)];
            const cost = nextCfg?.upgrade_cost;
            const hasPower = cost ? resources.power >= cost.power : false;
            const hasItems = cost
              ? Object.entries(cost.items).every(([id, q]) => (invMap.get(id) ?? 0) >= q)
              : false;
            const canUpgrade = Boolean(cost && hasPower && hasItems && b.level < (bMeta?.max_level ?? 4));

            return (
              <div key={b.building_id} className="subcard">
                <div className="row-between" style={{ marginBottom: 6 }}>
                  <span className="row-wrap" style={{ gap: 6 }}>
                    <BuildingIcon id={b.building_id} />
                    <strong>{b.name}</strong>
                  </span>
                  <LevelDots level={b.level} max={bMeta?.max_level ?? 4} />
                </div>

                <div className="row-between" style={{ marginBottom: 6 }}>
                  <span className="muted">
                    {curCfg?.water_per_day !== undefined && `+${curCfg.water_per_day} Nước/ngày`}
                    {curCfg?.food_per_day !== undefined && `+${curCfg.food_per_day} Lương/ngày`}
                    {curCfg?.power_per_day !== undefined &&
                      `+${curCfg.power_per_day} Điện/ngày · Thủ ${curCfg.defense_max}`}
                    {curCfg?.max_tier_unlocked !== undefined &&
                      `Tầm sóng: Tầng ${curCfg.max_tier_unlocked}`}
                    {curCfg?.max_recipe_tier !== undefined &&
                      `Chế Tầng ${curCfg.max_recipe_tier} · Giảm ${curCfg.repair_discount_pct}% sửa`}
                  </span>
                  <span
                    className={`badge ${b.status === 'ACTIVE' ? 'badge-green' : 'badge-amber'}`}
                  >
                    {b.status === 'ACTIVE' ? 'HOẠT ĐỘNG' : 'TẠM DỪNG'}
                  </span>
                </div>

                {cost ? (
                  <div>
                    <div className="muted" style={{ marginBottom: 8 }}>
                      Phí Lv{b.level + 1}:{' '}
                      <span style={{ color: hasPower ? 'var(--amber)' : 'var(--red)', fontWeight: 600 }}>
                        {cost.power} Điện
                      </span>
                      {Object.entries(cost.items).map(([itemId, qty]) => {
                        const have = invMap.get(itemId) ?? 0;
                        return (
                          <span
                            key={itemId}
                            style={{ color: have >= qty ? 'var(--ink)' : 'var(--red)' }}
                          >
                            {' '}
                            · {meta.items[itemId]?.name ?? itemId} ({have}/{qty})
                          </span>
                        );
                      })}
                    </div>
                    <button
                      className="btn btn-primary"
                      style={{ width: '100%' }}
                      disabled={busy || !canUpgrade}
                      onClick={() => onCommand('UPGRADE_BUILDING', { building_id: b.building_id })}
                    >
                      Ký duyệt lên Lv{b.level + 1}
                    </button>
                  </div>
                ) : (
                  <span className="stamp stamp-green">ĐẠT CẤP TỐI ĐA</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Sổ Công Tác Event Ledger */}
      <div className="card">
        <div className="card-title">
          <span>Sổ Công Tác (`Event Ledger`)</span>
          <button className="btn" disabled={loadingLedger} onClick={handleToggleFullLedger}>
            {loadingLedger
              ? 'Đang lục sổ...'
              : showFullLedger
                ? 'Thu gọn (20 dòng)'
                : 'Mở 50 dòng gần nhất'}
          </button>
        </div>
        <div className="ledger-notebook">
          {ledgerList.map((item) => {
            const hm = new Date(item.occurred_at_utc_ms + 7 * 3600_000)
              .toISOString()
              .slice(11, 16);
            return (
              <div key={item.seq} className="ledger-row">
                <span>
                  <span className="mono muted" style={{ marginRight: 8 }}>
                    #{item.seq} [{hm}]
                  </span>
                  {item.summary_short}
                </span>
                <span className="badge">{item.event_type}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
