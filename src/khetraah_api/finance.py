"""Hard-closed finance gate (FIN-01..FIN-07) and truthful non-lending fallbacks."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from .compliance import ComplianceRegistry
from .contracts import (
    I64_MAX,
    I64_MIN,
    Channel,
    FinanceChecklistResponse,
    FinanceGateContext,
    GateKey,
    HypotheticalEstimateRequest,
    HypotheticalEstimateResponse,
    ManualHandoffReceipt,
    ManualHandoffRequest,
    PartnerKind,
    ServiceCategory,
)
from .errors import DomainError, FinanceGateClosed, ForbiddenCredentialField, ValidationFailed

PROHIBITED_CREDENTIAL_TOKENS: tuple[str, ...] = (
    "pin",
    "upi_pin",
    "otp",
    "aadhaar",
    "aadhar",
    "cvv",
    "bank_password",
    "netbanking_password",
    "card_number",
    "mpin",
)


def reject_financial_credentials(value: Any) -> None:
    """Scan JSON object keys (recursively) to prevent any collection of financial credentials."""
    if isinstance(value, dict):
        # Iterate keys in sorted order so the reported field is deterministic.
        for key in sorted(value.keys(), key=str):
            lower_key = str(key).lower()
            for token in PROHIBITED_CREDENTIAL_TOKENS:
                if token in lower_key:
                    raise ForbiddenCredentialField(str(key))
            reject_financial_credentials(value[key])
    elif isinstance(value, list):
        for item in value:
            reject_financial_credentials(item)


def reject_financial_credentials_in_text(field_name: str, text: str) -> None:
    lower = text.lower()
    for token in PROHIBITED_CREDENTIAL_TOKENS:
        if f"{token}:" in lower or f"{token}=" in lower:
            raise ForbiddenCredentialField(f"{field_name} ({token})")


def enforce_live_finance_gate(
    registry: ComplianceRegistry,
    ctx: FinanceGateContext,
    requirement_id: str,
    now: datetime,
) -> None:
    """Hard-closed guard enforced on ALL live lender endpoints (FIN-01 through FIN-07)."""
    # 1. Region/category/channel feature flag must be explicitly enabled.
    if not registry.is_feature_enabled(ctx.region, ServiceCategory.FINANCE, ctx.channel):
        raise FinanceGateClosed(
            f"{requirement_id} blocked: live finance feature flag is hard-closed for "
            f"region='{ctx.region}', channel={ctx.channel.pascal}."
        )

    # 2. Written RBI Digital Lending Directions 2025 counsel signoff must be active.
    # 3. Signed regulated entity (lender) contract must be active.
    for gate in (GateKey.RBI_LENDING_COUNSEL, GateKey.RBI_REGULATED_ENTITY_CONTRACT):
        try:
            registry.is_approval_active(gate, now)
        except DomainError as err:
            raise FinanceGateClosed(f"{requirement_id} blocked: {err}") from err

    # 4. Named regulated lender partner must be active, approved and unrevoked.
    try:
        registry.is_partner_active(ctx.partner_id, PartnerKind.REGULATED_LENDER, now)
    except DomainError as err:
        raise FinanceGateClosed(f"{requirement_id} blocked: {err}") from err


def build_educational_checklist(
    registry: ComplianceRegistry,
    region: str,
    channel: Channel,
    now: datetime,
) -> FinanceChecklistResponse:
    """FIN-02: truthful educational eligibility checklist."""
    live_enabled = registry.is_feature_enabled(region, ServiceCategory.FINANCE, channel)
    if live_enabled:
        for gate in (GateKey.RBI_LENDING_COUNSEL, GateKey.RBI_REGULATED_ENTITY_CONTRACT):
            try:
                registry.is_approval_active(gate, now)
            except DomainError:
                live_enabled = False
                break

    return FinanceChecklistResponse(
        finance_gate_status="LIVE_ENABLED" if live_enabled else "NO_OUTBOUND_REFERRAL",
        outbound_referral_enabled=live_enabled,
        educational_checklist=[
            "Official WDRA-registered warehouse deposit and verified e-NWR receipt reference (a photo alone is not a verified receipt).",
            "Identity and KYC verification are completed directly with the RBI-regulated lender — never share OTP, PIN, or Aadhaar copies in chat.",
            "Review the lender's Key Fact Statement (KFS), APR, fees, and repayment schedule directly before signing any loan agreement.",
        ],
        borrower_rights_notices=[
            "This platform is not a lender, does not underwrite or approve loans, and does not collect lending fees.",
            "Storage intake is independent of credit; you are never required to apply for a loan to use warehouse services.",
        ],
        official_manual_pathway=(
            "Use the manual handoff receipt marked NOT_SUBMITTED to approach your local bank "
            "branch or WDRA-affiliated regulated lender directly."
        ),
    )


def calculate_hypothetical_estimate(
    req: HypotheticalEstimateRequest,
) -> HypotheticalEstimateResponse:
    """FIN-02: deterministic integer-paise hypothetical calculator (never an offer)."""
    if req.declared_value_paise <= 0:
        raise ValidationFailed("declared_value_paise must be positive")
    if req.indicative_ltv_percent == 0 or req.indicative_ltv_percent > 80:
        raise ValidationFailed("indicative_ltv_percent must be between 1 and 80")
    if req.tenure_days == 0 or req.tenure_days > 365:
        raise ValidationFailed("tenure_days must be between 1 and 365")

    # All operands are non-negative, so floor division is exact truncation.
    principal = (req.declared_value_paise * req.indicative_ltv_percent) // 100
    # Simple indicative interest: principal * (bps / 10_000) * (tenure_days / 365)
    interest = (principal * req.indicative_annual_rate_bps * req.tenure_days) // (10_000 * 365)
    total = principal + interest
    if not (I64_MIN <= total <= I64_MAX):
        raise ValidationFailed("indicative_annual_rate_bps produces an out-of-range estimate")

    return HypotheticalEstimateResponse(
        is_hypothetical=True,
        is_live_offer=False,
        outbound_referral_sent=False,
        commodity=req.commodity,
        declared_value_paise=req.declared_value_paise,
        indicative_principal_paise=principal,
        indicative_interest_paise=interest,
        indicative_total_repayable_paise=total,
        tenure_days=req.tenure_days,
        disclaimer=(
            "HYPOTHETICAL ESTIMATE ONLY — NOT A LIVE LENDER OFFER, UNDERWRITING, OR APPROVAL. "
            "Live lender referrals are disabled (NO_OUTBOUND_REFERRAL)."
        ),
    )


def create_manual_handoff_receipt(req: ManualHandoffRequest, now: datetime) -> ManualHandoffReceipt:
    """FIN-02: manual handoff receipt explicitly marked NOT_SUBMITTED."""
    if not req.commodity.strip():
        raise ValidationFailed("commodity is required")
    if req.notes is not None:
        reject_financial_credentials_in_text("notes", req.notes)
    if req.warehouse_receipt_ref is not None:
        reject_financial_credentials_in_text("warehouse_receipt_ref", req.warehouse_receipt_ref)

    return ManualHandoffReceipt(
        handoff_id=uuid.uuid4(),
        submission_status="NOT_SUBMITTED",
        outbound_referral_sent=False,
        lender_approval_claimed=False,
        funds_handled_by_platform=False,
        warehouse_receipt_ref=req.warehouse_receipt_ref,
        commodity=req.commodity,
        next_manual_steps=[
            "No application or personal data has been transmitted to any lender.",
            "Take your official warehouse receipt reference to your chosen RBI-regulated bank or NBFC branch.",
            "Complete KYC and review the official Key Fact Statement (KFS) directly with the lender.",
        ],
        disclaimer=(
            "MANUAL HANDOFF ONLY — NOT SUBMITTED TO ANY LENDER. This receipt does not "
            "constitute a loan application or approval."
        ),
        created_at=now,
    )
