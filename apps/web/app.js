const CLUSTER = "khed-pune-mh";

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function renderProvenance(prov, extraLines = []) {
  const badgeClass = prov.verified_badge ? "pill" : "pill warn";
  return `
    <div class="provenance ${prov.verified_badge ? "ok" : ""}">
      <div>
        <span class="${badgeClass}">${esc(prov.verification_label)}</span>
        <span class="pill info">${esc(prov.mode)}</span>
      </div>
      <div><strong>${esc(prov.source_status)}</strong> — ${esc(prov.plain_language_status)}</div>
      ${extraLines.map((l) => `<div>${esc(l)}</div>`).join("")}
      <div class="meta">Source: ${esc(prov.source_name)} · Freshness: ${esc(prov.freshness_timestamp)}</div>
      <div><strong>Next manual action:</strong> ${esc(prov.next_manual_action)}</div>
      ${prov.ticket_id ? `<div class="meta">FPO Ticket ID: ${esc(prov.ticket_id)}</div>` : ""}
    </div>
  `;
}

function switchView(view) {
  ["farmer", "fpo", "caps"].forEach((v) => {
    document.getElementById(`view-${v}`).classList.toggle("hidden", v !== view);
    document.getElementById(`tab-${v}`).classList.toggle("active", v === view);
  });
  if (view === "fpo") loadTickets();
  if (view === "caps") loadCapabilities();
}

async function refreshStats() {
  const [healthRes, ticketsRes] = await Promise.all([
    fetch("/api/v1/health").then((r) => r.json()),
    fetch("/api/v1/fpo/tickets").then((r) => r.json())
  ]);
  const totalOut = (healthRes.external_outbound_calls_total || 0)
    + (healthRes.whatsapp_outbound_calls || 0)
    + (healthRes.arattai_outbound_calls || 0);
  document.getElementById("stat-outbound").textContent = String(totalOut);
  document.getElementById("stat-tickets").textContent = String((ticketsRes.tickets || []).length);
  document.getElementById("audit-pill").textContent = `${totalOut} unapproved external calls`;
}

async function runMachinery() {
  const res = await fetch("/api/v1/workflows/machinery", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      cluster_id: CLUSTER,
      farmer_id: "farmer_a",
      channel: "pwa",
      operation: document.getElementById("mach-op").value,
      plot_area_literal: "2 acre",
      desired_window: "Friday 09:00-11:00 IST",
      local_contracted_provider: document.getElementById("mach-provider").value || null
    })
  }).then((r) => r.json());
  document.getElementById("out-machinery").innerHTML = renderProvenance(res.provenance, [
    `Routed to: ${res.routed_provider} (Partner confirmation required: ${res.partner_confirmation_required})`
  ]);
  refreshStats();
}

async function runLabour() {
  const count = Number(document.getElementById("lab-count").value) || 4;
  const res = await fetch("/api/v1/workflows/labour", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      cluster_id: CLUSTER,
      farmer_id: "farmer_a",
      channel: "pwa",
      task: document.getElementById("lab-task").value,
      worker_count: count,
      shift_window: "Saturday 08:00-16:00 IST",
      daily_wage_paise: 50000
    })
  }).then((r) => r.json());
  document.getElementById("out-labour").innerHTML = renderProvenance(res.provenance, [
    `Estimated wage total: ₹${(res.estimated_wage_total_paise / 100).toLocaleString("en-IN")} (${res.worker_count} workers)`
  ]);
  refreshStats();
}

async function runSoil() {
  const res = await fetch("/api/v1/workflows/soil", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      cluster_id: CLUSTER,
      farmer_id: "farmer_a",
      channel: "pwa",
      plot_label: "East field",
      crop_declared: "WHEAT",
      phosphorus_literal: document.getElementById("soil-p").value,
      phosphorus_unit: null,
      nitrogen_label: "LOW_ON_LABEL"
    })
  }).then((r) => r.json());
  document.getElementById("out-soil").innerHTML = renderProvenance(res.provenance, [
    `Review state: ${res.review_state} · Dosage prescribed: ${res.dosage_prescribed}`
  ]);
  refreshStats();
}

