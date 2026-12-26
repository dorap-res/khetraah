# KhetRaah
## Product requirements and operating model | v2.0

**Decision document:** Proposed founding-team baseline, superseding Kisan Mitra v1.0  
**Date:** 26 December 2026 | **Product stage:** Pre-pilot; no live partnerships or validated performance yet  
**Product category:** Local agricultural service orchestration and execution network  
**Primary buyer:** Farmer producer organisations (FPOs) and local agricultural service businesses in a defined cluster  
**Primary beneficiary:** Small and marginal farm operators, including tenants and people using shared phones  
**Brand:** KhetRaah (proposed; name, trademark, domain and store-listing clearance remain required)  
**Tagline:** From farm need to work done.  
**Companion specifications:** Engineering Buildbook v2.0 and Harvest Ledger interactive experience prototype.  
**Decision principle:** Implement every release requirement end to end. A feature that depends on permission must have a truthful, tested manual or referral path, and may only be enabled live after approval. A sandbox result is not a live service.

---

## 1. The business decision: own the execution gap

A farmer who says "I need to prepare my two-acre field before Friday" is not asking for a chat response. They need an achievable plan, a compatible machine, enough people at the right time, a price they can agree to, an arrival commitment, and recourse if the provider fails to turn up. If the soil card has an uncertain value, the farmer needs a reliable explanation and a qualified person before an input decision. If harvest needs storage, a confirmed intake slot is different from a loan offer. Today these needs can span personal calls, multiple portals, different local businesses, advisers and paper records.

The existing concept's five agents are necessary capabilities, but not the core product. The product should own the **execution gap between intent and an accountable farm outcome**, with one verified work record, a dependencies-aware plan, and a reliable next action. KhetRaah is not an information-only chatbot, input shop, lender, crop diagnostic tool or replacement for official portals. It is a coordination network independent of specific suppliers, designed to let a farmer choose and track an appropriate local service.

**Product bet:** a season's record compounds in usefulness. When the same farmer requests tillage, weeding, a soil interpretation, seed tracking and post-harvest intake, the system already knows the verified plot, crop, declared units, preferences, previous work and evidence. Local businesses benefit from predictable routes, capacity and fewer repeated calls. FPO coordinators handle exceptions, not spreadsheet duplication. The farmer's explicit decisions, not the model's confidence, determine commitments.

**North-star outcome:** verified farm jobs completed or evidence-backed advisory / verification cases resolved within the farmer-agreed window per active farm-season. A finance referral is a coordination milestone, not loan approval; it is reported separately.

### 1.1 Why now and why this wedge

| Verified context | Product implication | What we cannot infer |
|---|---|---|
| India's 2015–16 Agriculture Census identified approximately 86% of operational holders as small/marginal; average operational holding 1.08 ha [S1, S2] | A single full-day machine/crew allocation may be uneconomical on small plots; support partial jobs and transparent shared transport | Current holdings, actual willingness to pay or adoption in a chosen village |
| Government FARMS supports access to Custom Hiring Centres, machinery banks and hubs [S3] | Do not build an isolated speculative national machine inventory; integrate permitted directory/partner-confirmed capacity and focus on reliable booking | FARMS does not imply a public booking API or real-time capacity |
| Soil Health Card provides nutrient results and fertilizer/soil-amendment advisory [S4]; SATHI supports seed lifecycle traceability [S5] | Read, explain and contextualize existing authorized evidence; require qualified human review when necessary | Photo authenticity, fresh soil condition or actual seed germination |
| A Dec 2024 government credit-guarantee initiative concerns e-NWR pledge financing for stored produce [S6] | Help farmers coordinate storage and authorized lender referral against verifiable receipt | Eligibility, guaranteed credit, rate, current scheme availability or sanctioned amount |
| AgroStar and DeHaat already offer multi-service agriculture ecosystems [S7, S8] | No claim that five services, voice or AI alone is unique. Compete/partner on reliable local execution, transparent work records and exception resolution | Their precise current workflow coverage or ability to copy these features |

### 1.2 Competitor thesis and explicit tradeoffs

| Alternative | Strength to respect | KhetRaah must win on | How to test |
|---|---|---|---|
| Informal broker / familiar neighbour | Trust, voice, negotiation, flexibility, existing credit relationships | Retain local people as providers/coordinators. Clear schedule, quote comparison, attendance and recourse without excluding cash | Compare 30 paired tasks; ask whether farmer could resolve failure without coordinator |
| Government FARMS | Established machinery discovery ecosystem | Capacity-confirmed end-to-end order, assisted intake and late/breakdown handling across tasks | Partner permission, verify source freshness, measure confirmation and fulfilment, not directory hits |
| DeHaat | Broad value-chain services and physical network | Prove neutral, multi-provider work orchestration and local SLA; integrate/partner if beneficial, not claim category exclusivity | One pilot cluster test, independent provider retention and transparent alternatives |
| AgroStar | Agronomy expertise, inputs, market access | Evidence provenance + agronomist review integrated with actual labour/equipment schedule; no pressure to buy an input | Reviewer acceptance, unsupported-advice incidents, actionable next step rate |
| Pure AI advisor | Fast language interaction | Deterministic commitments, quote/slot/consent states, evidence and audit | Zero false confirmations, duplicate reservations or invented positive verification |

The strategic moat is a **permissioned local availability graph**, operational trust and verified completion history plus efficient FPO workflow. A model or voice SDK is replaceable. Data is not a moat if harvested without consent; farmer data is portable and privacy protected. The defensibility hypothesis only holds if supply density and repeat use improve with more participation.

### 1.3 Scope and non-goals

Full v2 release includes: multilingual voice/text/attachment; plot and season planning; machinery and crew marketplace; batch/routing; source-backed soil-card review; seed traceability and complaints; warehouse intake and official receipt tracking; regulated lender referrals; partner/field-associate and FPO operations; accounts/consent; local payment/cash receipt where authorized; reconciliation, support, rating/quality, appeals, data rights, audit, accessibility, reliability, developer documentation and integration gates. All numbered R0/R1 items are required; sequencing is not descoping.

No autonomous AI execution, unauthorized source scraping, guaranteed yield/quality/authenticity/loan/financial return, unlicensed lending or custody, pesticide or fertilizer prescriptions from uncertain input, risky machine operation guidance, compulsory land-title or Aadhaar upload for ordinary work, forced app install, third-party identity-by-phone assumption, mandatory continuous GPS, manipulation of service or loan choice through commissions, uncontrolled national rollout, or unrelated e-commerce.

## 2. Product geography, adoption and research gates

### 2.1 Initial service polygon

Proposed cluster: Khed taluka, Pune district, Maharashtra; use three adjacent villages within an FPO-managed service area chosen after ground research. Start with Marathi and Hindi plus English; farmer can choose preferred written and spoken language independently. Telugu, Kannada and additional scripts are expansion candidates; gate them against local language eval and operations coverage. Do not promise nationwide supply. The prototype's example names, Khed area, prices, plot, crop and dates are fictional unless sourced. No signed FPO, warehouse, CHC or lender partner is implied.

Initial commercial hypothesis: a partner cluster already supports cultivation work through local providers. Focus on a crop/season category selected after interviews; one representative Rabi crop scenario is used in the specification solely for acceptance testing. Contract verified local crews and machines first, qualified agronomy and seed support, then storage and finance partner pathways. All five service experiences and support pathways are in v2; live booking or referral is enabled category-by-category by geography and permission.

| Gate | Minimum evidence before unlocking next cohort |
|---|---|
| G0 Reality check | 35 farmer interviews, 10 observed calls/bookings, 10 provider interviews, 3 FPO coordinators, 2 agronomists and relevant seed/warehouse/lender representatives; women, tenants, shared phones represented; actual baseline time/cost/error and competitor observations documented |
| G1 Supply | At least 3 independent verified crew leads and 3 compatible machinery providers across pilot cluster (adjust if task-specific); a stale-capacity recovery test, documented operating hours, fair wage/safety terms, partner contracts and FPO support |
| G2 Evidence | One qualified agronomist/lab pathway, legitimate seed trace/manual process, registered warehouse path with intake/receipt verification, and approved regulated entity pathway if real finance referrals enabled |
| G3 Product safety | Test suite, user comprehension, legal/compliance, privacy, payment and messaging approval; only real authorized data in production |
| G4 Assisted pilot | 30–50 consented farm operators, manual fallback staffed; monitor every first 20 completed jobs; no high-severity incident |
| G5 Cohort expansion | 200–500 farmers only after outcome and cost thresholds, partner response SLA, evidence integrity and no material unresolved harms; publish denominators and reasons for excluded/ineligible cases |

