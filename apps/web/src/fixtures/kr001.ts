export type MachineState = 'CONFIRMED' | 'CANCELLED' | 'AWAITING_PROVIDER' | 'COMPLETED';
export type LabourState = 'CONFIRMED' | 'COMPLETED';
export type SoilState = 'NEEDS_CORRECTION' | 'REVIEW_PENDING' | 'APPROVED';
export type SeedState = 'SOURCE_UNAVAILABLE' | 'MANUAL_PENDING';
export type WarehouseState = 'INQUIRY' | 'INTAKE_REQUESTED' | 'INTAKE_ACCEPTED' | 'RECEIPT_VERIFIED';
export type ReferralState = 'NOT_SUBMITTED' | 'REFERRAL_DRAFT';
export type ScenarioStage =
  | 'initial'
  | 'breakdown'
  | 'replacement_requested'
  | 'replacement_accepted'
  | 'completed';

export interface PlotFixture {
  id: string;
  label: string;
  areaValue: string;
  areaUnit: string;
  approxHa: string;
  season: string;
  crop: string;
  budgetPaise: number;
}

export interface QuoteLineItem {
  kind: 'EQUIPMENT' | 'TRANSPORT' | 'SERVICE_FEE' | 'WAGE';
  amountPaise: number;
}

export interface QuoteFixture {
  id: string;
  revision: number;
  providerId: string;
  providerName: string;
  startIso: string;
  endIso: string;
  expiryIso: string;
  feasible: boolean;
  reason: string;
  priorEstimatePaise: number;
  totalPaise: number;
  deltaPaise: number;
  lines: QuoteLineItem[];
}

export interface AuditEventFixture {
  id: string;
  timestampIso: string;
  actor: string;
  summary: string;
}

export interface AvailabilitySlotFixture {
  id: string;
  windowLabel: string;
  assetName: string;
  status: string;
  tone: 'ok' | 'warn' | 'info';
}

export interface VerificationRecordFixture {
  id: string;
  subject: string;
  scope: string;
  statusLabel: string;
  tone: 'ok' | 'warn' | 'error';
  expiryIso: string | null;
  detail: string;
}

export const KR001_PLOTS: PlotFixture[] = [
  {
    id: 'east_field_demo',
    label: 'East field',
    areaValue: '2',
    areaUnit: 'acres',
    approxHa: '0.81 ha',
    season: 'Rabi',
    crop: 'Wheat',
    budgetPaise: 500000,
  },
  {
    id: 'west_field_demo',
    label: 'West field',
    areaValue: '1.5',
    areaUnit: 'acres',
    approxHa: '0.61 ha',
    season: 'Rabi',
    crop: 'Gram',
    budgetPaise: 380000,
  },
];

export const KR001_QUOTES: QuoteFixture[] = [
  {
    id: 'quote_machine_b',
    revision: 2,
    providerId: 'provider_b',
    providerName: 'Provider B · Sample CHC',
    startIso: '2027-01-01T07:30:00Z',
    endIso: '2027-01-01T09:30:00Z',
    expiryIso: '2026-12-31T13:00:00Z',
    feasible: true,
    reason: 'Fits Friday 4:00 pm latest finish, subject to provider acceptance.',
    priorEstimatePaise: 240000,
    totalPaise: 270000,
    deltaPaise: 30000,
    lines: [
      { kind: 'EQUIPMENT', amountPaise: 235000 },
      { kind: 'TRANSPORT', amountPaise: 30000 },
      { kind: 'SERVICE_FEE', amountPaise: 5000 },
    ],
  },
  {
    id: 'quote_machine_c',
    revision: 1,
    providerId: 'provider_c',
    providerName: 'Provider C · Sample CHC',
    startIso: '2027-01-02T04:30:00Z',
    endIso: '2027-01-02T06:30:00Z',
    expiryIso: '2026-12-31T13:00:00Z',
    feasible: false,
    reason: 'Saturday 10:00 am conflicts with the stated deadline and manual cleanup task.',
    priorEstimatePaise: 240000,
    totalPaise: 255000,
    deltaPaise: 15000,
    lines: [
      { kind: 'EQUIPMENT', amountPaise: 220000 },
      { kind: 'TRANSPORT', amountPaise: 30000 },
      { kind: 'SERVICE_FEE', amountPaise: 5000 },
    ],
  },
];

export const KR001_VERIFICATIONS: VerificationRecordFixture[] = [
  {
    id: 'ver_provider_a',
    subject: 'Provider A · Sample CHC',
    scope: 'Rotavator · Khed service zone',
    statusLabel: 'Verified demo profile',
    tone: 'ok',
    expiryIso: '2027-06-30T18:29:00Z',
    detail: 'Asset-specific registration and rate card reviewed in sandbox fixture.',
  },
  {
    id: 'ver_seed_registry',
    subject: 'Seed trace registry',
    scope: 'Lot SB-4421 lookup',
    statusLabel: 'Not connected',
    tone: 'warn',
    expiryIso: null,
    detail: 'Authorized source access required; never claim physical seed authenticity.',
  },
  {
    id: 'ver_lender',
    subject: 'Regulated lender connector',
    scope: 'e-NWR pledge referral',
    statusLabel: 'Not connected',
    tone: 'error',
    expiryIso: null,
    detail: 'No live lender offers or referrals; RBI compliance approval is a launch gate.',
  },
];

export const KR001_INITIAL_AUDIT: AuditEventFixture[] = [
  {
    id: 'evt_3',
    timestampIso: '2026-12-28T04:15:00Z',
    actor: 'crew_a',
    summary: 'Crew A accepted Saturday 8:00 am–4:00 pm manual cleanup (4 workers).',
  },
  {
    id: 'evt_2',
    timestampIso: '2026-12-28T03:50:00Z',
    actor: 'provider_a',
    summary: 'Provider A accepted Friday 9:00–11:00 am rotavator slot (₹2,400 estimate).',
  },
  {
    id: 'evt_1',
    timestampIso: '2026-12-28T03:30:00Z',
    actor: 'farmer_a_demo',
    summary: 'Farmer A created Rabi wheat work plan on East field (budget ₹5,000).',
  },
];
