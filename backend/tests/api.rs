use axum::{
    body::Body,
    http::{header, Request},
    Router,
};
use school_api::{app, logger::Logger, AppState, Check, Ping};
use serde_json::{json, Value};
use std::{fs, path::PathBuf, sync::Arc};
use tower::ServiceExt;

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("school-api-{}-{name}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn ping(result: Result<(), String>) -> Ping {
    Arc::new(move || -> Check {
        let result = result.clone();
        Box::pin(async move { result })
    })
}

fn server(name: &str, database: Result<(), String>, cache: Result<(), String>) -> (Router, PathBuf) {
    let dir = temp_dir(name);
    let logger = Arc::new(Logger::new(&dir).unwrap());
    // These tests never reach the real services, so the addresses lead nowhere.
    let db = sqlx::PgPool::connect_lazy("postgres://nobody@127.0.0.1:1/none").unwrap();
    let redis = redis::Client::open("redis://127.0.0.1:1").unwrap();
    let state = AppState { database: ping(database), cache: ping(cache), logger, db, redis, secure_cookie: false, school_date: None, school_time: None };
    (app(state), dir)
}

fn logged(dir: &PathBuf) -> String {
    fs::read_dir(dir).unwrap().map(|f| fs::read_to_string(f.unwrap().path()).unwrap()).collect()
}

async fn get(router: Router, uri: &str) -> (u16, Value) {
    let response = router.oneshot(Request::get(uri).body(Body::empty()).unwrap()).await.unwrap();
    let status = response.status().as_u16();
    let bytes = axum::body::to_bytes(response.into_body(), 4096).await.unwrap();
    (status, serde_json::from_slice(&bytes).unwrap())
}

async fn post_logs(router: Router, body: String) -> u16 {
    let request = Request::post("/api/logs")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body))
        .unwrap();
    router.oneshot(request).await.unwrap().status().as_u16()
}

#[tokio::test]
async fn health_is_ok_when_both_services_answer() {
    let (router, _) = server("ok", Ok(()), Ok(()));
    let (status, body) = get(router, "/api/health").await;
    assert_eq!((status, body), (200, json!({ "status": "ok", "database": "up", "cache": "up" })));
}

#[tokio::test]
async fn health_fails_and_logs_when_a_service_is_down() {
    let (router, dir) = server("down", Ok(()), Err("refused".into()));
    let (status, body) = get(router, "/api/health").await;
    assert_eq!(status, 503);
    assert_eq!(body["cache"], "down");
    assert!(logged(&dir).contains(r#""event":"cache_down""#));
}

#[tokio::test]
async fn requests_are_logged_without_their_query_string() {
    let (router, dir) = server("query", Ok(()), Ok(()));
    get(router, "/api/health?name=secret").await;
    let log = logged(&dir);
    assert!(log.contains(r#""path":"/api/health""#));
    assert!(!log.contains("secret"));
}

#[tokio::test]
async fn browser_entries_keep_only_known_shortened_fields() {
    let (router, dir) = server("fields", Ok(()), Ok(()));
    let body = json!({ "entries": [
        { "level": "error", "event": "browser_error", "message": "x".repeat(900), "studentName": "secret" },
        { "level": "bogus" },
    ] });
    assert_eq!(post_logs(router, body.to_string()).await, 204);
    let log = logged(&dir);
    assert_eq!(log.lines().count(), 1);
    let line: Value = serde_json::from_str(log.trim()).unwrap();
    assert_eq!(line["source"], "browser");
    assert_eq!(line["message"].as_str().unwrap().len(), 500);
    assert!(!log.contains("secret"));
}

#[tokio::test]
async fn a_bad_body_is_rejected_and_not_copied_into_the_log() {
    let (router, dir) = server("bad", Ok(()), Ok(()));
    assert_eq!(post_logs(router, "{\"secret".into()).await, 400);
    assert!(!logged(&dir).contains("secret"));
}

#[test]
fn old_log_files_are_deleted() {
    let dir = temp_dir("old");
    fs::write(dir.join("app-2000-01-01.log"), "old\n").unwrap();
    Logger::new(&dir).unwrap().log("info", "hello", json!({}));
    assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
    assert!(logged(&dir).contains(r#""event":"hello""#));
}

#[tokio::test]
async fn answers_are_never_to_be_cached() {
    let (router, _) = server("nostore", Ok(()), Ok(()));
    let request = Request::builder().uri("/api/health").body(Body::empty()).unwrap();
    let response = router.oneshot(request).await.unwrap();
    assert_eq!(response.headers()["cache-control"], "no-store");
}