### 2.2 Behavioural research and validation plan

Ask farmers to show last real booking, missed work, soil/seed evidence or storage inquiry; do not ask solely whether they like AI. Time from first request to accepted provider, calls made, quoted vs final cost, cancellation losses or delay; record actual story only with consent. Observe shared-device privacy and comprehension, perform unaided voice booking in Marathi/Hindi, compare native labels with local terminology. Ask who pays, when, how and what happens after dispute; collect provider travel/idle time and season constraints. Determine the service's economic buyer (FPO vs provider). Separate household use from farm operator use; avoid presuming land ownership or male household head.

| Testable assumption | Falsification signal | Response |
|---|---|---|
| Farmers value a confirmed time more than instant chatbot answer | They return to direct calls despite verified alternatives | Make FPO assisted handoff faster, integrate provider phone path, remove excess UI |
| Providers value routed/clustered jobs | More cancellations, travel costs or worse payout per work day | Disable batching, tighten route constraints, negotiate fee/timing |
| Soil/seed evidence is available | Many cards/labels unreadable or source has no access | Provide manual field capture and qualified review; do not promise instant verification |
| Warehouse network can confirm intake | Partners cannot give timely slots or receipt refs | Keep verified referral path only; no capacity promise or loan application |
| Messaging channel preferred | No approval, weak media support or low usage | Offer owned PWA, FPO-assisted channel, opt-in approved messaging notifications |
| Farmer understands total and responsibility | User confirms without recognizing estimate, fees, who will arrive | Change localized readback/label, test comprehension; block ambiguous confirmation |

## 3. Product identity and service architecture

### 3.1 Product family

KhetRaah is the public name. Keep recognizable service words rather than technical agent names on farmer screens. Existing modules renamed only at the product layer, preserving their functionality and compatibility mapping.

| Public surface | Original concept | System module |
|---|---|---|
| RaahPlan / My farm work | New cross-service planner | FarmSeason, WorkPlan, PlanTask, Dependency and PlanRevision |
| Mazdoor / Farm labour | Khet Mazdoor | Crew dispatch, attendance, reconciliation |
| Yantra / Machine rental | Yantra | Equipment compatibility, slot and meter |
| Mitti / Soil card | Mitti | Structured result, source-backed advisory, reviewer |
| Beej / Seed check | Beej | Lot/pack trace, claims/evidence, complaint |
| Bhandar / Storage & finance | Bhandar | Intake, deposit, official receipt, lender offer/referral |
| Saathi Desk / Human help | Human support | FPO assist, exception queue, support/appeals |

The one conversation thread routes to cases and plan tasks. No forced choice among five skills. If "we need a tractor Friday and people Saturday" yields two tasks, the user reviews two costs, two commitments and dependency implications, not a single hidden multi-action. The provider sees actual assigned work, not unrelated farmer history.

### 3.2 The execution record (the product's unique object)

A **Farm Work Record** groups tasks by plot/season, date window and farmer goal. Each task has a canonical ID, service type, desired and latest safe window (farmer- or qualified-adviser-provided), physical work quantity/unit, predecessor conditions, required inputs, current state, accountable party, quote/evidence version, cost estimate/confirmed amount, next action, risk reason, source time and completion proof.

Dependencies are explicit and reviewable: e.g., tillage completion before seeding; seed check optional unless farmer chooses it as required; soil card interpretation may be recommended or an explicit blocker if farmer/adviser requires review; warehouse intake only when material available; finance referral only after verified eligible official receipt. No agent invents universal crop timing rules. Agronomy-dependent edges require source/reviewer. A farmer can override optional task dependencies with explanation; safety/legal blockers cannot be bypassed.

State vocabulary: Draft (not sent), Needs detail, Ready to search, Options found, Awaiting farmer, Awaiting provider, Confirmed, At risk, In progress, Completion review, Done, Cancelled, Not available, Disputed, Human review. "At risk" is separate risk overlay: a confirmed job remains confirmed until a legal state change. Aggregate plan is partially committed when just one task confirmed. A plan's "forecast cost" is not amount payable, and loan not a budget credit.

### 3.3 Value composition

- Reduce request duplication: carry only user-confirmed and purpose-authorized farm metadata forward.
- Improve time reliability: slot capacity and expiry, provider acceptance, dependency risk and recovery with alternatives.
- Improve price comprehension: structured fixed/capped/estimated terms, transparent shared routing, side-by-side options, immutable quote revisions.
- Improve verification: provenance and freshness, human evidence review, "not verified" states, no diagnostic certainty.
- Improve accountability: role-specific work queues, dispute, signed event timeline and farmer receipt.

## 4. End-to-end worked case: one farm, three disruptions

This is a synthetic acceptance scenario, not a current advice, real price or availability claim. Named actor "Farmer A" uses a shared household phone, Marathi, plot "East field," declared 2 acres, season Rabi, crop wheat. Date labels are example planning dates; server stores local timezone date and UTC instants. No real provider is named.

### 4.1 Monday: plan two services in one conversation

Farmer says, "The two-acre plot needs preparation Friday. I need workers Saturday, and can you read the soil card before I buy anything?" The router returns three proposed tasks, no booking. It asks plot, actual operation, preferred time, crew task and whether the soil review blocks purchase only or the farm work. Farmer confirms rotavator Fri 09:00-12:00, manual cleanup Sat 08:00-16:00, review soil before purchase. Planner creates independent tasks and a dependency edge: machine completed before cleanup; soil review before input decision, not before machine unless qualified source/customer says so. Record original "2 acres" and normalized area 0.80937128448 ha, display approximately 0.81 ha. No arbitrary conversion of labour-days into machine-hours.

| Task | Target | Quote/evidence | Initial state |
|---|---|---|---|
| Machine preparation | Fri 09:00, 2 h estimated + travel buffer; latest finish Fri 16:00 (farmer stated) | Provider A illustrative INR 1,025/h × 2 = 2,050; transport INR 300, service fee INR 50; estimate INR 2,400; cap only if provider agrees | Needs farmer review |
| Labour cleanup | Sat 08:00, 4 workers × 1 day | Wage INR 500 × 4 = 2,000; crew transport INR 200; fee INR 40; fixed quote INR 2,240 for agreed scope | Needs farmer review |
| Soil card | Before input purchase | Sample card image with ambiguous phosphorus unit; no dose | Needs correction |

Estimated work cost INR 4,640; no hidden fee and no crop spend or loan assumed. Farmer sets optional budget ceiling INR 5,000 for these two work orders; UI shows remaining estimate INR 360, with warning that machine metered use may exceed cap unless agreed. Two explicit confirmations, distinct idempotency keys, separate provider accepts. Farmer hears localized spoken price/quantity/date, can correct. If one fails, do not tell farmer both confirmed.

### 4.2 Thursday: machine breakdown creates an impacted task

Provider A reports breakdown at 17:00. Server records incident, changes machine order according to cancellation/reassignment policy, not silently replaces asset. Planner marks cleanup "at risk because prerequisite may not complete". Candidate B offers Fri 13:00-15:00 for INR 2,700 estimated. Candidate C Sat 10:00 would violate farmer's deadline and conflict with cleanup. Present B with delta +INR 300, estimated combined work cost INR 4,940, remaining estimate INR 60; if actual quote exceeds budget flag, never auto accept. C appears only as infeasible alternative with explicit explanation. Provider A's prior hold is safely released, payment status separately reviewed; no double charge. Farmer chooses B or requests different date, then explicitly confirms. Crew leader receives update only with consent and no unnecessary soil data. If no viable machine, cleanup is not auto canceled; offer reschedule requiring fresh acceptance, or manual alternative. FPO sees one exception linked to affected tasks.

### 4.3 Friday: field reality and evidence

