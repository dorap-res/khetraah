use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;

use contracts::ai::{Intent, Interpretation, ProposalOnlyTrue, ProposedEdge, Slot};
use contracts::common::{
    CursorPage, CursorPageQuery, DecimalString, FieldError, ProblemDetails, UuidV7,
};
use contracts::domain::{DecisionGate, QuoteLine};
use contracts::enums::{
    BookingState, DecisionGateScope, DependencyKind, DependencySource, IntentAction, QuantityUnit,
    QuoteLineKind, RiskOverlay, SeedLookupState, SkillDomain, SlotProvenance, SoilReportState,
};
use contracts::golden::GoldenScenario;
use contracts::jcs::compute_request_sha256;
use contracts::openapi::openapi_document;
use schemars::schema_for;
use serde_json::{json, Value};

fn round_trip<T>(val: &T) -> T
where
    T: serde::Serialize + serde::de::DeserializeOwned + PartialEq + std::fmt::Debug,
{
    let encoded = serde_json::to_string(val).expect("serialize");
    let decoded: T = serde_json::from_str(&encoded).expect("deserialize");
    assert_eq!(val, &decoded);
    decoded
}

#[test]
fn canonical_enums_round_trip_and_resolve_conflicts() {
    let booking_states = [
        (BookingState::Quoted, "QUOTED"),
        (BookingState::Held, "HELD"),
        (BookingState::AwaitingProvider, "AWAITING_PROVIDER"),
        (BookingState::Confirmed, "CONFIRMED"),
        (BookingState::Expired, "EXPIRED"),
        (BookingState::Declined, "DECLINED"),
        (BookingState::RevisionPending, "REVISION_PENDING"),
        (BookingState::InService, "IN_SERVICE"),
        (BookingState::CompletionPending, "COMPLETION_PENDING"),
        (BookingState::Completed, "COMPLETED"),
        (BookingState::Cancelled, "CANCELLED"),
        (BookingState::Disputed, "DISPUTED"),
    ];
    for (variant, expected) in booking_states {
        assert_eq!(serde_json::to_value(variant).unwrap(), json!(expected));
        round_trip(&variant);
    }
    assert!(serde_json::from_value::<BookingState>(json!("AWAIT_PROVIDER")).is_err());

    let seed_states = [
        (SeedLookupState::Extracted, "EXTRACTED"),
        (SeedLookupState::LookupPending, "LOOKUP_PENDING"),
        (SeedLookupState::MatchFound, "MATCH_FOUND"),
        (SeedLookupState::Mismatch, "MISMATCH"),
        (SeedLookupState::NoRecordInSource, "NO_RECORD_IN_SOURCE"),
        (SeedLookupState::SourceUnavailable, "SOURCE_UNAVAILABLE"),
        (SeedLookupState::Unreadable, "UNREADABLE"),
        (SeedLookupState::ReviewPending, "REVIEW_PENDING"),
    ];
    for (variant, expected) in seed_states {
        assert_eq!(serde_json::to_value(variant).unwrap(), json!(expected));
        round_trip(&variant);
    }
    assert!(serde_json::from_value::<SeedLookupState>(json!("NO_RECORD")).is_err());

    let soil_states = [
        (SoilReportState::Uploaded, "UPLOADED"),
        (SoilReportState::Scanned, "SCANNED"),
        (SoilReportState::Extracted, "EXTRACTED"),
        (SoilReportState::Failed, "FAILED"),
        (SoilReportState::NeedsCorrection, "NEEDS_CORRECTION"),
        (SoilReportState::ReviewPending, "REVIEW_PENDING"),
        (SoilReportState::Approved, "APPROVED"),
        (SoilReportState::Incomplete, "INCOMPLETE"),
        (SoilReportState::Rejected, "REJECTED"),
    ];
    for (variant, expected) in soil_states {
        assert_eq!(serde_json::to_value(variant).unwrap(), json!(expected));
        round_trip(&variant);
    }

    let risk_overlays = [
        (RiskOverlay::None, "NONE"),
        (RiskOverlay::SupplyRisk, "SUPPLY_RISK"),
        (RiskOverlay::PredecessorRisk, "PREDECESSOR_RISK"),
        (RiskOverlay::SourceStale, "SOURCE_STALE"),
        (RiskOverlay::SourceUncertain, "SOURCE_UNCERTAIN"),
        (RiskOverlay::UnknownEnd, "UNKNOWN_END"),
        (RiskOverlay::DeadlineRisk, "DEADLINE_RISK"),
        (RiskOverlay::BudgetRisk, "BUDGET_RISK"),
        (RiskOverlay::SafetyReview, "SAFETY_REVIEW"),
    ];
    for (variant, expected) in risk_overlays {
        assert_eq!(serde_json::to_value(variant).unwrap(), json!(expected));
        round_trip(&variant);
    }
}

