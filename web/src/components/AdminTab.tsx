import { useEffect, useState } from 'react';
import {
  adminBootstrap,
  adminTriggerTestEncounter,
  adminCreateDeviceToken,
  adminGetDeviceTokens,
  adminGetDevices,
  adminRevokeDeviceToken,
  adminUpdateSettings,
} from '../api/client';
import type { CoreWorldState, DeviceSessionItem, DeviceTokenItem } from '../api/types';

export function AdminTab(props: {
  state: CoreWorldState;
  onRefresh: () => Promise<void>;
  onToast: (type: 'ok' | 'error', msg: string) => void;
  onUseSimToken: (token: string, deviceId: string) => void;
}) {
  const { state, onRefresh, onToast, onUseSimToken } = props;
  const [devices, setDevices] = useState<DeviceSessionItem[]>([]);
  const [tokens, setTokens] = useState<DeviceTokenItem[]>([]);
  const [newDevId, setNewDevId] = useState('esp32-ts-s3-01');
  const [newDevType, setNewDevType] = useState<'ESP32' | 'ANDROID'>('ESP32');
  const [newLabel, setNewLabel] = useState('Mạch cầm tay bàn làm việc');
  const [justCreated, setJustCreated] = useState<{ token: string; deviceId: string } | null>(null);
  const [resetSeed, setResetSeed] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadAdminLists() {
    const [dRes, tRes] = await Promise.all([adminGetDevices(), adminGetDeviceTokens()]);
    setDevices(dRes.devices);
    setTokens(tRes.tokens);
  }

  useEffect(() => {
    void loadAdminLists();
  }, []);

  async function handleSettings(body: {
    time_scale?: number;
    god_mode?: boolean;
    waiting_order_timeout_hours?: 0 | 12 | 24 | 36;
  }) {
    setBusy(true);
    try {
      await adminUpdateSettings(body);
      await onRefresh();
      onToast('ok', 'Đã cập nhật cấu hình thế giới.');
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateToken(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const created = await adminCreateDeviceToken({
        device_id: newDevId.trim(),
        device_type: newDevType,
        label: newLabel.trim(),
      });
      setJustCreated({ token: created.token, deviceId: created.device_id });
      await loadAdminLists();
      onToast('ok', `Đã cấp token cho ${created.device_id}`);
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(id: string) {
    setBusy(true);
    try {
      await adminRevokeDeviceToken(id);
      await loadAdminLists();
      onToast('ok', 'Đã thu hồi device token.');
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleResetWorld() {
    if (!window.confirm('Xác nhận reset toàn bộ thế giới về trạng thái khởi đầu?')) return;
    setBusy(true);
    try {
      await adminBootstrap({
        world_seed: resetSeed.trim() || undefined,
        confirm_reset: true,
      });
      await onRefresh();
      onToast('ok', 'Đã khởi tạo lại Trạm 09.');
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="grid-2" style={{ marginBottom: 14 }}>
        {/* Tốc độ thời gian & Timeout */}
        <div className="card">
          <div className="card-title">
            <span>Cấu hình Thời gian &amp; Chuyến đi</span>
          </div>
          <div style={{ marginBottom: 12 }}>
            <div className="muted" style={{ marginBottom: 6 }}>
              Tốc độ thời gian (`time_scale` — hiện tại: <strong>{state.world.time_scale}x</strong>)
            </div>
            <div className="row-wrap">
              {[1, 5, 20, 100].map((s) => (
                <button
                  key={s}
                  className={`btn ${state.world.time_scale === s ? 'btn-primary' : ''}`}
                  disabled={busy}
                  onClick={() => handleSettings({ time_scale: s })}
                >
                  {s}x
                </button>
              ))}
            </div>
          </div>
          <div style={{ marginBottom: 12 }}>
            <div className="muted" style={{ marginBottom: 6 }}>
              God Mode: bỏ điều kiện mở khu vực, cấp độ Radio, stamina và ngủ đông; không bật bất tử.
            </div>
            <button
              className={`btn ${state.world.god_mode ? 'btn-green' : ''}`}
              disabled={busy}
              onClick={() => void handleSettings({ god_mode: !state.world.god_mode })}
            >
              God Mode: {state.world.god_mode ? 'BẬT' : 'TẮT'}
            </button>
          </div>
          <div className="subcard">
            <strong>Kích hoạt kỳ ngộ thử nghiệm</strong>
            <p className="muted">Gắn event vào chuyến đi đang hoạt động. ESP32 thật và Simulator sẽ nhận khi đồng bộ state tiếp theo.</p>
            <button
              className="btn btn-primary"
              disabled={busy || !state.active_expedition || state.active_expedition.phase === 'WAITING_ORDER'}
              onClick={async () => {
                setBusy(true);
                try {
                  const result = await adminTriggerTestEncounter();
                  await onRefresh();
                  onToast('ok', `Đã kích hoạt: ${result.event_title}`);
                } catch (err) {
                  onToast('error', (err as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Kích hoạt encounter thử
            </button>
            {!state.active_expedition && <span className="muted" style={{ marginLeft: 8 }}>Cần bắt đầu expedition trước.</span>}
          </div>

          <div>
            <div className="muted" style={{ marginBottom: 6 }}>
              Timeout `WAITING_ORDER` (hiện tại:{' '}
              <strong>
                {state.world.waiting_order_timeout_hours === 0
                  ? 'Tắt'
                  : `${state.world.waiting_order_timeout_hours}h`}
              </strong>
              )
            </div>
            <div className="row-wrap">
              {([12, 24, 36, 0] as const).map((h) => (
                <button
                  key={h}
                  className={`btn ${
                    state.world.waiting_order_timeout_hours === h ? 'btn-primary' : ''
                  }`}
                  disabled={busy}
                  onClick={() => handleSettings({ waiting_order_timeout_hours: h })}
                >
                  {h === 0 ? 'Tắt' : `${h}h`}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Backup & Reset */}
        <div className="card">
          <div className="card-title">
            <span>Sao lưu Dữ liệu &amp; Khởi tạo lại</span>
          </div>
          <div style={{ marginBottom: 12 }}>
            <a href="/api/v1/admin/backup" className="btn btn-green" style={{ display: 'inline-block', textDecoration: 'none' }}>
              Tải Backup `game.db` (SQLite Online Backup)
            </a>
          </div>

          <div className="subcard">
            <div className="muted" style={{ marginBottom: 6 }}>
              Reset Thế giới (có thể nhập `world_seed` cố định để test tái tạo)
            </div>
            <div className="row-wrap">
              <input
                className="input"
                style={{ flex: 1, minWidth: 180 }}
                placeholder="Để trống = dùng seed mặc định YAML"
                value={resetSeed}
                onChange={(e) => setResetSeed(e.target.value)}
              />
              <button className="btn btn-danger" disabled={busy} onClick={handleResetWorld}>
                Reset Trạm 09
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Quản lý Device Token */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-title">
          <span>Quản lý Device Token (ESP32 / Android)</span>
        </div>

        <form className="row-wrap" style={{ marginBottom: 12 }} onSubmit={handleCreateToken}>
          <input
            className="input"
            value={newDevId}
            onChange={(e) => setNewDevId(e.target.value)}
            placeholder="device_id"
            required
          />
          <select
            className="input"
            value={newDevType}
            onChange={(e) => setNewDevType(e.target.value as 'ESP32' | 'ANDROID')}
          >
            <option value="ESP32">ESP32</option>
            <option value="ANDROID">ANDROID</option>
          </select>
          <input
            className="input"
            style={{ flex: 1, minWidth: 180 }}
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="Nhãn thiết bị"
            required
          />
          <button className="btn btn-primary" disabled={busy}>
            Cấp Token Mới
          </button>
        </form>

        {justCreated && (
          <div className="banner banner-ok">
            <div>
              <strong>Token mới (chỉ hiện 1 lần duy nhất):</strong>{' '}
              <span className="mono">{justCreated.token}</span>
            </div>
            <div className="row-wrap" style={{ marginTop: 8 }}>
              <button
                className="btn"
                onClick={() => {
                  void navigator.clipboard?.writeText(justCreated.token);
                  onToast('ok', 'Đã copy token.');
                }}
              >
                Copy Token
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  onUseSimToken(justCreated.token, justCreated.deviceId);
                  onToast('ok', 'Đã nạp token vào ESP32 Simulator.');
                }}
              >
                Nạp thẳng vào ESP32 Simulator
              </button>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {tokens.map((t) => (
            <div key={t.id} className="subcard row-between">
              <div>
                <strong>{t.label}</strong>{' '}
                <span className="badge badge-blue">{t.device_type}</span>{' '}
                <span className="mono muted">({t.device_id})</span>
              </div>
              <div className="row-wrap">
                {t.revoked_at_utc_ms ? (
                  <span className="badge badge-red">ĐÃ THU HỒI</span>
                ) : (
                  <button
                    className="btn btn-danger"
                    disabled={busy}
                    onClick={() => handleRevoke(t.id)}
                  >
                    Thu hồi
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Phiên thiết bị gần nhất */}
      <div className="card">
        <div className="card-title">
          <span>Thiết bị đã đồng bộ (`device_sessions`)</span>
          <button className="btn" onClick={() => void loadAdminLists()}>
            Làm mới
          </button>
        </div>
        {devices.map((d) => (
          <div
            key={d.device_id}
            className="row-between"
            style={{ padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}
          >
            <span>
              <strong>{d.device_id}</strong> <span className="badge">{d.device_type}</span>
            </span>
            <span className="mono muted">
              rev #{d.last_state_rev} ·{' '}
              {new Date(d.last_seen_at_utc_ms + 7 * 3600_000).toISOString().slice(11, 19)} GMT+7
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