async function runSeed() {
  const res = await fetch("/api/v1/workflows/seed", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      cluster_id: CLUSTER,
      farmer_id: "farmer_a",
      channel: "pwa",
      lot_label: document.getElementById("seed-lot").value,
      variety_label: "Pusa Basmati 1121",
      raw_qr_payload: document.getElementById("seed-qr").value,
      declared_germination_percent: 92
    })
  }).then((r) => r.json());
  document.getElementById("out-seed").innerHTML = renderProvenance(res.provenance, [
    `Positive badge: ${res.positive_verification_badge} · Physical authenticity: ${res.physical_authenticity}`,
    `QR treated as plain data: ${res.qr_treated_as_plain_data} · Untrusted payload neutralized: ${res.untrusted_payload_neutralized}`
  ]);
  refreshStats();
}

async function runWarehouse() {
  const qty = Number(document.getElementById("wh-qty").value) || 20;
  const res = await fetch("/api/v1/workflows/warehouse", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      cluster_id: CLUSTER,
      farmer_id: "farmer_a",
      channel: "pwa",
      commodity: "Wheat",
      declared_quantity_value: qty,
      declared_quantity_unit: "quintal",
      storage_duration_days: 90,
      request_finance_referral: true
    })
  }).then((r) => r.json());
  document.getElementById("out-warehouse").innerHTML = renderProvenance(res.provenance, [
    `Declared: ${res.declared_quantity_literal} (${res.normalized_kg} kg) · Local receipt issued: ${res.receipt_issued}`,
    `Finance referral: ${res.finance_referral_status}`
  ]);
  refreshStats();
}

async function testChannelNotify() {
  const ch = document.getElementById("notify-channel").value;
  const res = await fetch("/api/v1/channels/notify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      cluster_id: CLUSTER,
      channel: ch,
      account_id: "farmer_a",
      text: "Status update for your farm request",
      case_id: "KR-PILOT-01"
    })
  }).then((r) => r.json());
  const o = res.outcome;
  document.getElementById("out-notify").innerHTML = `
    <div class="provenance ${o.fell_back_to_pwa ? "" : "ok"}">
      <div><strong>Requested:</strong> ${esc(o.requested_channel)} → <strong>Delivered:</strong> ${esc(o.delivered_channel)}</div>
      <div>Status: ${esc(o.receipt.status)} (Delivery receipt ≠ business status)</div>
      ${o.blocked_reason ? `<div class="meta">Blocked reason: ${esc(o.blocked_reason)}</div>` : ""}
    </div>
  `;
  refreshStats();
}

async function loadTickets() {
  const data = await fetch("/api/v1/fpo/tickets").then((r) => r.json());
  const tickets = data.tickets || [];
  const root = document.getElementById("fpo-tickets-list");
  if (!tickets.length) {
    root.innerHTML = `<p class="muted" style="margin-top:12px;">No fallback tickets yet. Submit any workflow on the Farmer tab to queue an FPO ticket.</p>`;
    return;
  }
  root.innerHTML = tickets.map((t) => `
    <div class="card" style="margin-top:12px; box-shadow:none;">
      <div class="card-head">
        <div>
          <strong>${esc(t.vertical)} · ${esc(t.summary)}</strong>
          <div class="tiny">Farmer: ${esc(t.farmer_id)} · Channel: ${esc(t.channel)} · Assigned: ${esc(t.assigned_to || "Unassigned")}</div>
        </div>
        <span class="pill ${t.status === "RESOLVED" ? "" : "warn"}">${esc(t.status_label)}</span>
      </div>
      <div class="tiny">Source: ${esc(t.provenance.source_name)} · Mode: ${esc(t.provenance.mode)} · Freshness: ${esc(t.provenance.freshness_timestamp)}</div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        ${t.status === "OPEN" ? `<button class="secondary" onclick="assignTicket('${esc(t.id)}')">Assign to FPO Coordinator Asha</button>` : ""}
        ${t.status !== "RESOLVED" ? `<button class="primary" onclick="resolveTicket('${esc(t.id)}')">Resolve with Manual Verification</button>` : ""}
      </div>
      <div>
        <strong class="tiny">Append-only Audit Trail (${t.audit_trail.length})</strong>
        <ul class="audit-list">
          ${t.audit_trail.map((a) => `<li><strong>${esc(a.action)}</strong> by ${esc(a.actor_id)} at ${esc(a.timestamp)}: ${esc(a.details)}</li>`).join("")}
        </ul>
      </div>
    </div>
  `).join("");
  refreshStats();
}

