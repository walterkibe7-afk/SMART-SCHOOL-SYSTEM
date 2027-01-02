//! Accounts. An Admin creates them, except that a teacher or parent may ask for one by
//! signing up, which stays unusable until an Admin approves it. Admins themselves are made only by the `create-admin` command on the server.

use crate::{
    auth::{self, User},
    error::{reject, Error, Result},
    password,
    school::strings,
    AppState,
};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Extension, Json,
};
use serde_json::{json, Value};
use sqlx::PgPool;

pub const ROLES: [&str; 12] = [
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
    "Driver",
];

/// Sign-ups allowed in an hour, and waiting at once, so strangers cannot flood the list.
const SIGNUPS_PER_HOUR: i64 = 60;
const MAX_AWAITING: i64 = 300;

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
    db: impl sqlx::PgExecutor<'_>,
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
    let (id,): (String,) = sqlx::query_as(
        "INSERT INTO users (username, display_name, role, password_hash, must_change_password, awaiting_approval)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id::text",
    )
    .bind(&username)
    .bind(name)
    .bind(role)
    .bind(hash)
    .bind(must_change)
    .bind(awaiting_approval)
    .fetch_one(db)
    .await
    .map_err(|e| taken(e, "That username already has an account."))?;
    Ok(id)
}

/// A phone number or email that already signs in to an account.
fn taken(error: sqlx::Error, message: &'static str) -> Error {
    match error.as_database_error() {
        Some(e) if e.is_unique_violation() => Error::Rejected(StatusCode::CONFLICT, message),
        _ => error.into(),
    }
}

const RELATIONSHIPS: [&str; 3] = ["Mother", "Father", "Guardian"];

/// The other parent on a family account.
struct Second {
    name: String,
    phone: String,
    relationship: String,
}

fn second_parent(body: &Value, first: &str) -> Result<Option<Second>> {
    if body.is_null() {
        return Ok(None);
    }
    let text = |name: &str| body[name].as_str().unwrap_or("").trim().to_owned();
    let second = Second { name: text("name"), phone: auth::normalise_username(&text("phone")), relationship: text("relationship") };
    if second.name.is_empty() || second.name.chars().count() > 100 {
        return reject(StatusCode::BAD_REQUEST, "Enter the other parent's name.");
    }
    if !second.phone.starts_with('+') || !(10..=16).contains(&second.phone.len()) {
        return reject(StatusCode::BAD_REQUEST, "Enter the other parent's phone number, such as 0712345678.");
    }
    if second.phone == auth::normalise_username(first) {
        return reject(StatusCode::BAD_REQUEST, "The two parents need different phone numbers.");
    }
    if !RELATIONSHIPS.contains(&second.relationship.as_str()) {
        return reject(StatusCode::BAD_REQUEST, "Say how the other parent is related to the children.");
    }
    Ok(Some(second))
}

/// A child has one family account. Checked after a change that lets an account open children.
async fn only_family(tx: &mut sqlx::PgConnection, id: &str) -> Result<()> {
    let (shared,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM family_children a JOIN family_children b ON b.student_id = a.student_id
                        WHERE a.user_id::text = $1 AND b.user_id <> a.user_id)",
    )
    .bind(id)
    .fetch_one(tx)
    .await?;
    if shared {
        return reject(
            StatusCode::CONFLICT,
            "One of these children already has a family account. Add this parent to that account instead.",
        );
    }
    Ok(())
}

/// The app can never make an Admin, so a signed-in Admin cannot either.
fn not_admin(role: Option<&str>) -> Result<()> {
    if role == Some("Admin") {
        return reject(StatusCode::FORBIDDEN, "Admin accounts can only be made on the server.");
    }
    Ok(())
}