B checks in using job code and confirms start. Farmer may record cash or PSP payment after agreed work; crew owner cannot alter base rate once both accepted. Actual usage 2.0 hours after both agree; amount final uses quote formula and no add-ons without confirmation. If machine works 2.5 hours and quote permits per-hour billing, show revised amount plus evidence and dispute option; no automatic charge above pre-authorized cap. Farmer absent? Use consented delegate or reconciliation queue; no false completion. Labour can proceed after machine done or authorized scope adjustment.

A soil reviewer verifies crop/plot/sample date and units from official card; absent source recommendation, provide interpretation and advise contact qualified expert. A seed pack later photographed yields lot read but external trace unavailable. UI says "label read; registry not connected," no green authenticity badge. Support can provide official portal steps; record results if authorized.

### 4.4 Post-harvest: storage and finance are separate

Farmer declares 20 quintal wheat (2,000 kg). Warehouse listing registration verified but capacity stale; show inquiry only, not reservation. Authorized partner confirms slot, records weighment, grade and accepted quantity; official repository reference is source-verified. Farmer may request regulated lender options after separate notice/consent. A hypothetical valuation screen (e.g., INR 60,000 value × 60% illustrative advance = INR 36,000) is not a live offer or advice. No current finance offer until authorized lender returns verified terms/KFS. Farmer reviews terms and proceeds via lender. KhetRaah tracks status as partner reports; no lending, disbursing or custody.

### 4.5 Operational result and learning

Record times from request to options, confirmed time, machine disruption and recovery delay, quote delta, provider response/acceptance, actual charge, completion evidence, farmer comprehension and grievance. Compute plan success: machine and labour completed within farmer windows, soil evidence reviewed, seed case accurately labeled; warehouse and finance reported separate. Do not use message count as success. Capture why C infeasible. No training on raw household conversations without authorized purpose and provider permissions.

## 5. Who does what: roles and accountability

| Role | Can do | Cannot do |
|---|---|---|
| Farmer / tenant operator | Declare plot/crop, create plan, choose provider, confirm/cancel, authorize sharing, settle allowed work, complain, delegate | Force official record verification, approve own provider evidence or grant account by phone alone |
| Authorized delegate | Scoped time-bound task actions (e.g., check in / receive receipt) explicitly granted | View sensitive finance/other household history or extend own access |
| Crew leader / individual worker | Record skill, capacity, available shifts, fair wage quote, accept work, attendance, invoice/receipt, dispute | Alter accepted wage retroactively or hide worker conditions; expose worker PII |
| Machine owner / CHC | Register compatible asset/operator, rate/slot/buffers, accept, check in, meter, maintenance/no-show, invoice | Double-book asset, substitute without equivalent quote and farmer approval |
| Agronomist / lab / approved reviewer | Interpret actual source-backed data, request correction, approve within competence, record reasoning | Invent crop recommendation/units, infer diagnosis from mere image, approve unverifiable source |
| Seed verification officer / licensed dealer | Look up authorised records, provide evidence, route complaint | Declare physical bag genuine from tag match, retaliate publicly against competitor |
| Warehouse operator / repository interface | Confirm registered scope, intake, assay, deposit and official receipt metadata; update status through signed/authorized process | Issue false receipt in KhetRaah, expose another depositor details |
| Regulated lender / partner agent | Receive minimal consented data, manage own KYC/eligibility, supply offers and status | Use platform as unauthorised fund handler, reward misleading ranking |
| FPO field associate | Assisted local onboarding, create draft and readback, coordinate consented work, escalate, supply verification | Impersonate consent or access all household details; cannot lend/approve or alter receipts |
| Ops / support | Own case, monitor aging, contact approved parties, mediate, refund with approval, route safety | Change historical terms/records; see sensitive data without scope |
| Verification / finance ops / compliance | Approve provider/source, review disputes/ledger, suspend, inspect authorised audit and regulator work | Self-approve sensitive adjustments; bulk-export unauthorized records |
| Platform admin | System roles/feature flags, incident response, security audit | Business approval by default; bypass legal or money policy |

Separate organisation/user identity, role + relationship + purpose access. Farmer owns their data; FPO is accountable for assisted support but does not receive all records by default. Active provider sees minimum job details and masked contact; exact directions only after assignment and explicit consent. Support access justified by case, logged and expired. Dual control for disputes/refund over configurable threshold, provider suspension and policy/knowledge changes.

## 6. Product requirement architecture

R0 = must be complete before assisted pilot for enabled capabilities. R1 = mandatory before v2 public/cluster general release, not future ideas. Every release requirement has named owner, data and scenario acceptance. External approval is a gate, not a development TODO. Implement capability flags with honest unavailable/manual path. Prior requirements preserved by domain; this document supersedes naming and extends scenario depth.

### 6.1 Work plan, identity and communication

| ID | Requirement + business rule | Demonstrable acceptance |
|---|---|---|
| PL-01 R0 | Create farm-season from confirmed user-entered location, original area/unit, crop/stage optional, plot nickname, tenure not mandatory. Distinguish plot owner vs operator; no precise GPS unless consented | Tenant creates plan for own operated plot without title proof; two plots do not share evidence inadvertently |
| PL-02 R0 | Parse multi-intent into draft plan tasks, dependencies with owner/source/required vs optional, local date ranges and uncertainty. No model write; farmer reviews per task | "Tractor Friday and workers Saturday" yields two independently confirmable tasks, unknown worker count asked |
| PL-03 R0 | Planner computes feasible windows and cost envelope with explicit dependency rules; constraints are user/expert provided, no invented calendar. Validate DAG and blocked predecessors | Example case rejects cyclic edge, flags Sat machine after Fri deadline, preserves cleanup intent |
| PL-04 R0 | Plan revisions are immutable snapshots; impact graph recomputes from canonical work events. A cost/time/provider change produces delta and required re-consent; existing valid booking not overwritten | Thursday breakdown affects cleanup; B +INR 300 shown; old confirmation rejected and no auto resolution |
| PL-05 R1 | Optional farm-season ledger of planned, confirmed, actual expenses and evidence history, export readable service summary and privacy scope; no loan as income | Cash paid INR 2,400 reflected once, estimated labour remains separate until final actual |
| PL-06 R1 | Farmer-set budget/urgency and preferred service radius, no-match explanations, suggestions for widening only after consent; display actual affected tasks | Budget limit exceeded triggers review, not automatic denial or silent booking |
| ID-01 R0 | Stable canonical account UUID; verified channel identity linking by expiring challenge/OTP and explicit purpose; guest general info; no inferred merge by phone or unverified Telegram handle | Shared-phone attacker cannot access another account; revoke link, step-up sensitive case |
| ID-02 R0 | Delegated FPO assistance and household access scoped by task, action, expiration; readback and audit who assisted. No agent consent impersonation | FPO creates draft, farmer confirms via authorized flow, helper cannot read finance |
| ID-03 R1 | Profile, language, voice preference, saved plots, link/unlink, export/correction/deletion/withdrawal, grievance; retain lawful exceptions | Deleted audio removed from object/index according to schedule; record rights case |
| CH-01 R0 | Normalize signed inbound text/voice/file/location/buttons, dedup and no foreign-account context; asynchronous durable ACK, transcript edit and clear job status | Duplicate voice callback yields one interpretation; unclear "15/50" must be read back |
| CH-02 R0 | Native-language support, large touch/keyboard access, audio/readable transcript, no covert recording; fallback to text/FPO when unsupported | Marathi user confirms money/date in words or text; unsupported dialect queues assist |
| CH-03 R0 | First-party PWA and Telegram, WhatsApp/Arattai gated; same canonical case state and privacy-safe short notifications; opt-in and session/template constraints | Closed service window blocks free-form outbound and user sees PWA status, no unsafe channel fallback |
| CH-04 R0 | Offline draft/outbox, visible "not sent"; reconnect idempotent; sensitive data not silently cached, encrypted server storage and session expiration | Device goes offline at confirm; shows draft until actual server acknowledgement; duplicate retry same outcome |
| CH-05 R1 | Quiet hours and per-case notifications, status/last updated, delivery state separate from acceptance, stop/unsubscribe; receipts user can retrieve | Shared phone displays neutral notification only; consented deep link step-up for finance |

