use super::{curriculum, exams, fees, one_family_each, allow, date, one_of, optional, own_records, record, refused, required, strings, today, transport};
use crate::{
    auth::{normalise_username, User},
    error::{reject, Result},
    AppState,
};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Extension, Json,
};
use serde_json::{json, Value};

const OFFICE: [&str; 2] = ["Admin", "Registrar"];

type Created = Result<(StatusCode, Json<Value>)>;
type Done = Result<StatusCode>;

fn created(value: Value) -> Created {
    Ok((StatusCode::CREATED, Json(value)))
}

/// Places the student in the emptier stream and gives the next admission number.
pub async fn admit(State(state): State<AppState>, Extension(user): Extension<User>, Json(body): Json<Value>) -> Created {
    allow(&user, &OFFICE)?;
    let name = required(&body, "name", 100)?;
    let gender = one_of(&body, "gender", &["M", "F"])?;
    let grade = body["grade"].as_i64().filter(|g| (1..=6).contains(g));
    let Some(grade) = grade.map(|g| g as i32) else {
        return reject(StatusCode::BAD_REQUEST, "Choose a grade.");
    };
    if body["passedInterview"] != true {
        return reject(StatusCode::BAD_REQUEST, "Confirm the student passed the interview before admitting.");
    }

    let mut tx = state.db.begin().await?;
    // Locked, so two people admitting at once cannot both take the last place.
    sqlx::query("SELECT id FROM streams WHERE grade = $1 FOR UPDATE").bind(grade).execute(&mut *tx).await?;
    let streams: Vec<(String, i32, i64)> = sqlx::query_as(
        "SELECT stream, capacity, (SELECT count(*) FROM students s
             WHERE s.grade = t.grade AND s.stream = t.stream AND s.status = 'Active')
         FROM streams t WHERE grade = $1 ORDER BY 3, 1",
    )
    .bind(grade)
    .fetch_all(&mut *tx)
    .await?;

    let stream = match streams.iter().find(|(_, capacity, taken)| *taken < i64::from(*capacity)) {
        Some((stream, ..)) => stream.clone(),
        None => {
            // Full: admitting anyway is an explicit decision, and adds one place.
            let forced = body["forcedStream"].as_str().filter(|f| streams.iter().any(|s| s.0 == *f));
            let Some(forced) = forced else {
                return reject(StatusCode::CONFLICT, "No spots available in this grade.");
            };
            sqlx::query("UPDATE streams SET capacity = capacity + 1 WHERE grade = $1 AND stream = $2")
                .bind(grade)
                .bind(forced)
                .execute(&mut *tx)
                .await?;
            forced.to_owned()
        }
    };

    let (year, term) = fees::current(&mut *tx).await?;
    let (id, admission): (String, String) = sqlx::query_as(
        "INSERT INTO students (admission_number, name, gender, grade, stream, year, term, date_admitted, term_fee)
         VALUES ('MR-' || $1 || '-' || lpad(nextval('admission_numbers')::text, 3, '0'),
                 $2, $3, $4, $5, $1, $6, $7::date,
                 (SELECT tuition + meals + activity + books + exam + development FROM term_fees WHERE grade = $4))
         RETURNING id::text, admission_number",
    )
    .bind(year)
    .bind(&name)
    .bind(&gender)
    .bind(grade)
    .bind(&stream)
    .bind(term)
    .bind(today(&state).to_string())
    .fetch_one(&mut *tx)
    .await?;
    if !body["home"].is_null() {
        transport::set_home(&mut tx, &id, &body["home"]).await?;
    }
    tx.commit().await?;

    let detail = format!("{name} ({admission}) placed in Grade {grade} {stream}.");
    record(&state, &user, "Registration", "Student Admitted", &detail).await?;
    created(json!({ "id": id, "admissionNumber": admission, "name": name, "grade": grade, "stream": stream }))
}

/// Who changes route: the pupil, or with `moveFamily` every sibling on a bus too.
async fn moving(tx: &mut sqlx::PgConnection, body: &Value, id: &str) -> Result<Vec<String>> {
    if body["moveFamily"] == true {
        return transport::riding_family(tx, id).await;
    }
    Ok(vec![id.to_owned()])
}