#[test]
fn quote_line_and_decision_gate_round_trip() {
    let line = QuoteLine {
        kind: QuoteLineKind::Equipment,
        label: "Equipment + operator".to_string(),
        rate_paise: Some(117500),
        quantity: Some(DecimalString::new("2").unwrap()),
        basis: Some(QuantityUnit::Hour),
        amount_paise: 235000,
    };
    round_trip(&line);

    // Reject float quantity
    let float_line = json!({
        "kind": "EQUIPMENT",
        "label": "Equipment + operator",
        "rate_paise": 117500,
        "quantity": 2.0,
        "basis": "hour",
        "amount_paise": 235000
    });
    assert!(serde_json::from_value::<QuoteLine>(float_line).is_err());

    let gate = DecisionGate {
        required_evidence_task: "task_soil".to_string(),
        blocks_decision: "INPUT_PURCHASE_DECISION".to_string(),
        source: DependencySource::FarmerConfirmed,
        scope: DecisionGateScope::OutsideWorkTaskDag,
    };
    round_trip(&gate);
}

#[test]
fn interpretation_contract_round_trip_and_strict_guards() {
    let payload = Interpretation {
        request_id: UuidV7::now(),
        language: "mr-IN".to_string(),
        intents: vec![
            Intent {
                skill: SkillDomain::Machine,
                action: IntentAction::CreateDraft,
                operation: Some("ROTAVATOR".to_string()),
                slots: vec![
                    Slot {
                        key: "plot_ref".to_string(),
                        literal: Some("East field".to_string()),
                        normalized: Some("east_field_demo".to_string()),
                        unit: None,
                        provenance: SlotProvenance::Asr,
                        needs_confirmation: false,
                        evidence_ref: None,
                    },
                    Slot {
                        key: "area".to_string(),
                        literal: Some("2 acre".to_string()),
                        normalized: Some("2".to_string()),
                        unit: Some(QuantityUnit::Acre),
                        provenance: SlotProvenance::Asr,
                        needs_confirmation: false,
                        evidence_ref: None,
                    },
                ],
                uncertain_fields: vec!["date".to_string(), "duration".to_string()],
            },
            Intent {
                skill: SkillDomain::Labour,
                action: IntentAction::CreateDraft,
                operation: Some("MANUAL_CLEANUP".to_string()),
                slots: vec![Slot {
                    key: "requested_day".to_string(),
                    literal: Some("Saturday".to_string()),
                    normalized: None,
                    unit: None,
                    provenance: SlotProvenance::Asr,
                    needs_confirmation: true,
                    evidence_ref: None,
                }],
                uncertain_fields: vec!["shift".to_string(), "count".to_string()],
            },
        ],
        proposed_edges: vec![ProposedEdge {
            predecessor: "task_machine".to_string(),
            successor: "task_labour".to_string(),
            kind: DependencyKind::Required,
            source: DependencySource::UserConfirmationRequired,
        }],
        missing_fields: vec!["date".to_string(), "worker_count".to_string()],
        clarification_question: Some("Which Friday date and how many workers?".to_string()),
        evidence_refs: vec!["med_demo_001".to_string()],
        risk_flags: vec![RiskOverlay::None],
        needs_review: false,
        model_id: "sarvam-105b-v2".to_string(),
        prompt_version: "intake-v2.0".to_string(),
        proposal_only: ProposalOnlyTrue,
    };
    round_trip(&payload);

    // Reject unknown fields (deny_unknown_fields)
    let mut with_extra = serde_json::to_value(&payload).unwrap();
    with_extra["unexpected_field"] = json!("nope");
    assert!(serde_json::from_value::<Interpretation>(with_extra).is_err());

    // Reject proposal_only = false
    let mut not_proposal = serde_json::to_value(&payload).unwrap();
    not_proposal["proposal_only"] = json!(false);
    assert!(serde_json::from_value::<Interpretation>(not_proposal).is_err());

    // Reject UUIDv4 (must be UUIDv7)
    let mut wrong_uuid = serde_json::to_value(&payload).unwrap();
    wrong_uuid["request_id"] = json!("550e8400-e29b-41d4-a716-446655440000");
    assert!(serde_json::from_value::<Interpretation>(wrong_uuid).is_err());
}

