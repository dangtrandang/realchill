import { useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  authLogout,
  authMe,
  getContentMeta,
  getWorldState,
  sendCommand,
} from './api/client';
import type { ContentMeta, CoreWorldState } from './api/types';
import { AdminTab } from './components/AdminTab';
import { BaseTab } from './components/BaseTab';
import { EspSimulatorTab } from './components/EspSimulatorTab';
import { ExpeditionTab } from './components/ExpeditionTab';
import { GearCraftTab } from './components/GearCraftTab';
import { StationSealSvg } from './components/Icons';
import { LoginScreen } from './components/LoginScreen';

type TabId = 'base' | 'expedition' | 'gear' | 'esp' | 'admin';

export function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [tab, setTab] = useState<TabId>('base');
  const [state, setState] = useState<CoreWorldState | null>(null);
  const [meta, setMeta] = useState<ContentMeta | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'error'; msg: string } | null>(null);

  const [simToken, setSimToken] = useState(() => localStorage.getItem('rc_sim_token') ?? '');
  const [simDeviceId, setSimDeviceId] = useState(
    () => localStorage.getItem('rc_sim_dev') ?? 'esp32-ts-s3-01'
  );

  const showToast = useCallback((type: 'ok' | 'error', msg: string) => {
    setToast({ type, msg });
    window.setTimeout(() => {
      setToast((cur) => (cur?.msg === msg ? null : cur));
    }, 3500);
  }, []);

  const loadAll = useCallback(async () => {
    const [s, m] = await Promise.all([getWorldState(), getContentMeta()]);
    setState(s);
    setMeta(m);
  }, []);

  useEffect(() => {
    void (async () => {
      const me = await authMe();
      setAuthenticated(me.authenticated);
      if (me.authenticated) {
        try {
          await loadAll();
        } catch (err) {
          showToast('error', err instanceof Error ? err.message : 'Lỗi tải dữ liệu.');
        }
      }
      setAuthChecked(true);
    })();
  }, [loadAll, showToast]);

  const handleRefresh = useCallback(async () => {
    try {
      const s = await getWorldState();
      setState(s);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthenticated(false);
      } else {
        showToast('error', err instanceof Error ? err.message : 'Không làm mới được dữ liệu.');
      }
    }
  }, [showToast]);

  const handleCommand = useCallback(
    async (cmd: string, payload: Record<string, unknown>) => {
      setBusy(true);
      try {
        const res = await sendCommand(cmd, payload);
        setState(res.state);
        showToast('ok', `Đã ghi sổ ${cmd} (rev #${res.command_result.resulting_state_rev})`);
      } catch (err) {
        showToast('error', err instanceof ApiError ? err.message : 'Lệnh thất bại.');
      } finally {
        setBusy(false);
      }
    },
    [showToast]
  );

  async function handleLogout() {
    await authLogout();
    setAuthenticated(false);
    setState(null);
  }

  function handleSimConfig(token: string, deviceId: string) {
    setSimToken(token);
    setSimDeviceId(deviceId);
    localStorage.setItem('rc_sim_token', token);
    localStorage.setItem('rc_sim_dev', deviceId);
  }

  if (!authChecked) {
    return (
      <div className="login-wrap">
        <div className="muted mono">Đang mở hồ sơ Trạm 09...</div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <LoginScreen
        onSuccess={() => {
          setAuthenticated(true);
          void loadAll();
        }}
      />
    );
  }

  if (!state || !meta) {
    return (
      <div className="login-wrap">
        <div className="muted mono">Đang tải hồ sơ lưu trữ...</div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="dossier-header">
        <div className="dossier-top">
          <div className="brand-wrap">
            <StationSealSvg size={38} />
            <div className="brand">
              <h1>Tần Số Cuối — Hồ Sơ Trạm 09</h1>
              <div className="sub">
                SỔ #{state.world.state_rev} · CẬP NHẬT {state.world.sync_hm} GMT+7 · NHỊP{' '}
                {state.world.time_scale}x
              </div>
            </div>
          </div>

          <div className="topbar-actions">
            <button className="btn btn-dark" onClick={() => void handleRefresh()}>
              ↻ Cập nhật sổ
            </button>
            <button className="btn btn-dark" onClick={() => void handleLogout()}>
              Đóng hồ sơ
            </button>
          </div>
        </div>

        <nav className="manila-tabs">
          <button
            className={`tab-btn ${tab === 'base' ? 'active' : ''}`}
            onClick={() => setTab('base')}
          >
            01. Hồ Sơ Trạm
          </button>
          <button
            className={`tab-btn ${tab === 'expedition' ? 'active' : ''}`}
            onClick={() => setTab('expedition')}
          >
            02. Bản Đồ Thực Địa
            {state.active_expedition?.phase === 'WAITING_ORDER' && ' [KHẨN]'}
            {state.active_expedition?.phase === 'ARRIVED_WAIT_CLAIM' && ' [ĐÃ VỀ]'}
          </button>
          <button
            className={`tab-btn ${tab === 'gear' ? 'active' : ''}`}
            onClick={() => setTab('gear')}
          >
            03. Kho &amp; Bàn Chế
          </button>
          <button
            className={`tab-btn ${tab === 'esp' ? 'active' : ''}`}
            onClick={() => setTab('esp')}
          >
            04. Bộ Đàm ESP32 (240×135)
          </button>
          <button
            className={`tab-btn ${tab === 'admin' ? 'active' : ''}`}
            onClick={() => setTab('admin')}
          >
            05. Lưu Trữ &amp; Quản Trị
          </button>
        </nav>
      </header>

      <main className="dossier-body">
        {tab === 'base' && (
          <BaseTab state={state} meta={meta} busy={busy} onCommand={handleCommand} />
        )}
        {tab === 'expedition' && (
          <ExpeditionTab
            state={state}
            meta={meta}
            busy={busy}
            onCommand={handleCommand}
            onRefresh={handleRefresh}
          />
        )}
        {tab === 'gear' && (
          <GearCraftTab state={state} meta={meta} busy={busy} onCommand={handleCommand} />
        )}
        {tab === 'esp' && (
          <EspSimulatorTab
            bearerToken={simToken}
            deviceId={simDeviceId}
            onConfigChange={handleSimConfig}
            onWebRefresh={handleRefresh}
          />
        )}
        {tab === 'admin' && (
          <AdminTab
            state={state}
            onRefresh={handleRefresh}
            onToast={showToast}
            onUseSimToken={(token, devId) => {
              handleSimConfig(token, devId);
              setTab('esp');
            }}
          />
        )}
      </main>

      {toast && <div className={`toast ${toast.type}`}>{toast.msg}</div>}
    </div>
  );
}
