import { NextRequest, NextResponse } from "next/server";
import { confirmSandboxQuote, getSandboxState } from "@/lib/api/sandbox-store";
import type {
  ConfirmQuoteRequest,
  ConfirmTaskRequest,
  ConversationMessageRequest,
  CreateSupportCaseRequest,
  OpsDecisionRequest,
  SoilReviewSubmitRequest,
  UpdateAvailabilityRequest,
} from "@/lib/api/generated";

function isSandboxAllowed(): boolean {
  if (process.env.NODE_ENV !== "production") return true;
  return process.env.KHETRAAH_SANDBOX_MODE !== "false";
}

function problemResponse(
  status: number,
  code: string,
  title: string,
  detail: string
) {
  return NextResponse.json(
    {
      type: `https://api.khetraah.invalid/problems/${code.toLowerCase()}`,
      title,
      status,
      code,
      detail,
      trace_id: `tr_${Date.now()}`,
    },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": "application/problem+json",
      },
    }
  );
}

function privateJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  if (!isSandboxAllowed()) {
    return problemResponse(503, "SANDBOX_DISABLED", "Sandbox disabled", "Live Rust API required in production.");
  }

  const { path } = await context.params;
  const state = getSandboxState();
  const [resource, id] = path;

  if (resource === "me") return privateJson(state.actor);
  if (resource === "plots") return privateJson({ items: state.plots });
  if (resource === "plans" && id) return privateJson(state.plan);
  if (resource === "requests" && id) {
    const reqItem = state.requests[id] ?? state.requests.req_machine_001;
    return privateJson(reqItem);
  }
  if (resource === "quotes" && id) {
    const quote = state.quotes[id];
    if (!quote) return problemResponse(404, "QUOTE_NOT_FOUND", "Quote not found", `Unknown quote ${id}`);
    return privateJson(quote);
  }
  if (resource === "soil" && id) {
    return privateJson(state.soil[id] ?? state.soil.soil_demo_001);
  }
  if (resource === "seed" && id) {
    return privateJson(state.seed[id] ?? state.seed.seed_demo_001);
  }
  if (resource === "warehouses" && id) {
    return privateJson(state.warehouses[id] ?? state.warehouses.wh_demo_001);
  }
  if (resource === "finance" && id) {
    return privateJson(state.finance[id] ?? state.finance.fin_demo_001);
  }
  if (resource === "support" && id === "cases") {
    return privateJson({ items: state.supportCases });
  }
  if (resource === "providers" && id === "inbox") {
    const awaiting = state.partnerJobs.filter((j) => j.status === "AWAITING_PROVIDER").length;
    const confirmed = state.partnerJobs.filter((j) => j.status === "CONFIRMED").length;
    return privateJson({
      awaiting_count: awaiting,
      confirmed_count: confirmed,
      disruptions_count: 1,
      jobs: state.partnerJobs,
    });
  }
  if (resource === "providers" && id === "availability") {
    return privateJson({ slots: state.availability });
  }
  if (resource === "ops" && id === "queues") {
    return privateJson({
      dependency_risks: state.opsCases.filter((c) => c.category === "PLAN_RISK").length,
      evidence_cases: state.opsCases.filter((c) => c.category === "SOIL" || c.category === "SEED").length,
      open_disputes: state.opsCases.filter((c) => c.category === "DISPUTE").length,
      items: state.opsCases,
    });
  }
  if (resource === "ops" && id === "audit") {
    return privateJson({ items: state.audit });
  }

  return problemResponse(404, "NOT_FOUND", "Endpoint not found", `Unknown path /${path.join("/")}`);
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  if (!isSandboxAllowed()) {
    return problemResponse(503, "SANDBOX_DISABLED", "Sandbox disabled", "Live Rust API required in production.");
  }

  const { path } = await context.params;
  const state = getSandboxState();
  const idemKey = req.headers.get("idempotency-key") ?? `idem_${Date.now()}`;
  const [resource, second, third, fourth] = path;

  if (resource === "auth" && second === "logout") {
    return privateJson({ revoked: true });
  }

  if (resource === "quotes" && second && third === "confirm") {
    const body = (await req.json()) as ConfirmQuoteRequest;
    const result = confirmSandboxQuote(
      second,
      body.expected_revision,
      body.terms_hash,
      idemKey
    );
    return privateJson(result.body, result.status);
  }

  if (resource === "plans" && second && third === "tasks" && fourth) {
    const taskId = fourth;
    const body = (await req.json()) as ConfirmTaskRequest;
    if (body.expected_revision !== state.plan.revision) {
      return problemResponse(409, "STALE_PLAN_REVISION", "Plan revision changed", "Reload the latest plan before confirming.");
    }
    const task = state.plan.tasks.find((t) => t.id === taskId);
    if (!task) {
      return problemResponse(404, "TASK_NOT_FOUND", "Task not found", `Unknown task ${taskId}`);
    }
    task.confirmed_by_farmer = body.acknowledged_impact;
    state.audit.unshift({
      event_id: `evt_${Date.now()}`,
      occurred_at: new Date().toISOString(),
      actor_label: "farmer_a_demo (FARMER)",
      action: "plan.task_confirmed",
      target_ref: `${second}/${taskId}`,
      reason: "Individual task impact explicitly confirmed by farmer",
    });
    return privateJson(state.plan);
  }

  if (resource === "conversations" && second && third === "messages") {
    const body = (await req.json()) as ConversationMessageRequest;
    return privateJson(
      {
        job_id: `job_${Date.now()}`,
        state: "QUEUED",
        business_action_executed: false,
        proposed_tasks: [
          {
            skill: "MACHINE",
            operation: "ROTAVATOR",
            summary: `Draft from "${body.text.slice(0, 60)}" — confirm exact date and duration`,
            needs_confirmation: ["date", "duration"],
          },
          {
            skill: "LABOUR",
            operation: "MANUAL_CLEANUP",
            summary: "4 workers · Saturday shift — confirm count and wage terms",
            needs_confirmation: ["shift", "worker_count"],
          },
        ],
      },
      202
    );
  }

  if (resource === "soil" && second && third === "submit-review") {
    const body = (await req.json()) as SoilReviewSubmitRequest;
    const report = state.soil[second] ?? state.soil.soil_demo_001;
    report.plot_label = body.plot_label;
    report.phosphorus_unit = body.phosphorus_unit_note || "PENDING_QUALIFIED_REVIEW";
    report.status = "REVIEW_PENDING";
    state.audit.unshift({
      event_id: `evt_${Date.now()}`,
      occurred_at: new Date().toISOString(),
      actor_label: "farmer_a_demo (FARMER)",
      action: "soil.submitted_for_review",
      target_ref: report.soil_id,
      reason: `Plot confirmed as ${body.plot_label}; awaiting qualified adviser review`,
    });
    return privateJson(report);
  }

  if (resource === "seed" && second && third === "review") {
    const check = state.seed[second] ?? state.seed.seed_demo_001;
    check.status = "MANUAL_PENDING";
    state.audit.unshift({
      event_id: `evt_${Date.now()}`,
      occurred_at: new Date().toISOString(),
      actor_label: "farmer_a_demo (FARMER)",
      action: "seed.manual_review_requested",
      target_ref: check.seed_id,
      reason: "Authorized source unavailable; manual verification requested",
    });
    return privateJson(check);
  }

  if (resource === "support" && second === "cases") {
    const body = (await req.json()) as CreateSupportCaseRequest;
    const created = {
      case_id: `SUP-${1002 + state.supportCases.length}`,
      subject: body.subject,
      status: "OPEN",
      created_at: new Date().toISOString(),
      summary: body.summary,
    };
    state.supportCases.unshift(created);
    return privateJson(created, 201);
  }

  if (resource === "providers" && second === "availability") {
    const body = (await req.json()) as UpdateAvailabilityRequest;
    const slot = state.availability.find((s) => s.slot_id === body.slot_id);
    if (slot && (slot.state === "AVAILABLE" || slot.state === "MAINTENANCE")) {
      slot.state = body.state;
      state.audit.unshift({
        event_id: `evt_${Date.now()}`,
        occurred_at: new Date().toISOString(),
        actor_label: "provider_b (PARTNER)",
        action: "availability.updated",
        target_ref: slot.slot_id,
        reason: `Slot transitioned to ${body.state} (Rust object auth verified)`,
      });
    }
    return privateJson({ slots: state.availability });
  }

  if (resource === "bookings" && second && third === "accept") {
    const job = state.partnerJobs.find((j) => j.booking_id === second);
    if (!job) {
      return problemResponse(404, "BOOKING_NOT_FOUND", "Booking not found", `Unknown booking ${second}`);
    }
    job.status = "CONFIRMED";
    job.can_accept = false;
    const machineTask = state.plan.tasks.find((t) => t.id === "task_machine");
    const labourTask = state.plan.tasks.find((t) => t.id === "task_labour");
    if (machineTask) {
      machineTask.state = "CONFIRMED";
      machineTask.risk = "NONE";
    }
    if (labourTask) {
      labourTask.risk = "NONE";
    }
    state.plan.committed_paise = 494000;
    state.audit.unshift({
      event_id: `evt_${Date.now()}`,
      occurred_at: new Date().toISOString(),
      actor_label: "provider_b (PARTNER)",
      action: "booking.accepted",
      target_ref: job.booking_id,
      reason: "Provider accepted held slot; machine confirmed and labour risk cleared",
    });
    return privateJson(job);
  }

  if (resource === "ops" && second === "review" && third === "decide") {
    const body = (await req.json()) as OpsDecisionRequest;
    const item = state.opsCases.find((c) => c.case_id === body.case_id);
    if (item) {
      item.status = body.decision;
    }
    const entry = {
      event_id: `evt_${Date.now()}`,
      occurred_at: new Date().toISOString(),
      actor_label: `${body.reviewer_role} (OPS)`,
      action: `ops.decision.${body.decision.toLowerCase()}`,
      target_ref: body.case_id,
      reason: body.reason,
    };
    state.audit.unshift(entry);
    return privateJson(entry);
  }

  return problemResponse(404, "NOT_FOUND", "Endpoint not found", `Unknown POST /${path.join("/")}`);
}
