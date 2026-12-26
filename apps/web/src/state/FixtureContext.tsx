'use client';

import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import {
  KR001_INITIAL_AUDIT,
  KR001_PLOTS,
  type AuditEventFixture,
  type LabourState,
  type MachineState,
  type PlotFixture,
  type ReferralState,
  type ScenarioStage,
  type SeedState,
  type SoilState,
  type WarehouseState,
} from '@/fixtures/kr001';

interface FixtureContextValue {
  plots: PlotFixture[];
  activePlot: PlotFixture;
  setActivePlotId: (id: string) => void;
  isOffline: boolean;
  setIsOffline: (offline: boolean) => void;
  scenario: ScenarioStage;
  machineState: MachineState;
  labourState: LabourState;
  soilState: SoilState;
  seedState: SeedState;
  warehouseState: WarehouseState;
  referralState: ReferralState;
  forecastPaise: number;
  committedPaise: number;
  actualPaidPaise: number;
  auditEvents: AuditEventFixture[];
  supportTickets: string[];
  simulateBreakdown: () => void;
  requestReplacementB: () => boolean;
  acceptReplacementB: () => void;
  completeMachineWork: () => void;
  submitSoilForReview: () => boolean;
  approveSoilReview: (reason: string) => void;
  requestManualSeedCheck: () => boolean;
  requestWarehouseIntake: () => boolean;
  acceptWarehouseIntake: () => void;
  verifySampleReceipt: () => void;
  saveFinanceDraft: () => boolean;
  createSupportTicket: (issue: string) => void;
  resetAll: () => void;
}

const FixtureContext = createContext<FixtureContextValue | null>(null);