/// Open to everyone. The role is Teacher or Parent, whatever else the request says.
/// A parent names their children by admission number. The answer never says whether one exists.
pub async fn sign_up(State(state): State<AppState>, Json(body): Json<Value>) -> Result<StatusCode> {
    let text = |name: &str| body[name].as_str().unwrap_or("");
    let parent = body["role"] == "Parent";
    let children: Vec<String> = strings(&body["admissionNumbers"])
        .iter()
        .map(|a| a.trim().to_uppercase())
        .filter(|a| !a.is_empty())
        .collect();
    if parent {
        if !auth::normalise_username(text("username")).starts_with('+') {
            return reject(StatusCode::BAD_REQUEST, "Enter your phone number, such as 0712345678.");
        }
        if !RELATIONSHIPS.contains(&text("relationship")) {
            return reject(StatusCode::BAD_REQUEST, "Say how you are related to the children.");
        }
        if children.is_empty() || children.len() > 10 || children.iter().any(|c| c.chars().count() > 40) {
            return reject(StatusCode::BAD_REQUEST, "Enter the admission number of each of your children.");
        }
    }

    let second = if parent { second_parent(&body["secondParent"], text("username"))? } else { None };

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
    let mut tx = state.db.begin().await?;
    let role = if parent { "Parent" } else { "Teacher" };
    let mut asked = insert(&mut *tx, text("username"), text("name"), role, password, false, true).await;
    if let (Ok(id), Some(second)) = (&asked, &second) {
        if let Err(error) = set_second(&mut tx, id, Some(second)).await {
            asked = Err(error);
        }
    }
    match asked {
        Ok(id) => {
            if parent {
                sqlx::query(
                    "INSERT INTO parent_signups (user_id, relationship, admission_numbers, second_relationship)
                     VALUES ($1::text::uuid, $2, $3, $4)",
                )
                .bind(&id)
                .bind(text("relationship"))
                .bind(&children)
                .bind(second.map(|s| s.relationship))
                .execute(&mut *tx)
                .await?;
            }
            tx.commit().await?;
            let username = auth::normalise_username(text("username"));
            auth::audit(&state, &username, "-", "Sign-up Requested", "").await?;
        }
        // Answered like a new request, so this cannot be used to find out who has an account.
        Err(Error::Rejected(StatusCode::CONFLICT, _)) => {}
        Err(error) => return Err(error),
    }
    Ok(StatusCode::ACCEPTED)
}

async fn set_second(tx: &mut sqlx::PgConnection, id: &str, second: Option<&Second>) -> Result<()> {
    sqlx::query("UPDATE users SET second_phone = $2, second_name = $3 WHERE id::text = $1")
        .bind(id)
        .bind(second.map(|s| &s.phone))
        .bind(second.map(|s| &s.name))
        .execute(tx)
        .await
        .map_err(|e| taken(e, "The other parent's phone number already has an account."))?;
    Ok(())
}

