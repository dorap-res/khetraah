"""DPDP consent ledger, legal holds, retention policy and deletion propagation."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta

from .contracts import (
    ConsentRecord,
    ConsentStatus,
    CreateLegalHoldRequest,
    DataDeletionRequest,
    DataExportBundle,
    DataExportRequest,
    DeletionPropagationReport,
    DpdpRetentionPolicy,
    GrantConsentRequest,
    LegalHoldRecord,
    LegalHoldSummary,
    ReleaseLegalHoldRequest,
    StoredArtifact,
    StoredArtifactKind,
    UpdateRetentionPolicyRequest,
    WithdrawConsentRequest,
    WithdrawConsentResponse,
)
from .errors import NotFound, PrivacyViolation, ValidationFailed
from .timeutil import display_dt


class PrivacyEngine:
    def __init__(self, initial_policy: DpdpRetentionPolicy) -> None:
        self.retention_policy = initial_policy
        self.consents: dict[uuid.UUID, ConsentRecord] = {}
        self.legal_holds: dict[uuid.UUID, LegalHoldRecord] = {}
        # Explicit subsystems for deterministic deletion propagation.
        self.object_storage: dict[str, StoredArtifact] = {}
        self.search_index: dict[str, StoredArtifact] = {}
        self.cache_store: dict[str, StoredArtifact] = {}

    @staticmethod
    def default_policy(now: datetime) -> DpdpRetentionPolicy:
        """Counsel-reviewed defaults: 30-day raw media/drafts, 180-day transcripts."""
        return DpdpRetentionPolicy(
            policy_version=1,
            raw_media_days=30,
            unverified_drafts_days=30,
            transcripts_days=180,
            ai_checkpoint_ttl_hours=24,
            audit_and_financial_days=2555,
            updated_by="counsel_dpdp_baseline",
            reason="MeitY DPDP Rules 2025 counsel-reviewed pilot retention baseline",
            updated_at=now,
        )

    # --- Retention policy ------------------------------------------------------------

    def update_retention_policy(
        self, req: UpdateRetentionPolicyRequest, now: datetime
    ) -> DpdpRetentionPolicy:
        if (
            req.raw_media_days == 0
            or req.unverified_drafts_days == 0
            or req.transcripts_days == 0
            or req.ai_checkpoint_ttl_hours == 0
            or req.audit_and_financial_days == 0
        ):
            raise ValidationFailed("All DPDP retention durations must be greater than zero")
        if not req.reason.strip():
            raise ValidationFailed("A reason is required to update DPDP retention policy")

        self.retention_policy = DpdpRetentionPolicy(
            policy_version=self.retention_policy.policy_version + 1,
            raw_media_days=req.raw_media_days,
            unverified_drafts_days=req.unverified_drafts_days,
            transcripts_days=req.transcripts_days,
            ai_checkpoint_ttl_hours=req.ai_checkpoint_ttl_hours,
            audit_and_financial_days=req.audit_and_financial_days,
            updated_by=req.actor_id,
            reason=req.reason,
            updated_at=now,
        )
        return self.retention_policy.model_copy(deep=True)

    # --- Consent ---------------------------------------------------------------------

    def grant_consent(self, req: GrantConsentRequest, now: datetime) -> ConsentRecord:
        if not req.subject_id.strip() or not req.purpose.strip() or not req.recipient.strip():
            raise ValidationFailed("subject_id, purpose, and recipient are required")
        if not req.field_scope:
            raise ValidationFailed("field_scope must specify at least one minimal data field")
        if req.ttl_days == 0:
            raise ValidationFailed("ttl_days must be greater than zero")
        try:
            expires_at = now + timedelta(days=req.ttl_days)
        except OverflowError as err:
            raise ValidationFailed("ttl_days is too large") from err

        record = ConsentRecord(
            consent_id=uuid.uuid4(),
            subject_id=req.subject_id,
            actor_id=req.actor_id,
            purpose=req.purpose,
            recipient=req.recipient,
            field_scope=list(req.field_scope),
            policy_version=req.policy_version,
            locale=req.locale,
            status=ConsentStatus.ACTIVE,
            granted_at=now,
            expires_at=expires_at,
            withdrawn_at=None,
            withdrawal_reason=None,
        )
        self.consents[record.consent_id] = record
        return record.model_copy(deep=True)

    def verify_sharing_consent(
        self,
        consent_id: uuid.UUID,
        subject_id: str,
        expected_purpose: str,
        now: datetime,
    ) -> ConsentRecord:
        """Return the consent if it is active, unexpired and matches subject and purpose."""
        consent = self.consents.get(consent_id)
        if consent is None:
            raise PrivacyViolation(
                "CONSENT_NOT_FOUND", "No valid consent record found for this action"
            )
        if consent.subject_id != subject_id:
            raise PrivacyViolation(
                "CONSENT_SUBJECT_MISMATCH", "Consent belongs to a different subject"
            )
        if consent.purpose != expected_purpose:
            raise PrivacyViolation(
                "CONSENT_PURPOSE_MISMATCH",
                f"Consent purpose '{consent.purpose}' does not authorize '{expected_purpose}'",
            )
        if consent.status == ConsentStatus.WITHDRAWN:
            raise PrivacyViolation(
                "CONSENT_WITHDRAWN",
                "Consent has been withdrawn; new sharing is immediately blocked",
            )
        if consent.expires_at <= now:
            raise PrivacyViolation(
                "CONSENT_EXPIRED", f"Consent expired at {display_dt(consent.expires_at)}"
            )
        return consent

    def find_active_consent(
        self, subject_id: str, purpose: str, now: datetime
    ) -> ConsentRecord | None:
        """Most recently granted consent that would pass ``verify_sharing_consent``."""
        candidates = [
            c
            for c in self.consents.values()
            if c.subject_id == subject_id
            and c.purpose == purpose
            and c.status == ConsentStatus.ACTIVE
            and c.expires_at > now
        ]
        if not candidates:
            return None
        return max(candidates, key=lambda c: c.granted_at)

    def withdraw_consent(
        self, consent_id: uuid.UUID, req: WithdrawConsentRequest, now: datetime
    ) -> WithdrawConsentResponse:
        consent = self.consents.get(consent_id)
        if consent is None:
            raise NotFound(f"Consent {consent_id} not found")
        consent.status = ConsentStatus.WITHDRAWN
        consent.withdrawn_at = now
        consent.withdrawal_reason = req.reason

        active_holds = self.active_legal_holds_for_subject(consent.subject_id)
        if not active_holds:
            notice = (
                "Your consent has been withdrawn. All future third-party data sharing for this "
                "purpose is immediately blocked. A partner stop-sharing notice has been queued; "
                "we cannot guarantee erasure of copies already held by external third parties."
            )
        else:
            notice = (
                "Your consent has been withdrawn and all future third-party sharing is "
                f"immediately blocked. {len(active_holds)} active statutory/dispute legal "
                "hold(s) remain preserved as required by law."
            )

        return WithdrawConsentResponse(
            consent=consent.model_copy(deep=True),
            future_sharing_blocked=True,
            partner_notification_queued=True,
            external_erasure_promised=False,
            active_legal_holds=active_holds,
            rights_event_id=uuid.uuid4(),
            plain_language_notice=notice,
        )

    # --- Legal holds -----------------------------------------------------------------

    def place_legal_hold(self, req: CreateLegalHoldRequest, now: datetime) -> LegalHoldRecord:
        if (
            not req.subject_id.strip()
            or not req.resource_scope.strip()
            or not req.plain_language_explanation.strip()
        ):
            raise ValidationFailed(
                "subject_id, resource_scope, and plain_language_explanation are required"
            )

        hold = LegalHoldRecord(
            hold_id=uuid.uuid4(),
            subject_id=req.subject_id,
            resource_scope=req.resource_scope,
            legal_basis=req.legal_basis,
            plain_language_explanation=req.plain_language_explanation,
            active=True,
            placed_by=req.actor_id,
            placed_at=now,
            released_by=None,
            released_at=None,
        )
        self.legal_holds[hold.hold_id] = hold
        return hold.model_copy(deep=True)

    def release_legal_hold(
        self, hold_id: uuid.UUID, req: ReleaseLegalHoldRequest, now: datetime
    ) -> LegalHoldRecord:
        hold = self.legal_holds.get(hold_id)
        if hold is None:
            raise NotFound(f"Legal hold {hold_id} not found")
        hold.active = False
        hold.released_by = req.actor_id
        hold.released_at = now
        return hold.model_copy(deep=True)

    def active_legal_holds_for_subject(self, subject_id: str) -> list[LegalHoldSummary]:
        return [
            LegalHoldSummary(
                hold_id=h.hold_id,
                resource_scope=h.resource_scope,
                legal_basis=h.legal_basis,
                plain_language_explanation=h.plain_language_explanation,
            )
            for h in self.legal_holds.values()
            if h.active and h.subject_id == subject_id
        ]

    def _is_under_legal_hold(self, artifact: StoredArtifact) -> bool:
        return any(
            h.active
            and h.subject_id == artifact.subject_id
            and (h.resource_scope == "*" or h.resource_scope == artifact.resource_scope)
            for h in self.legal_holds.values()
        )

    # --- Artifact lifecycle ------------------------------------------------------------

    def store_artifact(self, artifact: StoredArtifact) -> None:
        """Register an artifact across object storage, search index and cache."""
        kind = artifact.kind
        if kind != StoredArtifactKind.TRANSCRIPT:
            self.object_storage[artifact.artifact_id] = artifact.model_copy(deep=True)
        if kind in (StoredArtifactKind.UNVERIFIED_DRAFT, StoredArtifactKind.TRANSCRIPT):
            self.search_index[artifact.artifact_id] = artifact.model_copy(deep=True)
        if kind != StoredArtifactKind.AUDIT_OR_FINANCIAL:
            self.cache_store[artifact.artifact_id] = artifact.model_copy(deep=True)

    def _purge_store(
        self,
        store: dict[str, StoredArtifact],
        subject_id: str,
        preserve_audit_or_financial: bool,
        preserved: set[str],
    ) -> list[str]:
        matching = [a.artifact_id for a in store.values() if a.subject_id == subject_id]
        purged: list[str] = []
        for artifact_id in matching:
            artifact = store.get(artifact_id)
            if artifact is None:
                continue
            if self._is_under_legal_hold(artifact) or (
                preserve_audit_or_financial
                and artifact.kind == StoredArtifactKind.AUDIT_OR_FINANCIAL
            ):
                preserved.add(artifact_id)
            else:
                del store[artifact_id]
                purged.append(artifact_id)
        purged.sort()
        return purged

    def execute_deletion(self, req: DataDeletionRequest) -> DeletionPropagationReport:
        """Propagate deletion across object storage, search index and cache while preserving
        records covered by active legal holds (with plain-language explanation)."""
        active_holds = self.active_legal_holds_for_subject(req.subject_id)
        preserved: set[str] = set()

        purged_object = self._purge_store(self.object_storage, req.subject_id, True, preserved)
        purged_index = self._purge_store(self.search_index, req.subject_id, False, preserved)
        purged_cache = self._purge_store(self.cache_store, req.subject_id, False, preserved)
        preserved_ids = sorted(preserved)

        if not preserved_ids:
            summary = (
                "Eligible recordings, drafts, and transcripts were purged across object storage "
                f"({len(purged_object)}), search index ({len(purged_index)}), and cache "
                f"({len(purged_cache)}) under active retention policy "
                f"v{self.retention_policy.policy_version}."
            )
        else:
            summary = (
                f"Eligible items were purged across object storage ({len(purged_object)}), "
                f"search index ({len(purged_index)}), and cache ({len(purged_cache)}). "
                f"{len(preserved_ids)} item(s) were preserved due to active statutory/dispute "
                "legal holds or mandatory audit retention; see legal hold details for "
                "plain-language explanation."
            )

        return DeletionPropagationReport(
            rights_case_id=uuid.uuid4(),
            subject_id=req.subject_id,
            purged_object_storage_ids=purged_object,
            purged_search_index_ids=purged_index,
            purged_cache_ids=purged_cache,
            preserved_under_legal_hold_ids=preserved_ids,
            active_legal_holds=active_holds,
            external_erasure_promised=False,
            active_retention_policy=self.retention_policy.model_copy(deep=True),
            plain_language_summary=summary,
        )

    def export_subject_data(self, req: DataExportRequest, now: datetime) -> DataExportBundle:
        consents = [
            c.model_copy(deep=True)
            for c in self.consents.values()
            if c.subject_id == req.subject_id
        ]
        seen: set[str] = set()
        artifacts: list[StoredArtifact] = []
        for store in (self.object_storage, self.search_index, self.cache_store):
            for artifact in store.values():
                if artifact.subject_id == req.subject_id and artifact.artifact_id not in seen:
                    seen.add(artifact.artifact_id)
                    artifacts.append(artifact.model_copy(deep=True))

        return DataExportBundle(
            export_id=uuid.uuid4(),
            subject_id=req.subject_id,
            generated_at=now,
            expires_at=now + timedelta(hours=24),
            consents=consents,
            artifacts=artifacts,
            active_legal_holds=self.active_legal_holds_for_subject(req.subject_id),
            retention_policy=self.retention_policy.model_copy(deep=True),
        )
