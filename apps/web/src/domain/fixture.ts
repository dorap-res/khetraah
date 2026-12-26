import type {
  SeedEvidenceStatus,
  SoilEvidenceStatus,
  WarehouseStatus,
  WorkOrderStatus,
  ProviderVerificationStatus,
} from './statuses';

export function formatPaiseToInr(paise: number): string {
  const rupees = Math.round(paise / 100);
  return `₹${rupees.toLocaleString('en-IN')}`;
}

export interface QuoteOption {
  id: string;
  revision: number;
  providerName: string;
  providerStatus: ProviderVerificationStatus;
  windowLabel: string;
  expiresAtIso: string;
  expiresAtLabel: string;
  totalPaise: number;
  deltaPaise: number;
  feasible: boolean;
  infeasibleReason?: string;
}

export const KR001_FIXTURE = {
  fixtureId: 'KR-GOLDEN-001',
  sandboxOnly: true,
  plotLabel: 'East field · 2 acres (~0.81 ha)',
  seasonLabel: 'Rabi · Wheat',
  budgetPaise: 500_000,
  initialMachinePaise: 240_000,
  labourPaise: 224_000,
  replacementMachinePaise: 270_000,
  initialForecastPaise: 464_000,
  revisedForecastPaise: 494_000,
  quotes: {
    providerB: {
      id: 'quote_machine_b',
      revision: 2,
      providerName: 'Provider B · Sample CHC',
      providerStatus: 'VERIFIED' as ProviderVerificationStatus,
      windowLabel: 'Fri, 1 Jan 2027, 1:00–3:00 pm IST (Asia/Kolkata)',
      expiresAtIso: '2026-12-31T13:00:00Z',
      expiresAtLabel: 'Thu, 31 Dec 2026, 6:30 pm IST (Asia/Kolkata)',
      totalPaise: 270_000,
      deltaPaise: 30_000,
      feasible: true,
    } satisfies QuoteOption,
    providerC: {
      id: 'quote_machine_c',
      revision: 1,
      providerName: 'Provider C · Sample CHC',
      providerStatus: 'VERIFIED' as ProviderVerificationStatus,
      windowLabel: 'Sat, 2 Jan 2027, 10:00 am–12:00 pm IST (Asia/Kolkata)',
      expiresAtIso: '2026-12-31T13:00:00Z',
      expiresAtLabel: 'Thu, 31 Dec 2026, 6:30 pm IST (Asia/Kolkata)',
      totalPaise: 250_000,
      deltaPaise: 10_000,
      feasible: false,
      infeasibleReason:
        'Conflicts with Fri, 1 Jan 2027, 4:00 pm IST latest finish and Sat cleanup task (REJECT_LATEST_FINISH).',
    } satisfies QuoteOption,
  },
  soilEvidence: {
    id: 'KR-1043',
    title: 'Soil Health Card · East field',
    status: 'NEEDS_CORRECTION' as SoilEvidenceStatus,
    scope: 'OCR extraction · East field (2 acres, Wheat)',
    source: 'Uploaded Soil Health Card image (unverified OCR)',
    observedAt: '15 Dec 2026, 10:15 am IST',
    trustAxis: 'TENTATIVE_OCR' as const,
    fields: [
      { label: 'Plot', value: 'East field' },
      { label: 'Crop (declared)', value: 'Wheat' },
      { label: 'Nitrogen', value: 'LOW_ON_LABEL' },
      { label: 'Phosphorus', value: '18 (unit unclear — null, not converted)' },
    ],
    warning:
      'Measurement unit is unclear. No fertilizer dose is supplied until a qualified adviser reviews the verified card, plot, and unit.',
  },
  seedEvidence: {
    id: 'KR-1044',
    title: 'Seed Lot Verification · Lot SB-4421',
    status: 'SOURCE_UNAVAILABLE' as SeedEvidenceStatus,
    scope: 'Label scan only · not physical pack certification',
    source: 'Authorized seed registry (currently unavailable)',
    observedAt: '28 Dec 2026, 9:00 am IST',
    trustAxis: 'USER_CONFIRMED' as const,
    fields: [
      { label: 'Lot (label)', value: 'SB-4421' },
      { label: 'Variety (label)', value: 'Not declared on label (Rabi wheat plot)' },
      { label: 'Germination (label)', value: '92% (declared on label, unmeasured)' },
      { label: 'Physical authenticity', value: 'NOT_ESTABLISHED' },
    ],
    warning:
      'Official registry is unavailable. Never treat an unavailable source or label photo as genuine certification.',
  },
  storage: {
    commodity: 'Wheat',
    declaredQuantity: '20 quintals',
    normalizedKg: '2,000 kg',
    initialStatus: 'INQUIRY' as WarehouseStatus,
    capacityNote: 'Capacity freshness stale — inquiry only until warehouse partner confirms.',
  },
  initialWorkStatus: {
    machine: 'CANCELLED' as WorkOrderStatus,
    labour: 'CONFIRMED' as WorkOrderStatus,
  },
};
