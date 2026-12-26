use std::sync::RwLock;

use chrono::{DateTime, Duration, Utc};

/// Clock abstraction so domain logic, worker leasing, hold expiry, and tests
/// can run deterministically with an injected clock.
pub trait Clock: Send + Sync {
    fn now(&self) -> DateTime<Utc>;
}

#[derive(Debug, Default, Clone)]
pub struct SystemClock;

impl Clock for SystemClock {
    fn now(&self) -> DateTime<Utc> {
        Utc::now()
    }
}

#[derive(Debug)]
pub struct InjectedClock {
    current: RwLock<DateTime<Utc>>,
}

impl InjectedClock {
    pub fn new(start: DateTime<Utc>) -> Self {
        Self {
            current: RwLock::new(start),
        }
    }

    pub fn set(&self, instant: DateTime<Utc>) {
        let mut guard = self.current.write().expect("clock lock poisoned");
        *guard = instant;
    }

    pub fn advance(&self, delta: Duration) {
        let mut guard = self.current.write().expect("clock lock poisoned");
        *guard += delta;
    }
}

impl Clock for InjectedClock {
    fn now(&self) -> DateTime<Utc> {
        *self.current.read().expect("clock lock poisoned")
    }
}