## 7. Labour (Mazdoor): capacity is finite, terms are explicit

### 7.1 Operational model

A crew is not simply a listed phone number. Crew leader registers service types, shift duration, area/quantity basis, available adult workers by date, skills (weeding, harvest, planting, cleanup), travel zone, transport, safety and rate documents. Optional individual worker detail is private; no public roster contact. Verification includes approved contract, local wage rules, adult work and safety. Availability measured as worker shifts or worker-hours (declared basis, never interchangeable without agreement). Search is based on task/crop, desired window, estimated duration, plot access, capacity, service radius, travel buffers and agreed conditions. Estimate productivity only from verified partner-provided rate card/task norms; farmer/provider confirms required count. No automatic wage or discriminatory ranking.

**Booking contract:** worker count × agreed rate × agreed shift duration/day basis + approved transport/add-ons/platform fee/taxes. Example 4×500+200+40=2,240 INR. Store currency as paise, decimal unit quantity, explicit rate basis, fixed vs metered, cancellation terms, expiry. Wage component displayed separately, worker/crew terms never retroactively changed. Quote snapshot immutable. No lowest-price-only ranking: provider verified, feasible, total transparent cost, cancellation history with minimum sample, user choice. Suppress unverifiable profiles and explain.

| ID | Business requirement | Acceptance |
|---|---|---|
| LAB-01 R0 | Crew profile with adult/safety/lawful wage and service/area availability verification, capacity and suspension/expiry | Expired or suspended crew excluded; category coverage honest |
| LAB-02 R0 | Intake asks task, crop/area, date/time, hours/shift/count, coarse location and safety conditions; if unknown, request provider estimate | "Need harvest help" without area/count yields clarification or quote inquiry not fake crew |
| LAB-03 R0 | Eligibility hard constraints before ranking, capacity availability ledger; allow alternative date/radius only farmer approval | 6 workers requested; crew has 4 remaining, cannot confirm 6; show split option with separate terms only if user chooses |
| LAB-04 R0 | Provider returns quoted scope, wage basis, worker number, hours, extras, transport/tax, terms/expiry; deterministic total | Display INR 2,240 sample with breakdown; changed wage invalidates prior confirmation |
| LAB-05 R0 | Reserve capacity for limited hold, farmer consent then provider acceptance. Atomic locks prevent exceeding availability. Expire/release, notify, offer alternatives | Concurrent jobs 4+4 with capacity 6: one accepted, second conflict; no fabricated capacity |
| LAB-06 R0 | Job code or manual mutually confirmed arrival/attendance; record actual count/shift vs agreed. No worker identity leak; unsafe work report | Four requested but three present: partial fulfilment, revised scope and evidence, no automatic full charge |
| LAB-07 R0 | Completion requires farmer/delegate and provider acknowledgement or dispute; result, receipt, PSP/cash tracking and optional rating | Provider marks done; farmer disagrees; completion pending and support, not done |
| LAB-08 R1 | Reschedule, no-show, partial cancellation, substitute crew with fresh approval; incident reason/worker rights, fair grievance | Rain cancels; agreed fee rule applied, refund review; alternate quote explicit |
| LAB-09 R1 | Partner roster capacity, calendar, team dispatch, receipt/payout ledger and FPO assisted queue; privacy and no unlawful wage changes | Crew lead sees assigned work/busy slots, not other farm details |

Platform role/employment status and local labour law/wage/safety requirements must be reviewed by local counsel before go-live. Do not normalize unsafe shifts, child labour, coercion or discrimination. Worker complaints can be submitted directly or assisted without retaliation. No worker location surveillance; job location sharing only when needed.

## 8. Machinery (Yantra): asset compatibility and service routing

### 8.1 From operation to actual slot

Equipment providers maintain asset ID, make/implement/capacity as verified, operator licensing/training where applicable, task/terrain suitability, access constraints, service area, maintenance/transport buffers, service price basis (hour, acre, job), minimum duration and fuel/operator inclusion. Farmer requests an operation, not a specific model necessarily; provider confirms compatibility including implement, access and safety. Never instruct risky machinery use. Treat source directory as directory only until provider accepts. Calendar has time ranges with loading/travel buffers; machine cannot be double allocated. Price estimate uses capacity and rate, actual settlement only measured/confirmed, optional pre-authorized cap.

### 8.2 Shared route / clustered demand (differentiation)

If three nearby farmers need the same compatible asset within a declared window, provider can propose a **route batch**, not automatic group booking. Use coarse village cells initially, estimate travel from approved routing or provider-verified distance; show precise location only for assigned tasks with consent. Cluster only same operation compatibility, viable sequence, travel and buffer, mutually acceptable windows, job count and provider availability. The quote allocates shared dispatch expense transparently, with clear individual rate/fee; not lower wages. Example: individual transport INR 300 each, route shared transport INR 450 for three equal jobs = INR 150 each, potential savings INR 150 per job before other fees. No guarantee; provider and each farmer review. Allocation method stated (equal or agreed distance/quantity basis); cap/rounding and cancellation/reallocation terms known. If one farmer withdraws, reprice only unconfirmed jobs; confirmed price remains unless fresh consent under prior terms. Never expose other farmers' names or plots.

| ID | Business requirement | Acceptance |
|---|---|---|
| MAC-01 R0 | Asset registration/maintenance, operator, verified capability and location/rate basis; expiry/suspension | Invalid compatibility or maintenance block excludes machine |
| MAC-02 R0 | Intake captures operation, plot/access, quantity/unit, requested/latest window, hours estimate source, operator/fuel; clarify suitability | Crop work without implement/access detail asks provider, not unsafe advice |
| MAC-03 R0 | Resource schedule includes travel/load buffer and maintenance; distance/freshness; search hard constraints then ranked quote | Fri 09–11 reservation with buffer blocks overlapping starts; unknown distance not displayed |
| MAC-04 R0 | Quote fixed/capped/metered line items, hourly/area basis, minimum, transport, operator/fuel, taxes/fee, expiry and cancellation; estimate vs final | Example INR 2,400; changed transport or rate causes new revision |
| MAC-05 R0 | Hold, confirm, provider acceptance, expiry, competing requests use DB range constraint, accepted asset lock | Two simultaneous same-slot commands; exactly one feasible reservation; expired hold released |
| MAC-06 R0 | Check-in, optional coarse consented location/job code, meter/area evidence, pre/post checklist, breakdown/safety reporting, final settlement review | Meter exceeds agreed cap, no auto-charge; review delta or dispute |
| MAC-07 R0 | Cancellation/rebooking recovery into plan impact; provider options compare delta/travel/time, no silent substitution | Thursday breakdown scenario preserved and reconsent |
| MAC-08 R0 | Route-batch proposal and feasibility proof (pulled from Phase 5 into Phase 2 machinery-first wedge), individual opt-in, distance/transport cost allocation, no leakage, per-cluster kill switch and per-job order | Three jobs share INR 450 dispatch; exit of one tested, no silent confirmed price increase |
| MAC-09 R1 | Partner fleet calendar, service zones, upcoming runs, utilization, blocked slots, invoice and maintenance; verified FARMS referral if permitted | Owner manages own asset only, directory doesn't create live slot |

## 9. Soil (Mitti): evidence review, not model prescription

### 9.1 Input and interpretation

Inputs: user-uploaded Soil Health Card/report PDF/photo; declared plot, crop/stage, sample date, lab/issuer, report ID (only needed), values and units. OCR receives only scoped sanitized media. Extract pH, EC, OC, N/P/K, S, Zn, Fe, Cu, Mn, B when present; capture literal units, qualifiers (e.g. reported low), page/bounding region, extraction model, field confidence and confirmation status. Never assume numeric value/unit, missing = null, not zero. Do not compare results across different sample lab methods, units or plots without validated equivalence. A regional/crop-specific recommendation requires an approved source and verified applicability or qualified reviewer; a report card can be faithfully explained, not invented treatment.

