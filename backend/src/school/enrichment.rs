//! Structured student health, discipline, leadership, clubs, competitions, and boarding.

use super::{allow, date, one_of, optional, own_records, record, refused, required, today};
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
use serde_json::{json, Value};
use sqlx::PgPool;

type Created = Result<(StatusCode, Json<Value>)>;
type Done = Result<StatusCode>;

fn created(value: Value) -> Created {
    Ok((StatusCode::CREATED, Json(value)))
}

/// Ensures the student exists and returns their admission number.
/// If the caller is a Teacher, verifies they are the class teacher of that student's stream.
async fn ensure_student_access(db: &PgPool, user: &User, student_id: &str, allow_any_teacher: bool) -> Result<String> {
    let row: Option<(String, i32, String)> = sqlx::query_as(
        "SELECT admission_number, grade, stream FROM students WHERE id::text = $1",
    )
    .bind(student_id)
    .fetch_optional(db)
    .await?;
    let Some((admission, grade, stream)) = row else {
        return reject(StatusCode::NOT_FOUND, "No such student.");
    };
    if user.role == "Teacher" && !allow_any_teacher {
        let teacher_ids = own_records(db, "teachers", user).await?;
        let is_class_teacher: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM streams WHERE grade = $1 AND stream = $2 AND class_teacher_id::text = ANY($3))",
        )
        .bind(grade)
        .bind(&stream)
        .bind(&teacher_ids)
        .fetch_one(db)
        .await?;
        if !is_class_teacher {
            return reject(StatusCode::FORBIDDEN, "Only the class teacher or office can update this record.");
        }
    }
    Ok(admission)
}

