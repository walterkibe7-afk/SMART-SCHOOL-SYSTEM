//! The simpler lists of the school: each kind has fixed fields and the roles that keep it.

use super::{allow, date, one_of, optional, record, refused, required, strings, today, transport};
use crate::{
    auth::User,
    error::{reject, Result},
    AppState,
};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Extension, Json,
};
use serde_json::{json, Map, Value};
use sqlx::PgPool;

enum Is {
    Text,
    Maybe,
    Number,
    Date,
    Grade,
    Choice(&'static [&'static str]),
}
use Is::*;

struct Kind {
    name: &'static str,
    /// The part of the school, for the audit log.
    area: &'static str,
    /// Who adds to it and changes it. They can also read it.
    keepers: &'static [&'static str],
    /// Who else reads it.
    readers: &'static [&'static str],
    newest_first: bool,
    /// The first field names the record in the audit log. Empty when only the server adds them.
    fields: &'static [(&'static str, Is)],
}

const TRANSPORT: &[&str] = &["Admin", "Transport officer"];
const KITCHEN: &[&str] = &["Admin", "Kitchen manager"];
const SPORTS: &[&str] = &["Admin", "Sports master"];
const STORE: &[&str] = &["Admin", "Store keeper"];
const LIBRARY: &[&str] = &["Admin", "Librarian"];
const FINANCE: &[&str] = &["Admin", "Bursar"];
const DAYS: &[&str] = &["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
/// Spending above this waits for an Admin.
const APPROVAL_LIMIT: f64 = 50_000.0;
const LOAN_DAYS: i64 = 14;

const KINDS: &[Kind] = &[
    Kind { name: "buses", area: "Transport", keepers: TRANSPORT, readers: &["Parent", "Driver"], newest_first: false, fields: &[
        ("regNumber", Text), ("model", Text), ("capacity", Number), ("driverName", Text), ("driverPhone", Text),
        ("conductorName", Maybe), ("insuranceExpiry", Date), ("inspectionExpiry", Date), ("routeId", Maybe),
    ] },
    Kind { name: "routes", area: "Transport", keepers: TRANSPORT, readers: &["Registrar", "Parent", "Driver"], newest_first: false, fields: &[
        ("name", Text), ("morningDeparture", Text), ("eveningDeparture", Text),
        ("termFeeKES", Number), ("assignedBusId", Maybe),
    ] },
    Kind { name: "notices", area: "Students & Parents", keepers: &["Admin"], readers: &["Registrar", "Parent"], newest_first: true, fields: &[
        ("titleEn", Text), ("bodyEn", Text),
    ] },
    Kind { name: "smsLogs", area: "Students & Parents", keepers: &["Admin", "Registrar"], readers: &[], newest_first: true, fields: &[
        ("recipientName", Text), ("phone", Text), ("message", Text),
        ("category", Choice(&["Fees", "Attendance", "Transport", "General", "Exams"])),
    ] },
    Kind { name: "weeklyMenu", area: "Kitchen", keepers: KITCHEN, readers: &[], newest_first: false, fields: &[
        ("day", Choice(DAYS)), ("breakTea", Text), ("lunchMain", Text), ("lunchSide", Maybe), ("fruit", Maybe),
    ] },
    Kind { name: "mealCounts", area: "Kitchen", keepers: KITCHEN, readers: &[], newest_first: true, fields: &[
        ("note", Text), ("plannedCount", Number), ("servedCount", Number), ("staffCount", Number),
    ] },
    Kind { name: "suppliers", area: "Kitchen", keepers: KITCHEN, readers: &[], newest_first: false, fields: &[
        ("name", Text), ("category", Text), ("phone", Text), ("location", Maybe), ("paymentTerms", Maybe),
    ] },
    Kind { name: "kitchenStock", area: "Kitchen", keepers: KITCHEN, readers: &[], newest_first: false, fields: &[
        ("name", Text), ("unit", Text), ("quantity", Number), ("reorderLevel", Number), ("supplierId", Maybe),
        ("unitCostKES", Number),
    ] },
    Kind { name: "sportsTeams", area: "Sports", keepers: SPORTS, readers: &[], newest_first: false, fields: &[
        ("name", Text), ("sport", Choice(&["Football", "Netball", "Athletics", "Swimming"])), ("coachName", Text),
        ("ageGroup", Text), ("playerCount", Number), ("captainName", Maybe),
    ] },
    Kind { name: "sportsFixtures", area: "Sports", keepers: SPORTS, readers: &[], newest_first: true, fields: &[
        ("teamName", Text), ("opponent", Text), ("venue", Maybe), ("date", Date), ("time", Maybe),
    ] },
    Kind { name: "sportsEquipment", area: "Sports", keepers: SPORTS, readers: &[], newest_first: false, fields: &[
        ("item", Text), ("sport", Text), ("quantity", Number), ("condition", Choice(&["Good", "Fair", "Replace"])),
    ] },
    Kind { name: "uniformItems", area: "Uniform", keepers: STORE, readers: &[], newest_first: false, fields: &[
        ("name", Text), ("size", Text), ("quantity", Number), ("reorderLevel", Number), ("priceKES", Number),
    ] },
    Kind { name: "uniformIssues", area: "Uniform", keepers: STORE, readers: &[], newest_first: true, fields: &[] },
    Kind { name: "textbooks", area: "Books", keepers: STORE, readers: &[], newest_first: false, fields: &[
        ("title", Text), ("subject", Text), ("grade", Grade), ("publisher", Maybe), ("totalCopies", Number),
    ] },
    Kind { name: "textbookIssues", area: "Books", keepers: STORE, readers: &[], newest_first: true, fields: &[] },
    Kind { name: "libraryBooks", area: "Library", keepers: LIBRARY, readers: &[], newest_first: false, fields: &[
        ("title", Text), ("author", Text), ("isbn", Maybe),
        ("category", Choice(&["Fiction", "Kiswahili", "Science", "History", "Biography"])),
        ("shelf", Maybe), ("totalCopies", Number),
    ] },
    Kind { name: "libraryLoans", area: "Library", keepers: LIBRARY, readers: &[], newest_first: true, fields: &[] },
    Kind { name: "expenses", area: "Finance", keepers: FINANCE, readers: &[], newest_first: true, fields: &[
        ("title", Text), ("vendor", Text), ("amountKES", Number),
        ("category", Choice(&["Kitchen", "Transport", "Stationery", "Maintenance", "Utilities", "Sports"])),
    ] },
];

fn kind(name: &str) -> Result<&'static Kind> {
    match KINDS.iter().find(|k| k.name == name) {
        Some(kind) => Ok(kind),
        None => reject(StatusCode::NOT_FOUND, "No such list."),
    }
}