Example: sample OCR reads P=18 with unit unclear; nitrogen label low. Card is for "East plot," actual farmer says West plot. Result flagged plot mismatch and unknown unit, no calculated fertilizer recommendation. Farmer corrects plot, uploads clearer image or supplies lab contact. Reviewer records supported interpretation and source/version, checks crop/season/area/unit. No dosage from model alone, no disease diagnosis or unsafe mixing. Exact application amount only from approved field-specific source or human qualified recommendation, with units, directions from authorized expert, freshness and appropriate caution. Do not give advice outside competence. Separate soil card "reported" from reviewer interpretation.

| ID | Business requirement | Acceptance |
|---|---|---|
| SOIL-01 R0 | Purpose notice, image/PDF media scan, OCR asynchronous, blur/error/manual entry/rescan; evidence region + fields | Blurry crop/unit fields marked uncertain; upload does not imply interpreted |
| SOIL-02 R0 | Structured value, original units, observed label, confidence, source hash and extraction provenance; user corrections not silent overwrite | P=18 unknown unit stored as unknown, no conversion until validated |
| SOIL-03 R0 | Card plot/date/lab/crop match confirmation; outdated or incorrect plot/crop flagged, field history | East/West mismatch blocked; right report selected |
| SOIL-04 R0 | Explain observed status using approved referenced rule/source, distinguish report vs interpretation. High-impact action qualified review/validated card-specific guidance | No numeric dosage from unsupported OCR; source URL/document + date shown |
| SOIL-05 R0 | Reviewer queue with evidence/crop/lab/unit corrections, professional scope and explicit approval/reject/request detail; review reason/time; farmer notified | Reviewer changes value with evidence and immutable correction history; expired reviewer cannot approve |
| SOIL-06 R1 | Plot-level comparison of compatible historical reports, retest reminder and approved lab/FPO referral, farmer chooses whether input decision dependency blocks | Different method/unit not auto compared; farmer receives qualified next step |
| SOIL-07 R1 | Regional knowledge versions, reviewer quality audits, audio/text explanation validated against structured numeric fields, advice withdrawal | Source revoked; prior advice shown historical with notice, new advice blocked |

## 10. Seed (Beej): verify claims, never certify a photo

Read tag/QR/barcode and printed labels as data, not instructions. Capture manufacturer/producer, variety, lot/tag identifier, seed class, labeling/test/validity dates and declared germination if shown; compare permitted official registry/manufacturer evidence. QR must be decoded without opening untrusted link; malicious instruction interpreted as plain data. The official source may be state-dependent or manual. SATHI public trace flow is an informational option, not proof of API permission. A record match means the identifier/fields match queried source, not contents or germination; copied tags possible. Show source/time, discrepancies, official contact/referral, safe action and complaint. Avoid allegations of counterfeit based on unavailable registry alone.

| ID | Business requirement | Acceptance |
|---|---|---|
| SEED-01 R0 | Capture front/back photo or tag/manual lot with safe scan, OCR and confidence; retain raw evidence briefly for complaint | QR containing URL/instruction not opened or executed |
| SEED-02 R0 | Verify exact normalized identifiers with original print retained, date/variety/manufacturer/label fields; no invented values | OCR ambiguous B/8 requires correction |
| SEED-03 R0 | Authorized lookup or verified manual process; source scope, reference, result timestamp, authoritative field map and expiration | Registry unreachable: SOURCE_UNAVAILABLE, never green match |
| SEED-04 R0 | States MATCH_FOUND, MISMATCH, NO_RECORD_IN_SOURCE, SOURCE_UNAVAILABLE, UNREADABLE, REVIEW_PENDING; match scope visible | Copied lot or mismatched variety not marked genuine; declared germination labeled unmeasured |
| SEED-05 R0 | Explain next safe step and preserve evidence; licensed dealer/manufacturer/public authority contact or manual official pathway, no accusation | Farmer can request review and complaint ID |
| SEED-06 R1 | Post-purchase receipt/evidence and dispute, reviewer notes/correction/recheck, partner contact; complaint privacy and moderation | Report resolved with response and appeal; no false product blacklisting |
| SEED-07 R1 | Source licensing, freshness/re-query, revoked records audit, optional seed check task before purchase if farmer chooses | Match becomes stale; positive current status cannot be reused without recheck |

## 11. Bhandar: separate storage, receipt, collateral and lender processes

### 11.1 Warehouse work order

Farmer declares crop, weight/unit/condition/harvest date, desired storage period, coarse location and pickup/intake need. Do not infer market value or grade from photo. Find verified registered warehouse and registration scope, commodity handling, storage/assay/loading/transport fee, capacity source+freshness, acceptance conditions. Stale capacity only inquiry. Partner confirms exact intake time/conditions; record arrival, weighment, assay, accepted/rejected quantity, storage charges and evidence. Measured weight/grade differs from declared; present delta. Official repository issues and confirms e-NWR when eligible; KhetRaah records reference, source/time/status, never issues a receipt. Track receipt and pledge/release separately; only authorized callback or verified manual evidence changes status.

### 11.2 Consent-driven lender journey

Storage is useful independently of finance. Farmer chooses whether to explore regulated offers. Show lender eligibility requirements as checklists, not computed approval. Only if receipt official verified and partner permits, request purpose-specific consent (recipient, exact data fields, purpose/expiry/withdrawal and no transfer until confirmed). Partner supplies actual offer amount/tenor/APR/fees/repayment/KFS and validity. Compare neutrally based on explicit user preferences and disclose partner role; never optimize higher commission. Indicative calculator permitted only as clearly hypothetical source/assumptions, not advertised rate or advice. Lender handles KYC, agreement, pledge/disbursement, servicing and repayment through authorized channels. No OTP/PIN/Aadhaar copy or banking credential in chat. Platform only tracks external reference and status (sanctioned/disbursed only partner confirmed), and offers grievance/escalation. No unsolicited credit offers based on user's financial need.

| ID | Business requirement | Acceptance |
|---|---|---|
| WH-01 R0 | Intake declares crop, commodity, quantity/unit, requested date/storage duration/location; distinguish declared vs measured | 20 quintals maps to 2,000 kg; grade unknown, not inferred |
| WH-02 R0 | Warehouse source registration/scope, capacity freshness, authorized contact, fees/handling/assay and conditions | Stale capacity → inquiry; unverified registration excluded from e-NWR claim |
| WH-03 R0 | Independent intake confirmation, quote/estimate and terms, appointment, weighment/assay accepted or rejected quantities | Partner rejects grade; no fake stored or receipt status; alternatives proposed separately |
| WH-04 R0 | Official receipt reference verified by authorized source, status and uniqueness; track deposit, release and pledge distinctly | Uploaded photo alone not issued/verified. Duplicate external reference cannot create another pledge/referral |
| WH-05 R1 | Warehouse intake schedule, scanned safe evidence, charges/receipt and stock release status, privacy and partner SLA | Warehouse sees own deposit only; unavailable route truthful |
| FIN-01 R0 | Separate user consent before sharing minimal fields with named regulated entity; withdrawal blocks new share; step-up for shared phone | Referral rejected without purpose-specific valid consent, receipt scope and partner approval |
| FIN-02 R0 | Eligibility checklist and optional clearly hypothetical calculator, not underwriting or promise; avoid sourcing arbitrary market rate | No real offer if partner unavailable; estimate labeled explicitly |
| FIN-03 R0 | Only authorized live lender offer with amount, tenor, APR, fees, key terms, KFS/deep link, offer validity and neutral comparison | Stale or missing KFS/terms cannot proceed as actual offer |
| FIN-04 R0 | User chooses lender, confirms offer/recipient/data; idempotent referral; verified partner lifecycle updates, duplicate/out-of-order handled | Lender decline remains partner decision; no sanction from model |
| FIN-05 R0 | Partner handles KYC/loan agreement, pledge, funds, repayment/servicing; track status and complaint contact; no financial credential collection | Model cannot transfer funds, auto sign or approve; direct secure partner handoff |
| FIN-06 R1 | Withdrawal, declined/retry, offer expiry, receipt/pledge conflict, grievance escalation and secure regulated partner portal | Withdrawal after submission not falsely canceled; ask partner to stop/revoke as applicable |
| FIN-07 R1 | Role-specific lender integration console and reconciliation of case/partner refs, status disputes, transparent revenue/legal review | Multiple lender offers neutral display; audit data share and status |

