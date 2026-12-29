"""Compliance approval register, partner DPAs, feature flags and tenant branding.

Every gate fails closed: missing,
pending, revoked, unexpiring or expired records block the dependent capability.
"""

from __future__ import annotations

import os
import uuid
from datetime import datetime, timedelta

from .contracts import (
    AiActionCheckRequest,
    AiActionCheckResponse,
    AiProposedActionKind,
    ApprovalStatus,
    Channel,
    CounselApprovalRecord,
    FeatureFlagEntry,
    FeatureFlagKey,
    GateKey,
    PartnerApprovalRecord,
    PartnerKind,
    RecordApprovalRequest,
    ServiceCategory,
    TenantBrandingConfig,
    UpdateFeatureFlagRequest,
)
from .errors import (
    AiPolicyBlocked,
    ComplianceGateClosed,
    DomainError,
    FinanceGateClosed,
    NotFound,
)
from .timeutil import display_dt

DEFAULT_PILOT_REGION = "MH-PUNE-KHED"
SARVAM_PARTNER_ID = "sarvam_ai"
LOCAL_AI_ID = "ollama_local"
WEATHER_SOURCE_ID = "open_meteo"
INDIA_CLOUD_PARTNER_ID = "india_cloud_hosting"
DEMO_LENDER_PARTNER_ID = "demo_regulated_lender"

_FINANCE_HARD_CLOSED_REASON = "Hard-closed pending RBI counsel & RE contract"


def _gate_label(gate_key: GateKey) -> str:
    # e.g. PILOT_DPDP_NOTICES -> PILOTDPDPNOTICES (stable public error-code suffix).
    return gate_key.pascal.upper()


