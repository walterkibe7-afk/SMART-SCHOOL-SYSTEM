//! Sign-in and sessions. A session is a random token in a cookie; Redis keeps only its hash.

use crate::{
    error::{reject, Error, Result},
    password, AppState,
};
use axum::{
    extract::{Request, State},
    http::{header, HeaderMap, Method, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    Extension, Json,
};
use redis::{aio::MultiplexedConnection, AsyncCommands};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::time::Duration;

const COOKIE: &str = "session";
pub const IDLE_SECONDS: i64 = 8 * 60 * 60;
pub const MAX_SECONDS: i64 = 7 * 24 * 60 * 60;
const MAX_FAILURES: i64 = 5;
const PAUSE_SECONDS: i64 = 15 * 60;

#[derive(Clone)]
pub struct User {
    pub id: String,
    /// The email or phone number they signed in with. In a family account it says which parent this is.
    pub username: String,
    pub name: String,
    pub role: String,
    pub must_change_password: bool,
    version: i32,
    session_key: String,
}

impl User {
    /// Someone acting from a command on the server, with no session.
    pub(crate) fn on_server(username: &str, name: &str, role: &str) -> Self {
        User {
            id: String::new(),
            username: username.to_owned(),
            name: name.to_owned(),
            role: role.to_owned(),
            must_change_password: false,
            version: 0,
            session_key: String::new(),
        }
    }

    fn json(&self) -> Value {
        json!({
            "username": self.username,
            "name": self.name,
            "role": self.role,
            "mustChangePassword": self.must_change_password,
        })
    }
}

/// Lower case, and Kenyan phone numbers in the one `+254...` form.
pub fn normalise_username(input: &str) -> String {
    let name = input.trim().to_lowercase();
    if name.contains('@') {
        return name;
    }
    let compact: String = name.chars().filter(|c| !matches!(c, ' ' | '-')).collect();
    let digits = compact.strip_prefix('+').unwrap_or(&compact);
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return name;
    }
    match digits.strip_prefix('0') {
        Some(rest) if digits.len() == 10 => format!("+254{rest}"),
        _ => format!("+{digits}"),
    }
}

pub async fn redis_connection(state: &AppState) -> Result<MultiplexedConnection> {
    tokio::time::timeout(Duration::from_secs(5), state.redis.get_multiplexed_async_connection())
        .await
        .map_err(|_| Error::Internal("Redis timed out".into()))?
        .map_err(Error::from)
}

pub fn session_key(token: &str) -> String {
    let hex: String = Sha256::digest(token.as_bytes()).iter().map(|b| format!("{b:02x}")).collect();
    format!("session:{hex}")
}

fn token_from(headers: &HeaderMap) -> Option<&str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .find_map(|pair| pair.trim().strip_prefix(COOKIE)?.strip_prefix('='))
}

fn cookie(state: &AppState, token: &str, max_age: i64) -> String {
    let secure = if state.secure_cookie { "; Secure" } else { "" };
    format!("{COOKIE}={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age={max_age}{secure}")
}

fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

/// Starts a session and returns the `Set-Cookie` value.
async fn start_session(state: &AppState, user_id: &str, version: i32, login: &str) -> Result<String> {
    let token: String = password::random_bytes::<32>()?.iter().map(|b| format!("{b:02x}")).collect();
    let mut redis = redis_connection(state).await?;
    let value = format!("{user_id} {version} {} {login}", now());
    redis.set_ex::<_, _, ()>(session_key(&token), value, IDLE_SECONDS as u64).await?;
    Ok(cookie(state, &token, MAX_SECONDS))
}

