use std::fs;
use std::path::{Path, PathBuf};

use contracts::ai::Interpretation;
use contracts::common::{CanonicalEventEnvelope, ProblemDetails};
use contracts::domain::{DecisionGate, PlanResponse, QuoteLine, QuoteSnapshot};
use contracts::golden::GoldenScenario;
use contracts::openapi::openapi_document;
use schemars::{schema_for, JsonSchema};
use serde_json::Value;

fn write_json(path: &Path, value: &Value) -> Result<(), Box<dyn std::error::Error>> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let formatted = format!("{}\n", serde_json::to_string_pretty(value)?);
    fs::write(path, formatted)?;
    Ok(())
}

fn export_schema<T: JsonSchema>(
    dir: &Path,
    filename: &str,
) -> Result<Value, Box<dyn std::error::Error>> {
    let schema = schema_for!(T);
    let value = serde_json::to_value(&schema)?;
    write_json(&dir.join(filename), &value)?;
    Ok(value)
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(|p| p.parent())
        .ok_or("unable to locate workspace root")?
        .to_path_buf();

    let openapi_dir = root.join("contracts/openapi");
    let schemas_dir = root.join("contracts/schemas");

    // 1. Export OpenAPI 3.1.0
    let openapi = openapi_document();
    let openapi_value = serde_json::to_value(&openapi)?;
    write_json(&openapi_dir.join("openapi.json"), &openapi_value)?;
    println!(
        "Exported OpenAPI {} to {}",
        openapi_value["openapi"].as_str().unwrap_or("unknown"),
        openapi_dir.join("openapi.json").display()
    );

    // 2. Export JSON Schemas via schemars
    export_schema::<Interpretation>(&schemas_dir, "interpretation.schema.json")?;
    export_schema::<QuoteSnapshot>(&schemas_dir, "quote_snapshot.schema.json")?;
    export_schema::<QuoteLine>(&schemas_dir, "quote_line.schema.json")?;
    export_schema::<DecisionGate>(&schemas_dir, "decision_gate.schema.json")?;
    export_schema::<PlanResponse>(&schemas_dir, "plan_response.schema.json")?;
    export_schema::<ProblemDetails>(&schemas_dir, "problem_details.schema.json")?;
    export_schema::<CanonicalEventEnvelope>(&schemas_dir, "event_envelope.schema.json")?;
    let golden_schema =
        export_schema::<GoldenScenario>(&schemas_dir, "golden_scenario.schema.json")?;
    println!("Exported JSON Schemas to {}", schemas_dir.display());

    // 3. Validate KhetRaah_Golden_Scenario_KR-001.json against exported JSON Schema & Rust invariants
    let golden_path = root.join("KhetRaah_Golden_Scenario_KR-001.json");
    let raw = fs::read_to_string(&golden_path)?;
    let instance: Value = serde_json::from_str(&raw)?;

    let validator = jsonschema::validator_for(&golden_schema)?;
    let errors: Vec<String> = validator
        .iter_errors(&instance)
        .map(|e| format!("{} at {}", e, e.instance_path))
        .collect();
    if !errors.is_empty() {
        return Err(format!(
            "Golden scenario schema validation failed:\n{}",
            errors.join("\n")
        )
        .into());
    }

    let parsed: GoldenScenario = serde_json::from_value(instance)?;
    parsed.validate_invariants()?;
    println!(
        "Validated {} ({} steps, {} quotes, {} decision gates)",
        golden_path.display(),
        parsed.assertions.len(),
        parsed.quotes.len(),
        parsed.decision_gates.len()
    );

    Ok(())
}