/// Every list by name. Those the role may not read are empty.
pub async fn visible(db: &PgPool, role: &str) -> Result<Map<String, Value>> {
    let mut lists = Map::new();
    let mut names = Vec::new();
    for kind in KINDS {
        lists.insert(kind.name.into(), json!([]));
        if kind.keepers.contains(&role) || kind.readers.contains(&role) {
            names.push(kind.name.to_owned());
        }
    }
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT kind, (data || jsonb_build_object('id', id, 'createdAt', created_at))::text
         FROM records WHERE kind = ANY($1) ORDER BY created_at",
    )
    .bind(names)
    .fetch_all(db)
    .await?;
    for (name, data) in rows {
        if let Some(list) = lists.get_mut(&name).and_then(Value::as_array_mut) {
            list.push(serde_json::from_str(&data).unwrap_or_default());
        }
    }
    for kind in KINDS.iter().filter(|k| k.newest_first) {
        if let Some(list) = lists.get_mut(kind.name).and_then(Value::as_array_mut) {
            list.reverse();
        }
    }
    Ok(lists)
}

fn number(body: &Value, name: &str) -> Result<f64> {
    match body[name].as_f64().filter(|n| (0.0..=100_000_000.0).contains(n)) {
        Some(n) => Ok(n),
        None => reject(StatusCode::BAD_REQUEST, "Enter a number that is zero or more."),
    }
}

