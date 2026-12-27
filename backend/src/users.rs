//! Accounts. An Admin creates them, except that a teacher may ask for one by
//! signing up, which stays unusable until an Admin approves it. Admins themselves are made only by the `create-admin` command on the server.

use crate::{
    auth::{self, User},
    error::{reject, Error, Result},
    password, AppState,
};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Extension, Json,
};
use serde_json::{json, Value};
use sqlx::PgPool;

pub const ROLES: [&str; 11] = [
    "Admin",
    "Registrar",
    "Teacher",
    "Bursar",
    "Exams officer",
    "Transport officer",
    "Kitchen manager",
    "Sports master",
    "Store keeper",
    "Librarian",
    "Parent",
];

/// Sign-ups allowed in an hour, and waiting at once, so strangers cannot flood the list.
const SIGNUPS_PER_HOUR: i64 = 30;
const MAX_AWAITING: i64 = 100;

/// Adds an account and returns its id. `username` is normalised here.
pub async fn create(
    db: &PgPool,
    username: &str,
    name: &str,
    role: &str,
    password: String,
    must_change: bool,
) -> Result<String> {
    insert(db, username, name, role, password, must_change, false).await
}

async fn insert(
    db: &PgPool,
    username: &str,
    name: &str,
    role: &str,
    password: String,
    must_change: bool,
    awaiting_approval: bool,
) -> Result<String> {
    let username = auth::normalise_username(username);
    let name = name.trim();
    let email = username.split_once('@').is_some_and(|(a, b)| !a.is_empty() && !b.is_empty());
    let phone = username.starts_with('+') && (10..=16).contains(&username.len());
    if !(email || phone) || username.len() > 100 {
        return reject(StatusCode::BAD_REQUEST, "Use an email address or a phone number as the username.");
    }
    if name.is_empty() || name.chars().count() > 100 {
        return reject(StatusCode::BAD_REQUEST, "Enter a name of up to 100 characters.");
    }
    if !ROLES.contains(&role) {
        return reject(StatusCode::BAD_REQUEST, "Unknown role.");
    }
    if !password::acceptable(&password) {
        return reject(StatusCode::BAD_REQUEST, "Use a password of 8 to 128 characters.");
    }
    let hash = password::hash(password).await?;
    let row: Option<(String,)> = sqlx::query_as(
        "INSERT INTO users (username, display_name, role, password_hash, must_change_password, awaiting_approval)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (username) DO NOTHING RETURNING id::text",
    )
    .bind(&username)
    .bind(name)
    .bind(role)
    .bind(hash)
    .bind(must_change)
    .bind(awaiting_approval)
    .fetch_optional(db)
    .await?;
    row.map(|(id,)| id)
        .ok_or(Error::Rejected(StatusCode::CONFLICT, "That username already has an account."))
}

/// The app can never make an Admin, so a signed-in Admin cannot either.
fn not_admin(role: Option<&str>) -> Result<()> {
    if role == Some("Admin") {
        return reject(StatusCode::FORBIDDEN, "Admin accounts can only be made on the server.");
    }
    Ok(())
}

/// Open to everyone. The role is always Teacher, whatever the request says.
pub async fn sign_up(State(state): State<AppState>, Json(body): Json<Value>) -> Result<StatusCode> {
    let text = |name: &str| body[name].as_str().unwrap_or("");

    let mut redis = auth::redis_connection(&state).await?;
    let (recent,): (i64,) = redis::pipe()
        .cmd("SET").arg("signups").arg(0).arg("EX").arg(60 * 60).arg("NX").ignore()
        .cmd("INCR").arg("signups")
        .query_async(&mut redis)
        .await?;
    let (awaiting,): (i64,) = sqlx::query_as("SELECT count(*) FROM users WHERE awaiting_approval")
        .fetch_one(&state.db)
        .await?;
    if recent > SIGNUPS_PER_HOUR || awaiting >= MAX_AWAITING {
        return reject(StatusCode::TOO_MANY_REQUESTS, "Too many sign-ups just now. Ask the school office.");
    }

    let password = text("password").to_owned();
    match insert(&state.db, text("username"), text("name"), "Teacher", password, false, true).await {
        Ok(_) => {
            let username = auth::normalise_username(text("username"));
            auth::audit(&state, &username, "-", "Sign-up Requested", "").await?;
        }
        // Answered like a new request, so this cannot be used to find out who has an account.
        Err(Error::Rejected(StatusCode::CONFLICT, _)) => {}
        Err(error) => return Err(error),
    }
    Ok(StatusCode::ACCEPTED)
}

