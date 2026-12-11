import { useEffect, useState, type CSSProperties } from 'react';
import type { ContentMeta, CoreWorldState } from '../api/types';
import { ART, TIER_META, ZoneMiniIcon, getZoneArtUrl, getZoneVisual } from './Icons';

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}g ${String(m).padStart(2, '0')}p ${String(r).padStart(2, '0')}s`;
  return `${String(m).padStart(2, '0')}p ${String(r).padStart(2, '0')}s`;
}

const PHASE_LABEL: Record<string, string> = {
  TRAVELING_OUT: 'Đang hành quân tới khu vực',
  EXPLORING: 'Đang lục soát & thu thập',
  WAITING_ORDER: 'Đang ẩn nấp chờ chỉ thị Trạm trưởng!',
  RETURNING: 'Đã loot xong — Đang trên đường về',
  ARRIVED_WAIT_CLAIM: 'Đã về tới cửa Trạm 09 — Chờ ký nhận!',
};

export function ExpeditionTab(props: {
  state: CoreWorldState;
  meta: ContentMeta;
  busy: boolean;
  onCommand: (cmd: string, payload: Record<string, unknown>) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const { state, meta, busy, onCommand, onRefresh } = props;
  const exp = state.active_expedition;
  const scavLegacy = state.scavenger;
  const idleScavengers = state.scavengers.filter((member) => member.status === 'IDLE');
  const [selectedScavengerId, setSelectedScavengerId] = useState<string>(idleScavengers[0]?.id ?? '');
  const selectedScavenger = idleScavengers.find((member) => member.id === selectedScavengerId) ?? idleScavengers[0];
  const expeditionScavenger = state.scavengers.find((member) => member.id === exp?.scavenger_id);
  const scav = selectedScavenger ?? scavLegacy;

  const [etaLeft, setEtaLeft] = useState<number>(exp?.eta_sec ?? 0);

  useEffect(() => {
    setEtaLeft(exp?.eta_sec ?? 0);
  }, [exp?.id, exp?.phase, exp?.eta_sec, state.world.state_rev]);

  useEffect(() => {
    if (!exp || exp.phase === 'WAITING_ORDER' || exp.phase === 'ARRIVED_WAIT_CLAIM') {
      return;
    }
    const timer = window.setInterval(() => {
      setEtaLeft((prev) => {
        if (prev <= 1) {
          void onRefresh();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [exp?.id, exp?.phase, onRefresh]);

  const invMap = new Map<string, number>();
  for (const row of state.inventory) invMap.set(row.item_id, row.qty);

  const radioLv =
    state.buildings.find((b) => b.building_id === 'radio_station')?.level ?? 1;
  const unlockedSet = new Set(state.unlocked_zones);
  const permSet = new Set(state.permanent_unlocks);
  const mapFragments = invMap.get('map_fragment') ?? 0;

  const stagedLoot = exp?.staged_loot_json
    ? (JSON.parse(exp.staged_loot_json) as {
        items: Record<string, number>;
        gear_rarities: string[];
        reclaim_beacon_id?: string;
      })
    : null;

  return (
    <div>
      {state.corpse_beacon && (
        <div className="banner banner-warn">
          <strong>TÍN HIỆU DI VẬT (`corpse_beacon`):</strong>{' '}
          {state.corpse_beacon.scavenger_name} (Đời {state.corpse_beacon.generation_no}) để lại
          trang bị tại{' '}
          <strong>
            {meta.zones[state.corpse_beacon.zone_id]?.name ?? state.corpse_beacon.zone_id}
          </strong>
          . Phái Scavenger tới khu này để thu hồi!
        </div>
      )}

      {/* Phiếu Chuyến đi đang chạy */}
      {exp && (() => {
        const activeVis = getZoneVisual(exp.zone_id);
        const activeStyle = {
          marginBottom: 14,
          borderLeft: `5px solid ${activeVis.accent}`,
          '--zone-accent': activeVis.accent,
          '--zone-tint': activeVis.tint,
        } as CSSProperties;
        return (
        <div className="card" style={activeStyle}>
          <div className="card-title">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <span
                style={{
                  fontFamily: 'var(--mono)',
                  fontSize: 11,
                  fontWeight: 700,
                  background: activeVis.accent,
                  color: '#fff9ec',
                  padding: '1px 6px',
                  borderRadius: 3,
                }}
              >
                {activeVis.code}
              </span>
              Công Tác Thực Địa — {meta.zones[exp.zone_id]?.name ?? exp.zone_id}
            </span>
            <span
              className={`stamp ${
                exp.phase === 'WAITING_ORDER'
                  ? 'stamp-red'
                  : exp.phase === 'ARRIVED_WAIT_CLAIM'
                    ? 'stamp-green'
                    : 'stamp-amber'
              }`}
            >
              {exp.phase}
            </span>
          </div>

          <div className="hero-split">
            <div className="zone-photo-wrap" style={{ width: 120 }}>
              <div className="zone-photo-inner" style={{ height: 112 }}>
                <img
                  src={exp.phase === 'WAITING_ORDER' ? ART.radioSignal : getZoneArtUrl(exp.zone_id)}
                  alt={exp.zone_id}
                />
                {exp.phase !== 'WAITING_ORDER' && <div className="zone-tint" />}
                <span className="zone-code-tag">
                  {exp.phase === 'WAITING_ORDER' ? 'SOS' : activeVis.code}
                </span>
              </div>
              <div className="zone-specialty-pill">
                <ZoneMiniIcon kind={activeVis.iconKind} size={11} />
                <span>{exp.phase === 'WAITING_ORDER' ? 'ĐIỆN KHẨN' : activeVis.specialty}</span>
              </div>
            </div>

            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="bar-row">
                <div className="bar-head">
                  <strong>{PHASE_LABEL[exp.phase] ?? exp.phase}</strong>
                  <span className="mono">
                    {exp.phase === 'WAITING_ORDER' || exp.phase === 'ARRIVED_WAIT_CLAIM'
                      ? `${exp.pct}%`
                      : `Còn ${formatDuration(etaLeft)} (${exp.pct}%)`}
                  </span>
                </div>
                <div className="bar-track">
                  <div
                    className="bar-fill"
                    style={{
                      width: `${exp.pct}%`,
                      background:
                        exp.phase === 'WAITING_ORDER'
                          ? 'var(--red)'
                          : exp.phase === 'ARRIVED_WAIT_CLAIM'
                            ? 'var(--green)'
                            : 'var(--amber)',
                    }}
                  />
                </div>
              </div>

              {exp.phase === 'WAITING_ORDER' && exp.pending_event && (
                <div className="subcard" style={{ marginTop: 10, borderColor: 'var(--red)' }}>
                  <div className="row-between" style={{ marginBottom: 6 }}>
                    <strong style={{ color: 'var(--red)' }}>
                      [BỨC ĐIỆN CHỜ LỆNH] {exp.pending_event.title}
                    </strong>
                    {exp.waiting_order_deadline_utc_ms && (
                      <span className="muted mono">
                        Tự rút sau {state.world.waiting_order_timeout_hours}h
                      </span>
                    )}
                  </div>
                  {exp.pending_event.pages.map((p, idx) => (
                    <p key={idx} style={{ margin: '5px 0', fontSize: 13.5 }}>
                      {p}
                    </p>
                  ))}
                  {exp.pending_event.kind === 'BLIND_VAULT' && <span className="badge badge-amber">Nội dung đã mở từ Vault</span>}
                  <div className="row-wrap" style={{ marginTop: 10 }}>
                    {exp.pending_event.choices.map((c) => (
                      <button
                        key={c.id}
                        className="btn btn-primary"
                        disabled={busy}
                        onClick={() =>
                          onCommand('REPLY_EVENT', {
                            expedition_id: exp.id,
                            event_id: exp.pending_event!.id,
                            choice_id: c.id,
                          })
                        }
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {exp.phase === 'ARRIVED_WAIT_CLAIM' && (
                <div className="subcard" style={{ marginTop: 10, borderColor: 'var(--green)' }}>
                  <div className="row-between" style={{ marginBottom: 6 }}>
                    <strong style={{ color: 'var(--green)' }}>
                      {expeditionScavenger?.name ?? scav?.name ?? 'Scavenger'} đã mang vật tư về cửa Trạm 09
                    </strong>
                    <button
                      className="btn btn-green"
                      disabled={busy}
                      onClick={() => onCommand('CLAIM_EXPEDITION', { expedition_id: exp.id })}
                    >
                      Ký nhận toàn bộ vật tư
                    </button>
                  </div>
                  {stagedLoot && (
                    <div className="muted">
                      Kê khai:{' '}
                      {Object.entries(stagedLoot.items)
                        .map(([id, q]) => `${meta.items[id]?.name ?? id} ×${q}`)
                        .join(' · ')}
                      {stagedLoot.gear_rarities.length > 0 &&
                        ` · Trang bị (${stagedLoot.gear_rarities.join(', ')})`}
                      {stagedLoot.reclaim_beacon_id && ' · Di vật thu hồi!'}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        );
      })()}

      {/* Hồ sơ 8 Khu vực (nhóm theo Tầng 1-4 để dễ quét nhanh) */}
      <div className="card">
        <div className="card-title">
          <span>Bản Đồ Hồ Sơ 8 Khu Vực</span>
          <span className="mono muted">
            Radio Lv{radioLv} · Mảnh bản đồ: {mapFragments} · Nhịp: {state.world.time_scale}x
          </span>
        </div>

        {[1, 2, 3, 4].map((tier) => {
          const tierMeta = TIER_META[tier];
          const tierZones = Object.entries(meta.zones).filter(([, z]) => z.tier === tier);
          if (tierZones.length === 0) return null;

          return (
            <div key={tier} className="tier-group">
              <div
                className="tier-header"
                style={{ '--tier-accent': tierMeta?.accent ?? '#7d6234' } as CSSProperties}
              >
                <span className="tier-title">{tierMeta?.title ?? `TẦNG ${tier}`}</span>
                {tierMeta?.subtitle && <span className="tier-subtitle">{tierMeta.subtitle}</span>}
              </div>

              <div className="zone-grid-2">
                {tierZones.map(([zoneId, z]) => {
                  const zVis = getZoneVisual(zoneId);
                  const isUnlocked = unlockedSet.has(zoneId);
                  const isThisActive = exp?.zone_id === zoneId;
                  const hasRadio = radioLv >= z.unlock.radio_station_level;
                  const permReq = z.unlock.permanent_unlock_required;
                  const hasPerm = !permReq || permSet.has(permReq);
                  const hasFragments = mapFragments >= z.unlock.map_fragments_cost;
                  const canUnlock = !isUnlocked && hasRadio && hasPerm && hasFragments;

                  const hibLocked =
                    state.world.is_hibernating &&
                    z.tier >= 3 &&
                    (state.resources.water <= meta.resources.floor_tier3_min_water ||
                      state.resources.power <= meta.resources.floor_tier3_min_power);

                  const canDispatch = Boolean(
                    isUnlocked &&
                      hasRadio &&
                      hasPerm &&
                      !hibLocked &&
                      !exp &&
                      selectedScavenger &&
                      selectedScavenger.stamina >= z.stamina_cost
                  );

                  const hasBeacon = state.corpse_beacon?.zone_id === zoneId;

                  const zoneStyle = {
                    '--zone-accent': zVis.accent,
                    '--zone-tint': zVis.tint,
                  } as CSSProperties;

                  return (
                    <div
                      key={zoneId}
                      className={`zone-card${isThisActive ? ' zone-active' : ''}${
                        !isUnlocked ? ' zone-locked' : ''
                      }`}
                      style={zoneStyle}
                    >
                      <div className="hero-split" style={{ gap: 12 }}>
                        <div className="zone-photo-wrap">
                          <div className="zone-photo-inner">
                            <img src={getZoneArtUrl(zoneId)} alt={z.name} />
                            <div className="zone-tint" />
                            <span className="zone-code-tag">{zVis.code}</span>
                            {!isUnlocked && <span className="zone-lock-stamp">KHÓA</span>}
                          </div>
                          <div className="zone-specialty-pill" title={zVis.specialty}>
                            <ZoneMiniIcon kind={zVis.iconKind} size={11} />
                            <span>{zVis.specialty}</span>
                          </div>
                        </div>

                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="row-between" style={{ marginBottom: 4 }}>
                            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                              <strong style={{ fontSize: 14.5 }}>{z.name}</strong>
                              {isThisActive && (
                                <span className="stamp stamp-green">ĐANG ĐI</span>
                              )}
                              {hasBeacon && <span className="stamp stamp-red">DI VẬT</span>}
                            </div>
                            <span className="mono muted">
                              {Math.round(z.base_duration_sec / 60)}p gốc
                            </span>
                          </div>

                          <div className="muted" style={{ marginBottom: 5 }}>
                            Thể lực: <strong>{z.stamina_cost}</strong> · Xạ: +{z.radiation_gain} ·
                            Biến cố: {Math.round(z.encounter_chance * 100)}% · Đồ:{' '}
                            <strong className={`rarity-${z.max_gear_rarity}`}>
                              {z.max_gear_rarity}
                            </strong>
                          </div>

                          <div className="muted" style={{ marginBottom: 9 }}>
                            Điều kiện: Radio Lv{z.unlock.radio_station_level}
                            {z.unlock.map_fragments_cost > 0 &&
                              ` · ${z.unlock.map_fragments_cost} Mảnh bản đồ`}
                            {permReq &&
                              ` · ${meta.items[permReq]?.name ?? permReq} (${
                                hasPerm ? 'Đã mở' : 'Chưa có'
                              })`}
                          </div>

                          {idleScavengers.length > 0 && !exp && (
                            <label className="field-label" style={{ display: 'block', marginBottom: 8 }}>
                              Người thực địa
                              <select
                                value={selectedScavenger?.id ?? ''}
                                disabled={busy}
                                onChange={(event) => setSelectedScavengerId(event.target.value)}
                                style={{ display: 'block', width: '100%', marginTop: 4 }}
                              >
                                {idleScavengers.map((member) => (
                                  <option key={member.id} value={member.id}>
                                    {member.name} · HP {member.hp} · Thể lực {Math.round(member.stamina)}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                          {!isUnlocked ? (
                            <button
                              className="btn btn-primary"
                              style={{ width: '100%' }}
                              disabled={busy || !canUnlock}
                              onClick={() => onCommand('UNLOCK_ZONE', { zone_id: zoneId })}
                            >
                              {canUnlock
                                ? `Mở tuyến đường${
                                    z.unlock.map_fragments_cost > 0
                                      ? ` (-${z.unlock.map_fragments_cost} Mảnh bản đồ)`
                                      : ''
                                  }`
                                : 'Chưa đủ điều kiện mở khóa'}
                            </button>
                          ) : (
                            <button
                              className="btn btn-green"
                              style={{ width: '100%' }}
                              disabled={busy || !canDispatch}
                              onClick={() => onCommand('DISPATCH_EXPEDITION', { zone_id: zoneId, scavenger_id: selectedScavenger?.id })}
                            >
                              {hibLocked
                                ? 'Khóa ngủ đông (cần Nước & Điện > 20)'
                                : exp
                                  ? 'Đang có chuyến đi khác'
                                  : !selectedScavenger
                                    ? 'Chưa có Scavenger sẵn sàng'
                                    : selectedScavenger.stamina < z.stamina_cost
                                      ? `Thiếu thể lực (${Math.round(selectedScavenger.stamina)}/${z.stamina_cost})`
                                      : `Ký lệnh phái ${selectedScavenger.name} đi`}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
