import React, { useState } from 'react';
import { ApiError, authLogin } from '../api/client';
import { ART } from './Icons';

export function LoginScreen(props: { onSuccess: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await authLogin(password);
      props.onSuccess();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể kết nối máy chủ.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <form className="login-box" onSubmit={handleSubmit}>
        <div className="row-between" style={{ marginBottom: 10 }}>
          <span className="muted mono">HỒ SƠ TÍN HIỆU // TRẠM 09</span>
          <span className="stamp stamp-red">MẬT · CHỈ TRẠM TRƯỞNG</span>
        </div>

        <div className="archive-photo" style={{ width: '100%', height: 155, marginBottom: 14 }}>
          <img src={ART.station09} alt="Trạm 09" />
        </div>

        <h2 style={{ margin: '0 0 6px', color: 'var(--ink)' }}>Mở khóa Hồ sơ Trạm 09</h2>
        <p className="muted" style={{ margin: '0 0 14px' }}>
          Nhập mật khẩu chủ sở hữu (`OWNER_PASSWORD`) để truy cập bảng điều phối và thiết bị.
        </p>

        {error && <div className="banner banner-danger">{error}</div>}

        <div style={{ marginBottom: 14 }}>
          <input
            type="password"
            className="input"
            style={{ width: '100%' }}
            placeholder="Mật khẩu Trạm trưởng..."
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
            required
          />
        </div>

        <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy}>
          {busy ? 'Đang kiểm tra niêm phong...' : 'Ký nhận & Mở Hồ sơ'}
        </button>
      </form>
    </div>
  );
}