pub async fn list(State(state): State<AppState>) -> Result<Json<Value>> {
    // With the teacher record each account would open, for an Admin to check before approving.
    let rows: Vec<(String, String, String, String, bool, bool, bool, Option<String>)> = sqlx::query_as(
        "SELECT id::text, username, display_name, role, must_change_password, disabled_at IS NOT NULL,
                awaiting_approval,
                (SELECT string_agg(t.name || ' (' || t.staff_number || ')', ', ')
                 FROM teachers t WHERE t.email = users.username OR t.phone = users.username)
         FROM users ORDER BY awaiting_approval DESC, display_name, username",
    )
    .fetch_all(&state.db)
    .await?;
    let users: Vec<Value> = rows
        .into_iter()
        .map(|(id, username, name, role, must_change, disabled, awaiting, teacher)| {
            json!({
                "id": id,
                "username": username,
                "name": name,
                "role": role,
                "mustChangePassword": must_change,
                "disabled": disabled,
                "awaitingApproval": awaiting,
                "teacherRecord": teacher,
            })
        })
        .collect();
    Ok(Json(json!({ "users": users })))
}

pub async fn add(
    State(state): State<AppState>,
    Extension(admin): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    let text = |name: &str| body[name].as_str().unwrap_or("");
    not_admin(body["role"].as_str())?;
    let temporary = password::temporary()?;
    let id = create(&state.db, text("username"), text("name"), text("role"), temporary.clone(), true).await?;
    let detail = format!("{} as {}", auth::normalise_username(text("username")), text("role"));
    auth::audit(&state, &admin.username, &admin.role, "Account Created", &detail).await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id, "temporaryPassword": temporary }))))
}

/// Approves or rejects a sign-up. Rejecting removes it, which frees the username.
async fn decide(state: &AppState, admin: &User, id: &str, approve: bool) -> Result<Json<Value>> {
    let query = if approve {
        "UPDATE users SET awaiting_approval = false WHERE id::text = $1 AND awaiting_approval RETURNING username"
    } else {
        "DELETE FROM users WHERE id::text = $1 AND awaiting_approval RETURNING username"
    };
    let row: Option<(String,)> = sqlx::query_as(query).bind(id).fetch_optional(&state.db).await?;
    let Some((username,)) = row else {
        return reject(StatusCode::NOT_FOUND, "No sign-up is waiting under that account.");
    };
    let action = if approve { "Sign-up Approved" } else { "Sign-up Rejected" };
    auth::audit(state, &admin.username, &admin.role, action, &username).await?;
    Ok(Json(json!({ "temporaryPassword": null })))
}

/// Approves or rejects a sign-up (`approve`), or changes the role, disables or enables, or resets
/// the password. Each of the latter ends the account's sessions.
pub async fn update(
    State(state): State<AppState>,
    Extension(admin): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<Json<Value>> {
    if id == admin.id {
        return reject(StatusCode::BAD_REQUEST, "You cannot change your own account here.");
    }
    if let Some(approve) = body["approve"].as_bool() {
        return decide(&state, &admin, &id, approve).await;
    }
    let role = body["role"].as_str();
    if role.is_some_and(|r| !ROLES.contains(&r)) {
        return reject(StatusCode::BAD_REQUEST, "Unknown role.");
    }
    not_admin(role)?;
    let disabled = body["disabled"].as_bool();
    let temporary = match body["resetPassword"].as_bool() {
        Some(true) => Some(password::temporary()?),
        _ => None,
    };
    if role.is_none() && disabled.is_none() && temporary.is_none() {
        return reject(StatusCode::BAD_REQUEST, "Nothing to change.");
    }
    let hash = match &temporary {
        Some(password) => Some(password::hash(password.clone()).await?),
        None => None,
    };
    let row: Option<(String,)> = sqlx::query_as(
        "UPDATE users SET
             role = COALESCE($2, role),
             disabled_at = CASE WHEN $3 IS NULL THEN disabled_at WHEN $3 THEN COALESCE(disabled_at, now()) END,
             password_hash = COALESCE($4, password_hash),
             must_change_password = must_change_password OR $4 IS NOT NULL,
             session_version = session_version + 1
         WHERE id::text = $1 AND NOT awaiting_approval RETURNING username",
    )
    .bind(&id)
    .bind(role)
    .bind(disabled)
    .bind(hash)
    .fetch_optional(&state.db)
    .await?;
    let Some((username,)) = row else {
        return reject(StatusCode::NOT_FOUND, "No such account.");
    };

    let mut changes = Vec::new();
    if let Some(role) = role {
        changes.push(format!("role set to {role}"));
    }
    if let Some(disabled) = disabled {
        changes.push(if disabled { "disabled" } else { "enabled" }.to_owned());
    }
    if temporary.is_some() {
        changes.push("password reset".to_owned());
    }
    let detail = format!("{username}: {}", changes.join(", "));
    auth::audit(&state, &admin.username, &admin.role, "Account Changed", &detail).await?;
    Ok(Json(json!({ "temporaryPassword": temporary })))
}