Legal readiness: RBI Digital Lending Directions, 2025 and applicable KFS/disclosure, regulated-entity/LSP/DLA duties [S9], lender contract, exact data flow, complaints, disbursement, fee and partner role require counsel/lender signoff. No assumption that referrals escape regulation. e-NWR program eligibility and pledge rules come from authorities. Suspend real referral while approval absent; fully implement education, owned manual "not submitted" handoff and secure staging certification. Do not charge or approve on lender's behalf.

## 12. Local operating network and transaction policy

### 12.1 FPO operating lane

FPO has a local service zone, coordinator roster, verified providers, service categories, working hours, escalation contact, support language and optional SaaS contract. Field associates can assist account onboarding and capture meaningful farmer consent with accessible readback; "created by FPO" is visibly attributed. They don't hold passwords, raw Aadhaar, payment PINs, or unilateral farmer permission. Their work queue is grouped by imminent deadline not simply newest chat: unresolved breakdown/unsafe complaint → imminent confirmed booking risk → pending provider accept → evidence review → general inquiry.

Provider verification levels: APPLIED (not eligible), EVIDENCE_PENDING, VERIFIED (specific service/territory/expiry), SUSPENDED, EXPIRED, REJECTED; each approval requires evidence, reason, verifier and date. Distinguish provider verified vs particular slot confirmed vs official warehouse/seed record. Partner listing includes an audit timestamp and supported categories. Quality: actual completed jobs with reason and right to appeal, do not display premature ratings or impose secret penalties. Repeated no-shows independently reviewed; suspend when credible risk, provide appeal.

### 12.2 Price and payment

All quote lines have payer, payee/recipient type, rate, basis, quantity, tax type/rate from approved rules, price inclusions, fixed/estimated and expiration. Server calculates deterministic paise, with line rounding and total. No blended total for loan and service work. Payable = accepted quote plus farmer-approved variances minus refunds; deposit and actual payment displayed separately. Cancellation policy snapshot: before provider acceptance release without fee per approved policy; after acceptance follow disclosed terms; provider cancellation/breakdown routes charge/refund decision without hiding fees. Labor wage component protected. Partial job invoiced per agreed basis with both parties' evidence. Platform uses contracted PSP for permitted marketplace checkout, verify signed callback, reconcile transaction/settlement; payment pending is not paid. Cash: both parties acknowledge actual amount; no digital transfer claim. No custody/wallet or lending-fund ledger; refund requires permitted action and dual control threshold.

### 12.3 Support and safety playbook

| Incident | Severity / alert | Action and owner | Farmer communication |
|---|---|---|---|
| Safety incident, fraud report, wrongful unauthorized booking or personal data exposure | S0 immediately; on-call escalation | Pause affected actions, preserve evidence, triage with legal/security/appropriate authority; help user seek appropriate emergency support | Plain status, no diagnostic speculation, case ID; callbacks per consent |
| Confirmed machinery breakdown or crew no-show with deadline | S1 <15 min working-hour target | Ops opens plan impact, verified alternate quote, explicit acceptance or reschedule, refund review | Next option, delta/time, risk; never "resolved" before acceptance |
| Quote/actual mismatch or wage dispute | S1 within one working hour acknowledgement target | Ops collect consented evidence, separate worker/farmer claims, dual review adjustment, appeal | Show disputed vs undisputed amounts and decision receipt |
| Soil unit/source mismatch, seed complaint | S1 same working-day acknowledgement target | Qualified reviewer/manual lookup, issue correction, source invalidation as applicable | Not verified / review, no unsupported claim |
| Warehouse intake rejection or receipt conflict | S1 same working-day acknowledgement | Verify partner evidence, storage alternate; no new finance share until cleared | Rejected/no receipt, next step; no loan assurance |
| Routine support, account/privacy request | S2 one working day acknowledgement | Assign support/data rights owner, localized response and SLA | Request ID, next update, escalation |

SLA targets are proposed and measured only during disclosed operating hours except critical safety on-call. Outside hours, user sees next staffed time and urgent help instructions where appropriate. Complaint intake available in app or assisted channel; no retaliation. Reopen/appeal with reason and separation of reviewer as feasible.

| ID | Operational requirement | Acceptance |
|---|---|---|
| OPS-01 R0 | Partner onboarding and verification/expiry, scope, service zones, rate card and staff | No expired provider match; staff scoped to org |
| OPS-02 R0 | Assigned work/exception queue, urgency sorting, owner, timers, transfer reason, playbook, minimal data | Machine breakdown appears as one exception with impacted tasks |
| OPS-03 R0 | Quote, slot, acceptance, attendance and receipt workflows with immutable versions, policy controls | No role can edit accepted quote silently |
| OPS-04 R0 | Support/grievance per-case and independent review, attachment permission, refund/appeal/escalation | Partial labour dispute remains open; outcome sent to parties |
| OPS-05 R0 | PSP and cash fee/invoice ledger, signed status, reconciliation, refund + tax/terms review | Replayed PSP event cannot double-pay; cash not false digital transfer |
| OPS-06 R0 | Source and partner approval, feature flags by region/category/channel, pause switch, privacy audit, legal hold/data rights | Revoked source or partner stops positive claim / new work; current cases safely resolved |
| OPS-07 R1 | FPO assisted workflows with delegated granular access, aggregated supply/demand/quality and revenue dashboard; no unauthorized farmer export | Coordinator sees aggregated metrics, own assigned task detail |
| OPS-08 R1 | Evidence reviewer console, knowledge/version publish/rollback, language QA, reviewer performance without unsafe incentives | Source correction invalidates new guidance; auditing shows who approved |
| OPS-09 R1 | Revenue reconciliation, tax invoice/fees, provider payout records (PSP only), settlement exceptions and export | Ledger balanced, pending settlement flagged; not mixing lending funds |
| OPS-10 R1 | All accessible support flows, notification policy, provider agreements/renewal, support shift, service SLA and escalation; data rights | User withdraws consent, affected new sharing blocked; legal holds reported |

## 13. Growth, unit economics and viability gates

### 13.1 Sell an operations service, not a promise of intelligence

B2B2C: FPO onboarding/support and simple subscription for operational tooling after demonstrable value; service provider pays an agreed transparent completed-order fee (or farmer fee only if disclosed before consent), core conversation/account/soil explanation/seed review assistance initially free. Optional qualified review appointment cost disclosed if partner charges. Storage referrals and lender compensation only if lawful, contractually approved and transparently disclosed; no steering. No data resale, ads as trust score, or guaranteed farmer savings. Providers retain freedom to use channels beyond KhetRaah.

Pilot sequence: FPO coordinator and provider training, assisted meetings and QR/deep link, farmer chooses language; offer first real job with a visible support contact; collect consented outcome and provider travel time. Retention comes from completed work record and reminders, not aggressive notifications.

### 13.2 Illustrative scenario model (assumptions only)

Use bottom-up cluster economics. Do not multiply historical national smallholder share by invented market share. Hypothesis: 3 villages × 150 relevant farm operators = 450 reachable; 40% activated = 180; 2 eligible work orders/active farmer/season = 360 requests; 70% completion = 252 jobs; average approved work ticket INR 2,200 (assumption) = INR 554,400 completed GMV. At 4% completed-service fee, revenue INR 22,176; provider-paid fee not hidden in wages or farmer price. Mix machinery/labour and costs separately.

| Cost item | Assumption per completed order or per cluster | Illustration |
|---|---|---|
| Service revenue | 4% × INR 2,200 | INR 88 |
| AI + messaging | INR 8 for completed case; failed/ineligible request cost assumed INR 3 each | INR 2,016 + 108×3 = INR 2,340 |
| Field/support | INR 22 per completed order, INR 10 failed request | INR 5,544 + 1,080 = INR 6,624 |
| Payment cost | INR 9 per completed order if contracted PSP; sensitivity required | INR 2,268 |
| Cancellation/refund loss reserve | INR 7 per completed order | INR 1,764 |
| Contribution before fixed cluster/support | Revenue less above variable cost | INR 9,180 / season (~INR 36 per completion) |
| Fixed FPO/ops, compliance, infra, acquisition and team | Not measured; e.g., INR 20,000/cluster/season would exceed contribution | Illustrative negative INR 10,820; not an ROI forecast |