class ComplianceRegistry:
    def __init__(
        self,
        approvals: dict[GateKey, CounselApprovalRecord],
        partners: dict[str, PartnerApprovalRecord],
        feature_flags: dict[FeatureFlagKey, FeatureFlagEntry],
        tenant: TenantBrandingConfig,
    ) -> None:
        self.approvals = approvals
        self.partners = partners
        self.feature_flags = feature_flags
        self.tenant = tenant

    def clone(self) -> ComplianceRegistry:
        return ComplianceRegistry(
            approvals={k: v.model_copy(deep=True) for k, v in self.approvals.items()},
            partners={k: v.model_copy(deep=True) for k, v in self.partners.items()},
            feature_flags={k: v.model_copy(deep=True) for k, v in self.feature_flags.items()},
            tenant=self.tenant.model_copy(deep=True),
        )

    @classmethod
    def empty_fail_closed(cls) -> ComplianceRegistry:
        """Fail-closed blank registry: every gate is closed, no approvals or DPAs recorded."""
        return cls(
            approvals={},
            partners={},
            feature_flags={},
            tenant=TenantBrandingConfig(
                tenant_brand_name="Khed FPO Pilot Desk",
                allowed_domain="pilot.khed-fpo.internal",
                invite_only=True,
                public_store_listing_enabled=False,
                trademark_clearance_approved=False,
                pilot_disclaimer=(
                    "Invitation-only FPO pilot environment. Public brand and app-store release "
                    "remain gated pending trademark and domain clearance."
                ),
            ),
        )

    @classmethod
    def pilot_non_lending_staged(cls, now: datetime) -> ComplianceRegistry:
        """Pre-seeded non-lending FPO pilot registry.

        - Pilot DPDP notices, local labour terms, Sarvam AI DPA and India Cloud DPA are approved.
        - RBI lending counsel, RBI regulated entity contract and trademark/domain clearance
          remain PENDING (hard-closed).
        - Finance feature flags across all channels remain hard-closed (``enabled: false``).
        """
        reg = cls.empty_fail_closed()
        valid_until = now + timedelta(days=180)
        signed_two_days_ago = now - timedelta(days=2)
        signed_yesterday = now - timedelta(days=1)

        seed_approvals = [
            CounselApprovalRecord(
                approval_id=uuid.uuid4(),
                gate_key=GateKey.PILOT_DPDP_NOTICES,
                status=ApprovalStatus.APPROVED,
                approver_name="External Privacy Counsel",
                approver_role="DPDP_LEGAL_COUNSEL",
                document_ref="COUNSEL-DPDP-2026-01",
                signed_at=signed_two_days_ago,
                expires_at=valid_until,
                notes="Pilot DPDP notices, consent scripts, and 30d/180d retention defaults approved.",
            ),
            CounselApprovalRecord(
                approval_id=uuid.uuid4(),
                gate_key=GateKey.LOCAL_LABOUR_TERMS,
                status=ApprovalStatus.APPROVED,
                approver_name="Maharashtra Labour Counsel",
                approver_role="LABOUR_LEGAL_COUNSEL",
                document_ref="COUNSEL-LAB-2026-01",
                signed_at=signed_two_days_ago,
                expires_at=valid_until,
                notes="Mazdoor platform role, adult/wage checks, anti-retaliation grievance, and no surveillance approved.",
            ),
            CounselApprovalRecord(
                approval_id=uuid.uuid4(),
                gate_key=GateKey.RBI_LENDING_COUNSEL,
                status=ApprovalStatus.PENDING,
                approver_name="Pending Banking Counsel",
                approver_role="RBI_LENDING_COUNSEL",
                document_ref="PENDING-RBI-LSP-2026",
                signed_at=None,
                expires_at=None,
                notes="Blocked pending RBI Digital Lending Directions 2025 signoff.",
            ),
            CounselApprovalRecord(
                approval_id=uuid.uuid4(),
                gate_key=GateKey.RBI_REGULATED_ENTITY_CONTRACT,
                status=ApprovalStatus.PENDING,
                approver_name="Pending Regulated Lender",
                approver_role="REGULATED_ENTITY",
                document_ref="PENDING-RE-CONTRACT",
                signed_at=None,
                expires_at=None,
                notes="No live regulated lender contract signed.",
            ),
            CounselApprovalRecord(
                approval_id=uuid.uuid4(),
                gate_key=GateKey.TRADEMARK_AND_DOMAIN_CLEARANCE,
                status=ApprovalStatus.PENDING,
                approver_name="IP Counsel",
                approver_role="TRADEMARK_COUNSEL",
                document_ref="PENDING-TM-KHETRAAH",
                signed_at=None,
                expires_at=None,
                notes="Public KhetRaah branding and app-store listing remain disabled.",
            ),
        ]
        for approval in seed_approvals:
            reg.approvals[approval.gate_key] = approval

        seed_partners = [
            PartnerApprovalRecord(
                partner_id=SARVAM_PARTNER_ID,
                partner_name="Sarvam AI",
                kind=PartnerKind.AI_PROCESSOR,
                status=ApprovalStatus.APPROVED,
                dpa_document_ref="DPA-SARVAM-2026-01",
                hosting_region="ap-south-1",
                dpdp_controls_validated=True,
                no_training_on_farmer_data=True,
                zero_retention_inference=True,
                signed_at=signed_yesterday,
                expires_at=valid_until,
                revoked_reason=None,
            ),
            PartnerApprovalRecord(
                partner_id=INDIA_CLOUD_PARTNER_ID,
                partner_name="India-Region Managed Cloud",
                kind=PartnerKind.CLOUD_HOSTING,
                status=ApprovalStatus.APPROVED,
                dpa_document_ref="DPA-CLOUD-IN-2026-01",
                hosting_region="ap-south-1",
                dpdp_controls_validated=True,
                no_training_on_farmer_data=True,
                zero_retention_inference=False,
                signed_at=signed_yesterday,
                expires_at=valid_until,
                revoked_reason=None,
            ),
            PartnerApprovalRecord(
                partner_id=DEMO_LENDER_PARTNER_ID,
                partner_name="Uncontracted Regulated Lender (Blocked)",
                kind=PartnerKind.REGULATED_LENDER,
                status=ApprovalStatus.PENDING,
                dpa_document_ref=None,
                hosting_region="ap-south-1",
                dpdp_controls_validated=False,
                no_training_on_farmer_data=True,
                zero_retention_inference=False,
                signed_at=None,
                expires_at=None,
                revoked_reason=None,
            ),
            PartnerApprovalRecord(
                partner_id="soil_rules_mh_v1",
                partner_name="Maharashtra Approved Soil Rules v1",
                kind=PartnerKind.DATA_SOURCE,
                status=ApprovalStatus.APPROVED,
                dpa_document_ref="SRC-SOIL-MH-2026-01",
                hosting_region="ap-south-1",
                dpdp_controls_validated=True,
                no_training_on_farmer_data=True,
                zero_retention_inference=False,
                signed_at=signed_yesterday,
                expires_at=valid_until,
                revoked_reason=None,
            ),
        ]
        # Synthetic development fixtures only. Never infer real approvals from an API key.
        if os.getenv("APP_ENV", "development").strip().lower() in (
            "development",
            "local",
            "demo",
            "test",
        ):
            for source_id, name, kind, region in (
                (LOCAL_AI_ID, "Ollama (local pilot)", PartnerKind.AI_PROCESSOR, "loopback"),
                (
                    WEATHER_SOURCE_ID,
                    "Open-Meteo (non-commercial pilot)",
                    PartnerKind.DATA_SOURCE,
                    "public town forecasts",
                ),
            ):
                seed_partners.append(
                    PartnerApprovalRecord(
                        partner_id=source_id,
                        partner_name=name,
                        kind=kind,
                        status=ApprovalStatus.APPROVED,
                        dpa_document_ref=f"SYNTHETIC-PILOT-{source_id}",
                        hosting_region=region,
                        dpdp_controls_validated=True,
                        no_training_on_farmer_data=True,
                        zero_retention_inference=False,
                        signed_at=signed_yesterday,
                        expires_at=valid_until,
                    )
                )
        for partner in seed_partners:
            reg.partners[partner.partner_id] = partner

        # Non-lending pilot flags enabled for invite-only PWA & FPO assisted channel in Khed.
        # Finance flags are explicitly HARD-CLOSED across all channels.
        initial_flags = [
            (ServiceCategory.LABOUR, Channel.PWA, True, "Pilot non-lending launch"),
            (ServiceCategory.LABOUR, Channel.FPO_ASSISTED, True, "Pilot FPO assisted launch"),
            (ServiceCategory.MACHINERY, Channel.PWA, True, "Pilot non-lending launch"),
            (
                ServiceCategory.WAREHOUSE,
                Channel.PWA,
                True,
                "Pilot storage intake without live lending",
            ),
            (ServiceCategory.FINANCE, Channel.PWA, False, _FINANCE_HARD_CLOSED_REASON),
            (ServiceCategory.FINANCE, Channel.TELEGRAM, False, _FINANCE_HARD_CLOSED_REASON),
            (ServiceCategory.FINANCE, Channel.WHATSAPP, False, _FINANCE_HARD_CLOSED_REASON),
            (ServiceCategory.FINANCE, Channel.ARATTAI, False, _FINANCE_HARD_CLOSED_REASON),
            (ServiceCategory.FINANCE, Channel.FPO_ASSISTED, False, _FINANCE_HARD_CLOSED_REASON),
        ]
        for category, channel, enabled, reason in initial_flags:
            key = FeatureFlagKey(region=DEFAULT_PILOT_REGION, category=category, channel=channel)
            reg.feature_flags[key] = FeatureFlagEntry(
                key=key,
                enabled=enabled,
                updated_by="system_bootstrap",
                reason=reason,
                updated_at=now,
            )

        return reg

    # --- Gate checks -----------------------------------------------------------------

    def is_approval_active(self, gate_key: GateKey, now: datetime) -> CounselApprovalRecord:
        rec = self.approvals.get(gate_key)
        gate = _gate_label(gate_key)
        if rec is None:
            raise ComplianceGateClosed(
                gate, f"Missing required written approval record for {gate_key.pascal}"
            )
        if rec.status != ApprovalStatus.APPROVED:
            raise ComplianceGateClosed(
                gate, f"Approval for {gate_key.pascal} is {rec.status.pascal}, not APPROVED"
            )
        if rec.expires_at is None:
            raise ComplianceGateClosed(
                gate, f"Approval for {gate_key.pascal} is missing an expiration timestamp"
            )
        if rec.expires_at <= now:
            raise ComplianceGateClosed(
                gate,
                f"Approval for {gate_key.pascal} expired at {display_dt(rec.expires_at)}",
            )
        return rec

    def is_partner_active(
        self,
        partner_id: str,
        expected_kind: PartnerKind | None,
        now: datetime,
    ) -> PartnerApprovalRecord:
        partner = self.partners.get(partner_id)
        if partner is None:
            raise ComplianceGateClosed(
                "PARTNER_DPA",
                f"Partner '{partner_id}' is not registered in the approval register",
            )

        if expected_kind is not None and partner.kind != expected_kind:
            raise ComplianceGateClosed(
                "PARTNER_KIND",
                f"Partner '{partner_id}' has kind {partner.kind.pascal}, expected {expected_kind.pascal}",
            )

        if partner.status != ApprovalStatus.APPROVED:
            suffix = f" ({partner.revoked_reason})" if partner.revoked_reason is not None else ""
            raise ComplianceGateClosed(
                "PARTNER_STATUS",
                f"Partner '{partner_id}' is {partner.status.pascal}{suffix}",
            )

        if not (partner.dpa_document_ref or "").strip():
            raise ComplianceGateClosed(
                "PARTNER_DPA",
                f"Partner '{partner_id}' is missing a signed DPA document reference",
            )

        # Guardrail: India cloud region alone does NOT satisfy MeitY DPDP Rules 2025.
        if not partner.dpdp_controls_validated:
            raise ComplianceGateClosed(
                "DPDP_CONTROLS",
                f"Partner '{partner_id}' (region {partner.hosting_region}) has not completed "
                "MeitY DPDP Rules 2025 legal basis, notices, security controls, and breach "
                "reporting validation",
            )

        if partner.kind == PartnerKind.AI_PROCESSOR and not partner.no_training_on_farmer_data:
            raise ComplianceGateClosed(
                "AI_PRIVACY_LIMITS",
                f"AI processor '{partner_id}' does not enforce no_training_on_farmer_data",
            )

        if partner.expires_at is None:
            raise ComplianceGateClosed(
                "PARTNER_EXPIRED",
                f"Partner '{partner_id}' is missing an approval expiration timestamp",
            )
        if partner.expires_at <= now:
            raise ComplianceGateClosed(
                "PARTNER_EXPIRED",
                f"Partner '{partner_id}' approval expired at {display_dt(partner.expires_at)}",
            )

        return partner

    def is_feature_enabled(self, region: str, category: ServiceCategory, channel: Channel) -> bool:
        key = FeatureFlagKey(region=region, category=category, channel=channel)
        entry = self.feature_flags.get(key)
        return entry.enabled if entry is not None else False

    # --- Mutations -------------------------------------------------------------------

    def set_feature_flag(self, req: UpdateFeatureFlagRequest, now: datetime) -> FeatureFlagEntry:
        # Hard-closed guardrail: ops cannot enable the live Finance flag until RBI counsel
        # and the regulated entity contract are active.
        if req.category == ServiceCategory.FINANCE and req.enabled:
            try:
                self.is_approval_active(GateKey.RBI_LENDING_COUNSEL, now)
            except DomainError as err:
                raise FinanceGateClosed(
                    f"Cannot enable live Finance flag without RBI counsel signoff: {err}"
                ) from err
            try:
                self.is_approval_active(GateKey.RBI_REGULATED_ENTITY_CONTRACT, now)
            except DomainError as err:
                raise FinanceGateClosed(
                    "Cannot enable live Finance flag without signed regulated entity "
                    f"contract: {err}"
                ) from err

        key = FeatureFlagKey(region=req.region, category=req.category, channel=req.channel)
        entry = FeatureFlagEntry(
            key=key,
            enabled=req.enabled,
            updated_by=req.actor_id,
            reason=req.reason,
            updated_at=now,
        )
        self.feature_flags[key] = entry
        return entry.model_copy(deep=True)

    def record_approval(self, req: RecordApprovalRequest, now: datetime) -> CounselApprovalRecord:
        record = CounselApprovalRecord(
            approval_id=uuid.uuid4(),
            gate_key=req.gate_key,
            status=req.status,
            approver_name=req.approver_name,
            approver_role=req.approver_role,
            document_ref=req.document_ref,
            signed_at=now if req.status == ApprovalStatus.APPROVED else None,
            expires_at=req.expires_at,
            notes=req.notes,
        )
        self.approvals[req.gate_key] = record
        if req.gate_key == GateKey.TRADEMARK_AND_DOMAIN_CLEARANCE:
            self.tenant.trademark_clearance_approved = req.status == ApprovalStatus.APPROVED
        return record.model_copy(deep=True)

    def revoke_partner(self, partner_id: str, reason: str) -> PartnerApprovalRecord:
        partner = self.partners.get(partner_id)
        if partner is None:
            raise NotFound(f"Partner '{partner_id}' not found")
        partner.status = ApprovalStatus.REVOKED
        partner.revoked_reason = reason
        return partner.model_copy(deep=True)

    def check_pilot_onboarding_readiness(self, now: datetime) -> tuple[str, str, str, str]:
        """Validate all non-lending pilot prerequisites are archived and active."""
        dpdp = self.is_approval_active(GateKey.PILOT_DPDP_NOTICES, now)
        labour = self.is_approval_active(GateKey.LOCAL_LABOUR_TERMS, now)
        sarvam = self.is_partner_active(SARVAM_PARTNER_ID, PartnerKind.AI_PROCESSOR, now)
        cloud = self.is_partner_active(INDIA_CLOUD_PARTNER_ID, PartnerKind.CLOUD_HOSTING, now)

        if not cloud.hosting_region.startswith("ap-south") and "india" not in cloud.hosting_region:
            raise ComplianceGateClosed(
                "INDIA_CLOUD_REGION",
                f"Cloud hosting region '{cloud.hosting_region}' is not an approved India region",
            )

        return (
            dpdp.document_ref,
            labour.document_ref,
            sarvam.dpa_document_ref or "",
            cloud.dpa_document_ref or "",
        )

    def update_tenant_branding(
        self, new_config: TenantBrandingConfig, now: datetime
    ) -> TenantBrandingConfig:
        """Public "KhetRaah" brand or store listing requires active trademark/domain clearance."""
        new_config = new_config.model_copy(deep=True)
        uses_public_brand = "khetraah" in new_config.tenant_brand_name.lower()
        requests_public_release = (
            not new_config.invite_only
            or new_config.public_store_listing_enabled
            or uses_public_brand
        )

        if requests_public_release:
            try:
                self.is_approval_active(GateKey.TRADEMARK_AND_DOMAIN_CLEARANCE, now)
            except DomainError as err:
                raise ComplianceGateClosed(
                    "TRADEMARK_AND_DOMAIN_CLEARANCE",
                    "Public KhetRaah branding, open marketing, and app-store listings are "
                    "blocked until trademark and domain clearance is approved.",
                ) from err
            new_config.trademark_clearance_approved = True
        else:
            try:
                self.is_approval_active(GateKey.TRADEMARK_AND_DOMAIN_CLEARANCE, now)
                new_config.trademark_clearance_approved = True
            except DomainError:
                new_config.trademark_clearance_approved = False

        self.tenant = new_config.model_copy(deep=True)
        return new_config

    # --- AI policy guard -------------------------------------------------------------

    @staticmethod
    def evaluate_ai_action_policy(req: AiActionCheckRequest) -> AiActionCheckResponse:
        """AI models may never make automated wage, lending or access decisions, nor promise
        erasure from external third parties. Everything else is proposal-only."""
        blocked = {
            AiProposedActionKind.AUTOMATED_WAGE_DECISION: (
                "AI models are prohibited from making automated wage decisions."
            ),
            AiProposedActionKind.AUTOMATED_LENDING_DECISION: (
                "AI models are prohibited from making automated lending or underwriting decisions."
            ),
            AiProposedActionKind.AUTOMATED_ACCESS_DECISION: (
                "AI models are prohibited from making automated user or provider access decisions."
            ),
            AiProposedActionKind.PROMISE_EXTERNAL_ERASURE: (
                "AI models are prohibited from promising data erasure from external third parties."
            ),
        }
        if req.action in blocked:
            raise AiPolicyBlocked(blocked[req.action])
        return AiActionCheckResponse(
            allowed=True,
            proposal_only=True,
            reason=(
                f"Proposal-only action {req.action.pascal} by model '{req.actor_model_id}' "
                "permitted; business writes require explicit user confirmation."
            ),
        )