/// Upsert structured health & medical record for a student.
pub async fn upsert_health(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Done {
    allow(&user, &["Admin", "Registrar", "Teacher"])?;
    let admission = ensure_student_access(&state.db, &user, &id, false).await?;

    let blood_group = optional(&body, "bloodGroup", 5)?;
    if !["", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].contains(&blood_group.as_str()) {
        return reject(StatusCode::BAD_REQUEST, "Choose a valid blood group.");
    }
    let allergies = optional(&body, "allergies", 300)?;
    let chronic_conditions = optional(&body, "chronicConditions", 300)?;
    let medical_notes = optional(&body, "medicalNotes", 500)?;
    let nhif_number = optional(&body, "nhifNumber", 40)?;
    let last_checkup = optional(&body, "lastCheckupDate", 10)?;
    if !last_checkup.is_empty() {
        date(&last_checkup)?;
    }

    let mut summary_parts = Vec::new();
    if !allergies.is_empty() {
        summary_parts.push(format!("Allergies: {allergies}"));
    }
    if !chronic_conditions.is_empty() {
        summary_parts.push(format!("Conditions: {chronic_conditions}"));
    }
    if !medical_notes.is_empty() {
        summary_parts.push(medical_notes.clone());
    }
    let summary = if summary_parts.is_empty() {
        "Cleared — no conditions noted".to_owned()
    } else {
        summary_parts.join(" · ")
    };

    let mut tx = state.db.begin().await?;
    sqlx::query(
        "INSERT INTO student_health_records
            (student_id, blood_group, allergies, chronic_conditions, medical_notes, last_checkup_date, nhif_number, updated_at)
         VALUES ($1::uuid, $2, $3, $4, $5, nullif($6, '')::date, $7, now())
         ON CONFLICT (student_id) DO UPDATE SET
            blood_group = EXCLUDED.blood_group,
            allergies = EXCLUDED.allergies,
            chronic_conditions = EXCLUDED.chronic_conditions,
            medical_notes = EXCLUDED.medical_notes,
            last_checkup_date = EXCLUDED.last_checkup_date,
            nhif_number = EXCLUDED.nhif_number,
            updated_at = now()",
    )
    .bind(&id)
    .bind(&blood_group)
    .bind(&allergies)
    .bind(&chronic_conditions)
    .bind(&medical_notes)
    .bind(&last_checkup)
    .bind(&nhif_number)
    .execute(&mut *tx)
    .await?;

    sqlx::query("UPDATE students SET health_note = $2 WHERE id::text = $1")
        .bind(&id)
        .bind(&summary)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    record(&state, &user, "Students & Parents", "Health Record Updated", &format!("{admission} medical record updated")).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Add a structured discipline incident for a student.
pub async fn add_discipline(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Created {
    allow(&user, &["Admin", "Registrar", "Teacher"])?;
    let admission = ensure_student_access(&state.db, &user, &id, false).await?;

    let incident_type = one_of(
        &body,
        "incidentType",
        &["Behavioral", "Academic", "Attendance", "Uniform", "Bullying", "Property Damage", "Other"],
    )?;
    let description = required(&body, "description", 600)?;
    let reported_by = optional(&body, "reportedBy", 100)?;
    let reporter = if reported_by.is_empty() { user.name.clone() } else { reported_by };
    let action_taken = optional(&body, "actionTaken", 300)?;
    let suspension_days = body["suspensionDays"].as_i64().unwrap_or(0);
    if !(0..=90).contains(&suspension_days) {
        return reject(StatusCode::BAD_REQUEST, "Suspension days must be between 0 and 90.");
    }
    let incident_date = optional(&body, "incidentDate", 10)?;
    let incident_date = if incident_date.is_empty() {
        today(&state).to_string()
    } else {
        date(&incident_date)?;
        incident_date
    };
    let parent_visible = body["parentVisible"].as_bool().unwrap_or(false);
    let resolved = body["resolved"].as_bool().unwrap_or(false);

    let (rec_id,): (String,) = sqlx::query_as(
        "INSERT INTO student_discipline_records
            (student_id, incident_type, description, reported_by, action_taken, suspension_days, incident_date, parent_visible, resolved)
         VALUES ($1::uuid, $2, $3, $4, $5, $6, $7::date, $8, $9)
         RETURNING id::text",
    )
    .bind(&id)
    .bind(&incident_type)
    .bind(&description)
    .bind(&reporter)
    .bind(&action_taken)
    .bind(suspension_days as i32)
    .bind(&incident_date)
    .bind(parent_visible)
    .bind(resolved)
    .fetch_one(&state.db)
    .await?;

    let note = if resolved {
        "Good standing".to_owned()
    } else {
        format!("{incident_type}: {description}")
    };
    sqlx::query("UPDATE students SET discipline_note = $2 WHERE id::text = $1")
        .bind(&id)
        .bind(&note)
        .execute(&state.db)
        .await?;

    record(
        &state,
        &user,
        "Students & Parents",
        "Discipline Incident Logged",
        &format!("{admission}: {incident_type} ({incident_date})"),
    )
    .await?;
    created(json!({ "id": rec_id }))
}

/// Update visibility or resolution status of a discipline incident.
pub async fn update_discipline(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Done {
    allow(&user, &["Admin", "Registrar", "Teacher"])?;
    let row: Option<(String, String)> = sqlx::query_as(
        "SELECT d.student_id::text, s.admission_number FROM student_discipline_records d JOIN students s ON s.id = d.student_id WHERE d.id::text = $1",
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await?;
    let Some((student_id, admission)) = row else {
        return reject(StatusCode::NOT_FOUND, "No such discipline record.");
    };
    ensure_student_access(&state.db, &user, &student_id, false).await?;

    if let Some(vis) = body["parentVisible"].as_bool() {
        sqlx::query("UPDATE student_discipline_records SET parent_visible = $2 WHERE id::text = $1")
            .bind(&id)
            .bind(vis)
            .execute(&state.db)
            .await?;
    }
    if let Some(res) = body["resolved"].as_bool() {
        sqlx::query("UPDATE student_discipline_records SET resolved = $2 WHERE id::text = $1")
            .bind(&id)
            .bind(res)
            .execute(&state.db)
            .await?;
    }
    if body.get("actionTaken").is_some() {
        let action_taken = optional(&body, "actionTaken", 300)?;
        sqlx::query("UPDATE student_discipline_records SET action_taken = $2 WHERE id::text = $1")
            .bind(&id)
            .bind(&action_taken)
            .execute(&state.db)
            .await?;
    }

    record(&state, &user, "Students & Parents", "Discipline Record Updated", &admission).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Assign a student leadership / prefect role.
pub async fn add_leadership(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Created {
    allow(&user, &["Admin", "Registrar", "Teacher"])?;
    let admission = ensure_student_access(&state.db, &user, &id, false).await?;

    let role_title = required(&body, "roleTitle", 80)?;
    let scope = optional(&body, "scope", 60)?;
    let scope = if scope.is_empty() { "School".to_owned() } else { scope };
    let date_assigned = optional(&body, "dateAssigned", 10)?;
    let date_assigned = if date_assigned.is_empty() {
        today(&state).to_string()
    } else {
        date(&date_assigned)?;
        date_assigned
    };
    let date_ended = optional(&body, "dateEnded", 10)?;
    if !date_ended.is_empty() {
        date(&date_ended)?;
    }
    let notes = optional(&body, "notes", 300)?;

    let (rec_id,): (String,) = sqlx::query_as(
        "INSERT INTO student_leadership_roles (student_id, role_title, scope, date_assigned, date_ended, notes)
         VALUES ($1::uuid, $2, $3, $4::date, nullif($5, '')::date, $6)
         RETURNING id::text",
    )
    .bind(&id)
    .bind(&role_title)
    .bind(&scope)
    .bind(&date_assigned)
    .bind(&date_ended)
    .bind(&notes)
    .fetch_one(&state.db)
    .await
    .map_err(|e| refused(e, "Invalid leadership dates."))?;

    record(
        &state,
        &user,
        "Students & Parents",
        "Leadership Role Assigned",
        &format!("{admission}: {role_title} ({scope})"),
    )
    .await?;
    created(json!({ "id": rec_id }))
}

/// End a student leadership role by setting date_ended.
pub async fn end_leadership(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Done {
    allow(&user, &["Admin", "Registrar", "Teacher"])?;
    let row: Option<(String, String)> = sqlx::query_as(
        "SELECT l.student_id::text, s.admission_number FROM student_leadership_roles l JOIN students s ON s.id = l.student_id WHERE l.id::text = $1",
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await?;
    let Some((student_id, admission)) = row else {
        return reject(StatusCode::NOT_FOUND, "No such leadership role.");
    };
    ensure_student_access(&state.db, &user, &student_id, false).await?;

    let date_ended = optional(&body, "dateEnded", 10)?;
    let date_ended = if date_ended.is_empty() {
        today(&state).to_string()
    } else {
        date(&date_ended)?;
        date_ended
    };
    sqlx::query("UPDATE student_leadership_roles SET date_ended = $2::date WHERE id::text = $1")
        .bind(&id)
        .bind(&date_ended)
        .execute(&state.db)
        .await
        .map_err(|e| refused(e, "End date cannot be earlier than start date."))?;

    record(&state, &user, "Students & Parents", "Leadership Role Ended", &format!("{admission} ended {date_ended}")).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Create a school club or society.
pub async fn add_club(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Created {
    allow(&user, &["Admin", "Registrar", "Teacher", "Sports master"])?;
    let name = required(&body, "name", 80)?;
    let category = one_of(
        &body,
        "category",
        &["Academic", "Religious", "Community", "Arts & Culture", "Sports & Games", "STEM & Innovation", "Environment"],
    )?;
    let patron_id = optional(&body, "patronTeacherId", 60)?;
    let meeting_day = optional(&body, "meetingDay", 40)?;
    let description = optional(&body, "description", 300)?;

    let (club_id,): (String,) = sqlx::query_as(
        "INSERT INTO clubs (name, category, patron_teacher_id, meeting_day, description)
         VALUES ($1, $2, nullif($3, '')::uuid, $4, $5)
         RETURNING id::text",
    )
    .bind(&name)
    .bind(&category)
    .bind(&patron_id)
    .bind(&meeting_day)
    .bind(&description)
    .fetch_one(&state.db)
    .await
    .map_err(|e| refused(e, "A club with that name already exists."))?;

    record(&state, &user, "Students & Parents", "Club Created", &format!("{name} ({category})")).await?;
    created(json!({ "id": club_id }))
}

/// Add or update a student's membership in a club.
pub async fn add_club_member(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(club_id): Path<String>,
    Json(body): Json<Value>,
) -> Created {
    allow(&user, &["Admin", "Registrar", "Teacher", "Sports master"])?;
    let student_id = required(&body, "studentId", 60)?;
    let admission = ensure_student_access(&state.db, &user, &student_id, true).await?;
    let role = one_of(&body, "role", &["member", "secretary", "chairperson", "treasurer"])?;
    let date_joined = optional(&body, "dateJoined", 10)?;
    let date_joined = if date_joined.is_empty() {
        today(&state).to_string()
    } else {
        date(&date_joined)?;
        date_joined
    };

    let (mem_id,): (String,) = sqlx::query_as(
        "INSERT INTO student_club_memberships (club_id, student_id, role, date_joined, date_left)
         VALUES ($1::uuid, $2::uuid, $3, $4::date, NULL)
         ON CONFLICT (club_id, student_id) DO UPDATE SET
            role = EXCLUDED.role,
            date_joined = EXCLUDED.date_joined,
            date_left = NULL
         RETURNING id::text",
    )
    .bind(&club_id)
    .bind(&student_id)
    .bind(&role)
    .bind(&date_joined)
    .fetch_one(&state.db)
    .await
    .map_err(|e| refused(e, "Student is already in that club."))?;

    record(&state, &user, "Students & Parents", "Club Membership Updated", &format!("{admission} as {role}")).await?;
    created(json!({ "id": mem_id }))
}

/// Remove a student from a club.
pub async fn remove_club_member(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path((club_id, student_id)): Path<(String, String)>,
) -> Done {
    allow(&user, &["Admin", "Registrar", "Teacher", "Sports master"])?;
    let done = sqlx::query("DELETE FROM student_club_memberships WHERE club_id::text = $1 AND student_id::text = $2")
        .bind(&club_id)
        .bind(&student_id)
        .execute(&state.db)
        .await?;
    if done.rows_affected() == 0 {
        return reject(StatusCode::NOT_FOUND, "Membership not found.");
    }
    record(&state, &user, "Students & Parents", "Club Member Removed", &student_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Record a student's competition participation and award.
pub async fn add_competition(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Created {
    allow(&user, &["Admin", "Registrar", "Teacher", "Sports master"])?;
    let admission = ensure_student_access(&state.db, &user, &id, true).await?;

    let event_name = required(&body, "eventName", 120)?;
    let category = optional(&body, "category", 60)?;
    let category = if category.is_empty() { "Co-curricular".to_owned() } else { category };
    let level = one_of(&body, "level", &["school", "zonal", "county", "regional", "national"])?;
    let award = optional(&body, "award", 100)?;
    let award = if award.is_empty() { "Participant".to_owned() } else { award };
    let event_date = optional(&body, "eventDate", 10)?;
    let event_date = if event_date.is_empty() {
        today(&state).to_string()
    } else {
        date(&event_date)?;
        event_date
    };
    let notes = optional(&body, "notes", 300)?;

    let (rec_id,): (String,) = sqlx::query_as(
        "INSERT INTO student_competitions (student_id, event_name, category, level, award, event_date, notes)
         VALUES ($1::uuid, $2, $3, $4, $5, $6::date, $7)
         RETURNING id::text",
    )
    .bind(&id)
    .bind(&event_name)
    .bind(&category)
    .bind(&level)
    .bind(&award)
    .bind(&event_date)
    .bind(&notes)
    .fetch_one(&state.db)
    .await?;

    record(
        &state,
        &user,
        "Students & Parents",
        "Competition Recorded",
        &format!("{admission}: {event_name} ({level}) - {award}"),
    )
    .await?;
    created(json!({ "id": rec_id }))
}

/// Create a dormitory for boarding management.
pub async fn add_dormitory(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Created {
    allow(&user, &["Admin", "Registrar"])?;
    let name = required(&body, "name", 80)?;
    let gender = one_of(&body, "gender", &["M", "F", "Mixed"])?;
    let Some(capacity) = body["capacity"].as_i64().filter(|c| (1..=500).contains(c)) else {
        return reject(StatusCode::BAD_REQUEST, "Enter a capacity from 1 to 500.");
    };
    let house_master = optional(&body, "houseMaster", 100)?;

    let (dorm_id,): (String,) = sqlx::query_as(
        "INSERT INTO dormitories (name, gender, capacity, house_master)
         VALUES ($1, $2, $3, $4)
         RETURNING id::text",
    )
    .bind(&name)
    .bind(&gender)
    .bind(capacity as i32)
    .bind(&house_master)
    .fetch_one(&state.db)
    .await
    .map_err(|e| refused(e, "A dormitory with that name already exists."))?;

    record(&state, &user, "Students & Parents", "Dormitory Added", &format!("{name} (cap {capacity})")).await?;
    created(json!({ "id": dorm_id }))
}

/// Assign or update a student's dormitory bed.
pub async fn assign_boarding(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Done {
    allow(&user, &["Admin", "Registrar"])?;
    let dormitory_id = required(&body, "dormitoryId", 60)?;
    let bed_number = required(&body, "bedNumber", 30)?;
    let status = one_of(&body, "status", &["Active", "Checked out", "Suspended"])?;

    let mut tx = state.db.begin().await?;
    let student: Option<(String, String)> = sqlx::query_as("SELECT admission_number, gender FROM students WHERE id::text = $1")
        .bind(&id)
        .fetch_optional(&mut *tx)
        .await?;
    let Some((admission, student_gender)) = student else {
        return reject(StatusCode::NOT_FOUND, "No such student.");
    };

    let dorm: Option<(String, String, i32)> = sqlx::query_as(
        "SELECT name, gender, capacity FROM dormitories WHERE id::text = $1 FOR UPDATE",
    )
    .bind(&dormitory_id)
    .fetch_optional(&mut *tx)
    .await?;
    let Some((dorm_name, dorm_gender, capacity)) = dorm else {
        return reject(StatusCode::NOT_FOUND, "No such dormitory.");
    };
    if dorm_gender != "Mixed" && dorm_gender != student_gender {
        return reject(StatusCode::BAD_REQUEST, "Dormitory gender does not match student.");
    }
    if status == "Active" {
        let occupied: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM student_boarding_assignments
             WHERE dormitory_id::text = $1 AND status = 'Active' AND student_id::text != $2",
        )
        .bind(&dormitory_id)
        .bind(&id)
        .fetch_one(&mut *tx)
        .await?;
        if occupied >= i64::from(capacity) {
            return reject(StatusCode::CONFLICT, "This dormitory is full.");
        }
    }

    sqlx::query(
        "INSERT INTO student_boarding_assignments (student_id, dormitory_id, bed_number, status, assigned_at)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5::date)
         ON CONFLICT (student_id) DO UPDATE SET
            dormitory_id = EXCLUDED.dormitory_id,
            bed_number = EXCLUDED.bed_number,
            status = EXCLUDED.status",
    )
    .bind(&id)
    .bind(&dormitory_id)
    .bind(&bed_number)
    .bind(&status)
    .bind(today(&state).to_string())
    .execute(&mut *tx)
    .await
    .map_err(|e| refused(e, "That bed is already assigned to another student."))?;

    if status == "Active" {
        sqlx::query("UPDATE students SET boarding_status = 'Boarding' WHERE id::text = $1")
            .bind(&id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;

    record(
        &state,
        &user,
        "Students & Parents",
        "Boarding Assigned",
        &format!("{admission}: {dorm_name} Bed {bed_number} ({status})"),
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Remove a student's boarding assignment (returns them to day/lunch status).
pub async fn remove_boarding(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
) -> Done {
    allow(&user, &["Admin", "Registrar"])?;
    let mut tx = state.db.begin().await?;
    let done = sqlx::query("DELETE FROM student_boarding_assignments WHERE student_id::text = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    if done.rows_affected() == 0 {
        return reject(StatusCode::NOT_FOUND, "No boarding assignment found.");
    }
    sqlx::query("UPDATE students SET boarding_status = 'Lunch Program' WHERE id::text = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    record(&state, &user, "Students & Parents", "Boarding Removed", &id).await?;
    Ok(StatusCode::NO_CONTENT)
}
