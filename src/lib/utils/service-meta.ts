/**
 * Ruang Pulih OS — Dual-Service Metadata & Notes Tagging Helpers
 * Stores exact service variant (Totok Saraf vs Hipnoterapi Klinis) and format (Offline/Online)
 * backward-compatibly inside appointments.notes + DB-safe package_type ('SINGLE_150K' | 'PACKAGE_3X_400K').
 */

export type ServiceCategory = 'TOTOK_SARAF' | 'HIPNOTERAPI';
export type SessionFormat = 'OFFLINE' | 'ONLINE' | 'HOMECARE';
export type DbPackageType = 'SINGLE_150K' | 'PACKAGE_3X_400K';

export type ServicePackageKey =
  | 'SINGLE_150K'
  | 'PACKAGE_3X_400K'
  | 'HIPNOTERAPI_KONSULTASI'
  | 'HIPNOTERAPI_LENGKAP'
  | 'HIPNOTERAPI_PAKET_3';

export interface ServicePackageDefinition {
  key: ServicePackageKey;
  category: ServiceCategory;
  dbPackageType: DbPackageType;
  label: string;
  shortLabel: string;
  priceIdr: number;
  defaultDurationMinutes: number;
}

export const SERVICE_PACKAGE_CATALOG: Record<ServicePackageKey, ServicePackageDefinition> = {
  SINGLE_150K: {
    key: 'SINGLE_150K',
    category: 'TOTOK_SARAF',
    dbPackageType: 'SINGLE_150K',
    label: 'Totok Saraf — 1 Sesi Awal (60 Menit)',
    shortLabel: 'Totok 1 Sesi (Rp 150k)',
    priceIdr: 150000,
    defaultDurationMinutes: 60,
  },
  PACKAGE_3X_400K: {
    key: 'PACKAGE_3X_400K',
    category: 'TOTOK_SARAF',
    dbPackageType: 'PACKAGE_3X_400K',
    label: 'Totok Saraf — Paket Pemulihan 3 Sesi',
    shortLabel: 'Totok 3 Sesi (Rp 400k)',
    priceIdr: 400000,
    defaultDurationMinutes: 60,
  },
  HIPNOTERAPI_KONSULTASI: {
    key: 'HIPNOTERAPI_KONSULTASI',
    category: 'HIPNOTERAPI',
    dbPackageType: 'SINGLE_150K',
    label: 'Konsultasi & Asesmen Mendalam (90 Menit)',
    shortLabel: 'Hipno Konsultasi (Rp 300k)',
    priceIdr: 300000,
    defaultDurationMinutes: 90,
  },
  HIPNOTERAPI_LENGKAP: {
    key: 'HIPNOTERAPI_LENGKAP',
    category: 'HIPNOTERAPI',
    dbPackageType: 'SINGLE_150K',
    label: 'Konsultasi + Konseling + Hipnoterapi Klinis (Sesi Lengkap 2 Jam)',
    shortLabel: 'Hipno Lengkap (Rp 600k)',
    priceIdr: 600000,
    defaultDurationMinutes: 120,
  },
  HIPNOTERAPI_PAKET_3: {
    key: 'HIPNOTERAPI_PAKET_3',
    category: 'HIPNOTERAPI',
    dbPackageType: 'PACKAGE_3X_400K',
    label: 'Paket 3 Sesi Hipnoterapi Lengkap + Pendampingan 21 Hari',
    shortLabel: 'Hipno Paket 3x (Rp 1,5jt)',
    priceIdr: 1500000,
    defaultDurationMinutes: 120,
  },
};

const SERVICE_TAG_REGEX =
  /\[LAYANAN:([A-Z0-9_]+)\|FORMAT:(OFFLINE|ONLINE|HOMECARE)\|TARIF:(\d+)\]\s*/i;

export function stripServiceMetaTag(notes?: string | null): string {
  if (!notes) return '';
  return notes.replace(SERVICE_TAG_REGEX, '').trim();
}

export function encodeServiceNotes(
  baseNotes: string | null | undefined,
  serviceKey: ServicePackageKey,
  format: SessionFormat = 'OFFLINE',
  customPriceIdr?: number | null
): string {
  const def = SERVICE_PACKAGE_CATALOG[serviceKey] || SERVICE_PACKAGE_CATALOG.SINGLE_150K;
  const clean = stripServiceMetaTag(baseNotes);
  const resolvedPrice =
    typeof customPriceIdr === 'number' && Number.isFinite(customPriceIdr) && customPriceIdr >= 0
      ? Math.round(customPriceIdr)
      : def.priceIdr;
  const tag = `[LAYANAN:${def.key}|FORMAT:${format}|TARIF:${resolvedPrice}]`;
  return clean ? `${tag} ${clean}` : tag;
}

export function inferSlotDurationMinutes(
  slotStart: string | Date,
  serviceKey?: ServicePackageKey
): number {
  const d = typeof slotStart === 'string' ? new Date(slotStart) : slotStart;
  if (!isNaN(d.getTime())) {
    const witaMinutes = ((d.getUTCHours() + 8) % 24) * 60 + d.getUTCMinutes();
    if (witaMinutes === 12 * 60 + 30) return 120; // 12:30 - 14:30 WITA
    if (witaMinutes === 20 * 60 + 30) return 90;  // 20:30 - 22:00 WITA
  }
  if (serviceKey && SERVICE_PACKAGE_CATALOG[serviceKey]) {
    return SERVICE_PACKAGE_CATALOG[serviceKey].defaultDurationMinutes;
  }
  return 60;
}