pub async fn list(State(state): State<AppState>) -> Result<Json<Value>> {
    // With the teacher record each account would open, for an Admin to check before approving.
    #[allow(clippy::type_complexity)]
    let rows: Vec<(String, String, String, String, bool, bool, bool, Option<String>, Option<String>, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT id::text, username, display_name, role, must_change_password, disabled_at IS NOT NULL,
                awaiting_approval,
                (SELECT string_agg(t.name || ' (' || t.staff_number || ')', ', ')
                 FROM teachers t WHERE t.email = users.username OR t.phone = users.username),
                -- What a parent asked for: each child they named, and who the school already has them down for.
                (SELECT json_build_object('relationship', p.relationship, 'secondRelationship', p.second_relationship,
                    'children', (SELECT json_agg(json_build_object('admissionNumber', n.number, 'id', s.id,
                            'name', s.name, 'grade', s.grade, 'stream', s.stream, 'onFile', (
                                SELECT coalesce(json_agg(DISTINCT g.phone), '[]')
                                FROM student_guardians l JOIN guardians g ON g.id = l.guardian_id
                                WHERE l.student_id = s.id AND g.phone IN (users.username, users.second_phone)),
                            'hasFamilyAccount', EXISTS (SELECT 1 FROM family_children f WHERE f.student_id = s.id)))
                        FROM unnest(p.admission_numbers) AS n (number)
                        LEFT JOIN students s ON upper(s.admission_number) = n.number),
                    'alreadyLinked', (SELECT coalesce(json_agg(DISTINCT s.name || ' (' || s.admission_number || ')'), '[]')
                        FROM guardians g JOIN student_guardians l ON l.guardian_id = g.id JOIN students s ON s.id = l.student_id
                        WHERE g.phone IN (users.username, users.second_phone) OR g.email = users.username))::text
                 FROM parent_signups p WHERE p.user_id = users.id AND users.awaiting_approval),
                second_name, second_phone
         FROM users ORDER BY awaiting_approval DESC, display_name, username",
    )
    .fetch_all(&state.db)
    .await?;
    let users: Vec<Value> = rows
        .into_iter()
        .map(|(id, username, name, role, must_change, disabled, awaiting, teacher, parent, second_name, second_phone)| {
            json!({
                "id": id,
                "username": username,
                "name": name,
                "role": role,
                "mustChangePassword": must_change,
                "disabled": disabled,
                "awaitingApproval": awaiting,
                "secondParent": second_phone.map(|phone| json!({ "name": second_name, "phone": phone })),
                "teacherRecord": teacher,
                "parentRequest": parent.and_then(|p| serde_json::from_str::<Value>(&p).ok()),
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
    let mut tx = state.db.begin().await?;
    let id = insert(&mut *tx, text("username"), text("name"), text("role"), temporary.clone(), true, false).await?;
    only_family(&mut tx, &id).await?;
    tx.commit().await?;
    let detail = format!("{} as {}", auth::normalise_username(text("username")), text("role"));
    auth::audit(&state, &admin.username, &admin.role, "Account Created", &detail).await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id, "temporaryPassword": temporary }))))
}

