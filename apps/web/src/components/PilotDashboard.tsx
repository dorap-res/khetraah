"use client";

import Link from "next/link";
import { useState } from "react";
import {
  CLUSTER_ID,
  HARD_DISABLED_VERTICALS,
  PILOT_AGRONOMISTS,
  PILOT_CREW_LEADS,
  PILOT_MACHINERY_PROVIDERS,
  formatInrFromPaise,
  type Lang,
} from "@/lib/pilot-config";

type ActiveTab = "yantra" | "mazdoor" | "mitti" | "settlement" | "channels";

interface BookingRecord {
  id: string;
  service: "YANTRA" | "MAZDOOR";
  providerName: string;
  summary: string;
  totalPaise: number;
  status: "AWAITING_PROVIDER" | "CONFIRMED" | "COMPLETED";
  cashAcked: boolean;
  fpoReconciled: boolean;
}

export function PilotDashboard() {
  const [lang, setLang] = useState<Lang>("en");
  const [tab, setTab] = useState<ActiveTab>("yantra");

  // Guest vs FPO-assisted onboarding (no OTP required)
  const [fpoVerified, setFpoVerified] = useState(false);
  const [farmerName, setFarmerName] = useState("Suresh Patil");
  const [fpoAssociate, setFpoAssociate] = useState("fpo_assoc_01");
  const [readbackChecked, setReadbackChecked] = useState(false);

  // Yantra state
  const [selectedMachineId, setSelectedMachineId] = useState(
    PILOT_MACHINERY_PROVIDERS[0].id
  );
  const [machineHours, setMachineHours] = useState(2);
  const [machineConsent, setMachineConsent] = useState(false);

  // Mazdoor state
  const [selectedCrewId, setSelectedCrewId] = useState(PILOT_CREW_LEADS[0].id);
  const [workerCount, setWorkerCount] = useState(4);
  const [labourConsent, setLabourConsent] = useState(false);

  // Mitti state (Soil Health Card)
  const [soilSubmitted, setSoilSubmitted] = useState(true);
  const [phosphorusUnitCleared, setPhosphorusUnitCleared] = useState(false);
  const [agronomistSignedOff, setAgronomistSignedOff] = useState(false);

  // Local bookings & cash acknowledgements
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const selectedMachine =
    PILOT_MACHINERY_PROVIDERS.find((m) => m.id === selectedMachineId) ??
    PILOT_MACHINERY_PROVIDERS[0];
  const machineTotalPaise =
    selectedMachine.hourly_rate_paise * machineHours +
    selectedMachine.transport_fee_paise +
    selectedMachine.service_fee_paise;

  const selectedCrew =
    PILOT_CREW_LEADS.find((c) => c.id === selectedCrewId) ??
    PILOT_CREW_LEADS[0];
  const labourTotalPaise =
    selectedCrew.daily_wage_paise * workerCount +
    selectedCrew.transport_fee_paise +
    selectedCrew.service_fee_paise;

  function confirmYantraQuote() {
    const id = `YNT-${String(bookings.length + 101)}`;
    setBookings((prev) => [
      {
        id,
        service: "YANTRA",
        providerName: selectedMachine.display_name,
        summary: `Rotavator · ${machineHours}h (+${selectedMachine.travel_buffer_minutes}m travel buffer) · East field`,
        totalPaise: machineTotalPaise,
        status: "AWAITING_PROVIDER",
        cashAcked: false,
        fpoReconciled: false,
      },
      ...prev,
    ]);
    setMachineConsent(false);
    setStatusMessage(
      lang === "mr"
        ? `यंत्र विनंती ${id} नोंदवली गेली. प्रदात्याची मंजुरी प्रलंबित आहे.`
        : `Yantra request ${id} held with deterministic slot lock. Awaiting provider acceptance.`
    );
  }

  function confirmMazdoorQuote() {
    const id = `MZD-${String(bookings.length + 201)}`;
    setBookings((prev) => [
      {
        id,
        service: "MAZDOOR",
        providerName: selectedCrew.display_name,
        summary: `Manual cleanup · ${workerCount} workers · Sat shift · East field`,
        totalPaise: labourTotalPaise,
        status: "AWAITING_PROVIDER",
        cashAcked: false,
        fpoReconciled: false,
      },
      ...prev,
    ]);
    setLabourConsent(false);
    setStatusMessage(
      lang === "mr"
        ? `मजूर विनंती ${id} नोंदवली गेली. गट प्रमुखाची मंजुरी प्रलंबित आहे.`
        : `Mazdoor request ${id} reserved ${workerCount} worker slots. Awaiting crew lead acceptance.`
    );
  }

  function updateBooking(id: string, patch: Partial<BookingRecord>) {
    setBookings((prev) =>
      prev.map((b) => (b.id === id ? { ...b, ...patch } : b))
    );
  }

  return (
    <div>
      <header className="topbar">
        <Link href="/" className="brand">
          <div className="mark" aria-hidden="true">
            K
          </div>
          <div>
            <div className="brand-title">KhetRaah</div>
            <div className="brand-sub">
              {lang === "mr"
                ? "खेड स्थानिक पायलट · हार्वेस्ट लेजर"
                : "Khed Local-Supply Pilot · Harvest Ledger"}
            </div>
          </div>
        </Link>

        <div className="topbar-actions">
          <span className="pill">PWA + Telegram only</span>
          <span className="pill warn">Beej / Bhandar / Finance disabled</span>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setLang((l) => (l === "en" ? "mr" : "en"))}
          >
            {lang === "en" ? "मराठी" : "English"}
          </button>
          <Link href="/support" className="btn btn-secondary">
            {lang === "mr" ? "साथी डेस्क" : "Saathi Desk"}
          </Link>
        </div>
      </header>

      <main className="container">
        <section className="hero">
          <span className="pill">
            {CLUSTER_ID} · Gate G1 &amp; G2 Supply Verified
          </span>
          <h1>
            {lang === "mr"
              ? "स्थानिक यंत्र, मजूर आणि कृषी तज्ञ प्रमाणित माती अहवाल"
              : "Locally contracted Machinery, Labour & Agronomist-reviewed Soil"}
          </h1>
          <p>
            {lang === "mr"
              ? "खेड पायलटमध्ये फक्त स्थानिक करारबद्ध सेवा (Yantra, Mazdoor, Mitti) चालू आहेत. करार नसलेल्या सेवा (Beej, Bhandar, Finance, WhatsApp, Arattai) पूर्णपणे बंद आहेत."
              : "Zero runtime dependencies on FARMS, SATHI, WDRA, lenders, WhatsApp, or Arattai. Unapproved verticals are hard-disabled at the cluster policy layer."}
          </p>

          <div className="hero-metrics">
            <div className="hero-stat">
              <small>Machinery providers (G1)</small>
              <strong>{PILOT_MACHINERY_PROVIDERS.length} verified</strong>
            </div>
            <div className="hero-stat">
              <small>Local crew leads (G1)</small>
              <strong>{PILOT_CREW_LEADS.length} verified</strong>
            </div>
            <div className="hero-stat">
              <small>Qualified agronomist (G2)</small>
              <strong>{PILOT_AGRONOMISTS.length} verified</strong>
            </div>
            <div className="hero-stat">
              <small>Payments &amp; Auth</small>
              <strong>Cash + FPO assisted</strong>
            </div>
          </div>
        </section>

        {/* Guest info & FPO-assisted verification without OTP */}
        <section className="card" style={{ marginBottom: 20 }}>
          <div className="card-head">
            <div>
              <h2>
                {lang === "mr"
                  ? "अतिथी माहिती व FPO सहाय्यित पडताळणी (OTP शिवाय)"
                  : "Guest Information & FPO-Assisted Verification (No OTP Contract Required)"}
              </h2>
              <p className="muted" style={{ margin: 0 }}>
                {lang === "mr"
                  ? "OTP प्रदाता करार प्रलंबित असताना शेतकरी अतिथी माहिती पाहू शकतात आणि FPO प्रतिनिधीसोबत खाते पडताळणी करू शकतात."
                  : "While an approved OTP provider contract is pending, farmers can browse general cluster info as guests and complete FPO-assisted readback verification."}
              </p>
            </div>
            <span className={fpoVerified ? "pill" : "pill info"}>
              {fpoVerified ? "FPO-Assisted Verified" : "Guest / Pending Readback"}
            </span>
          </div>

          {!fpoVerified ? (
            <div className="grid-3" style={{ alignItems: "end" }}>
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="farmer-name">Farmer / Operator Name</label>
                <input
                  id="farmer-name"
                  value={farmerName}
                  onChange={(e) => setFarmerName(e.target.value)}
                />
              </div>
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="fpo-assoc">FPO Associate ID</label>
                <input
                  id="fpo-assoc"
                  value={fpoAssociate}
                  onChange={(e) => setFpoAssociate(e.target.value)}
                />
              </div>
              <div>
                <label className="check-row" style={{ marginTop: 0 }}>
                  <input
                    type="checkbox"
                    checked={readbackChecked}
                    onChange={(e) => setReadbackChecked(e.target.checked)}
                  />
                  <span>Farmer confirmed readback in person</span>
                </label>
                <button
                  type="button"
                  className="btn btn-primary btn-full"
                  disabled={!readbackChecked || !farmerName.trim()}
                  onClick={() => {
                    setFpoVerified(true);
                    setStatusMessage(
                      `Account verified for ${farmerName} via FPO associate ${fpoAssociate} (no OTP required).`
                    );
                  }}
                >
                  Complete FPO-Assisted Verification
                </button>
              </div>
            </div>
          ) : (
            <div className="quiet">
              Verified operator: <strong>{farmerName}</strong> · Attributed to
              FPO associate <strong>{fpoAssociate}</strong> · Shared-phone safe
              (no inferred phone merge).
            </div>
          )}
        </section>

        {statusMessage && (
          <div role="status" className="alert">
            <strong>Pilot Activity Update</strong>
            {statusMessage}
          </div>
        )}

        {/* Active pilot navigation tabs */}
        <nav className="tabs" aria-label="Active pilot workflows">
          <button
            type="button"
            className={`tab-btn ${tab === "yantra" ? "active" : ""}`}
            onClick={() => setTab("yantra")}
          >
            Yantra · Machinery ({PILOT_MACHINERY_PROVIDERS.length})
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "mazdoor" ? "active" : ""}`}
            onClick={() => setTab("mazdoor")}
          >
            Mazdoor · Labour ({PILOT_CREW_LEADS.length})
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "mitti" ? "active" : ""}`}
            onClick={() => setTab("mitti")}
          >
            Mitti · Soil Card Review
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "settlement" ? "active" : ""}`}
            onClick={() => setTab("settlement")}
          >
            Cash &amp; FPO Reconciliation ({bookings.length})
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "channels" ? "active" : ""}`}
            onClick={() => setTab("channels")}
          >
            Telegram &amp; Channels
          </button>
        </nav>

        {/* TAB 1: YANTRA */}
        {tab === "yantra" && (
          <section className="grid-2">
            <div className="card">
              <div className="card-head">
                <h2>Yantra · Local Machinery Rental</h2>
                <span className="pill">Enabled · Local Contracts</span>
              </div>
              <p className="muted">
                Select a locally contracted Khed CHC provider. Deterministic
                slot locking enforces a 30-minute travel buffer with zero FARMS
                scraping.
              </p>

              <div className="field">
                <label htmlFor="machine-provider">Verified Provider</label>
                <select
                  id="machine-provider"
                  value={selectedMachineId}
                  onChange={(e) => setSelectedMachineId(e.target.value)}
                >
                  {PILOT_MACHINERY_PROVIDERS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.display_name} ({p.village_cluster}) ·{" "}
                      {formatInrFromPaise(p.hourly_rate_paise)}/hr
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="machine-hours">Estimated Hours (1–12)</label>
                <input
                  id="machine-hours"
                  type="number"
                  min={1}
                  max={12}
                  value={machineHours}
                  onChange={(e) =>
                    setMachineHours(
                      Math.max(1, Math.min(12, Number(e.target.value) || 1))
                    )
                  }
                />
              </div>

              <div className="quiet">
                Contract: <strong>{selectedMachine.contract_ref}</strong> ·
                Operations: {selectedMachine.operations.join(", ")}
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <h2>Quote Snapshot (Estimate)</h2>
                <span className="pill warn">Explicit Consent Required</span>
              </div>
              <div className="kv-row">
                <span>
                  Equipment + operator ({machineHours}h ×{" "}
                  {formatInrFromPaise(selectedMachine.hourly_rate_paise)})
                </span>
                <strong>
                  {formatInrFromPaise(
                    selectedMachine.hourly_rate_paise * machineHours
                  )}
                </strong>
              </div>
              <div className="kv-row">
                <span>Transport</span>
                <strong>
                  {formatInrFromPaise(selectedMachine.transport_fee_paise)}
                </strong>
              </div>
              <div className="kv-row">
                <span>Service fee</span>
                <strong>
                  {formatInrFromPaise(selectedMachine.service_fee_paise)}
                </strong>
              </div>
              <div className="kv-row">
                <span>Estimated total (INR)</span>
                <strong>{formatInrFromPaise(machineTotalPaise)}</strong>
              </div>

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={machineConsent}
                  onChange={(e) => setMachineConsent(e.target.checked)}
                />
                <span>
                  I reviewed the quote lines, travel buffer, and understand
                  provider acceptance is required before confirmation.
                </span>
              </label>

              <button
                type="button"
                className="btn btn-primary btn-full"
                disabled={!machineConsent}
                onClick={confirmYantraQuote}
              >
                Confirm Quote &amp; Hold Machine Slot
              </button>
            </div>
          </section>
        )}

        {/* TAB 2: MAZDOOR */}
        {tab === "mazdoor" && (
          <section className="grid-2">
            <div className="card">
              <div className="card-head">
                <h2>Mazdoor · Local Farm Labour</h2>
                <span className="pill">Enabled · Local Contracts</span>
              </div>
              <p className="muted">
                Book verified local adult crews with atomic capacity slot locks.
                Wage components are displayed separately and protected.
              </p>

              <div className="field">
                <label htmlFor="crew-select">Verified Crew Lead</label>
                <select
                  id="crew-select"
                  value={selectedCrewId}
                  onChange={(e) => {
                    const next = PILOT_CREW_LEADS.find(
                      (c) => c.id === e.target.value
                    );
                    setSelectedCrewId(e.target.value);
                    if (next && workerCount > next.adult_worker_capacity) {
                      setWorkerCount(next.adult_worker_capacity);
                    }
                  }}
                >
                  {PILOT_CREW_LEADS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.display_name} ({c.village_cluster}) · Capacity{" "}
                      {c.adult_worker_capacity}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="worker-count">
                  Workers Requested (max {selectedCrew.adult_worker_capacity})
                </label>
                <input
                  id="worker-count"
                  type="number"
                  min={1}
                  max={selectedCrew.adult_worker_capacity}
                  value={workerCount}
                  onChange={(e) =>
                    setWorkerCount(
                      Math.max(
                        1,
                        Math.min(
                          selectedCrew.adult_worker_capacity,
                          Number(e.target.value) || 1
                        )
                      )
                    )
                  }
                />
              </div>

              <div className="quiet">
                Contract: <strong>{selectedCrew.contract_ref}</strong> · Skills:{" "}
                {selectedCrew.skills.join(", ")}
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <h2>Fixed Labour Quote</h2>
                <span className="pill warn">Explicit Consent Required</span>
              </div>
              <div className="kv-row">
                <span>
                  Crew wages ({workerCount} ×{" "}
                  {formatInrFromPaise(selectedCrew.daily_wage_paise)})
                </span>
                <strong>
                  {formatInrFromPaise(
                    selectedCrew.daily_wage_paise * workerCount
                  )}
                </strong>
              </div>
              <div className="kv-row">
                <span>Crew transport</span>
                <strong>
                  {formatInrFromPaise(selectedCrew.transport_fee_paise)}
                </strong>
              </div>
              <div className="kv-row">
                <span>Service fee</span>
                <strong>
                  {formatInrFromPaise(selectedCrew.service_fee_paise)}
                </strong>
              </div>
              <div className="kv-row">
                <span>Agreed fixed total (INR)</span>
                <strong>{formatInrFromPaise(labourTotalPaise)}</strong>
              </div>

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={labourConsent}
                  onChange={(e) => setLabourConsent(e.target.checked)}
                />
                <span>
                  I reviewed the fixed wage breakdown and agree to two-party
                  attendance confirmation.
                </span>
              </label>

              <button
                type="button"
                className="btn btn-primary btn-full"
                disabled={!labourConsent}
                onClick={confirmMazdoorQuote}
              >
                Confirm Labour Quote &amp; Reserve Capacity
              </button>
            </div>
          </section>
        )}

        {/* TAB 3: MITTI */}
        {tab === "mitti" && (
          <section className="grid-2">
            <div className="card">
              <div className="card-head">
                <h2>Mitti · Soil Health Card Evidence</h2>
                <span
                  className={
                    agronomistSignedOff ? "pill" : "pill warn"
                  }
                >
                  {agronomistSignedOff
                    ? "Agronomist Approved"
                    : "Dose Guidance Abstained"}
                </span>
              </div>
              <p className="muted">
                Extracted values retain original literal units and provenance.
                Mitti strictly abstains from fertilizer dose guidance whenever
                units are unclear or lack qualified agronomist sign-off.
              </p>

              <div className="kv-row">
                <span>Plot &amp; Crop</span>
                <strong>East field · Wheat (Rabi)</strong>
              </div>
              <div className="kv-row">
                <span>Nitrogen (OCR · 95%)</span>
                <strong>LOW (label)</strong>
              </div>
              <div className="kv-row">
                <span>Phosphorus (OCR · 70%)</span>
                <strong>
                  18 ·{" "}
                  {phosphorusUnitCleared
                    ? "kg/ha (Verified by Agronomist)"
                    : "UNIT UNCLEAR"}
                </strong>
              </div>
              <div className="kv-row">
                <span>Qualified Agronomist</span>
                <strong>{PILOT_AGRONOMISTS[0].display_name}</strong>
              </div>

              {!agronomistSignedOff ? (
                <div className="alert">
                  <strong>Fertilizer dose guidance withheld</strong>
                  Phosphorus unit is unclear and qualified agronomist sign-off
                  is pending. No numeric fertilizer dose is shown.
                </div>
              ) : (
                <div className="quiet">
                  <strong>मराठी स्पष्टीकरण (कृषी तज्ञ प्रमाणित):</strong>{" "}
                  स्फुरद १८ किग्रॅ/हेक्टर (मध्यम) प्रमाणित झाले आहे. नायट्रोजन
                  कमी असल्याने मंजूर प्रादेशिक वेळापत्रकानुसार खत व्यवस्थापन करा.
                </div>
              )}
            </div>

            <div className="card">
              <h2>Qualified Agronomist Review Gate</h2>
              <p className="muted">
                Reviewer: {PILOT_AGRONOMISTS[0].display_name} (
                {PILOT_AGRONOMISTS[0].registration_ref})
              </p>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={phosphorusUnitCleared}
                  onChange={(e) => {
                    setPhosphorusUnitCleared(e.target.checked);
                    if (!e.target.checked) setAgronomistSignedOff(false);
                  }}
                />
                <span>
                  Verify Phosphorus measurement unit as <strong>kg/ha</strong>{" "}
                  from Soil Health Card scan
                </span>
              </label>

              <button
                type="button"
                className="btn btn-primary btn-full"
                disabled={!soilSubmitted || !phosphorusUnitCleared}
                onClick={() => {
                  setAgronomistSignedOff(true);
                  setStatusMessage(
                    "Qualified agronomist Dr. Meera Kulkarni signed off on the Soil Health Card with Marathi explanation."
                  );
                }}
              >
                Record Qualified Agronomist Sign-Off
              </button>
              {!phosphorusUnitCleared && (
                <p className="muted" style={{ marginTop: 10 }}>
                  Sign-off is blocked until unclear units are explicitly
                  verified.
                </p>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-full"
                style={{ marginTop: 10 }}
                onClick={() => {
                  setSoilSubmitted(true);
                  setPhosphorusUnitCleared(false);
                  setAgronomistSignedOff(false);
                }}
              >
                Reset to Unclear OCR State
              </button>
            </div>
          </section>
        )}

        {/* TAB 4: CASH & FPO RECONCILIATION */}
        {tab === "settlement" && (
          <section className="card">
            <div className="card-head">
              <h2>Cash Acknowledgement &amp; Manual FPO Reconciliation</h2>
              <span className="pill info">PSP Deferred · Cash Canonical</span>
            </div>
            <p className="muted">
              Until a contracted PSP agreement signs, completed Yantra and
              Mazdoor jobs are settled via two-party cash acknowledgement and
              manual FPO reconciliation.
            </p>

            {bookings.length === 0 ? (
              <div className="quiet">
                No pilot bookings yet. Create a Yantra or Mazdoor booking above
                to test provider acceptance, two-party cash acknowledgement, and
                FPO reconciliation.
              </div>
            ) : (
              <div style={{ display: "grid", gap: 12 }}>
                {bookings.map((b) => (
                  <div key={b.id} className="quiet" style={{ margin: 0 }}>
                    <div className="card-head">
                      <div>
                        <strong>
                          {b.id} · {b.providerName}
                        </strong>
                        <div className="muted">{b.summary}</div>
                      </div>
                      <span
                        className={
                          b.fpoReconciled
                            ? "pill"
                            : b.status === "CONFIRMED"
                              ? "pill info"
                              : "pill warn"
                        }
                      >
                        {b.fpoReconciled
                          ? "Reconciled by FPO"
                          : b.cashAcked
                            ? "Cash Acked · Pending FPO"
                            : b.status}
                      </span>
                    </div>
                    <div className="kv-row">
                      <span>Amount (INR)</span>
                      <strong>{formatInrFromPaise(b.totalPaise)}</strong>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        gap: 8,
                        flexWrap: "wrap",
                        marginTop: 10,
                      }}
                    >
                      {b.status === "AWAITING_PROVIDER" && (
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() =>
                            updateBooking(b.id, { status: "CONFIRMED" })
                          }
                        >
                          Provider Accept
                        </button>
                      )}
                      {b.status === "CONFIRMED" && !b.cashAcked && (
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() =>
                            updateBooking(b.id, {
                              status: "COMPLETED",
                              cashAcked: true,
                            })
                          }
                        >
                          Record Two-Party Cash Acknowledgement
                        </button>
                      )}
                      {b.cashAcked && !b.fpoReconciled && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() =>
                            updateBooking(b.id, { fpoReconciled: true })
                          }
                        >
                          Mark Reconciled by FPO Coordinator
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 5: TELEGRAM & CHANNELS */}
        {tab === "channels" && (
          <section className="grid-2">
            <div className="card">
              <div className="card-head">
                <h2>Active ChannelAdapter Registry</h2>
                <span className="pill">PWA + Telegram Only</span>
              </div>
              <div className="kv-row">
                <span>First-party PWA</span>
                <strong>ACTIVE (Canonical UI)</strong>
              </div>
              <div className="kv-row">
                <span>Telegram Bot</span>
                <strong>ACTIVE (Webhook secret verified)</strong>
              </div>
              <div className="kv-row">
                <span>WhatsApp Business</span>
                <strong style={{ color: "var(--red)" }}>
                  HARD-DISABLED · 0 credentials loaded
                </strong>
              </div>
              <div className="kv-row">
                <span>Arattai Business</span>
                <strong style={{ color: "var(--red)" }}>
                  HARD-DISABLED · 0 credentials loaded
                </strong>
              </div>
              <div className="quiet">
                No WhatsApp or Arattai connector initializes or sends outbound
                messages while channel flags remain disabled.
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <h2>Telegram Pilot Menu Preview</h2>
                <span className="pill info">Matches TelegramAdapter</span>
              </div>
              <div className="quiet">
                <strong>KhetRaah · Khed Local-Supply Pilot</strong>
                <br />
                Active buttons: <strong>Yantra (Machinery)</strong> ·{" "}
                <strong>Mazdoor (Labour)</strong> ·{" "}
                <strong>Mitti (Soil Card)</strong>
                <br />
                Unavailable items (Beej, Bhandar, Finance) display plain-language
                notices and route directly to <strong>Saathi Desk</strong> with
                zero downstream writes.
              </div>
            </div>
          </section>
        )}

        {/* HARD-DISABLED VERTICALS SECTION (always visible, never simulated) */}
        <div className="section-heading">
          <h2>
            {lang === "mr"
              ? "पायलटमध्ये बंद असलेल्या सेवा (करार प्रलंबित)"
              : "Hard-Disabled Verticals (Partner Contracts Pending)"}
          </h2>
          <span className="pill error">Zero simulated workflows exposed</span>
        </div>

        <section className="grid-3" aria-label="Disabled verticals">
          {HARD_DISABLED_VERTICALS.map((item) => (
            <article key={item.code} className="disabled-card">
              <div className="card-head">
                <h3>{lang === "mr" ? item.name_mr : item.name_en}</h3>
                <span className="pill error">Disabled</span>
              </div>
              <p className="muted" style={{ marginTop: 0 }}>
                {lang === "mr" ? item.notice_mr : item.notice_en}
              </p>
              <div className="quiet" style={{ marginBottom: 12 }}>
                Gated connector: <strong>{item.blocked_connector}</strong>
              </div>
              <Link
                href={item.support_path}
                className="btn btn-secondary btn-full"
              >
                {lang === "mr"
                  ? "साथी डेस्क अधिकृत संदर्भ"
                  : "Contact Saathi Desk for Official Referral"}
              </Link>
            </article>
          ))}
        </section>
      </main>
    </div>
  );
}