/// Status, guardians, home, bus route and KEMIS details.
pub async fn update_student(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Done {
    allow(&user, &OFFICE)?;
    let mut tx = state.db.begin().await?;
    let found: Option<(String,)> =
        sqlx::query_as("SELECT admission_number FROM students WHERE id::text = $1 FOR UPDATE")
            .bind(&id)
            .fetch_optional(&mut *tx)
            .await?;
    let Some((admission,)) = found else {
        return reject(StatusCode::NOT_FOUND, "No such student.");
    };
    let mut changes = Vec::new();

    if body.get("status").is_some() {
        let status = one_of(&body, "status", &["Active", "Transferred out", "Withdrawn", "Graduated"])?;
        sqlx::query("UPDATE students SET status = $2 WHERE id::text = $1")
            .bind(&id)
            .bind(&status)
            .execute(&mut *tx)
            .await?;
        changes.push(format!("status {status}"));
    }
    if body.get("transportRouteId").is_some() {
        let route = optional(&body, "transportRouteId", 60)?;
        if route.is_empty() {
            // Leaving the bus does not refund the term. An Admin can take the charge off below.
            transport::leave_trips(&mut tx, std::slice::from_ref(&id), "").await?;
            sqlx::query("UPDATE students SET transport_route_id = NULL, stop_id = NULL, evening_stop_id = NULL WHERE id::text = $1").bind(&id).execute(&mut *tx).await?;
        } else {
            let family = moving(&mut tx, &body, &id).await?;
            transport::join(&mut tx, &family, &route, None).await?;
        }
        changes.push("bus route".into());
    }
    // A stop says which route it is on.
    if body.get("stopId").is_some() {
        let stops = transport::stops_in(&mut tx, &body).await?;
        // The others change route with them, and are given their own stops afterwards.
        let family = moving(&mut tx, &body, &id).await?;
        if family.len() > 1 {
            transport::join(&mut tx, &family, &stops.route, None).await?;
        }
        transport::join(&mut tx, std::slice::from_ref(&id), &stops.route, Some(&stops)).await?;
        changes.push("bus stop".into());
    }
    // Linking a guardian or bringing a pupil back can make brothers and sisters of two riders.
    if body.get("guardianIds").is_some() || body.get("status").is_some() {
        transport::same_route(&mut tx, std::slice::from_ref(&id)).await?;
    }
    if body["removeTransportCharge"] == true {
        allow(&user, &["Admin"])?;
        let done = sqlx::query("UPDATE students SET transport_fee = 0 WHERE id::text = $1 AND transport_route_id IS NULL")
            .bind(&id)
            .execute(&mut *tx)
            .await?;
        if done.rows_affected() == 0 {
            return reject(StatusCode::CONFLICT, "Take the pupil off the bus route first.");
        }
        changes.push("transport charge removed".into());
    }
    if body.get("home").is_some() {
        transport::set_home(&mut tx, &id, &body["home"]).await?;
        changes.push("home".into());
    }
    if body.get("guardianIds").is_some() {
        sqlx::query("DELETE FROM student_guardians WHERE student_id::text = $1").bind(&id).execute(&mut *tx).await?;
        sqlx::query(
            "INSERT INTO student_guardians (student_id, guardian_id)
             SELECT s.id, g.id FROM students s, guardians g WHERE s.id::text = $1 AND g.id::text = ANY($2)",
        )
        .bind(&id)
        .bind(strings(&body["guardianIds"]))
        .execute(&mut *tx)
        .await?;
        one_family_each(&mut tx, std::slice::from_ref(&id)).await?;
        changes.push("guardians".into());
    }
    if let Some(kemis) = body.get("kemis") {
        let status = one_of(kemis, "status", &["Not registered", "Registered", "Needs fixing"])?;
        let registered = optional(kemis, "dateRegistered", 10)?;
        if !registered.is_empty() {
            date(&registered)?;
        }
        sqlx::query(
            "UPDATE students SET kemis_upi = $2, kemis_status = $3, kemis_date = nullif($4, '')::date,
                 kemis_note = $5 WHERE id::text = $1",
        )
        .bind(&id)
        .bind(optional(kemis, "upi", 40)?)
        .bind(&status)
        .bind(registered)
        .bind(optional(kemis, "note", 500)?)
        .execute(&mut *tx)
        .await?;

        let birth_cert = optional(kemis, "birthCertificateNumber", 50)?;
        let verification_status = if kemis.get("verificationStatus").and_then(Value::as_str).is_some_and(|v| !v.is_empty()) {
            one_of(kemis, "verificationStatus", &["pending", "verified", "rejected"])?
        } else {
            "pending".to_owned()
        };
        let mark_synced = kemis["markSynced"].as_bool().unwrap_or(false);
        sqlx::query(
            "INSERT INTO student_government_records (student_id, birth_certificate_number, verification_status, last_synced_at, updated_at)
             VALUES ($1::uuid, $2, $3, CASE WHEN $4 THEN now() ELSE NULL END, now())
             ON CONFLICT (student_id) DO UPDATE SET
                birth_certificate_number = EXCLUDED.birth_certificate_number,
                verification_status = EXCLUDED.verification_status,
                last_synced_at = CASE WHEN $4 THEN now() ELSE student_government_records.last_synced_at END,
                updated_at = now()",
        )
        .bind(&id)
        .bind(&birth_cert)
        .bind(&verification_status)
        .bind(mark_synced)
        .execute(&mut *tx)
        .await?;

        changes.push(format!("KEMIS {status}"));
    }
    tx.commit().await?;

    let detail = format!("{admission}: {}", changes.join(", "));
    record(&state, &user, "Students & Parents", "Student Updated", &detail).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn update_stream(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Done {
    allow(&user, &OFFICE)?;
    let Some(capacity) = body["capacity"].as_i64().filter(|c| (1..=100).contains(c)) else {
        return reject(StatusCode::BAD_REQUEST, "Enter a capacity from 1 to 100.");
    };
    let done = sqlx::query("UPDATE streams SET capacity = $2 WHERE id = $1")
        .bind(&id)
        .bind(capacity as i32)
        .execute(&state.db)
        .await?;
    if done.rows_affected() == 0 {
        return reject(StatusCode::NOT_FOUND, "No such class.");
    }
    record(&state, &user, "Registration", "Stream Capacity Changed", &format!("{id} set to {capacity}")).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Phone and email as they are stored, so they match account usernames.
fn contacts(body: &Value) -> Result<(String, String)> {
    let phone = optional(body, "phone", 30)?;
    let email = optional(body, "email", 100)?;
    let phone = if phone.is_empty() { phone } else { normalise_username(&phone) };
    if !phone.is_empty() && !phone.starts_with('+') {
        return reject(StatusCode::BAD_REQUEST, "Enter a phone number like 0712345678.");
    }
    if !email.is_empty() && !email.contains('@') {
        return reject(StatusCode::BAD_REQUEST, "Enter a valid email address.");
    }
    Ok((phone, email.to_lowercase()))
}

pub async fn add_guardian(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Created {
    allow(&user, &OFFICE)?;
    let name = required(&body, "name", 100)?;
    let relationship = one_of(&body, "relationship", &["Mother", "Father", "Guardian"])?;
    let (phone, email) = contacts(&body)?;
    if phone.is_empty() {
        return reject(StatusCode::BAD_REQUEST, "A guardian needs a phone number.");
    }
    let mut tx = state.db.begin().await?;
    let (id,): (String,) = sqlx::query_as(
        "INSERT INTO guardians (name, relationship, phone, email, location)
         VALUES ($1, $2, $3, $4, $5) RETURNING id::text",
    )
    .bind(&name)
    .bind(relationship)
    .bind(phone)
    .bind(email)
    .bind(optional(&body, "location", 100)?)
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query(
        "INSERT INTO student_guardians (student_id, guardian_id)
         SELECT id, $1::uuid FROM students WHERE id::text = ANY($2)",
    )
    .bind(&id)
    .bind(strings(&body["studentIds"]))
    .execute(&mut *tx)
    .await?;
    one_family_each(&mut tx, &strings(&body["studentIds"])).await?;
    tx.commit().await?;
    record(&state, &user, "Students & Parents", "Guardian Added", &name).await?;
    created(json!({ "id": id }))
}

pub async fn add_teacher(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Created {
    allow(&user, &["Admin"])?;
    let name = required(&body, "name", 100)?;
    let (phone, email) = contacts(&body)?;
    let subjects = strings(&body["subjects"]);
    let (id,): (String,) = sqlx::query_as(
        "INSERT INTO teachers (staff_number, name, role_title, phone, email, tsc_number, subjects)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id::text",
    )
    .bind(required(&body, "staffNumber", 40)?)
    .bind(&name)
    .bind(required(&body, "roleTitle", 60)?)
    .bind(phone)
    .bind(email)
    .bind(optional(&body, "tscNumber", 40)?)
    .bind(subjects)
    .fetch_one(&state.db)
    .await
    .map_err(|e| refused(e, "A teacher with that staff number already exists."))?;
    record(&state, &user, "Teachers", "Teacher Added", &name).await?;
    created(json!({ "id": id }))
}

/// The grade and stream behind a class id such as `g5-blue`.
async fn class(db: &sqlx::PgPool, id: &str) -> Result<(i32, String)> {
    let found: Option<(i32, String)> =
        sqlx::query_as("SELECT grade, stream FROM streams WHERE id = $1").bind(id).fetch_optional(db).await?;
    match found {
        Some(class) => Ok(class),
        None => reject(StatusCode::NOT_FOUND, "No such class."),
    }
}

async fn teacher_name(db: &sqlx::PgPool, id: &str) -> Result<String> {
    let found: Option<(String,)> =
        sqlx::query_as("SELECT name FROM teachers WHERE id::text = $1").bind(id).fetch_optional(db).await?;
    match found {
        Some((name,)) => Ok(name),
        None => reject(StatusCode::NOT_FOUND, "No such teacher."),
    }
}

/// Puts a teacher in charge of a class. An empty teacher leaves the class without one.
pub async fn set_class_teacher(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Done {
    allow(&user, &["Admin"])?;
    let (grade, stream) = class(&state.db, &id).await?;
    let teacher = optional(&body, "teacherId", 40)?;
    let name = if teacher.is_empty() { "nobody".to_owned() } else { teacher_name(&state.db, &teacher).await? };
    sqlx::query("UPDATE streams SET class_teacher_id = nullif($2, '')::uuid WHERE id = $1")
        .bind(&id)
        .bind(&teacher)
        .execute(&state.db)
        .await
        .map_err(|e| refused(e, "That teacher is already the class teacher of another class."))?;
    let detail = format!("Grade {grade} {stream}: {name}");
    record(&state, &user, "Teachers", "Class Teacher Set", &detail).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Sets who teaches a subject in a class, and hands them its lessons on the timetable.
/// An empty teacher removes the subject, which is refused while it still has lessons.
pub async fn set_subject_teacher(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Done {
    allow(&user, &["Admin"])?;
    let (grade, stream) = class(&state.db, &id).await?;
    let mut subject = required(&body, "subject", 60)?;
    let teacher = optional(&body, "teacherId", 40)?;
    // A subject the class does not have yet has to be one KICD sets for its grade.
    let (has,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM class_subjects WHERE grade = $1 AND stream = $2 AND lower(subject) = lower($3))",
    )
    .bind(grade)
    .bind(&stream)
    .bind(&subject)
    .fetch_one(&state.db)
    .await?;
    if !has && !teacher.is_empty() {
        let Some(official) = curriculum::subject(grade, &subject) else {
            return reject(StatusCode::BAD_REQUEST, "KICD has no such subject for this grade.");
        };
        subject = official.to_owned();
    }
    let mut tx = state.db.begin().await?;
    let name = if teacher.is_empty() {
        let (lessons,): (i64,) = sqlx::query_as(
            "SELECT count(*) FROM timetable WHERE grade = $1 AND stream = $2 AND lower(subject) = lower($3)",
        )
        .bind(grade)
        .bind(&stream)
        .bind(&subject)
        .fetch_one(&mut *tx)
        .await?;
        if lessons > 0 {
            return reject(StatusCode::CONFLICT, "This subject still has lessons on the timetable. Choose another teacher instead.");
        }
        sqlx::query("DELETE FROM class_subjects WHERE grade = $1 AND stream = $2 AND lower(subject) = lower($3)")
            .bind(grade)
            .bind(&stream)
            .bind(&subject)
            .execute(&mut *tx)
            .await?;
        "removed".to_owned()
    } else {
        let name = teacher_name(&state.db, &teacher).await?;
        sqlx::query(
            "INSERT INTO class_subjects (grade, stream, subject, teacher_id) VALUES ($1, $2, $3, $4::uuid)
             ON CONFLICT (grade, stream, lower(subject)) DO UPDATE SET teacher_id = excluded.teacher_id",
        )
        .bind(grade)
        .bind(&stream)
        .bind(&subject)
        .bind(&teacher)
        .execute(&mut *tx)
        .await?;
        sqlx::query(
            "UPDATE timetable SET teacher_id = $4::uuid
             WHERE grade = $1 AND stream = $2 AND lower(subject) = lower($3)",
        )
        .bind(grade)
        .bind(&stream)
        .bind(&subject)
        .bind(&teacher)
        .execute(&mut *tx)
        .await
        .map_err(|e| refused(e, "That teacher already has another lesson at one of this subject's times."))?;
        name
    };
    tx.commit().await?;
    let detail = format!("{subject}, Grade {grade} {stream}: {name}");
    record(&state, &user, "Teachers", "Subject Teacher Set", &detail).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn set_attendance(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Done {
    allow(&user, &["Admin"])?;
    let status = one_of(&body, "status", &["Present", "Absent", "On Leave", "Late"])?;
    let found: Option<(String,)> = sqlx::query_as("UPDATE teachers SET attendance = $2 WHERE id::text = $1 RETURNING name")
        .bind(&id)
        .bind(&status)
        .fetch_optional(&state.db)
        .await?;
    let Some((name,)) = found else {
        return reject(StatusCode::NOT_FOUND, "No such teacher.");
    };
    record(&state, &user, "Teachers", "Attendance Updated", &format!("{name} marked {status}.")).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn add_lesson(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Created {
    allow(&user, &["Admin"])?;
    let day = one_of(&body, "day", &["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"])?;
    let period = required(&body, "period", 5)?;
    if chrono::NaiveTime::parse_from_str(&period, "%H:%M").is_err() {
        return reject(StatusCode::BAD_REQUEST, "Enter a start time such as 08:00.");
    }
    let subject = required(&body, "subject", 60)?;
    // The teacher is whoever teaches this subject in this class, never a separate choice.
    let found: Option<(String,)> = sqlx::query_as(
        "INSERT INTO timetable (day, period, subject, teacher_id, grade, stream, room)
         SELECT $1, $2, c.subject, c.teacher_id, c.grade, c.stream, $6 FROM class_subjects c
         WHERE c.grade = $4 AND c.stream = $5 AND lower(c.subject) = lower($3) RETURNING id::text",
    )
    .bind(&day)
    .bind(&period)
    .bind(&subject)
    .bind(body["grade"].as_i64().unwrap_or(0) as i32)
    .bind(required(&body, "stream", 20)?)
    .bind(optional(&body, "room", 60)?)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| refused(e, "That teacher or class already has a lesson then."))?;
    let Some((id,)) = found else {
        return reject(StatusCode::BAD_REQUEST, "Choose who teaches this subject in this class first.");
    };
    record(&state, &user, "Teachers", "Lesson Added", &format!("{subject} {day} {period}")).await?;
    created(json!({ "id": id }))
}

pub async fn request_leave(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Created {
    allow(&user, &["Admin", "Teacher"])?;
    let teacher = required(&body, "teacherId", 40)?;
    if user.role == "Teacher" && !own_records(&state.db, "teachers", &user).await?.contains(&teacher) {
        return reject(StatusCode::FORBIDDEN, "You can only request your own leave.");
    }
    let start = date(&required(&body, "startDate", 10)?)?;
    let end = date(&required(&body, "endDate", 10)?)?;
    if end < start {
        return reject(StatusCode::BAD_REQUEST, "The end date is before the start date.");
    }
    let found: Option<(String,)> = sqlx::query_as(
        "INSERT INTO leave_requests (teacher_id, type, start_date, end_date, reason)
         SELECT id, $2, $3::date, $4::date, $5 FROM teachers WHERE id::text = $1 RETURNING id::text",
    )
    .bind(&teacher)
    .bind(one_of(&body, "type", &["Sick", "Personal", "Workshop", "Compassionate"])?)
    .bind(start.to_string())
    .bind(end.to_string())
    .bind(required(&body, "reason", 500)?)
    .fetch_optional(&state.db)
    .await?;
    let Some((id,)) = found else {
        return reject(StatusCode::NOT_FOUND, "No such teacher.");
    };
    record(&state, &user, "Teachers", "Leave Requested", &format!("{start} to {end}")).await?;
    created(json!({ "id": id }))
}

pub async fn decide_leave(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Done {
    allow(&user, &["Admin"])?;
    let status = one_of(&body, "status", &["Approved", "Rejected"])?;
    let done = sqlx::query("UPDATE leave_requests SET status = $2 WHERE id::text = $1 AND status = 'Pending'")
        .bind(&id)
        .bind(&status)
        .execute(&state.db)
        .await?;
    if done.rows_affected() == 0 {
        return reject(StatusCode::NOT_FOUND, "No pending request with that id.");
    }
    record(&state, &user, "Teachers", &format!("Leave {status}"), &id).await?;
    exams::cover_leave(&state, &id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Bulk class promotion at year-end (e.g. Grade 1 Blue -> Grade 2 Blue, Grade 6 -> Graduated/Alumni)
/// while preserving historical fee ledgers and balances.
pub async fn promote(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &OFFICE)?;
    let Some(from_grade) = body["fromGrade"].as_i64().filter(|g| (1..=6).contains(g)).map(|g| g as i32) else {
        return reject(StatusCode::BAD_REQUEST, "Choose a grade from 1 to 6.");
    };
    let from_stream = body["fromStream"].as_str().map(str::trim).filter(|s| !s.is_empty());
    if let Some(s) = from_stream {
        if !matches!(s, "Blue" | "Yellow") {
            return reject(StatusCode::BAD_REQUEST, "Stream must be Blue or Yellow.");
        }
    }
    let graduate = body["graduate"] == true || from_grade == 6;
    let student_ids = strings(&body["studentIds"]);

    let mut tx = state.db.begin().await?;
    let affected = if graduate {
        let count: i64 = if student_ids.is_empty() {
            sqlx::query_scalar(
                "WITH moved AS (
                    UPDATE students SET status = 'Graduated'
                    WHERE status = 'Active' AND grade = $1 AND ($2::text IS NULL OR stream = $2)
                    RETURNING id
                ) SELECT count(*) FROM moved",
            )
            .bind(from_grade)
            .bind(from_stream)
            .fetch_one(&mut *tx)
            .await?
        } else {
            sqlx::query_scalar(
                "WITH moved AS (
                    UPDATE students SET status = 'Graduated'
                    WHERE status = 'Active' AND grade = $1 AND ($2::text IS NULL OR stream = $2) AND id::text = ANY($3)
                    RETURNING id
                ) SELECT count(*) FROM moved",
            )
            .bind(from_grade)
            .bind(from_stream)
            .bind(&student_ids)
            .fetch_one(&mut *tx)
            .await?
        };
        tx.commit().await?;
        let detail = format!("Grade {from_grade}{} -> Graduated ({count} pupils)", from_stream.map(|s| format!(" {s}")).unwrap_or_default());
        record(&state, &user, "Registration", "Bulk Class Promotion", &detail).await?;
        return Ok((StatusCode::OK, Json(json!({ "promoted": count, "graduated": true }))));
    } else {
        let to_grade = body["toGrade"].as_i64().unwrap_or(i64::from(from_grade + 1));
        if !(2..=6).contains(&to_grade) {
            return reject(StatusCode::BAD_REQUEST, "Target grade must be between 2 and 6.");
        }
        let to_grade = to_grade as i32;
        let to_stream = body["toStream"].as_str().map(str::trim).filter(|s| !s.is_empty());
        if let Some(s) = to_stream {
            if !matches!(s, "Blue" | "Yellow") {
                return reject(StatusCode::BAD_REQUEST, "Target stream must be Blue or Yellow.");
            }
        }
        let update_fee = body["updateTermFee"] == true;
        let count: i64 = if student_ids.is_empty() {
            sqlx::query_scalar(
                "WITH moved AS (
                    UPDATE students s SET
                        grade = $2,
                        stream = coalesce($3, s.stream),
                        term_fee = CASE WHEN $5 THEN (SELECT tuition + meals + activity + books + exam + development FROM term_fees WHERE grade = $2) ELSE s.term_fee END
                    WHERE s.status = 'Active' AND s.grade = $1 AND ($4::text IS NULL OR s.stream = $4)
                    RETURNING s.id
                ) SELECT count(*) FROM moved",
            )
            .bind(from_grade)
            .bind(to_grade)
            .bind(to_stream)
            .bind(from_stream)
            .bind(update_fee)
            .fetch_one(&mut *tx)
            .await?
        } else {
            sqlx::query_scalar(
                "WITH moved AS (
                    UPDATE students s SET
                        grade = $2,
                        stream = coalesce($3, s.stream),
                        term_fee = CASE WHEN $6 THEN (SELECT tuition + meals + activity + books + exam + development FROM term_fees WHERE grade = $2) ELSE s.term_fee END
                    WHERE s.status = 'Active' AND s.grade = $1 AND ($4::text IS NULL OR s.stream = $4) AND s.id::text = ANY($5)
                    RETURNING s.id
                ) SELECT count(*) FROM moved",
            )
            .bind(from_grade)
            .bind(to_grade)
            .bind(to_stream)
            .bind(from_stream)
            .bind(&student_ids)
            .bind(update_fee)
            .fetch_one(&mut *tx)
            .await?
        };
        tx.commit().await?;
        let detail = format!(
            "Grade {from_grade}{} -> Grade {to_grade}{} ({count} pupils)",
            from_stream.map(|s| format!(" {s}")).unwrap_or_default(),
            to_stream.map(|s| format!(" {s}")).unwrap_or_default()
        );
        record(&state, &user, "Registration", "Bulk Class Promotion", &detail).await?;
        count
    };
    Ok((StatusCode::OK, Json(json!({ "promoted": affected, "graduated": false }))))
}

/// Bulk CSV/XLSX student import. Creates students (and optionally links/creates guardians)
/// in a single transaction, validating grades (1..6), streams (Blue/Yellow), and gender (M/F).
pub async fn bulk_import_students(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Created {
    allow(&user, &OFFICE)?;
    let Some(rows) = body["rows"].as_array() else {
        return reject(StatusCode::BAD_REQUEST, "Provide an array of student rows.");
    };
    if rows.is_empty() || rows.len() > 500 {
        return reject(StatusCode::BAD_REQUEST, "Import between 1 and 500 students at a time.");
    }

    let mut tx = state.db.begin().await?;
    let (year, term) = fees::current(&mut *tx).await?;
    let today_str = today(&state).to_string();
    let mut imported = 0usize;
    let mut created_ids: Vec<Value> = Vec::new();

    for (idx, row) in rows.iter().enumerate() {
        let row_num = idx + 1;
        let name = row["name"].as_str().map(str::trim).unwrap_or("");
        if name.is_empty() || name.len() > 100 {
            return reject(StatusCode::BAD_REQUEST, "Each row needs a valid student name.");
        }
        let gender = match row["gender"].as_str().map(str::trim).unwrap_or("").to_uppercase().as_str() {
            "M" | "MALE" => "M",
            "F" | "FEMALE" => "F",
            _ => return reject(StatusCode::BAD_REQUEST, "Each row needs gender M or F."),
        };
        let Some(grade) = row["grade"].as_i64().filter(|g| (1..=6).contains(g)).map(|g| g as i32) else {
            return reject(StatusCode::BAD_REQUEST, "Each row needs a grade between 1 and 6.");
        };
        let stream_raw = row["stream"].as_str().map(str::trim).unwrap_or("Blue");
        let stream = if stream_raw.eq_ignore_ascii_case("yellow") {
            "Yellow"
        } else if stream_raw.eq_ignore_ascii_case("blue") || stream_raw.is_empty() {
            "Blue"
        } else {
            return reject(StatusCode::BAD_REQUEST, "Each row stream must be Blue or Yellow.");
        };

        let custom_adm = row["admissionNumber"].as_str().map(str::trim).unwrap_or("");
        let upi = row["upi"].as_str().map(str::trim).unwrap_or("");
        let kemis_status = if upi.is_empty() { "Not registered" } else { "Registered" };

        let (id, admission): (String, String) = if custom_adm.is_empty() {
            sqlx::query_as(
                "INSERT INTO students (admission_number, name, gender, grade, stream, year, term, date_admitted, term_fee, kemis_upi, kemis_status)
                 VALUES ('MR-' || $1 || '-' || lpad(nextval('admission_numbers')::text, 3, '0'),
                         $2, $3, $4, $5, $1, $6, $7::date,
                         (SELECT tuition + meals + activity + books + exam + development FROM term_fees WHERE grade = $4),
                         $8, $9)
                 RETURNING id::text, admission_number",
            )
            .bind(year)
            .bind(name)
            .bind(gender)
            .bind(grade)
            .bind(stream)
            .bind(&term)
            .bind(&today_str)
            .bind(upi)
            .bind(kemis_status)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| refused(e, "Could not insert student row."))?
        } else {
            sqlx::query_as(
                "INSERT INTO students (admission_number, name, gender, grade, stream, year, term, date_admitted, term_fee, kemis_upi, kemis_status)
                 VALUES ($10, $2, $3, $4, $5, $1, $6, $7::date,
                         (SELECT tuition + meals + activity + books + exam + development FROM term_fees WHERE grade = $4),
                         $8, $9)
                 RETURNING id::text, admission_number",
            )
            .bind(year)
            .bind(name)
            .bind(gender)
            .bind(grade)
            .bind(stream)
            .bind(&term)
            .bind(&today_str)
            .bind(upi)
            .bind(kemis_status)
            .bind(custom_adm)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| refused(e, "A student with that admission number already exists."))?
        };

        // Optionally link or create guardian when guardianName + guardianPhone are provided
        let g_name = row["guardianName"].as_str().map(str::trim).unwrap_or("");
        let g_phone = row["guardianPhone"].as_str().map(str::trim).unwrap_or("");
        let g_rel = match row["guardianRelationship"].as_str().map(str::trim).unwrap_or("Guardian") {
            "Mother" | "Father" | "Guardian" => row["guardianRelationship"].as_str().unwrap_or("Guardian"),
            _ => "Guardian",
        };
        if !g_name.is_empty() && !g_phone.is_empty() {
            let existing_g: Option<(String,)> =
                sqlx::query_as("SELECT id::text FROM guardians WHERE phone = $1 LIMIT 1")
                    .bind(g_phone)
                    .fetch_optional(&mut *tx)
                    .await?;
            let gid = match existing_g {
                Some((gid,)) => gid,
                None => {
                    let (gid,): (String,) = sqlx::query_as(
                        "INSERT INTO guardians (name, relationship, phone) VALUES ($1, $2, $3) RETURNING id::text",
                    )
                    .bind(g_name)
                    .bind(g_rel)
                    .bind(g_phone)
                    .fetch_one(&mut *tx)
                    .await?;
                    gid
                }
            };
            sqlx::query("INSERT INTO student_guardians (student_id, guardian_id) VALUES ($1::uuid, $2::uuid) ON CONFLICT DO NOTHING")
                .bind(&id)
                .bind(&gid)
                .execute(&mut *tx)
                .await?;
        }

        created_ids.push(json!({ "id": id, "admissionNumber": admission, "name": name }));
        imported += 1;
    }

    tx.commit().await?;
    record(&state, &user, "Registration", "Bulk Student Import", &format!("{imported} students imported")).await?;
    created(json!({ "imported": imported, "students": created_ids }))
}

/// Automatically schedules unassigned subject lessons for a class without teacher or class clashes.
pub async fn optimize_timetable(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Created {
    allow(&user, &["Admin"])?;
    let grade = body["grade"].as_i64().filter(|g| (1..=6).contains(g)).map(|g| g as i32);
    let stream = optional(&body, "stream", 20)?;
    let days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
    let periods = ["08:00", "08:40", "09:20", "10:20", "11:00", "11:40", "14:00", "14:40"];

    let mut tx = state.db.begin().await?;
    let subjects: Vec<(i32, String, String, String)> = match (grade, stream.as_str()) {
        (Some(g), s) if !s.is_empty() => {
            sqlx::query_as(
                "SELECT grade, stream, subject, teacher_id::text FROM class_subjects
                 WHERE grade = $1 AND stream = $2 ORDER BY grade, stream, subject",
            )
            .bind(g)
            .bind(s)
            .fetch_all(&mut *tx)
            .await?
        }
        _ => {
            sqlx::query_as(
                "SELECT grade, stream, subject, teacher_id::text FROM class_subjects
                 ORDER BY grade, stream, subject",
            )
            .fetch_all(&mut *tx)
            .await?
        }
    };

    let mut added = 0usize;
    for (g, st, subj, tid) in subjects {
        // Ensure each assigned subject has at least 2 lessons/week if slots are available
        let (existing_count,): (i64,) = sqlx::query_as(
            "SELECT count(*) FROM timetable WHERE grade = $1 AND stream = $2 AND lower(subject) = lower($3)",
        )
        .bind(g)
        .bind(&st)
        .bind(&subj)
        .fetch_one(&mut *tx)
        .await?;

        let target = 2i64.saturating_sub(existing_count);
        let mut placed = 0i64;
        'outer: for day in &days {
            if placed >= target {
                break;
            }
            for period in &periods {
                if placed >= target {
                    break 'outer;
                }
                // Check if class or teacher is already busy at (day, period)
                let (busy,): (bool,) = sqlx::query_as(
                    "SELECT EXISTS (
                        SELECT 1 FROM timetable
                        WHERE day = $1 AND period = $2
                          AND ((grade = $3 AND stream = $4) OR teacher_id::text = $5)
                    )",
                )
                .bind(day)
                .bind(period)
                .bind(g)
                .bind(&st)
                .bind(&tid)
                .fetch_one(&mut *tx)
                .await?;
                if !busy {
                    sqlx::query(
                        "INSERT INTO timetable (day, period, subject, teacher_id, grade, stream, room)
                         VALUES ($1, $2, $3, $4::uuid, $5, $6, $7)",
                    )
                    .bind(day)
                    .bind(period)
                    .bind(&subj)
                    .bind(&tid)
                    .bind(g)
                    .bind(&st)
                    .bind(format!("Grade {g} {st}"))
                    .execute(&mut *tx)
                    .await?;
                    placed += 1;
                    added += 1;
                    break; // Spread across different days
                }
            }
        }
    }

    tx.commit().await?;
    record(&state, &user, "Teachers", "Timetable Optimized", &format!("{added} conflict-free lessons scheduled")).await?;
    created(json!({ "scheduled": added }))
}