/// Only the known fields, each checked.
fn clean(kind: &Kind, body: &Value) -> Result<Value> {
    let mut data = Map::new();
    for (name, is) in kind.fields {
        let value = match is {
            Text => json!(required(body, name, 1000)?),
            Maybe => json!(optional(body, name, 1000)?),
            Number => {
                number(body, name)?;
                body[*name].clone()
            }
            Date => json!(date(&required(body, name, 10)?)?.to_string()),
            Grade => match body[*name].as_i64().filter(|g| (1..=6).contains(g)) {
                Some(grade) => json!(grade),
                None => return reject(StatusCode::BAD_REQUEST, "Choose a grade."),
            },
            Choice(choices) => json!(one_of(body, name, choices)?),
        };
        data.insert((*name).into(), value);
    }
    Ok(Value::Object(data))
}

async fn insert(tx: &mut sqlx::PgConnection, kind: &str, data: &Value) -> Result<String> {
    let (id,): (String,) = sqlx::query_as("INSERT INTO records (kind, data) VALUES ($1, $2::text::jsonb) RETURNING id::text")
        .bind(kind)
        .bind(data.to_string())
        .fetch_one(tx)
        .await
        .map_err(|e| refused(e, "Someone else saved this at the same time. Try again."))?;
    Ok(id)
}

/// Merges `patch` into a record.
async fn merge(tx: &mut sqlx::PgConnection, id: &str, patch: Value) -> Result<()> {
    sqlx::query("UPDATE records SET data = data || $2::text::jsonb WHERE id::text = $1")
        .bind(id)
        .bind(patch.to_string())
        .execute(tx)
        .await?;
    Ok(())
}

/// The record, locked until the transaction ends so counts cannot be changed twice at once.
pub(super) async fn locked(tx: &mut sqlx::PgConnection, kind: &str, id: &str) -> Result<Value> {
    let row: Option<(String,)> =
        sqlx::query_as("SELECT data::text FROM records WHERE kind = $1 AND id::text = $2 FOR UPDATE")
            .bind(kind)
            .bind(id)
            .fetch_optional(tx)
            .await?;
    match row {
        Some((data,)) => Ok(serde_json::from_str(&data).unwrap_or_default()),
        None => reject(StatusCode::NOT_FOUND, "That record is not there any more."),
    }
}

/// Points one side of the bus and route pair at the other, and frees whoever had it before.
async fn pair(tx: &mut sqlx::PgConnection, field: &'static str, holder: &str, value: &str) -> Result<()> {
    sqlx::query("UPDATE records SET data = jsonb_set(data, ARRAY[$1], '\"\"') WHERE data->>$1 = $2 AND id::text <> $3")
        .bind(field)
        .bind(value)
        .bind(holder)
        .execute(&mut *tx)
        .await?;
    merge(tx, holder, json!({ field: value })).await
}