/// Links an approved parent to the children the Admin confirmed, out of those the parent named.
async fn link_children(tx: &mut sqlx::PgConnection, id: &str, confirmed: Vec<String>) -> Result<()> {
    #[allow(clippy::type_complexity)]
    let parent: Option<(String, String, String, Vec<String>, Option<String>, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT u.username, u.display_name, p.relationship, p.admission_numbers,
                u.second_phone, u.second_name, p.second_relationship
         FROM users u JOIN parent_signups p ON p.user_id = u.id WHERE u.id::text = $1",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?;
    let Some((username, name, relationship, named, phone, second, second_relationship)) = parent else { return Ok(()) };
    let guardian = guardian_for(tx, &username, &name, &relationship).await?;
    if let (Some(phone), Some(second), Some(relationship)) = (phone, second, second_relationship) {
        guardian_for(tx, &phone, &second, &relationship).await?;
    }
    sqlx::query(
        "INSERT INTO student_guardians (student_id, guardian_id)
         SELECT id, $1::text::uuid FROM students WHERE id::text = ANY($2) AND upper(admission_number) = ANY($3)
         ON CONFLICT DO NOTHING",
    )
    .bind(&guardian)
    .bind(confirmed)
    .bind(named)
    .execute(&mut *tx)
    .await?;
    if share_children(tx, id).await? == 0 {
        return reject(StatusCode::BAD_REQUEST, "Confirm at least one child before approving.");
    }
    only_family(tx, id).await
}

/// Puts both parents down as guardians of every child their account opens. Returns how many children.
async fn share_children(tx: &mut sqlx::PgConnection, id: &str) -> Result<i64> {
    sqlx::query(
        "INSERT INTO student_guardians (student_id, guardian_id)
         SELECT f.student_id, g.id FROM family_children f JOIN users u ON u.id = f.user_id
         JOIN guardians g ON g.phone IN (u.username, u.second_phone) OR g.email = u.username
         WHERE f.user_id::text = $1 ON CONFLICT DO NOTHING",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;
    let (children,): (i64,) = sqlx::query_as("SELECT count(*) FROM family_children WHERE user_id::text = $1")
        .bind(id)
        .fetch_one(tx)
        .await?;
    Ok(children)
}

/// The guardian record with this phone number or email, made if there is none.
async fn guardian_for(tx: &mut sqlx::PgConnection, username: &str, name: &str, relationship: &str) -> Result<String> {
    let found: Option<(String,)> =
        sqlx::query_as("SELECT id::text FROM guardians WHERE phone = $1 OR email = $1 ORDER BY name LIMIT 1")
            .bind(username)
            .fetch_optional(&mut *tx)
            .await?;
    match found {
        Some((guardian,)) => Ok(guardian),
        None => {
            let (guardian,): (String,) =
                sqlx::query_as("INSERT INTO guardians (name, relationship, phone) VALUES ($1, $2, $3) RETURNING id::text")
                    .bind(name)
                    .bind(relationship)
                    .bind(username)
                    .fetch_one(&mut *tx)
                    .await?;
            Ok(guardian)
        }
    }
}

/// Adds, replaces or (with null) removes the other parent on a family account.
async fn change_second(state: &AppState, admin: &User, id: &str, body: &Value) -> Result<Json<Value>> {
    let mut tx = state.db.begin().await?;
    let row: Option<(String,)> =
        sqlx::query_as("SELECT username FROM users WHERE id::text = $1 AND role = 'Parent' AND NOT awaiting_approval FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
    let Some((username,)) = row else {
        return reject(StatusCode::NOT_FOUND, "No such parent account.");
    };
    let second = second_parent(body, &username)?;
    set_second(&mut tx, id, second.as_ref()).await?;
    if let Some(second) = &second {
        guardian_for(&mut tx, &second.phone, &second.name, &second.relationship).await?;
        share_children(&mut tx, id).await?;
        only_family(&mut tx, id).await?;
    }
    tx.commit().await?;
    let detail = match &second {
        Some(second) => format!("{username}: other parent set to {}", second.phone),
        None => format!("{username}: other parent removed"),
    };
    auth::audit(state, &admin.username, &admin.role, "Account Changed", &detail).await?;
    Ok(Json(json!({ "temporaryPassword": null })))
}

/// Approves or rejects a sign-up. Rejecting removes it, which frees the username.
async fn decide(state: &AppState, admin: &User, id: &str, approve: bool, children: Vec<String>) -> Result<Json<Value>> {
    let query = if approve {
        "UPDATE users SET awaiting_approval = false WHERE id::text = $1 AND awaiting_approval RETURNING username"
    } else {
        "DELETE FROM users WHERE id::text = $1 AND awaiting_approval RETURNING username"
    };
    let mut tx = state.db.begin().await?;
    let row: Option<(String,)> = sqlx::query_as(query).bind(id).fetch_optional(&mut *tx).await?;
    let Some((username,)) = row else {
        return reject(StatusCode::NOT_FOUND, "No sign-up is waiting under that account.");
    };
    if approve {
        link_children(&mut tx, id, children).await?;
    }
    tx.commit().await?;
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
        return decide(&state, &admin, &id, approve, strings(&body["studentIds"])).await;
    }
    if let Some(second) = body.get("secondParent") {
        return change_second(&state, &admin, &id, second).await;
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
    let mut tx = state.db.begin().await?;
    let row: Option<(String,)> = sqlx::query_as(
        "UPDATE users SET
             role = COALESCE($2, role),
             second_phone = CASE WHEN COALESCE($2, role) = 'Parent' THEN second_phone END,
             second_name = CASE WHEN COALESCE($2, role) = 'Parent' THEN second_name END,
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
    .fetch_optional(&mut *tx)
    .await?;
    let Some((username,)) = row else {
        return reject(StatusCode::NOT_FOUND, "No such account.");
    };
    if role.is_some() || disabled == Some(false) {
        only_family(&mut tx, &id).await?;
    }
    tx.commit().await?;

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
