import type { BuildingId, GearSlot } from '../api/types';

export const ART = {
  station09: '/art/station_09.png',
  scavenger: '/art/scavenger_portrait.png',
  radioSignal: '/art/radio_signal.png',
} as const;

const ZONE_ART_MAP: Record<string, string> = {
  old_tenement: '/art/zone_old_tenement.png',
  abandoned_market: '/art/zone_abandoned_market.png',
  field_hospital: '/art/zone_field_hospital.png',
  power_substation: '/art/zone_power_substation.png',
  flooded_metro: '/art/zone_flooded_metro.png',
  container_port: '/art/zone_container_port.png',
  research_lab: '/art/zone_research_lab.png',
  broadcast_tower: '/art/zone_broadcast_tower.png',
};

export function getZoneArtUrl(zoneId: string): string {
  return ZONE_ART_MAP[zoneId] ?? ART.station09;
}

export type ZoneIconKind =
  | 'building'
  | 'market'
  | 'med'
  | 'bolt'
  | 'metro'
  | 'port'
  | 'lab'
  | 'tower';

export interface ZoneVisualMeta {
  code: string;
  accent: string;
  tint: string;
  specialty: string;
  iconKind: ZoneIconKind;
}

export const TIER_META: Record<
  number,
  { title: string; subtitle: string; accent: string }
> = {
  1: {
    title: 'TẦNG 1 · VÀNH ĐAI NGOẠI VI',
    subtitle: 'Trinh sát gần · Vật tư cơ bản · An toàn cao',
    accent: '#7d6234',
  },
  2: {
    title: 'TẦNG 2 · HẠ TẦNG ĐÔ THỊ',
    subtitle: 'Y tế & năng lượng · Cần Radio Lv2',
    accent: '#4f7358',
  },
  3: {
    title: 'TẦNG 3 · VÙNG NHIỄM ĐỘC',
    subtitle: 'Môi trường ngập xạ · Bắt buộc Mặt nạ lọc',
    accent: '#4a6b7c',
  },
  4: {
    title: 'TẦNG 4 · TÂM CHẤN CẤM ĐỊA',
    subtitle: 'Nguy hiểm cực độ · Bắt buộc Đồ bảo hộ xạ',
    accent: '#8c3b32',
  },
};

export const ZONE_VISUALS: Record<string, ZoneVisualMeta> = {
  old_tenement: {
    code: '01',
    accent: '#8b6331',
    tint: 'rgba(139, 99, 49, 0.14)',
    specialty: 'Phế liệu & Vải',
    iconKind: 'building',
  },
  abandoned_market: {
    code: '02',
    accent: '#6f7334',
    tint: 'rgba(111, 115, 52, 0.15)',
    specialty: 'Lương thực & Nước',
    iconKind: 'market',
  },
  field_hospital: {
    code: '03',
    accent: '#944a45',
    tint: 'rgba(148, 74, 69, 0.15)',
    specialty: 'Thuốc & Hóa chất',
    iconKind: 'med',
  },
  power_substation: {
    code: '04',
    accent: '#a86b24',
    tint: 'rgba(168, 107, 36, 0.15)',
    specialty: 'Linh kiện & Pin',
    iconKind: 'bolt',
  },
  flooded_metro: {
    code: '05',
    accent: '#3e6d73',
    tint: 'rgba(62, 109, 115, 0.17)',
    specialty: 'Đường ngầm & Lọc nước',
    iconKind: 'metro',
  },
  container_port: {
    code: '06',
    accent: '#4f5d78',
    tint: 'rgba(79, 93, 120, 0.17)',
    specialty: 'Thép & Kho nặng',
    iconKind: 'port',
  },
  research_lab: {
    code: '07',
    accent: '#6b4f78',
    tint: 'rgba(107, 79, 120, 0.17)',
    specialty: 'Hóa chất & Mạch cổ',
    iconKind: 'lab',
  },
  broadcast_tower: {
    code: '08',
    accent: '#8f352e',
    tint: 'rgba(143, 53, 46, 0.18)',
    specialty: 'Tần số & Đồ hiếm',
    iconKind: 'tower',
  },
};

const DEFAULT_ZONE_VISUAL: ZoneVisualMeta = {
  code: '00',
  accent: '#785d40',
  tint: 'rgba(120, 93, 64, 0.12)',
  specialty: 'Thực địa',
  iconKind: 'building',
};

export function getZoneVisual(zoneId: string): ZoneVisualMeta {
  return ZONE_VISUALS[zoneId] ?? DEFAULT_ZONE_VISUAL;
}