export interface ParsedAppointmentServiceMeta {
  serviceKey: ServicePackageKey;
  category: ServiceCategory;
  format: SessionFormat;
  label: string;
  shortLabel: string;
  priceIdr: number;
  durationMinutes: number;
  cleanNotes: string;
}

export function parseAppointmentServiceMeta(input: {
  package_type?: string | null;
  notes?: string | null;
  slot_start?: string | null;
}): ParsedAppointmentServiceMeta {
  const notes = input.notes || '';
  const match = notes.match(SERVICE_TAG_REGEX);

  let serviceKey: ServicePackageKey | null = null;
  let format: SessionFormat = 'OFFLINE';
  let customPriceFromTag: number | null = null;

  if (match) {
    const rawKey = match[1].toUpperCase() as ServicePackageKey;
    if (rawKey in SERVICE_PACKAGE_CATALOG) {
      serviceKey = rawKey;
    }
    const rawFormat = match[2]?.toUpperCase();
    if (rawFormat === 'ONLINE') {
      format = 'ONLINE';
    } else if (rawFormat === 'HOMECARE') {
      format = 'HOMECARE';
    }
    const parsedTarif = Number(match[3]);
    if (Number.isFinite(parsedTarif) && parsedTarif >= 0) {
      customPriceFromTag = Math.round(parsedTarif);
    }
  }

  if (!serviceKey) {
    const lowerNotes = notes.toLowerCase();
    const pkgRaw = (input.package_type || '').toUpperCase();

    if (pkgRaw in SERVICE_PACKAGE_CATALOG && pkgRaw !== 'SINGLE_150K' && pkgRaw !== 'PACKAGE_3X_400K') {
      serviceKey = pkgRaw as ServicePackageKey;
    } else if (lowerNotes.includes('hipnoterapi_paket_3') || lowerNotes.includes('1.500.000')) {
      serviceKey = 'HIPNOTERAPI_PAKET_3';
    } else if (lowerNotes.includes('hipnoterapi_lengkap') || lowerNotes.includes('600.000')) {
      serviceKey = 'HIPNOTERAPI_LENGKAP';
    } else if (lowerNotes.includes('hipnoterapi_konsultasi') || lowerNotes.includes('300.000')) {
      serviceKey = 'HIPNOTERAPI_KONSULTASI';
    } else if (
      lowerNotes.includes('hipno') ||
      lowerNotes.includes('konseling') ||
      (input.slot_start && isHipnoterapiSlotTime(input.slot_start))
    ) {
      serviceKey = pkgRaw === 'PACKAGE_3X_400K' ? 'HIPNOTERAPI_PAKET_3' : 'HIPNOTERAPI_LENGKAP';
    } else if (pkgRaw === 'PACKAGE_3X_400K') {
      serviceKey = 'PACKAGE_3X_400K';
    } else {
      serviceKey = 'SINGLE_150K';
    }

    if (
      lowerNotes.includes('homecare') ||
      lowerNotes.includes('home care') ||
      lowerNotes.includes('kunjungan rumah')
    ) {
      format = 'HOMECARE';
    } else if (lowerNotes.includes('online') || lowerNotes.includes('video call')) {
      format = 'ONLINE';
    }
  }

  const def = SERVICE_PACKAGE_CATALOG[serviceKey];
  const priceIdr =
    format === 'HOMECARE' && customPriceFromTag !== null ? customPriceFromTag : def.priceIdr;
  const formattedShortPrice =
    priceIdr >= 1_000_000
      ? `Rp ${(priceIdr / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 2 })}jt`
      : `Rp ${Math.round(priceIdr / 1000)}k`;
  const shortLabel =
    format === 'HOMECARE'
      ? `${def.shortLabel.replace(/\s*\(Rp[^)]+\)/i, '').trim()} (${formattedShortPrice})`
      : def.shortLabel;
  const label = format === 'HOMECARE' ? `${def.label} [Homecare]` : def.label;
  const durationMinutes = input.slot_start
    ? inferSlotDurationMinutes(input.slot_start, serviceKey)
    : def.defaultDurationMinutes;

  return {
    serviceKey,
    category: def.category,
    format,
    label,
    shortLabel,
    priceIdr,
    durationMinutes,
    cleanNotes: stripServiceMetaTag(notes),
  };
}

export function isHipnoterapiSlotTime(slotStart: string | Date): boolean {
  const d = typeof slotStart === 'string' ? new Date(slotStart) : slotStart;
  if (isNaN(d.getTime())) return false;
  const witaMinutes = ((d.getUTCHours() + 8) % 24) * 60 + d.getUTCMinutes();
  return witaMinutes === 12 * 60 + 30 || witaMinutes === 20 * 60 + 30;
}

export function toDbPackageType(serviceKey: ServicePackageKey): DbPackageType {
  return SERVICE_PACKAGE_CATALOG[serviceKey]?.dbPackageType || 'SINGLE_150K';
}
