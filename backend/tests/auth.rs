//! Sign-in and permissions against real PostgreSQL and Redis.
//! `scripts/app.ps1 -Test` provides both.

use axum::{
    body::Body,
    http::{header, Request},
    Router,
};
use redis::AsyncCommands;
use school_api::{app, auth, logger::Logger, users, AppState, Check, Ping};
use serde_json::{json, Value};
use sqlx::PgPool;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;
use tower::ServiceExt;

const PASSWORD: &str = "correct horse battery";

struct Server {
    app: Router,
    db: PgPool,
    redis: redis::Client,
}

struct Reply {
    status: u16,
    cookie: Option<String>,
    body: Value,
}

async fn server() -> Server {
    let db = PgPool::connect_lazy(&std::env::var("TEST_DATABASE_URL").expect("TEST_DATABASE_URL")).unwrap();
    for attempt in 0.. {
        match sqlx::migrate!().run(&db).await {
            Ok(()) => break,
            Err(error) if attempt == 30 => panic!("{error}"),
            Err(_) => tokio::time::sleep(std::time::Duration::from_secs(1)).await,
        }
    }
    let redis = redis::Client::open(std::env::var("TEST_REDIS_URL").expect("TEST_REDIS_URL")).unwrap();
    let ping: Ping = Arc::new(|| -> Check { Box::pin(async { Ok(()) }) });
    let logger = Arc::new(Logger::new(std::env::temp_dir().join("school-api-auth-tests")).unwrap());
    let state = AppState {
        database: ping.clone(),
        cache: ping,
        logger,
        db: db.clone(),
        redis: redis.clone(),
        secure_cookie: false,
        school_date: None,
        school_time: None,
    };
    Server { app: app(state), db, redis }
}

/// A username no other test or earlier run has used.
fn unique() -> String {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let nanos = std::time::UNIX_EPOCH.elapsed().unwrap().as_nanos();
    format!("u{nanos}-{}@test.local", NEXT.fetch_add(1, Ordering::Relaxed))
}

impl Server {
    async fn send(&self, method: &str, uri: &str, cookie: Option<&str>, body: Value, origin: Option<&str>) -> Reply {
        let mut request = Request::builder()
            .method(method)
            .uri(uri)
            .header(header::HOST, "school.test")
            .header(header::CONTENT_TYPE, "application/json");
        if let Some(cookie) = cookie {
            request = request.header(header::COOKIE, cookie);
        }
        if let Some(origin) = origin {
            request = request.header(header::ORIGIN, origin);
        }
        let response = self.app.clone().oneshot(request.body(Body::from(body.to_string())).unwrap()).await.unwrap();
        let status = response.status().as_u16();
        let cookie = response
            .headers()
            .get(header::SET_COOKIE)
            .map(|c| c.to_str().unwrap().split(';').next().unwrap().to_owned());
        let bytes = axum::body::to_bytes(response.into_body(), 1 << 20).await.unwrap();
        Reply { status, cookie, body: serde_json::from_slice(&bytes).unwrap_or(Value::Null) }
    }

    async fn get(&self, uri: &str, cookie: &str) -> Reply {
        self.send("GET", uri, Some(cookie), Value::Null, None).await
    }

    async fn post(&self, uri: &str, cookie: &str, body: Value) -> Reply {
        self.send("POST", uri, Some(cookie), body, None).await
    }

    async fn patch(&self, id: &str, cookie: &str, body: Value) -> Reply {
        self.send("PATCH", &format!("/api/users/{id}"), Some(cookie), body, None).await
    }

    async fn login(&self, username: &str, password: &str) -> Reply {
        let body = json!({ "username": username, "password": password });
        self.send("POST", "/api/auth/login", None, body, None).await
    }

    /// A new account and its signed-in cookie.
    async fn user(&self, role: &str) -> (String, String, String) {
        let name = unique();
        let id = users::create(&self.db, &name, "Test", role, PASSWORD.into(), false).await.unwrap();
        let cookie = self.login(&name, PASSWORD).await.cookie.unwrap();
        (id, name, cookie)
    }
}

#[tokio::test]
async fn sign_in_then_out() {
    let server = server().await;
    let (_, name, cookie) = server.user("Teacher").await;
    let me = server.get("/api/auth/me", &cookie).await;
    assert_eq!((me.status, me.body["role"].as_str()), (200, Some("Teacher")));
    assert_eq!(me.body["username"], name.as_str());

    assert_eq!(server.post("/api/auth/logout", &cookie, Value::Null).await.status, 204);
    assert_eq!(server.get("/api/auth/me", &cookie).await.status, 401);
}

#[tokio::test]
async fn a_wrong_password_and_an_unknown_name_look_the_same() {
    let server = server().await;
    let (_, name, _) = server.user("Parent").await;
    let wrong = server.login(&name, "not the password").await;
    let unknown = server.login(&unique(), "not the password").await;
    assert_eq!((wrong.status, &wrong.body), (401, &unknown.body));
    assert_eq!(unknown.status, 401);
    assert!(wrong.cookie.is_none());
}