#[test]
fn problem_details_and_cursor_pagination_round_trip() {
    let err = ProblemDetails {
        r#type: "https://api.example.invalid/problems/slot-conflict".to_string(),
        title: "Availability changed".to_string(),
        status: 409,
        code: "SLOT_CONFLICT".to_string(),
        detail: "The requested interval is no longer available. Review another option.".to_string(),
        trace_id: "tr_demo".to_string(),
        retryable: false,
        retry_after: Some(30),
        next: Some("REFRESH_OPTIONS".to_string()),
        field_errors: vec![FieldError {
            field: "window".to_string(),
            code: "OVERLAP".to_string(),
            message: "Overlaps an active claim".to_string(),
        }],
    };
    round_trip(&err);

    let q_valid = CursorPageQuery {
        cursor: None,
        limit: 100,
    };
    assert!(q_valid.validate().is_ok());
    let q_over = CursorPageQuery {
        cursor: None,
        limit: 101,
    };
    assert!(q_over.validate().is_err());
    assert_eq!(q_over.effective_limit(), 100);

    let page = CursorPage::new(
        vec!["a".to_string(), "b".to_string()],
        Some("c2".into()),
        20,
    )
    .expect("valid page");
    assert!(page.has_more);
    round_trip(&page);
}

#[test]
fn openapi_31_covers_all_22_endpoint_groups_and_forbids_generic_patch_status() {
    let doc = openapi_document();
    let json_doc = serde_json::to_value(&doc).unwrap();
    assert_eq!(json_doc["openapi"], json!("3.1.0"));

    let paths = json_doc["paths"].as_object().expect("paths object");
    let mut tags = BTreeSet::new();

    for (path, methods) in paths {
        let obj = methods.as_object().unwrap();
        // Guardrail: no generic PATCH on bookings or plans
        if path.contains("/bookings") || path.contains("/plans") {
            assert!(
                !obj.contains_key("patch"),
                "forbidden PATCH method on {}",
                path
            );
        }
        for op in obj.values() {
            if let Some(op_tags) = op.get("tags").and_then(|t| t.as_array()) {
                for tag in op_tags {
                    if let Some(s) = tag.as_str() {
                        tags.insert(s.to_string());
                    }
                }
            }
        }
    }

    assert_eq!(
        tags.len(),
        22,
        "expected all 22 endpoint groups tagged in OpenAPI, found: {:?}",
        tags
    );
}

#[test]
fn golden_scenario_kr001_validates_against_schema_and_all_9_steps() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf();
    let raw = fs::read_to_string(root.join("KhetRaah_Golden_Scenario_KR-001.json")).unwrap();
    let value: Value = serde_json::from_str(&raw).unwrap();

    let schema = serde_json::to_value(schema_for!(GoldenScenario)).unwrap();
    let validator = jsonschema::validator_for(&schema).unwrap();
    let errors: Vec<String> = validator
        .iter_errors(&value)
        .map(|e| format!("{} at {}", e, e.instance_path))
        .collect();
    assert!(errors.is_empty(), "schema errors: {:?}", errors);

    let scenario: GoldenScenario = serde_json::from_value(value).unwrap();
    scenario.validate_invariants().unwrap();
    assert_eq!(scenario.assertions.len(), 9);
    assert_eq!(scenario.decision_gates.len(), 1);
    assert_eq!(
        scenario.decision_gates[0].required_evidence_task,
        "task_soil"
    );

    // Verify deterministic JCS request hashing on golden scenario
    let h1 = compute_request_sha256(&scenario).unwrap();
    let h2 = compute_request_sha256(&scenario).unwrap();
    assert_eq!(h1, h2);
    assert_eq!(h1.len(), 64);
}