async function assignTicket(id) {
  await fetch(`/api/v1/fpo/tickets/${id}/assign`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ coordinator_id: "fpo_coord_asha", actor_id: "fpo_ops_lead" })
  });
  loadTickets();
}

async function resolveTicket(id) {
  await fetch(`/api/v1/fpo/tickets/${id}/resolve`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      actor_id: "fpo_coord_asha",
      resolution_note: "Partner confirmed manually and status shared with farmer via PWA/Telegram.",
      outcome_label: "Resolved · FPO manual workflow completed"
    })
  });
  loadTickets();
}

async function loadCapabilities() {
  const data = await fetch("/api/v1/capabilities").then((r) => r.json());
  const cluster = (data.clusters || [])[0];
  if (!cluster) return;

  const connRows = Object.entries(cluster.connectors).map(([id, c]) => `
    <tr>
      <td><strong>${esc(id)}</strong></td>
      <td><span class="pill ${c.mode === "PRODUCTION" ? "" : "warn"}">${esc(c.mode)}</span></td>
      <td>${esc(c.approval ? c.approval.approval_reference : "None (fail-closed)")}</td>
      <td>${esc(c.fallback_reason)}</td>
    </tr>
  `).join("");
  document.getElementById("caps-connectors-table").innerHTML = `
    <h3 style="margin-bottom:8px;">External Connectors (8)</h3>
    <table>
      <thead><tr><th>Connector</th><th>Mode</th><th>Approval Reference</th><th>Fallback Policy</th></tr></thead>
      <tbody>${connRows}</tbody>
    </table>
  `;

  const chanRows = Object.entries(cluster.channels).map(([id, c]) => `
    <tr>
      <td><strong>${esc(id)}</strong></td>
      <td><span class="pill ${c.mode === "PRODUCTION" ? "" : "warn"}">${esc(c.mode)}</span></td>
      <td>${c.service_window_hours ? `${c.service_window_hours}h window` : "Always open"}</td>
      <td>AI eligibility: ${c.ai_primary_use_eligibility_approved} · Templates: ${c.templates_approved}</td>
    </tr>
  `).join("");
  document.getElementById("caps-channels-table").innerHTML = `
    <h3 style="margin-bottom:8px;">Messaging Channels (4)</h3>
    <table>
      <thead><tr><th>Channel</th><th>Mode</th><th>Service Window</th><th>Policy Gates</th></tr></thead>
      <tbody>${chanRows}</tbody>
    </table>
  `;
}

async function attemptPromotion() {
  const [kind, name] = document.getElementById("promo-target").value.split(":");
  const ref = document.getElementById("promo-ref").value.trim();
  const target = kind === "connector"
    ? { kind: "connector", connector: name }
    : { kind: "channel", channel: name };

  const approval = ref ? {
    approval_reference: ref,
    compliance_signoff: {
      approver_id: "compliance.lead",
      signed_at: new Date().toISOString(),
      reason: "Written partner agreement verified."
    },
    engineering_signoff: {
      approver_id: "eng.lead",
      signed_at: new Date().toISOString(),
      reason: "Contract test suite passed."
    },
    contract_tests_passed: true,
    contract_test_run_id: "ct-run-live-001"
  } : null;

  const res = await fetch("/api/v1/capabilities/promote", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      cluster_id: CLUSTER,
      target,
      target_mode: "PRODUCTION",
      approval,
      allowed_regions: ["IN-MH-PUNE-KHED"],
      allowed_accounts: ["*"],
      ai_primary_use_eligibility_approved: Boolean(ref),
      templates_approved: Boolean(ref),
      service_window_policy_verified: Boolean(ref),
      reason: "Ops promotion check"
    })
  });
  const body = await res.json();
  document.getElementById("out-promo").innerHTML = body.ok
    ? `<div class="provenance ok"><strong>Promoted to PRODUCTION</strong> — Approval reference '${esc(ref)}' and dual sign-off validated.</div>`
    : `<div class="provenance"><strong>Fail-Closed Validation Blocked Promotion (HTTP ${res.status})</strong><div>${esc(body.error)}</div></div>`;
  loadCapabilities();
}

refreshStats();