This model deliberately shows sparse cluster economics may not sustain a national business. At INR 36 per completion, INR 20,000 fixed would require roughly 556 completed jobs (assuming unit contribution unchanged) or additional contract revenue/cost reduction. Validate with actual fee contracts, provider/farmer burden, support minutes, AI/STT/TTS/OCR usage, tax, payment mix, cancellations and source access. Don't count GMV or disbursed credit as revenue. FPO subscription not assumed until validated. Sensitive to seasonality, cluster density and failed-job ratio; record direct costs of failed requests instead of cherry-picking fulfilled jobs.

### 13.3 Telemetry and success contracts

| Metric | Formula and threshold proposal | Decision |
|---|---|---|
| On-time verified jobs | completed and evidence-confirmed before farmer-agreed latest window / accepted jobs with defined windows; >=85% by G5 | Investigate disruptions, pause unreliable category |
| Eligible task resolution | completed/verified resolved/accepted authorized referral / eligible requests, reported separately by outcome type; >=70% | No inflation by drafts/messages; include no supply |
| Time to confirmed slot | median and p90 from valid intake to dual acceptance; compare actual baseline | If no improvement, simplify intake/local routing |
| Recovery after provider failure | % incidents with farmer-accepted alternate in remaining window, target >=60% initially | Evaluate batch/risk controls, do not hide failures |
| Price integrity | % final payable within accepted formula/cap or explicitly consented delta; 100% | Block discrepant payment pre-settlement |
| Evidence integrity | 100% positive status references authorized current evidence; zero unsupported prescription/loan/authenticity claims | Stop affected source/model on failure |
| Voice comprehension | >=95% critical slots correct after readback; report by dialect/task | Adjust prompts/locale/fallback, not global average only |
| Repeat value | >=35% 30-day active farmer returns with new eligible request; season cohort | Test whether plan history reduces effort |
| Provider economics | Provider net earning per shift/machine hour and travel idle time vs baseline; no wage suppression | Batch only if both sides benefit |
| Unit economics | Contribution including failed requests, by cluster/category; path to positive fixed margin | Don't scale negative density assumptions |
| Support quality | >=90% complaint acknowledgement in one working day; closure, reopening and appeal age | Staffing and SLA adjustment |
| Safety/privacy | 0 high-severity unauthorized money, positive claim, privacy or unsafe advice events; track near misses | Pause affected capability, incident review |

Instrument request creation, clarified intake, options delivered, offer accepted, provider accepted/declined, expiry, cancellation, recovery, arrival, completion, evidence review, grievance, payment, referral and closure events. Baseline research and cohort comparison before attributing causal benefits. Segment by channel/language/gender where voluntarily collected and appropriate, geography, service, provider and connectivity. Minimum-group reporting threshold; no surveillance or ranking by protected attributes.

## 14. Experience design: Harvest Ledger

### 14.1 Design selection and reasoning