#[tokio::test]
async fn five_failures_pause_sign_in() {
    let server = server().await;
    let (_, name, _) = server.user("Bursar").await;
    for _ in 0..5 {
        assert_eq!(server.login(&name, "wrong password").await.status, 401);
    }
    assert_eq!(server.login(&name, PASSWORD).await.status, 429);
}

#[tokio::test]
async fn an_old_session_has_ended() {
    let server = server().await;
    let (id, _, _) = server.user("Teacher").await;
    let started = std::time::UNIX_EPOCH.elapsed().unwrap().as_secs() as i64 - auth::MAX_SECONDS - 1;
    let mut redis = server.redis.get_multiplexed_async_connection().await.unwrap();
    let token = unique();
    let _: () = redis.set_ex(auth::session_key(&token), format!("{id} 0 {started}"), 60).await.unwrap();
    assert_eq!(server.get("/api/auth/me", &format!("session={token}")).await.status, 401);
}

#[tokio::test]
async fn a_session_has_an_idle_limit() {
    let server = server().await;
    let (_, _, cookie) = server.user("Teacher").await;
    let token = cookie.strip_prefix("session=").unwrap();
    let mut redis = server.redis.get_multiplexed_async_connection().await.unwrap();
    let left: i64 = redis.ttl(auth::session_key(token)).await.unwrap();
    assert!(left > 0 && left <= auth::IDLE_SECONDS);
}

#[tokio::test]
async fn a_temporary_password_only_allows_changing_it() {
    let server = server().await;
    let name = unique();
    let temporary = "temporary-pass".to_owned();
    users::create(&server.db, &name, "New", "Admin", temporary.clone(), true).await.unwrap();

    let first = server.login(&name, &temporary).await;
    assert_eq!(first.body["mustChangePassword"], true);
    let first = first.cookie.unwrap();
    let second = server.login(&name, &temporary).await.cookie.unwrap();
    assert_eq!(server.get("/api/users", &first).await.status, 403);

    let change = json!({ "currentPassword": temporary, "newPassword": PASSWORD });
    let changed = server.post("/api/auth/password", &first, change).await;
    assert_eq!(changed.status, 204);
    assert_eq!(server.get("/api/users", &changed.cookie.unwrap()).await.status, 200);
    // Every earlier session has ended.
    assert_eq!(server.get("/api/auth/me", &first).await.status, 401);
    assert_eq!(server.get("/api/auth/me", &second).await.status, 401);
}

#[tokio::test]
async fn protected_routes_refuse_strangers_and_other_roles() {
    let server = server().await;
    let (id, _, teacher) = server.user("Teacher").await;
    let routes = [
        ("GET", "/api/users".to_owned()),
        ("POST", "/api/users".to_owned()),
        ("PATCH", format!("/api/users/{id}")),
    ];
    for (method, uri) in &routes {
        assert_eq!(server.send(method, uri, None, json!({}), None).await.status, 401, "{method} {uri}");
        assert_eq!(server.send(method, uri, Some(&teacher), json!({}), None).await.status, 403, "{method} {uri}");
    }
    for (method, uri) in [("GET", "/api/auth/me"), ("POST", "/api/auth/logout"), ("POST", "/api/auth/password")] {
        assert_eq!(server.send(method, uri, None, json!({}), None).await.status, 401, "{method} {uri}");
    }
}

#[tokio::test]
async fn disabling_resetting_and_changing_role_end_sessions() {
    let server = server().await;
    let (admin_id, _, admin) = server.user("Admin").await;
    let (id, name, cookie) = server.user("Teacher").await;

    assert_eq!(server.patch(&id, &admin, json!({ "role": "Librarian" })).await.status, 200);
    assert_eq!(server.get("/api/auth/me", &cookie).await.status, 401);
    assert_eq!(server.login(&name, PASSWORD).await.body["role"], "Librarian");

    let cookie = server.login(&name, PASSWORD).await.cookie.unwrap();
    assert_eq!(server.patch(&id, &admin, json!({ "disabled": true })).await.status, 200);
    assert_eq!(server.get("/api/auth/me", &cookie).await.status, 401);
    assert_eq!(server.login(&name, PASSWORD).await.status, 401);
    assert_eq!(server.patch(&id, &admin, json!({ "disabled": false })).await.status, 200);

    let cookie = server.login(&name, PASSWORD).await.cookie.unwrap();
    let reset = server.patch(&id, &admin, json!({ "resetPassword": true })).await;
    let temporary = reset.body["temporaryPassword"].as_str().unwrap().to_owned();
    assert_eq!(server.get("/api/auth/me", &cookie).await.status, 401);
    assert_eq!(server.login(&name, PASSWORD).await.status, 401);
    assert_eq!(server.login(&name, &temporary).await.body["mustChangePassword"], true);

    assert_eq!(server.patch(&admin_id, &admin, json!({ "disabled": true })).await.status, 400);
}