pub async fn add(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(name): Path<String>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    let kind = kind(&name)?;
    allow(&user, kind.keepers)?;
    if kind.fields.is_empty() {
        return reject(StatusCode::BAD_REQUEST, "These are added by issuing an item.");
    }
    let mut data = clean(kind, &body)?;
    let day = today(&state).to_string();
    let mut tx = state.db.begin().await?;
    match kind.name {
        "buses" => data["status"] = json!("Active"),
        "notices" => {
            data["date"] = json!(day);
            data["audience"] = json!("All Parents");
        }
        "mealCounts" => data["date"] = json!(day),
        "kitchenStock" => data["lastRestocked"] = json!(day),
        "sportsFixtures" => data["status"] = json!("Upcoming"),
        "textbooks" => data["issuedCopies"] = json!(0),
        "libraryBooks" => data["availableCopies"] = data["totalCopies"].clone(),
        // No SMS provider is connected, so nothing may claim to have been delivered.
        "smsLogs" => {
            data["sentBy"] = json!(user.name);
            data["status"] = json!("Not sent");
        }
        "expenses" => {
            let waits = number(&data, "amountKES")? > APPROVAL_LIMIT;
            data["status"] = json!(if waits { "Pending approval" } else { "Approved" });
            data["date"] = json!(day);
            data["requestedBy"] = json!(user.name);
        }
        "weeklyMenu" => {
            sqlx::query("DELETE FROM records WHERE kind = 'weeklyMenu' AND data->>'day' = $1")
                .bind(data["day"].as_str())
                .execute(&mut *tx)
                .await?;
        }
        _ => {}
    }
    // The other side of the pair must exist.
    let other = match kind.name {
        "buses" => Some(("routes", "routeId", "assignedBusId")),
        "routes" => Some(("buses", "assignedBusId", "routeId")),
        _ => None,
    }
    .map(|(list, own, theirs)| (list, own, theirs, data[own].as_str().unwrap_or("").to_owned()))
    .filter(|(.., id)| !id.is_empty());
    if let Some((list, .., id)) = &other {
        locked(&mut tx, list, id).await?;
    }
    let id = insert(&mut tx, kind.name, &data).await?;
    if kind.name == "routes" {
        for stop in strings(&body["stopNames"]).iter().take(50) {
            transport::insert_stop(&mut tx, &id, &json!({ "name": stop })).await?;
        }
    }
    if let Some((_, own, theirs, other)) = &other {
        pair(&mut tx, own, &id, other).await?;
        pair(&mut tx, theirs, other, &id).await?;
    }
    tx.commit().await?;

    let label = data[kind.fields[0].0].as_str().unwrap_or("").to_owned();
    record(&state, &user, kind.area, "Record Added", &format!("{name}: {label}")).await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}