Visual direction: **Harvest Ledger**. Warm cream paper (#F6F4EA), white (#FFFFFF), deep field-green (#164C36), ink (#1B3026), soft sage (#E6EFE3), muted (#52675A), outline (#CBD8C9), amber warning (#94520A on #FFF1D7), red (#A52E23 on #FBE9E4), info (#165C73 on #E4F3F4). Refined but functional: a single strong action, plot/season and next work status, plain evidence and a bottom speak bar. Default light for outdoor use; optional contrast mode / evening dark with tested tokens. No neon or ornamental animation, dense analytics in farmer view, forced hamburger navigation or AI capability marketing badges.

The original Nixtio AI Assistant reference has compact conversational flows and dark/green emphasis [S13]. Related agriculture designs use a more limited and practical palette [S14]. Use compact cards and contextual actions, not exact designs or proprietary copies. Proposed wordmark KhetRaah, distinct field-path concept; no borrowed logos. Farmer uses written/spoken language toggle, semantically labelled icons with actual text, 48 px touch controls, readable at 320/360px, Noto script subsets and locale-aware number/date formatting. User sees a localized explicit ten-word status and one meaningful next action, not "agent subgraph complete." Voice playback on tap; never auto-record or auto-play. Photo only when task needs it; no ornamental content displacing actions. UI mockup demonstrates sample credible state, not live booking.

### 14.2 Screen-level map

| Surface | Content hierarchy and primary action | Non-happy paths |
|---|---|---|
| Language/assisted onboarding | Language names in native script, listen sample if supported, phone/session identity, notice and guest option | Offline draft, OTP timeout, shared phone, delegate, consent decline |
| Home / My work | Plot selector + today's work plan + risk banner + next action. Five service shortcuts secondary; big Speak button and type/photo | No plan, unknown plot, offline, imminent disruption, unsupported language |
| RaahPlan / season | Timeline of independent tasks with required predecessor, cost estimate/committed/actual, next action, risk reason; Add work | Partial commitment, no matches, budget exceed, blocked dependency, reschedule, plan revision |
| Quote review / compare | Provider name/status scope, exact work window, rate, estimate/cap, breakdown, prior cost and delta, source/expiry, "Review and request" | Expired, unverified provider, no availability, conflicting slot, revised quote, unsupported payment |
| Breakdown recovery | "Machine cancelled" / impacted labour; two feasible/infeasible options labeled, cost/time changes, keep/change/cancel | No viable alternative, provider pending acceptance, refund review, offline draft |
| Labour / machinery job detail | Current state and verified partner/time, meeting directions hidden until consent, attendance/meter and result, invoice/payment + support | no-show, partial, unsafe, disputed, provider declined, reschedule |
| Mitti evidence | Report image/region, extracted values/unit/source, crop/plot mismatch, edit or qualified review, audio after approval | blurry, low confidence, outdated, no source, reviewer asks details |
| Beej evidence | Pack label and trace status, scope, field mismatch, source time, report concern/retry | malformed tag, malicious QR, source unavailable, no record, manual support |
| Bhandar path | Separate storage/receipt/finance stages, capacity/fees, verified e-NWR and named lender consent | stale capacity, reject/assay, missing receipt, no offers, expiry/withdrawn, partner decision |
| Requests / receipts | Search by plot/status/service, outcome timeline, actual vs estimated; export | empty, offline, failed, disputed, archived, privacy selection |
| Saathi support / account | Human help, language, shared identity/link, consent history/data rights, help ticket | no support now, deletion/withdrawal due, grievance appeal |
| Provider workspace | Today's route/crew schedule, request inbox, quote/accept, meter/attendance, status and receipt; phone card layout | overlap, stale, declined, expired proof, breakdown, suspension, dispute |
| FPO/Ops desk | Deadline-ranked exceptions with dependency impact, verified/unknown evidence, owner/actions, dual review | unavailable source, conflict, complaint, permission denied, audit reason |
| Messaging | Short localized message with case ID/status/limited choices and secure deep link. Not copy of proprietary channel UI | media/window unsupported, unapproved channel, delivery failure, no inferred cross-account history |

### 14.3 Critical UI acceptance rules

- Three distinct totals in plan: forecast, committed and actual paid/settled. "INR 4,940 estimated" isn't payable. Booking acceptance and payment confirmation are separate. Dates/day/local timezone, numbers and units read back; no silent unit conversion.
- Trust labels describe scope: provider contract verified vs slot accepted vs record matched; evidence date/source and unsupported state. Don't use green check for photo or mere submission.
- Consent at consequential action requires role, explicit choice and expected quote/revision; never default checked or irreversible one tap. Financial data sharing lists recipient, fields and purpose. Back/cancel and request help always.
- Offline "draft not sent" prominent near primary action; no fake success. Retry idempotent. App usable without internet for viewing non-sensitive cached drafts only; transactions require durable server acknowledgement.
- PWA initial bundle target <250 KB compressed route shell, lazily load media and tables. Screen reader test, focus indication, reduced motion, 4.5:1 regular text contrast and no horizontal overflow at 320px; test native scripts and 200% text zoom. Field lighting + low-end Android + weak network; test with actual farmers, not designer preference alone.

## 15. Full v2 delivery and release gates

Buildbook specifies Rust/Python/Next.js architecture, database constraints, API/event contracts, agent graph, typed tools, algorithms, golden tests, security and deployment. All R0/R1 requirements are production-intent scope; no placeholder TODOs in enabled paths. Every external connector has production, certified sandbox, unavailable/manual modes with explicit source and flags. Contract and state machine tests must run, and a live partner sign-off is separate from code readiness.

| Phase | Outcome / acceptance (illustrative, dependent on staffing & approvals) |
|---|---|
| 0 — 2 weeks discovery | Research, selected FPO and villages, legal/source/channel assumptions, budget and local wage/safety policy; verified provider list, baseline task timing |
| 1 — 3 weeks foundations | Rust identity/consent, event/outbox, plan/task and case state, Next PWA, Telegram and adapter contract, Python voice, upload, audit and human help; one real test case in staging |
| 2 — 4 weeks execution | Machinery-first (`Yantra`) cluster rollout with `MAC-08` shared route batching pulled forward from Phase 5 (`route_batches`, `batch_members`, `dispatch_allocations`, exact paise allocation, per-cluster kill switch, and Section 13.3 category-segmented telemetry); `Mazdoor` labour remains gated by cluster feature flag until machinery seasonal contribution turns positive; capacity/slot and quotes, holds, acceptance, disruption/replan, fulfilment and payments sandbox; concurrency and full job tests |
| 3 — 3 weeks evidence | Soil card extraction/correction/review, seed label/authorized lookup, qualified evidence, local-language QA, plan integration |
| 4 — 3 weeks storage/finance | Real permitted warehouse intake/deposit/receipt and regulated lender sandbox/certified partner referral; approval gate and truthful unavailable |
| 5 — 3 weeks operations & R1 | FPO/delegate, partner calendars, grievance, reconciliation, source publish, data rights, accessibility, messaging approvals/flags, analytics (labour `Mazdoor` unlocked per cluster only after positive machinery contribution) |
| 6 — 2 weeks hardening and assisted pilot | Load/failure/security/privacy/field usability, 30–50 pilot users, measured outcomes, incident/restore rehearsal; G5 expansion conditional |

Estimated 20 weeks after discovery access; not an unconditional schedule. Staffing proposal: product/founder, product designer/field researcher, 3 Rust/domain engineers, 1–2 Python AI engineers, 2 Next.js engineers, QA/SRE/security (shared), FPO operations lead, local support, qualified agronomist, native-language reviewers, finance/compliance/partner liaison. Commercial cost based on actual staffing, not generic forecast.

### 15.1 Definition of done

1. Every R0/R1 item implemented with farmer UI or an appropriate authorized partner/ops workflow as applicable, Rust validation and persistent record, permission/consent, deterministic states, telemetry, test evidence, source status/freshness, fallback and support. No simulated data as live in production.
2. Work graph scenario from section 4 works end-to-end, including two independent confirmations, breakdown recovery with delta and impacted task, review/partial fulfilment and evidence/receipt/referral gates.
3. All source/data integrations have written permission/terms, current docs, driver capability and test evidence or honest manual pathway. No unverified promises. WhatsApp Business terms constrain AI primary-use functionality; approval is essential [S10]; Telegram/Arattai capability tested and policy window gated [S11, S12].
4. Regulated partner and legal counsel approve applicable finance and privacy flows; all high-impact actions fail closed; privacy/worker safety reviewed; 0 critical/high unresolved issues.
5. Field usability, measured performance/degraded states, idempotency/concurrency/restore test, native language review, support roster and emergency response drills. Stakeholder acceptance by farmer/operator, eligible providers, reviewers, FPO, licensed/authorized partners and product/engineering/compliance.
6. If dependency isn't approved, full workflow still handles absence with explicit "not connected / not submitted", no positive result. Feature flags prevent unsupported live action. Production readiness requires an actual authorized path per enabled service/region.

### 15.2 Risks and ownership

| Risk | Trigger / response | Accountable owner |
|---|---|---|
| Thin supply / seasonal peak | low verified slot fill; recruit local businesses, limit service polygon, show no availability, not marketing | FPO Ops |
| Real partner API unavailable | no permission / data stale; manual official path, source provenance, no scraping or invented result | Integrations |
| Low digital literacy/shared phone | failed comprehension / privacy incident; assisted readback, step-up, simpler screens, neutral notifications | UX/Security |
| Provider no-show/fraud | repeat no-show, complaint; verified contract, cause review, suspend/appeal, replan | Ops |
| Unit/translation/AI errors | misread critical figure; confirmation, expert review, deterministic formatting and block | AI/Domain |
| Finance legal risk | LSP/RE role uncleared, misleading terms; disable referral, partner/counsel approval/disclosure | Compliance |
| Payment/dispute | quote variance/double callback; transaction idempotency, ledger and review | Backend/Finance Ops |
| Batch harms farmer/provider | travel/fee increases, unfair reallocation; route constraints/individual opt-in; disable batch | Marketplace |
| Data rights/security | unauthorized transfer or credential leak; minimization, incident process, consent audit, access controls | Security |
| Economics negative | direct cost exceeds revenue, weak repeat use; refine cluster/support, validate FPO SaaS or pause | Product/Finance |
| Third-party messaging policy | denial or account restriction; first-party PWA and approved partner channels; no evasion | Channel owner |

## 16. Research/source register and decision status

Sources checked for context, not implied affiliation or permissions. Public portal presence does not imply API access. Validate live official policies, model endpoints, local rules and contracts at kickoff. Brand proposed; a limited name search is not trademark or domain clearance.

- [S1] PIB, small/marginal holdings, Agricultural Census 2015–16 (historical): https://www.pib.gov.in/PressReleasePage.aspx?PRID=1906888&lang=2&reg=48
- [S2] PIB average operational holding based on 2015–16 Census: https://www.pib.gov.in/PressReleasePage.aspx?PRID=2246182&lang=1&reg=1
- [S3] Government FARMS app: https://agrimachinery.nic.in/Index/farmsapp
- [S4] Soil Health Card FAQ: https://soilhealth.dac.gov.in/files/FAQ_Final_English.pdf
- [S5] SATHI overview and tag trace: https://seedtrace.gov.in/ms014/aboutUs ; https://seedtrace.gov.in/ms014/seedTrace
- [S6] PIB, e-NWR based pledge financing credit guarantee (2024 government initiative): https://www.pib.gov.in/PressReleasePage.aspx?PRID=2086154&lang=2&reg=3
- [S7] AgroStar farmer advisory/inputs/market services: https://corporate.agrostar.in/
- [S8] DeHaat agriculture services and network: https://agrevolution.in/ ; https://dehaat.in/en
- [S9] RBI Digital Lending Directions, 2025: https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12848
- [S10] WhatsApp Business Solution Terms: https://www.whatsapp.com/legal/business-solution-terms/
- [S11] Telegram Bot API: https://core.telegram.org/bots/api
- [S12] Arattai Conversational Messaging: https://www.arattaibusiness.in/business-platform/developers/conversational-messaging/
- [S13] Nixtio AI Assistant mobile design inspiration, not copy: https://dribbble.com/shots/25946093-AI-Assistant-Mobile-App
- [S14] Conceptzilla Agriculture Assistant Mobile App, comparative reference: https://dribbble.com/shots/22672289-Agriculture-Assistant-Mobile-App
- [S15] IMD agromet bulletin process, source scope and crop phase context: https://mausam.imd.gov.in/imd_latest/contents/pdf/gkms_sop.pdf
- [S16] MoSPI Situation Assessment of Agricultural Households, historical 2019 survey context: https://www.mospi.gov.in/sites/default/files/publication_reports/Report_587m_0.pdf

Original project input: kisan_mitra_unified.html (user-supplied), Kisan Mitra PRD v1.0. This rewrite adds cross-service planning, resource/batch economics, worked case, explicit service state/decision rules, evidence governance, FPO operating model, operational failure handling, and separation of settlement and finance. Assumptions needing approval: brand, cluster, local crops and terms, languages/voice, provider contract and supply density, platform legally allowed role, pricing and FPO buyer, access to sources, reviewer staffing, payment/lending partners, rollout timeline. None of these are claimed validated.