export function FixtureProvider({ children }: { children: React.ReactNode }) {
  const [activePlotId, setActivePlotId] = useState<string>(KR001_PLOTS[0].id);
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [scenario, setScenario] = useState<ScenarioStage>('initial');
  const [machineState, setMachineState] = useState<MachineState>('CONFIRMED');
  const [labourState] = useState<LabourState>('CONFIRMED');
  const [soilState, setSoilState] = useState<SoilState>('NEEDS_CORRECTION');
  const [seedState, setSeedState] = useState<SeedState>('SOURCE_UNAVAILABLE');
  const [warehouseState, setWarehouseState] = useState<WarehouseState>('INQUIRY');
  const [referralState, setReferralState] = useState<ReferralState>('NOT_SUBMITTED');
  const [actualPaidPaise, setActualPaidPaise] = useState<number>(0);
  const [auditEvents, setAuditEvents] = useState<AuditEventFixture[]>(KR001_INITIAL_AUDIT);
  const [supportTickets, setSupportTickets] = useState<string[]>([]);

  const appendAudit = useCallback((actor: string, summary: string) => {
    setAuditEvents((prev) => [
      {
        id: `evt_${prev.length + 1}`,
        timestampIso: new Date().toISOString(),
        actor,
        summary,
      },
      ...prev,
    ]);
  }, []);

  const simulateBreakdown = useCallback(() => {
    setScenario('breakdown');
    setMachineState('CANCELLED');
    appendAudit(
      'provider_a',
      'Provider A reported mechanical breakdown; machine slot cancelled; Saturday cleanup flagged at risk.',
    );
  }, [appendAudit]);

  const requestReplacementB = useCallback(() => {
    if (isOffline) return false;
    setScenario('replacement_requested');
    setMachineState('AWAITING_PROVIDER');
    appendAudit(
      'farmer_a_demo',
      'Farmer A consented to quote revision 2 (Provider B, ₹2,700 estimate, +₹300 delta). Awaiting provider.',
    );
    return true;
  }, [appendAudit, isOffline]);

  const acceptReplacementB = useCallback(() => {
    setScenario('replacement_accepted');
    setMachineState('CONFIRMED');
    appendAudit('provider_b', 'Provider B accepted Friday 1:00–3:00 pm rotavator replacement slot.');
  }, [appendAudit]);

  const completeMachineWork = useCallback(() => {
    setScenario('completed');
    setMachineState('COMPLETED');
    setActualPaidPaise((prev) => (prev > 0 ? prev : 270000));
    appendAudit('both_parties', 'Two-party completion acknowledged for rotavator work (fixture ₹2,700).');
  }, [appendAudit]);

  const submitSoilForReview = useCallback(() => {
    if (isOffline) return false;
    setSoilState('REVIEW_PENDING');
    appendAudit('farmer_a_demo', 'Confirmed East field soil card and queued qualified adviser review.');
    return true;
  }, [appendAudit, isOffline]);

  const approveSoilReview = useCallback(
    (reason: string) => {
      setSoilState('APPROVED');
      appendAudit('qualified_adviser', `Soil evidence reviewed (no automated dose): ${reason}`);
    },
    [appendAudit],
  );

  const requestManualSeedCheck = useCallback(() => {
    if (isOffline) return false;
    setSeedState('MANUAL_PENDING');
    appendAudit('farmer_a_demo', 'Queued manual verification for seed lot SB-4421 (source unavailable).');
    return true;
  }, [appendAudit, isOffline]);

  const requestWarehouseIntake = useCallback(() => {
    if (isOffline) return false;
    setWarehouseState('INTAKE_REQUESTED');
    appendAudit('farmer_a_demo', 'Requested warehouse intake capacity review for 20 quintals wheat.');
    return true;
  }, [appendAudit, isOffline]);

  const acceptWarehouseIntake = useCallback(() => {
    setWarehouseState('INTAKE_ACCEPTED');
    appendAudit('warehouse_partner', 'Accepted intake appointment (official receipt still unissued).');
  }, [appendAudit]);

  const verifySampleReceipt = useCallback(() => {
    setWarehouseState('RECEIPT_VERIFIED');
    appendAudit('repository_sandbox', 'Simulated official e-NWR receipt verification in sandbox.');
  }, [appendAudit]);

  const saveFinanceDraft = useCallback(() => {
    if (isOffline) return false;
    setReferralState('REFERRAL_DRAFT');
    appendAudit('farmer_a_demo', 'Saved local finance inquiry draft; no live lender data shared.');
    return true;
  }, [appendAudit, isOffline]);

  const createSupportTicket = useCallback(
    (issue: string) => {
      const trimmed = issue.trim();
      if (!trimmed) return;
      setSupportTickets((prev) => [trimmed, ...prev]);
      appendAudit('farmer_a_demo', `Opened Saathi support ticket: ${trimmed}`);
    },
    [appendAudit],
  );

  const resetAll = useCallback(() => {
    setActivePlotId(KR001_PLOTS[0].id);
    setIsOffline(false);
    setScenario('initial');
    setMachineState('CONFIRMED');
    setSoilState('NEEDS_CORRECTION');
    setSeedState('SOURCE_UNAVAILABLE');
    setWarehouseState('INQUIRY');
    setReferralState('NOT_SUBMITTED');
    setActualPaidPaise(0);
    setAuditEvents(KR001_INITIAL_AUDIT);
    setSupportTickets([]);
  }, []);

  const activePlot = useMemo(
    () => KR001_PLOTS.find((p) => p.id === activePlotId) ?? KR001_PLOTS[0],
    [activePlotId],
  );

  const forecastPaise = scenario === 'initial' ? 464000 : 494000;
  const machineCommitted =
    machineState === 'CONFIRMED' || machineState === 'COMPLETED'
      ? scenario === 'initial'
        ? 240000
        : 270000
      : 0;
  const committedPaise = machineCommitted + 224000;

  const value = useMemo<FixtureContextValue>(
    () => ({
      plots: KR001_PLOTS,
      activePlot,
      setActivePlotId,
      isOffline,
      setIsOffline,
      scenario,
      machineState,
      labourState,
      soilState,
      seedState,
      warehouseState,
      referralState,
      forecastPaise,
      committedPaise,
      actualPaidPaise,
      auditEvents,
      supportTickets,
      simulateBreakdown,
      requestReplacementB,
      acceptReplacementB,
      completeMachineWork,
      submitSoilForReview,
      approveSoilReview,
      requestManualSeedCheck,
      requestWarehouseIntake,
      acceptWarehouseIntake,
      verifySampleReceipt,
      saveFinanceDraft,
      createSupportTicket,
      resetAll,
    }),
    [
      activePlot,
      isOffline,
      scenario,
      machineState,
      labourState,
      soilState,
      seedState,
      warehouseState,
      referralState,
      forecastPaise,
      committedPaise,
      actualPaidPaise,
      auditEvents,
      supportTickets,
      simulateBreakdown,
      requestReplacementB,
      acceptReplacementB,
      completeMachineWork,
      submitSoilForReview,
      approveSoilReview,
      requestManualSeedCheck,
      requestWarehouseIntake,
      acceptWarehouseIntake,
      verifySampleReceipt,
      saveFinanceDraft,
      createSupportTicket,
      resetAll,
    ],
  );

  return <FixtureContext.Provider value={value}>{children}</FixtureContext.Provider>;
}

export function useFixture(): FixtureContextValue {
  const ctx = useContext(FixtureContext);
  if (!ctx) {
    throw new Error('useFixture must be used inside FixtureProvider');
  }
  return ctx;
}