/// The one change each list allows.
pub async fn change(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path((name, id)): Path<(String, String)>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    let kind = kind(&name)?;
    allow(&user, if kind.name == "expenses" { &["Admin"] } else { kind.keepers })?;
    let day = today(&state).to_string();
    let mut tx = state.db.begin().await?;
    let data = locked(&mut tx, kind.name, &id).await?;
    let count = |field: &str| data[field].as_f64().unwrap_or(0.0);

    let (patch, what) = match kind.name {
        "buses" => {
            let field = one_of(&body, "field", &["insuranceExpiry", "inspectionExpiry"])?;
            let until = date(&required(&body, "date", 10)?)?.to_string();
            (json!({ field.as_str(): until }), format!("{field} {until}"))
        }
        "kitchenStock" | "uniformItems" => {
            let Some(added) = body["add"].as_f64().filter(|n| n.abs() <= 1_000_000.0) else {
                return reject(StatusCode::BAD_REQUEST, "Enter how many to add or take away.");
            };
            let mut patch = json!({ "quantity": (count("quantity") + added).max(0.0) });
            if kind.name == "kitchenStock" && added > 0.0 {
                patch["lastRestocked"] = json!(day);
            }
            (patch, format!("{added:+}"))
        }
        "sportsFixtures" => {
            let result = required(&body, "result", 100)?;
            (json!({ "status": "Completed", "result": result }), result)
        }
        "expenses" => {
            let decision = one_of(&body, "decision", &["Approved", "Rejected"])?;
            if data["status"] != "Pending approval" {
                return reject(StatusCode::CONFLICT, "This expense is already decided.");
            }
            (json!({ "status": decision, "decided": true }), decision)
        }
        "textbookIssues" | "libraryLoans" => {
            if data["status"] == "Returned" {
                return reject(StatusCode::CONFLICT, "This book is already returned.");
            }
            let (list, field, back) = match kind.name {
                "textbookIssues" => ("textbooks", "issuedCopies", -1.0),
                _ => ("libraryBooks", "availableCopies", 1.0),
            };
            let book = data["bookId"].as_str().unwrap_or("").to_owned();
            let copies = locked(&mut tx, list, &book).await?[field].as_f64().unwrap_or(0.0);
            merge(&mut tx, &book, json!({ field: (copies + back).max(0.0) })).await?;
            let when = if kind.name == "libraryLoans" { "returnedDate" } else { "returnDate" };
            (json!({ "status": "Returned", when: day }), "returned".to_owned())
        }
        _ => return reject(StatusCode::BAD_REQUEST, "This list cannot be changed."),
    };
    merge(&mut tx, &id, patch).await?;
    tx.commit().await?;

    let label = ["name", "title", "regNumber", "teamName", "bookTitle"].iter().find_map(|f| data[*f].as_str()).unwrap_or("");
    record(&state, &user, kind.area, "Record Changed", &format!("{name}: {label} {what}")).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Hands an item in stock to a pupil.
pub async fn issue(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path((name, id)): Path<(String, String)>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    let kind = kind(&name)?;
    allow(&user, kind.keepers)?;
    let mut tx = state.db.begin().await?;
    let student: Option<(String, String)> =
        sqlx::query_as("SELECT name, admission_number FROM students WHERE admission_number = $1 AND status = 'Active'")
            .bind(required(&body, "admissionNumber", 40)?)
            .fetch_optional(&mut *tx)
            .await?;
    let Some((student, admission)) = student else {
        return reject(StatusCode::BAD_REQUEST, "Choose a pupil.");
    };
    let item = locked(&mut tx, kind.name, &id).await?;
    let count = |field: &str| item[field].as_f64().unwrap_or(0.0);
    let day = today(&state);
    let none_left = || reject(StatusCode::CONFLICT, "There are not enough left in stock.");
    let (list, mut data) = match kind.name {
        "uniformItems" => {
            let Some(qty) = body["qty"].as_i64().filter(|q| (1..=1000).contains(q)) else {
                return reject(StatusCode::BAD_REQUEST, "Enter how many to issue.");
            };
            let left = count("quantity") - qty as f64;
            if left < 0.0 {
                return none_left();
            }
            merge(&mut tx, &id, json!({ "quantity": left })).await?;
            let paid = one_of(&body, "paymentStatus", &["Paid", "Billed to fee"])?;
            ("uniformIssues", json!({ "date": day.to_string(), "itemName": item["name"], "size": item["size"],
                "qty": qty, "totalKES": count("priceKES") * qty as f64, "paymentStatus": paid }))
        }
        "textbooks" => {
            if count("issuedCopies") >= count("totalCopies") {
                return none_left();
            }
            merge(&mut tx, &id, json!({ "issuedCopies": count("issuedCopies") + 1.0 })).await?;
            ("textbookIssues", json!({ "date": day.to_string(), "bookId": id, "bookTitle": item["title"],
                "grade": item["grade"], "status": "Issued" }))
        }
        "libraryBooks" => {
            if count("availableCopies") < 1.0 {
                return none_left();
            }
            merge(&mut tx, &id, json!({ "availableCopies": count("availableCopies") - 1.0 })).await?;
            let due = day + chrono::TimeDelta::days(LOAN_DAYS);
            ("libraryLoans", json!({ "borrowedDate": day.to_string(), "dueDate": due.to_string(), "bookId": id,
                "bookTitle": item["title"], "status": "Borrowed" }))
        }
        _ => return reject(StatusCode::BAD_REQUEST, "This cannot be issued."),
    };
    data["studentName"] = json!(student);
    data["admissionNumber"] = json!(admission);
    let new = insert(&mut tx, list, &data).await?;
    tx.commit().await?;
    let label = item["name"].as_str().or(item["title"].as_str()).unwrap_or("");
    record(&state, &user, kind.area, "Item Issued", &format!("{label} to {admission}")).await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": new }))))
}
