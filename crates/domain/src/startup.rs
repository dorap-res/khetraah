use khetraah_contracts::{DomainError, RuntimeEnvironment};

#[derive(Debug, Clone)]
pub struct StartupConfig {
    pub env: RuntimeEnvironment,
    pub allow_sandbox_fixtures: bool,
    pub seed_test: bool,
}

impl StartupConfig {
    pub fn from_process_env() -> Self {
        let env_str = std::env::var("KHETRAAH_ENV").unwrap_or_else(|_| "development".to_string());
        let env = RuntimeEnvironment::from_env_str(&env_str);
        let allow_sandbox_fixtures = std::env::var("ALLOW_SANDBOX_FIXTURES")
            .map(|v| matches!(v.as_str(), "1" | "true" | "TRUE"))
            .unwrap_or(false);
        let seed_test = std::env::var("SEED_TEST")
            .map(|v| matches!(v.as_str(), "1" | "true" | "TRUE"))
            .unwrap_or(false)
            || std::env::args().any(|a| a == "--seed-test" || a == "seed-test");

        Self {
            env,
            allow_sandbox_fixtures,
            seed_test,
        }
    }
}

/// Production startup guard: refuses `sandbox_only` fixtures and `seed-test` flags.
pub fn validate_startup_config(cfg: &StartupConfig) -> Result<(), DomainError> {
    if cfg.env.is_production() && (cfg.allow_sandbox_fixtures || cfg.seed_test) {
        return Err(DomainError::SandboxRefusedInProd(
            "production startup refuses ALLOW_SANDBOX_FIXTURES and seed-test flags".to_string(),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_sandbox_and_seed_test_in_production() {
        let cfg = StartupConfig {
            env: RuntimeEnvironment::Production,
            allow_sandbox_fixtures: true,
            seed_test: false,
        };
        assert!(matches!(
            validate_startup_config(&cfg),
            Err(DomainError::SandboxRefusedInProd(_))
        ));

        let cfg2 = StartupConfig {
            env: RuntimeEnvironment::Production,
            allow_sandbox_fixtures: false,
            seed_test: true,
        };
        assert!(matches!(
            validate_startup_config(&cfg2),
            Err(DomainError::SandboxRefusedInProd(_))
        ));

        let dev_cfg = StartupConfig {
            env: RuntimeEnvironment::Development,
            allow_sandbox_fixtures: true,
            seed_test: true,
        };
        assert!(validate_startup_config(&dev_cfg).is_ok());
    }
}