/// The signed-in user, if the cookie names a live session of an active account.
async fn current_user(state: &AppState, headers: &HeaderMap) -> Result<Option<User>> {
    let Some(token) = token_from(headers) else { return Ok(None) };
    let key = session_key(token);
    let mut redis = redis_connection(state).await?;
    let Some(value) = redis.get::<_, Option<String>>(&key).await? else { return Ok(None) };
    let mut parts = value.split(' ');
    let (Some(id), Some(version), Some(started)) = (parts.next(), parts.next(), parts.next()) else {
        return Ok(None);
    };
    let login = parts.next();
    let left = started.parse::<i64>().unwrap_or(0) + MAX_SECONDS - now();
    // A parent whose number was taken off the account no longer matches, which ends their session.
    let row: Option<(String, String, String, bool, i32)> = sqlx::query_as(
        "SELECT coalesce($2, username), CASE WHEN second_phone = $2 THEN second_name ELSE display_name END,
                role, must_change_password, session_version
         FROM users WHERE id::text = $1 AND disabled_at IS NULL AND NOT awaiting_approval
             AND ($2 IS NULL OR $2 IN (username, second_phone))",
    )
    .bind(id)
    .bind(login)
    .fetch_optional(&state.db)
    .await?;
    match row {
        Some((username, name, role, must_change_password, current)) if left > 0 && version == current.to_string() => {
            redis.expire::<_, ()>(&key, left.min(IDLE_SECONDS)).await?;
            Ok(Some(User {
                id: id.to_owned(),
                username,
                name,
                role,
                must_change_password,
                version: current,
                session_key: key,
            }))
        }
        _ => {
            redis.del::<_, ()>(&key).await?;
            Ok(None)
        }
    }
}

/// Requests that change data must come from the app's own pages.
pub async fn same_origin(req: Request, next: Next) -> Response {
    let safe = matches!(*req.method(), Method::GET | Method::HEAD | Method::OPTIONS);
    if !safe {
        if let Some(origin) = req.headers().get(header::ORIGIN) {
            let origin = origin.to_str().ok().and_then(|o| o.split_once("://")).map(|(_, host)| host);
            let host = req.headers().get(header::HOST).and_then(|h| h.to_str().ok());
            if origin.is_none() || origin != host {
                return Error::Rejected(StatusCode::FORBIDDEN, "Request from another site.").into_response();
            }
        }
    }
    next.run(req).await
}

/// Every route behind this needs a session.
pub async fn require_session(State(state): State<AppState>, mut req: Request, next: Next) -> Result<Response> {
    let Some(user) = current_user(&state, req.headers()).await? else {
        return reject(StatusCode::UNAUTHORIZED, "Sign in first.");
    };
    req.extensions_mut().insert(user);
    Ok(next.run(req).await)
}

/// For routes that a temporary password must not reach.
fn settled(user: &User) -> Result<()> {
    if user.must_change_password {
        return reject(StatusCode::FORBIDDEN, "Change your temporary password first.");
    }
    Ok(())
}

pub async fn require_admin(Extension(user): Extension<User>, req: Request, next: Next) -> Result<Response> {
    settled(&user)?;
    if user.role != "Admin" {
        return reject(StatusCode::FORBIDDEN, "Your role cannot do this.");
    }
    Ok(next.run(req).await)
}

pub async fn audit(state: &AppState, actor: &str, role: &str, action: &str, detail: &str) -> Result<()> {
    sqlx::query("INSERT INTO audit_log (actor, role, domain, action, detail) VALUES ($1, $2, 'Access', $3, $4)")
        .bind(actor)
        .bind(role)
        .bind(action)
        .bind(detail)
        .execute(&state.db)
        .await?;
    Ok(())
}

fn field<'a>(body: &'a Value, name: &str) -> &'a str {
    body[name].as_str().unwrap_or("")
}

