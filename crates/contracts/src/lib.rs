//! Canonical KhetRaah v2.0 HTTP, RFC 9457 error, event catalog, golden fixture, compliance gates, and OpenAPI contracts.

pub mod events;
pub mod golden;
pub mod http;
pub mod openapi;
pub mod problem;

pub use events::{ActorKind, ActorRef, AggregateType, EventEnvelope, EventPayload, EventType};
pub use golden::GoldenScenarioFixture;
pub use khetraah_domain::compliance_types::*;
pub use openapi::ApiDoc;
pub use problem::{FieldError, ProblemDetails};
