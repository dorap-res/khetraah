use khetraah_domain::RuntimeEnvironment;
use khetraah_storage::load_golden_fixture_for_env;
use std::path::Path;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let env = RuntimeEnvironment::from_env();
    if env == RuntimeEnvironment::Production {
        eprintln!("ERROR: khetraah-seed-test refuses to run in production environment.");
        std::process::exit(1);
    }

    let fixture_path = Path::new("KhetRaah_Golden_Scenario_KR-001.json");
    let fixture = load_golden_fixture_for_env(fixture_path, env)?;
    println!(
        "Validated sandbox-only fixture {} (schema_version={}, tasks={}, quotes={}) for {:?} environment.",
        fixture.fixture_id,
        fixture.schema_version,
        fixture.tasks.len(),
        fixture.quotes.len(),
        env
    );
    Ok(())
}