pub async fn login(State(state): State<AppState>, Json(body): Json<Value>) -> Result<Response> {
    const WRONG: &str = "Wrong username or password.";
    let username = normalise_username(field(&body, "username"));
    let given = field(&body, "password").to_owned();
    if username.is_empty() || username.len() > 100 || given.is_empty() || given.len() > 512 {
        return reject(StatusCode::UNAUTHORIZED, WRONG);
    }

    let row: Option<(String, String, String, bool, i32, String, bool, String)> = sqlx::query_as(
        "SELECT id::text, CASE WHEN second_phone = $1 THEN second_name ELSE display_name END, role,
                must_change_password, session_version, password_hash, awaiting_approval, username
         FROM users WHERE (username = $1 OR second_phone = $1) AND disabled_at IS NULL",
    )
    .bind(&username)
    .fetch_optional(&state.db)
    .await?;

    // Counted before the password is checked, so parallel guesses cannot slip past the limit.
    // Counted per account, so a second phone number does not double the guesses.
    let failures = format!("login_fail:{}", row.as_ref().map_or(&username, |r| &r.7));
    let mut redis = redis_connection(&state).await?;
    let (attempts,): (i64,) = redis::pipe()
        .cmd("SET").arg(&failures).arg(0).arg("EX").arg(PAUSE_SECONDS).arg("NX").ignore()
        .cmd("INCR").arg(&failures)
        .query_async(&mut redis)
        .await?;
    if attempts > MAX_FAILURES {
        return reject(StatusCode::TOO_MANY_REQUESTS, "Too many attempts. Try again in 15 minutes.");
    }

    let correct = password::verify(given, row.as_ref().map(|r| r.5.clone())).await?;
    let Some((id, name, role, must_change_password, version, _, awaiting_approval, _)) = row.filter(|_| correct) else {
        if attempts == MAX_FAILURES {
            redis.expire::<_, ()>(&failures, PAUSE_SECONDS).await?;
        }
        audit(&state, &username, "-", "Sign-in Failed", "").await?;
        return reject(StatusCode::UNAUTHORIZED, WRONG);
    };

    redis.del::<_, ()>(&failures).await?;
    // Said only to someone who knows the password.
    if awaiting_approval {
        return reject(StatusCode::FORBIDDEN, "Your account is waiting for an Admin to approve it.");
    }
    let set_cookie = start_session(&state, &id, version, &username).await?;
    audit(&state, &username, &role, "Signed In", "").await?;
    let user = User { id, username, name, role, must_change_password, version, session_key: String::new() };
    Ok(([(header::SET_COOKIE, set_cookie)], Json(user.json())).into_response())
}

pub async fn logout(State(state): State<AppState>, Extension(user): Extension<User>) -> Result<Response> {
    let mut redis = redis_connection(&state).await?;
    redis.del::<_, ()>(&user.session_key).await?;
    audit(&state, &user.username, &user.role, "Signed Out", "").await?;
    Ok((StatusCode::NO_CONTENT, [(header::SET_COOKIE, cookie(&state, "", 0))]).into_response())
}

pub async fn me(Extension(user): Extension<User>) -> Json<Value> {
    Json(user.json())
}

/// Changing the password ends every other session; this one gets a new cookie.
pub async fn change_password(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<Response> {
    let current = field(&body, "currentPassword").to_owned();
    let new = field(&body, "newPassword").to_owned();
    if !password::acceptable(&new) {
        return reject(StatusCode::BAD_REQUEST, "Use a password of 8 to 128 characters.");
    }
    if new == current {
        return reject(StatusCode::BAD_REQUEST, "Choose a password different from the current one.");
    }
    let (stored,): (String,) = sqlx::query_as("SELECT password_hash FROM users WHERE id::text = $1")
        .bind(&user.id)
        .fetch_one(&state.db)
        .await?;
    if !password::verify(current, Some(stored)).await? {
        return reject(StatusCode::BAD_REQUEST, "The current password is wrong.");
    }
    let hash = password::hash(new).await?;
    let (version,): (i32,) = sqlx::query_as(
        "UPDATE users SET password_hash = $1, must_change_password = false, session_version = session_version + 1
         WHERE id::text = $2 AND session_version = $3 RETURNING session_version",
    )
    .bind(hash)
    .bind(&user.id)
    .bind(user.version)
    .fetch_one(&state.db)
    .await?;
    let mut redis = redis_connection(&state).await?;
    redis.del::<_, ()>(&user.session_key).await?;
    let set_cookie = start_session(&state, &user.id, version, &user.username).await?;
    audit(&state, &user.username, &user.role, "Password Changed", "").await?;
    Ok((StatusCode::NO_CONTENT, [(header::SET_COOKIE, set_cookie)]).into_response())
}

#[cfg(test)]
mod tests {
    use super::normalise_username;

    #[test]
    fn phone_numbers_and_emails_have_one_spelling() {
        for phone in ["0712 345 678", "+254712345678", "254-712-345-678"] {
            assert_eq!(normalise_username(phone), "+254712345678");
        }
        assert_eq!(normalise_username(" Mary.A@School.ac.ke "), "mary.a@school.ac.ke");
    }
}