export function ZoneMiniIcon({
  kind,
  size = 13,
}: {
  kind: ZoneIconKind;
  size?: number;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    style: { flexShrink: 0 },
  };
  switch (kind) {
    case 'building':
      return (
        <svg {...common}>
          <rect x="3" y="2" width="10" height="12" rx="1" />
          <path d="M6 5h1M9 5h1M6 8h1M9 8h1M7 14v-3h2v3" />
        </svg>
      );
    case 'market':
      return (
        <svg {...common}>
          <path d="M2 6l1-3h10l1 3M3 6v7h10V6M6 9h4" />
        </svg>
      );
    case 'med':
      return (
        <svg {...common}>
          <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
          <path d="M8 5v6M5 8h6" />
        </svg>
      );
    case 'bolt':
      return (
        <svg {...common}>
          <path d="M9 1.5L4 9h4l-1 5.5L12 7H8l1-5.5z" />
        </svg>
      );
    case 'metro':
      return (
        <svg {...common}>
          <rect x="4" y="2.5" width="8" height="9" rx="2" />
          <path d="M4 8h8M5.5 11.5L4 14M10.5 11.5L12 14" />
        </svg>
      );
    case 'port':
      return (
        <svg {...common}>
          <path d="M3 13V4h7M7 4v3M5 7h4v3H5zM2 13h12" />
        </svg>
      );
    case 'lab':
      return (
        <svg {...common}>
          <path d="M6 2.5h4M7 2.5v3.5l-3.5 6.5a1 1 0 00.9 1.5h7.2a1 1 0 00.9-1.5L9 6V2.5" />
        </svg>
      );
    case 'tower':
      return (
        <svg {...common}>
          <path d="M8 3v11M5.5 14l2.5-7 2.5 7M4.5 6.5a5 5 0 017 0M3 4.5a7.5 7.5 0 0110 0" />
        </svg>
      );
  }
}

export function StationSealSvg({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <circle cx="20" cy="20" r="18" stroke="#e2b974" strokeWidth="1.8" strokeDasharray="3 2" />
      <circle cx="20" cy="20" r="13.5" stroke="#e2b974" strokeWidth="1.2" />
      <path d="M20 9v6M14 17c1.5-2 3.6-3 6-3s4.5 1 6 3M11.5 14c2.3-2.9 5.2-4.2 8.5-4.2s6.2 1.3 8.5 4.2" stroke="#f7deb0" strokeWidth="1.5" strokeLinecap="round" />
      <text x="20" y="28" textAnchor="middle" fill="#f7deb0" fontSize="9.5" fontWeight="700" fontFamily="monospace">
        09
      </text>
    </svg>
  );
}

export function BuildingIcon({ id }: { id: BuildingId }) {
  const stroke = '#5d432a';
  switch (id) {
    case 'radio_station':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path d="M12 11v9M8 20h8M12 11l3 9M12 11l-3 9" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" />
          <path d="M7.5 8.5a6.5 6.5 0 0 1 9 0M5 6a10 10 0 0 1 14 0" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="12" cy="10.5" r="1.5" fill="#b4690e" />
        </svg>
      );
    case 'water_purifier':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path d="M12 3s6 6.5 6 11a6 6 0 1 1-12 0c0-4.5 6-11 6-11Z" stroke={stroke} strokeWidth="1.7" />
          <path d="M9.5 15a2.5 2.5 0 0 0 2.5 2.5" stroke="#255873" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case 'hydroponic_garden':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path d="M12 20v-9M12 12c0-4 3-7 7-7 0 4-3 7-7 7ZM12 14c0-3.5-2.5-6-6-6 0 3.5 2.5 6 6 6Z" stroke="#265f3c" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M6 20h12" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case 'workbench':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l2.8-2.8a5 5 0 0 1-6.6 6.6l-6.4 6.4a2.1 2.1 0 1 1-3-3l6.4-6.4a5 5 0 0 1 6.6-6.6l-2.8 2.8Z" stroke={stroke} strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
      );
    case 'solar_grid':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <rect x="4" y="6" width="16" height="10" rx="1.5" stroke={stroke} strokeWidth="1.7" />
          <path d="M9.3 6v10M14.7 6v10M4 11h16M12 16v4M8 20h8" stroke={stroke} strokeWidth="1.5" />
          <circle cx="19" cy="4" r="2" fill="#b4690e" />
        </svg>
      );
  }
}

export function GearSlotIcon({ slot }: { slot: GearSlot }) {
  const stroke = '#5d432a';
  if (slot === 'weapon') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
        <path d="M14.5 4.5 19.5 9.5 9 20H4v-5L14.5 4.5ZM12 7l5 5" stroke={stroke} strokeWidth="1.7" strokeLinejoin="round" />
      </svg>
    );
  }
  if (slot === 'armor') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
        <path d="M12 3 5 6v6c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6l-7-3Z" stroke={stroke} strokeWidth="1.7" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="8" stroke={stroke} strokeWidth="1.7" />
      <path d="m15 9-2 5-4 1 2-5 4-1Z" stroke="#b4690e" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}
