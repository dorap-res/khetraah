use khetraah_contracts::ApiDoc;
use std::env;
use std::fs;
use std::path::PathBuf;
use utoipa::OpenApi;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = env::args().collect();
    let mut output_path: Option<PathBuf> = None;

    let mut i = 1;
    while i < args.len() {
        if args[i] == "--output" && i + 1 < args.len() {
            output_path = Some(PathBuf::from(&args[i + 1]));
            i += 2;
        } else {
            i += 1;
        }
    }

    let spec_json = ApiDoc::openapi().to_pretty_json()?;
    if let Some(path) = output_path {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(&path, format!("{spec_json}\n"))?;
        eprintln!("Exported OpenAPI specification to {}", path.display());
    } else {
        println!("{spec_json}");
    }
    Ok(())
}
