import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, espGetState, espSync, nextIdempotencyKey } from '../api/client';
import {
  LS_SNAPSHOT_KEY,
  enqueueOutboxCommand,
  loadOutbox,
  loadWifiFlag,
  saveOutbox,
  saveWifiFlag,
  syncOutbox,
} from '../api/outbox';
import type { CommandResult, EspOutboxCommand, EspStatePayload } from '../api/types';
import { ART, getZoneArtUrl, getZoneVisual } from './Icons';

type SimScreen = 'HUD' | 'EVENT' | 'ACTIONS' | 'GEAR';

function formatMmSs(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function loadSavedSnapshot(): EspStatePayload | null {
  try {
    const raw = localStorage.getItem(LS_SNAPSHOT_KEY);
    return raw ? (JSON.parse(raw) as EspStatePayload) : null;
  } catch {
    return null;
  }
}

export function EspSimulatorTab(props: {
  bearerToken: string;
  deviceId: string;
  onConfigChange: (token: string, deviceId: string) => void;
  onWebRefresh: () => Promise<void>;
}) {
  const { bearerToken, deviceId, onConfigChange, onWebRefresh } = props;

  const [wifiOn, setWifiOn] = useState<boolean>(() => loadWifiFlag(localStorage));
  const [zoom, setZoom] = useState<1 | 2>(2);
  const [screen, setScreen] = useState<SimScreen>('HUD');
  const [cursor, setCursor] = useState(0);
  const [eventStep, setEventStep] = useState(0);
  const [esp, setEsp] = useState<EspStatePayload | null>(() => loadSavedSnapshot());
  const [outbox, setOutbox] = useState<EspOutboxCommand[]>(() => loadOutbox(localStorage));
  const outboxRef = useRef<EspOutboxCommand[]>(outbox);
  const [etaLeft, setEtaLeft] = useState(0);
  const [hapticAnim, setHapticAnim] = useState(false);
  const [screenMsg, setScreenMsg] = useState<string | null>(null);
  const [bytes, setBytes] = useState<number | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [rawJson, setRawJson] = useState<string>('');
  const [syncResults, setSyncResults] = useState<CommandResult[]>([]);
  const [busy, setBusy] = useState(false);

  const triggerHaptic = useCallback((type?: string) => {
    if (!type || type === 'NONE') return;
    setHapticAnim(false);
    window.setTimeout(() => setHapticAnim(true), 10);
    window.setTimeout(() => setHapticAnim(false), 400);
  }, []);

  const persistSnapshot = useCallback((snap: EspStatePayload) => {
    setEsp(snap);
    localStorage.setItem(LS_SNAPSHOT_KEY, JSON.stringify(snap));
  }, []);

  const persistOutbox = useCallback((next: EspOutboxCommand[]) => {
    outboxRef.current = next;
    setOutbox(next);
    saveOutbox(localStorage, next);
  }, []);

  const fetchEspState = useCallback(
    async (forceOnline = false) => {
      if (!wifiOn && !forceOnline) return;
      setBusy(true);
      try {
        const res = await espGetState({ bearerToken: bearerToken || undefined, deviceId });
        persistSnapshot(res.payload);
        setBytes(res.bytes);
        setLatencyMs(res.latencyMs);
        setRawJson(JSON.stringify(res.payload, null, 2));
        setEtaLeft(res.payload.exp?.eta_sec ?? 0);
        triggerHaptic(res.payload.haptic);
        setScreenMsg(null);
      } catch (err) {
        setScreenMsg(err instanceof ApiError ? err.message : 'Lỗi kết nối ESP API.');
      } finally {
        setBusy(false);
      }
    },
    [wifiOn, bearerToken, deviceId, persistSnapshot, triggerHaptic]
  );

  const flushOutboxAndSync = useCallback(
    async (cmds: EspOutboxCommand[], forceOnline = false) => {
      if ((!wifiOn && !forceOnline) || cmds.length === 0) return;
      setBusy(true);
      try {
        const { result: res, remaining } = await syncOutbox(cmds, (batch) =>
          espSync(batch, { bearerToken: bearerToken || undefined, deviceId })
        );
        persistSnapshot(res.state);
        persistOutbox(remaining);
        setBytes(res.bytes);
        setLatencyMs(res.latencyMs);
        setRawJson(res.rawJson);
        setSyncResults(res.results);
        setEtaLeft(res.state.exp?.eta_sec ?? 0);
        triggerHaptic(res.state.haptic);
        setScreenMsg(`Sync: ${res.applied} OK, ${res.skipped} bỏ qua`);
        await onWebRefresh();
      } catch (err) {
        // Giữ nguyên Outbox trong state & localStorage nếu đồng bộ thất bại
        setScreenMsg(
          err instanceof ApiError
            ? `Sync lỗi (giữ Outbox): ${err.message}`
            : 'Sync thất bại — lệnh vẫn giữ trong Outbox.'
        );
      } finally {
        setBusy(false);
      }
    },
    [wifiOn, bearerToken, deviceId, persistSnapshot, persistOutbox, triggerHaptic, onWebRefresh]
  );

  useEffect(() => {
    if (!wifiOn) return;
    if (outboxRef.current.length > 0) {
      void flushOutboxAndSync(outboxRef.current, true);
    } else {
      void fetchEspState(true);
    }
  }, [wifiOn, fetchEspState, flushOutboxAndSync]);

  useEffect(() => {
    if (!wifiOn || !esp?.exp || esp.exp.eta_sec <= 0) return;
    const t = window.setInterval(() => {
      setEtaLeft((prev) => {
        if (prev <= 1) {
          void fetchEspState();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [wifiOn, esp?.exp?.id, esp?.exp?.phase, esp?.exp?.eta_sec, fetchEspState]);

  function toggleWifi() {
    const nextWifi = !wifiOn;
    saveWifiFlag(localStorage, nextWifi);
    setWifiOn(nextWifi);
    setScreenMsg(nextWifi ? 'Đang nối lại Wi-Fi...' : 'Đã ngắt Wi-Fi (Cache/Outbox)');
  }

  function queueOfflineCommand(cmd: string, payload: Record<string, unknown>, label: string) {
    const nextOutbox = enqueueOutboxCommand(outboxRef.current, {
      idempotency_key: nextIdempotencyKey(deviceId || 'esp32'),
      command_type: cmd,
      payload,
      label,
    });
    persistOutbox(nextOutbox);

    if (esp && cmd === 'USE_ITEM' && typeof payload.item_id === 'string') {
      const cur = esp.cache.stacks[payload.item_id] ?? 0;
      if (cur > 0) {
        persistSnapshot({
          ...esp,
          cache: {
            ...esp.cache,
            stacks: { ...esp.cache.stacks, [payload.item_id]: cur - 1 },
          },
        });
      }
    }
    triggerHaptic('CONFIRM');
    setScreenMsg(`Lưu Outbox (${nextOutbox.length}): ${label}`);
  }

  async function executeEspCommand(
    cmd: string,
    payload: Record<string, unknown>,
    onlineOnly: boolean,
    label: string
  ) {
    if (!wifiOn) {
      if (onlineOnly) {
        triggerHaptic('ALERT');
        setScreenMsg('Mất sóng — Cần Wi-Fi để gửi');
        return;
      }
      queueOfflineCommand(cmd, payload, label);
      return;
    }

    const entry: EspOutboxCommand = {
      idempotency_key: nextIdempotencyKey(deviceId || 'esp32'),
      client_seq: Date.now() % 100000,
      command_type: cmd,
      payload,
    };
    const batch = outboxRef.current.length > 0 ? [...outboxRef.current, entry] : [entry];
    await flushOutboxAndSync(batch, true);
  }

  function handleRotate(dir: -1 | 1) {
    setScreenMsg(null);
    if (screen === 'HUD') {
      const order: SimScreen[] = esp?.pending_event
        ? ['HUD', 'EVENT', 'ACTIONS', 'GEAR']
        : ['HUD', 'ACTIONS', 'GEAR'];
      const idx = order.indexOf(screen);
      setScreen(order[(idx + dir + order.length) % order.length]!);
      setCursor(0);
      setEventStep(0);
      return;
    }
    if (screen === 'EVENT' && esp?.pending_event) {
      const totalSteps = esp.pending_event.pages.length + esp.pending_event.choices.length;
      setEventStep((prev) => (prev + dir + totalSteps) % totalSteps);
      return;
    }
    if (screen === 'ACTIONS' && esp) {
      const len = Math.max(1, esp.actions.length);
      setCursor((prev) => (prev + dir + len) % len);
      return;
    }
    if (screen === 'GEAR' && esp) {
      const len = Math.max(1, esp.cache.gear.length);
      setCursor((prev) => (prev + dir + len) % len);
    }
  }

  async function handleEnter() {
    if (!esp) return;
    setScreenMsg(null);

    if (screen === 'HUD') {
      if (esp.pending_event) {
        setScreen('EVENT');
        setEventStep(0);
      } else {
        setScreen('ACTIONS');
        setCursor(0);
      }
      return;
    }
    if (screen === 'EVENT' && esp.pending_event && esp.exp) {
      const pageCount = esp.pending_event.pages.length;
      if (eventStep < pageCount) {
        setEventStep(eventStep + 1);
        return;
      }
      const choice = esp.pending_event.choices[eventStep - pageCount];
      if (!choice) return;
      await executeEspCommand(
        'REPLY_EVENT',
        { expedition_id: esp.exp.id, event_id: esp.pending_event.id, choice_id: choice.id },
        false,
        choice.label
      );
      setScreen('HUD');
      return;
    }
    if (screen === 'ACTIONS') {
      const act = esp.actions[cursor];
      if (!act) return;
      if (act.cmd === 'REPLY_EVENT' && esp.pending_event) {
        setScreen('EVENT');
        setEventStep(0);
        return;
      }
      await executeEspCommand(act.cmd, act.payload ?? {}, act.online_only, act.label);
      return;
    }
    if (screen === 'GEAR') {
      const g = esp.cache.gear[cursor];
      if (!g || g.eq) return;
      await executeEspCommand('EQUIP_GEAR', { gear_id: g.id }, false, `Mặc ${g.name}`);
    }
  }

  function handleHold() {
    setScreenMsg(null);
    if (screen !== 'HUD') {
      setScreen('HUD');
      setCursor(0);
      return;
    }
    setScreen('GEAR');
    setCursor(0);
  }

  const artUrl =
    screen === 'EVENT'
      ? ART.radioSignal
      : screen === 'GEAR'
        ? ART.scavenger
        : esp?.exp
          ? getZoneArtUrl(esp.exp.zone_id)
          : ART.station09;

  const expVisual = esp?.exp ? getZoneVisual(esp.exp.zone_id) : null;

  const artAccent =
    screen === 'EVENT'
      ? '#943a2e'
      : screen === 'GEAR'
        ? '#6e543b'
        : expVisual
          ? expVisual.accent
          : '#7d6234';

  const artTag =
    screen === 'EVENT'
      ? 'ĐIỆN KHẨN'
      : screen === 'GEAR'
        ? esp?.scav?.name ?? 'NHÂN SỰ'
        : esp?.exp && expVisual
          ? `K${expVisual.code} · ${esp.exp.zone_name}`
          : 'TRẠM 09';

  const wrapWidth = 240 * zoom;
  const wrapHeight = 135 * zoom;

  const actionWinStart = Math.max(0, Math.min(cursor - 1, Math.max(0, (esp?.actions.length ?? 0) - 4)));
  const gearWinStart = Math.max(0, Math.min(cursor - 1, Math.max(0, (esp?.cache.gear.length ?? 0) - 3)));

  return (
    <div className="esp-sim-layout">
      {/* Máy bộ đàm TS-ESP32-S3 (ST7789 240x135 + khung ảnh 72x72) */}
      <div className={`esp-chassis ${hapticAnim ? 'haptic-shake' : ''}`}>
        <div className="row-between" style={{ width: '100%' }}>
          <span className="mono" style={{ fontSize: 12, color: '#e6d3b3' }}>
            TS-ESP32-S3 · 240×135 (72×72 ART)
          </span>
          <div className="row-wrap">
            <button
              className="btn btn-dark"
              style={{ padding: '3px 8px', fontSize: 11 }}
              onClick={() => setZoom(zoom === 1 ? 2 : 1)}
            >
              Zoom {zoom}x
            </button>
            <button
              className={`btn ${wifiOn ? 'btn-green' : 'btn-danger'}`}
              style={{ padding: '3px 8px', fontSize: 11 }}
              onClick={() => void toggleWifi()}
            >
              Wi-Fi: {wifiOn ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        <div className="esp-bezel">
          <div className="esp-screen-wrap" style={{ width: wrapWidth, height: wrapHeight }}>
            <div className="esp-screen-240x135" style={{ transform: `scale(${zoom})` }}>
              {/* Topbar 240x15 */}
              <div className="esp-topbar">
                <span>
                  {wifiOn ? '● SÓNG TỐT' : '○ MẤT SÓNG'} · {esp?.sync_hm ?? '--:--'}
                </span>
                <span>
                  {outbox.length > 0 && (
                    <span style={{ color: '#fcd34d', marginRight: 4 }}>↑{outbox.length}</span>
                  )}
                  <span>{screen}</span>
                </span>
              </div>

              {/* Thân màn hình 2 cột: Trái 72x72 minh họa + Phải thông tin */}
              <div className="esp-body-split">
                <div
                  className="esp-art-col"
                  style={{ '--zone-accent': artAccent } as React.CSSProperties}
                >
                  <div className="esp-art-72">
                    <img src={artUrl} alt={artTag} />
                  </div>
                  <div className="esp-art-tag" title={artTag}>
                    {artTag}
                  </div>
                </div>

                <div className="esp-info-col">
                  {!esp ? (
                    <div style={{ margin: 'auto', textAlign: 'center', color: '#695642' }}>
                      {busy ? 'Đang bắt sóng...' : screenMsg ?? 'Chưa có dữ liệu'}
                    </div>
                  ) : screen === 'HUD' ? (
                    <>
                      <div>
                        {esp.exp ? (
                          <div>
                            <div style={{ fontWeight: 700, color: '#8f4d08', fontSize: 10.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {esp.exp.zone_name} ({esp.exp.pct}%)
                            </div>
                            {wifiOn ? (
                              <div style={{ fontSize: 10 }}>
                                {esp.exp.phase === 'WAITING_ORDER'
                                  ? 'Ẩn nấp chờ chỉ thị!'
                                  : esp.exp.phase === 'ARRIVED_WAIT_CLAIM'
                                    ? 'Về tới cửa — Chờ nhận'
                                    : `Còn ${formatMmSs(etaLeft)} (${esp.exp.phase === 'RETURNING' ? 'Đang về' : 'Đang đi'})`}
                              </div>
                            ) : (
                              <div style={{ fontSize: 9.5, color: '#5c452f' }}>
                                [MẤT SÓNG · {esp.sync_hm}] Chốt cuối: {esp.exp.phase}
                              </div>
                            )}
                            <div style={{ height: 5, background: '#dfd0b4', border: '1px solid #9f8460', borderRadius: 2, marginTop: 3, overflow: 'hidden' }}>
                              <div style={{ width: `${esp.exp.pct}%`, height: '100%', background: esp.exp.phase === 'WAITING_ORDER' ? '#b23225' : '#a65e12' }} />
                            </div>
                          </div>
                        ) : esp.scav ? (
                          <div>
                            <div style={{ fontWeight: 700, color: '#265f3c', fontSize: 10.5 }}>
                              {esp.scav.name} ({esp.scav.bg})
                            </div>
                            <div style={{ fontSize: 9.5, color: '#5c452f' }}>
                              Đang trực tại hầm Trạm 09
                            </div>
                          </div>
                        ) : (
                          <div style={{ fontWeight: 700, color: '#b23225' }}>
                            Cần tuyển Scavenger mới!
                          </div>
                        )}
                      </div>

                      <div
                        style={{
                          background: '#eadcc1',
                          border: '1px solid #bfa782',
                          borderRadius: 3,
                          padding: '3px 5px',
                          fontSize: 9.5,
                          fontFamily: 'monospace',
                        }}
                      >
                        <div>
                          N:{esp.base.water} L:{esp.base.food} Đ:{esp.base.power}
                        </div>
                        <div>
                          HP:{esp.scav?.hp ?? 0} TL:{esp.scav?.stam ?? 0} Xạ:{esp.scav?.rad ?? 0}
                        </div>
                      </div>
                    </>
                  ) : screen === 'EVENT' && esp.pending_event ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <div style={{ fontWeight: 700, color: '#b23225', fontSize: 10 }}>
                        {esp.pending_event.title}
                      </div>
                      {eventStep < esp.pending_event.pages.length ? (
                        <div style={{ fontSize: 9.5, lineHeight: 1.24 }}>
                          {esp.pending_event.pages[eventStep]}
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          {esp.pending_event.choices.map((c, idx) => {
                            const active = idx === eventStep - esp.pending_event!.pages.length;
                            return (
                              <div key={c.id} className={`esp-menu-item ${active ? 'sel' : ''}`}>
                                {active ? '> ' : '  '}
                                {c.label}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : screen === 'ACTIONS' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      {esp.actions.slice(actionWinStart, actionWinStart + 4).map((a, idx) => {
                        const realIdx = actionWinStart + idx;
                        return (
                          <div
                            key={`${a.cmd}-${realIdx}`}
                            className={`esp-menu-item ${realIdx === cursor ? 'sel' : ''}`}
                          >
                            {realIdx === cursor ? '> ' : '  '}
                            {a.label}
                            {!wifiOn && a.online_only ? ' [Net]' : ''}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      {esp.cache.gear.slice(gearWinStart, gearWinStart + 3).map((g, idx) => {
                        const realIdx = gearWinStart + idx;
                        return (
                          <div key={g.id} className={`esp-menu-item ${realIdx === cursor ? 'sel' : ''}`}>
                            {g.eq ? '[M] ' : ''}
                            {g.name} ({g.dur}/{g.max})
                          </div>
                        );
                      })}
                      {esp.inbox[0] && (
                        <div
                          style={{
                            fontSize: 8.5,
                            color: '#5c452f',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {esp.inbox[0]}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Footer 240x14 */}
              <div className="esp-footer">
                <span
                  style={{
                    color: screenMsg ? '#b23225' : undefined,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {screenMsg
                    ? screenMsg
                    : esp?.alert_priority === 'EVENT'
                      ? '● BỨC ĐIỆN CHỜ LỆNH — ENTER ĐỂ ĐỌC'
                      : esp?.alert_priority === 'CLAIM'
                        ? '● ĐÃ VỀ TRẠM — ENTER NHẬN ĐỒ'
                        : esp?.base.hibernating
                          ? '● TRẠM NGỦ ĐÔNG (SOLAR SẠC)'
                          : 'Xoay: Trang · Enter: Mở · Hold: Kho'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Encoder HW-040 Controls */}
        <div className="esp-controls">
          <button className="btn btn-dark" onClick={() => handleRotate(-1)}>
            ↺ Xoay Trái
          </button>
          <button className="btn btn-primary" disabled={busy} onClick={() => void handleEnter()}>
            ● Enter
          </button>
          <button className="btn btn-dark" onClick={() => handleRotate(1)}>
            ↻ Xoay Phải
          </button>
          <button className="btn btn-dark" onClick={handleHold}>
            ◉ Hold
          </button>
          <button
            className="btn btn-green"
            disabled={!wifiOn || busy}
            onClick={() => void fetchEspState()}
          >
            ↻ Kéo State
          </button>
        </div>
      </div>

      {/* Inspector Kỹ thuật cho API /esp/* */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="card">
          <div className="card-title">
            <span>Kiểm Tra Hợp Đồng API `/api/v1/esp/*`</span>
            {bytes !== null && (
              <span className={`badge ${bytes <= 3584 ? 'badge-green' : 'badge-red'}`}>
                {bytes} / 3,584 B {latencyMs !== null ? `· ${latencyMs} ms` : ''}
              </span>
            )}
          </div>

          <div className="grid-2" style={{ marginBottom: 10 }}>
            <div>
              <div className="muted" style={{ marginBottom: 4 }}>
                `X-Device-Id`
              </div>
              <input
                className="input"
                style={{ width: '100%' }}
                value={deviceId}
                onChange={(e) => onConfigChange(bearerToken, e.target.value)}
              />
            </div>
            <div>
              <div className="muted" style={{ marginBottom: 4 }}>
                `Device Token` (trống = dùng Web Session hiện tại)
              </div>
              <input
                className="input"
                style={{ width: '100%' }}
                placeholder="rc_..."
                value={bearerToken}
                onChange={(e) => onConfigChange(e.target.value.trim(), deviceId)}
              />
            </div>
          </div>

          <div className="row-wrap">
            <span className="muted">
              Hàng đợi Offline Outbox (`localStorage`): <strong>{outbox.length}</strong> lệnh
            </span>
            {outbox.length > 0 && wifiOn && (
              <button
                className="btn btn-primary"
                disabled={busy}
                onClick={() => void flushOutboxAndSync(outbox, true)}
              >
                Thử đồng bộ lại Outbox
              </button>
            )}
            {outbox.length > 0 && (
              <button className="btn btn-danger" onClick={() => persistOutbox([])}>
                Xóa Outbox
              </button>
            )}
          </div>

          {esp?.bulletin && (
            <div className="muted" style={{ marginTop: 8, fontSize: 12 }}>
              <strong>Bản tin ESP32:</strong> <span className="mono">{esp.bulletin}</span>
            </div>
          )}

          {outbox.length > 0 && (
            <div className="raw-json" style={{ marginTop: 8, maxHeight: 110 }}>
              {JSON.stringify(outbox, null, 2)}
            </div>
          )}

          {syncResults.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div className="muted" style={{ marginBottom: 4 }}>
                Kết quả đồng bộ gần nhất:
              </div>
              <div className="row-wrap">
                {syncResults.map((r) => (
                  <span
                    key={r.idempotency_key}
                    className={`badge ${r.status === 'APPLIED' ? 'badge-green' : 'badge-amber'}`}
                  >
                    {r.command_type}: {r.status}
                    {r.code ? ` (${r.code})` : ''}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-title">
            <span>Dữ Liệu Raw JSON từ Server</span>
          </div>
          <div className="raw-json">{rawJson || '// Bấm Kéo State để xem JSON thật'}</div>
        </div>
      </div>
    </div>
  );
}
