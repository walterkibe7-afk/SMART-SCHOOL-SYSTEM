pub mod auth;
pub mod error;
pub mod logger;
pub mod password;
pub mod school;
pub mod users;

use axum::{
    extract::{rejection::JsonRejection, DefaultBodyLimit, Request, State},
    http::{header, HeaderValue, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, patch, post},
    Json, Router,
};
use logger::Logger;
use serde_json::{json, Value};
use std::{future::Future, pin::Pin, sync::Arc, time::Instant};

const MAX_ENTRIES: usize = 50;

pub type Check = Pin<Box<dyn Future<Output = Result<(), String>> + Send>>;
pub type Ping = Arc<dyn Fn() -> Check + Send + Sync>;

#[derive(Clone)]
pub struct AppState {
    pub database: Ping,
    pub cache: Ping,
    pub logger: Arc<Logger>,
    pub db: sqlx::PgPool,
    pub redis: redis::Client,
    /// Set when the app is served over HTTPS.
    pub secure_cookie: bool,
    /// Pretends it is another day, for testing lesson registers. `None` in normal use.
    pub school_date: Option<chrono::NaiveDate>,
    /// Stands in for the time of day, to try out lessons at any hour.
    pub school_time: Option<chrono::NaiveTime>,
}

pub fn app(state: AppState) -> Router {
    let admin = Router::new()
        .route("/api/users", get(users::list).post(users::add))
        .route("/api/users/{id}", patch(users::update))
        .layer(middleware::from_fn(auth::require_admin));
    // Anything added here needs a session. Routes open to everyone go in `public`.
    let signed_in = Router::new()
        .route("/api/auth/me", get(auth::me))
        .route("/api/auth/logout", post(auth::logout))
        .route("/api/auth/password", post(auth::change_password))
        .merge(admin)
        .merge(school::routes())
        .layer(middleware::from_fn_with_state(state.clone(), auth::require_session));
    let public = Router::new()
        .route("/api/health", get(health))
        .route("/api/logs", post(browser_logs))
        .route("/api/auth/login", post(auth::login))
        .route("/api/auth/signup", post(users::sign_up));
    public
        .merge(signed_in)
        .layer(middleware::from_fn(auth::same_origin))
        .layer(DefaultBodyLimit::max(64 * 1024))
        .layer(middleware::from_fn_with_state(state.clone(), log_request))
        .layer(middleware::map_response(no_store))
        .with_state(state)
}

/// School records must not be left in a browser's cache.
async fn no_store(mut response: Response) -> Response {
    response.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

/// One line per request. The query string is left out: it can hold personal data.
async fn log_request(State(state): State<AppState>, req: Request, next: Next) -> Response {
    let started = Instant::now();
    let method = req.method().to_string();
    let path = req.uri().path().to_owned();
    let response = next.run(req).await;
    if let Some(error::Detail(message)) = response.extensions().get() {
        state.logger.log("error", "request_failed", json!({ "path": &path, "message": message }));
    }
    let status = response.status().as_u16();
    // These come every few seconds.
    let frequent = path == "/api/logs" || path == "/api/bus-positions" || path.ends_with("/position");
    if !frequent || status >= 400 {
        let level = match status {
            500.. => "error",
            400.. => "warn",
            _ => "info",
        };
        let ms = started.elapsed().as_millis() as u64;
        state.logger.log(level, "request", json!({ "method": method, "path": path, "status": status, "ms": ms }));
    }
    response
}

async fn check(state: &AppState, ping: &Ping, event: &str) -> &'static str {
    match ping().await {
        Ok(()) => "up",
        Err(message) => {
            state.logger.log("error", event, json!({ "message": message }));
            "down"
        }
    }
}

async fn health(State(state): State<AppState>) -> impl IntoResponse {
    let database = check(&state, &state.database, "database_down").await;
    let cache = check(&state, &state.cache, "cache_down").await;
    let ok = database == "up" && cache == "up";
    let code = if ok { StatusCode::OK } else { StatusCode::SERVICE_UNAVAILABLE };
    let status = if ok { "ok" } else { "error" };
    (code, Json(json!({ "status": status, "database": database, "cache": cache })))
}

fn text(value: &Value, max: usize) -> Option<String> {
    value.as_str().map(|s| s.chars().take(max).collect())
}

/// Events and errors sent by the browser. Anyone who can reach the app can post here,
/// so only known fields are kept and each one is cut to a fixed length.
async fn browser_logs(State(state): State<AppState>, body: Result<Json<Value>, JsonRejection>) -> Response {
    let Json(body) = match body {
        Ok(body) => body,
        // The error text can quote the request body, so it is not logged.
        Err(rejection) => return rejection.status().into_response(),
    };
    let Some(entries) = body["entries"].as_array() else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "entries must be a list" }))).into_response();
    };
    for entry in entries.iter().take(MAX_ENTRIES) {
        let Some(event) = text(&entry["event"], 80) else { continue };
        let level = match entry["level"].as_str() {
            Some("warn") => "warn",
            Some("error") => "error",
            _ => "info",
        };
        state.logger.log(
            level,
            &event,
            json!({
                "source": "browser",
                "at": text(&entry["at"], 30),
                "path": text(&entry["path"], 200),
                "role": text(&entry["role"], 40),
                "message": text(&entry["message"], 500),
                "stack": text(&entry["stack"], 3000),
            }),
        );
    }
    StatusCode::NO_CONTENT.into_response()
}