#[tokio::test]
async fn another_site_cannot_change_anything() {
    let server = server().await;
    let (_, _, cookie) = server.user("Admin").await;
    for origin in ["http://evil.test", "null"] {
        let reply = server.send("POST", "/api/auth/logout", Some(&cookie), Value::Null, Some(origin)).await;
        assert_eq!(reply.status, 403);
    }
    let own = server.send("POST", "/api/auth/logout", Some(&cookie), Value::Null, Some("http://school.test")).await;
    assert_eq!(own.status, 204);
}

#[tokio::test]
async fn the_app_cannot_make_an_admin() {
    let server = server().await;
    let (_, _, admin) = server.user("Admin").await;
    let body = json!({ "username": unique(), "name": "Second", "role": "Admin" });
    assert_eq!(server.post("/api/users", &admin, body).await.status, 403);

    let (id, _, teacher) = server.user("Teacher").await;
    assert_eq!(server.patch(&id, &admin, json!({ "role": "Admin" })).await.status, 403);
    assert_eq!(server.get("/api/auth/me", &teacher).await.body["role"], "Teacher");

    let body = json!({ "username": unique(), "name": "Office", "role": "Registrar" });
    let created = server.post("/api/users", &admin, body).await;
    assert_eq!(created.status, 201);
    assert!(created.body["temporaryPassword"].is_string());
}

#[tokio::test]
async fn a_sign_up_waits_for_an_admin() {
    let server = server().await;
    let (_, _, admin) = server.user("Admin").await;
    let name = unique();
    // Asking for another role changes nothing.
    let body = json!({ "username": name, "name": "Jane", "password": PASSWORD, "role": "Admin" });
    assert_eq!(server.send("POST", "/api/auth/signup", None, body, None).await.status, 202);

    let waiting = server.login(&name, PASSWORD).await;
    assert_eq!((waiting.status, waiting.cookie), (403, None));
    assert_eq!(server.login(&name, "not the password").await.status, 401);

    let list = server.get("/api/users", &admin).await;
    let row = list.body["users"].as_array().unwrap().iter().find(|u| u["username"] == name.as_str()).unwrap().clone();
    assert_eq!((row["role"].as_str(), row["awaitingApproval"].as_bool()), (Some("Teacher"), Some(true)));
    let id = row["id"].as_str().unwrap();

    // Nothing but a decision applies to it.
    assert_eq!(server.patch(id, &admin, json!({ "resetPassword": true })).await.status, 404);
    assert_eq!(server.patch(id, &admin, json!({ "approve": true })).await.status, 200);
    assert_eq!(server.login(&name, PASSWORD).await.body["role"], "Teacher");
    // An approved account cannot be rejected, which would delete it.
    assert_eq!(server.patch(id, &admin, json!({ "approve": false })).await.status, 404);
}

#[tokio::test]
async fn a_sign_up_can_be_rejected_and_cannot_take_over_an_account() {
    let server = server().await;
    let (_, _, admin) = server.user("Admin").await;
    let (_, taken, _) = server.user("Bursar").await;
    let body = json!({ "username": taken, "name": "Impostor", "password": "another password" });
    // The same answer as for a new name, and the account is untouched.
    assert_eq!(server.send("POST", "/api/auth/signup", None, body, None).await.status, 202);
    assert_eq!(server.login(&taken, "another password").await.status, 401);
    assert_eq!(server.login(&taken, PASSWORD).await.body["role"], "Bursar");

    let name = unique();
    let body = json!({ "username": name, "name": "Jane", "password": PASSWORD });
    assert_eq!(server.send("POST", "/api/auth/signup", None, body, None).await.status, 202);
    let list = server.get("/api/users", &admin).await;
    let row = list.body["users"].as_array().unwrap().iter().find(|u| u["username"] == name.as_str()).unwrap().clone();
    assert_eq!(server.patch(row["id"].as_str().unwrap(), &admin, json!({ "approve": false })).await.status, 200);
    assert_eq!(server.login(&name, PASSWORD).await.status, 401);

    let short = json!({ "username": unique(), "name": "Jane", "password": "short" });
    assert_eq!(server.send("POST", "/api/auth/signup", None, short, None).await.status, 400);
}

#[tokio::test]
async fn a_taken_username_is_refused() {
    let server = server().await;
    let (_, name, _) = server.user("Teacher").await;
    let (_, _, admin) = server.user("Admin").await;
    let body = json!({ "username": name.to_uppercase(), "name": "Again", "role": "Teacher" });
    assert_eq!(server.post("/api/users", &admin, body).await.status, 409);
}
