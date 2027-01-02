//! CBC competency hierarchy (learning_areas -> strands -> sub_strands -> competencies -> BE/AE/ME/EE),
//! learner portfolios, schemes of work, and lesson plans.

use super::{allow, classes_of, curriculum, date, fees, one_of, optional, own_records, record, refused, required};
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

const STAFF: [&str; 3] = ["Admin", "Exams officer", "Teacher"];

fn created(value: Value) -> Result<(StatusCode, Json<Value>)> {
    Ok((StatusCode::CREATED, Json(value)))
}

async fn must_teach_student(state: &AppState, user: &User, student_id: &str) -> Result<()> {
    if user.role != "Teacher" {
        return Ok(());
    }
    let teacher_ids = own_records(&state.db, "teachers", user).await?;
    let classes = classes_of(&state.db, &teacher_ids).await?;
    let class: Option<(String,)> =
        sqlx::query_as("SELECT grade || '-' || stream FROM students WHERE id::text = $1")
            .bind(student_id)
            .fetch_optional(&state.db)
            .await?;
    let Some((cls,)) = class else {
        return reject(StatusCode::NOT_FOUND, "No such student.");
    };
    if !classes.contains(&cls) {
        return reject(StatusCode::FORBIDDEN, "You can only record CBC evidence for classes you teach.");
    }
    Ok(())
}

pub async fn add_strand(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &STAFF)?;
    let grade = body["grade"].as_i64().filter(|g| (1..=6).contains(g)).map(|g| g as i32);
    let Some(grade) = grade else {
        return reject(StatusCode::BAD_REQUEST, "Choose a grade between 1 and 6.");
    };
    let area_raw = required(&body, "learningArea", 80)?;
    let Some(learning_area) = curriculum::subject(grade, &area_raw) else {
        return reject(StatusCode::BAD_REQUEST, "Learning area is not in KICD curriculum for this grade.");
    };
    let name = required(&body, "name", 120)?;
    let code = optional(&body, "code", 30)?;
    let sort_order = body["sortOrder"].as_i64().unwrap_or(0) as i32;

    let (id,): (String,) = sqlx::query_as(
        "INSERT INTO cbc_strands (learning_area, grade, code, name, sort_order)
         VALUES ($1, $2, $3, $4, $5) RETURNING id::text",
    )
    .bind(learning_area)
    .bind(grade)
    .bind(&code)
    .bind(&name)
    .bind(sort_order)
    .fetch_one(&state.db)
    .await
    .map_err(|e| refused(e, "That strand already exists for this learning area and grade."))?;

    record(&state, &user, "CBC", "Strand Added", &format!("Grade {grade} {learning_area}: {name}")).await?;
    created(json!({ "id": id }))
}

pub async fn add_sub_strand(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &STAFF)?;
    let strand_id = required(&body, "strandId", 60)?;
    let name = required(&body, "name", 140)?;
    let code = optional(&body, "code", 30)?;
    let sort_order = body["sortOrder"].as_i64().unwrap_or(0) as i32;

    let found: Option<(String,)> = sqlx::query_as(
        "INSERT INTO cbc_sub_strands (strand_id, code, name, sort_order)
         SELECT id, $2, $3, $4 FROM cbc_strands WHERE id::text = $1 RETURNING id::text",
    )
    .bind(&strand_id)
    .bind(&code)
    .bind(&name)
    .bind(sort_order)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| refused(e, "That sub-strand already exists in this strand."))?;
    let Some((id,)) = found else {
        return reject(StatusCode::NOT_FOUND, "No such strand.");
    };

    record(&state, &user, "CBC", "Sub-Strand Added", &name).await?;
    created(json!({ "id": id }))
}

pub async fn add_competency(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &STAFF)?;
    let sub_strand_id = required(&body, "subStrandId", 60)?;
    let description = required(&body, "description", 300)?;
    let code = optional(&body, "code", 30)?;
    let sort_order = body["sortOrder"].as_i64().unwrap_or(0) as i32;

    let found: Option<(String,)> = sqlx::query_as(
        "INSERT INTO cbc_competencies (sub_strand_id, code, description, sort_order)
         SELECT id, $2, $3, $4 FROM cbc_sub_strands WHERE id::text = $1 RETURNING id::text",
    )
    .bind(&sub_strand_id)
    .bind(&code)
    .bind(&description)
    .bind(sort_order)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| refused(e, "That competency already exists in this sub-strand."))?;
    let Some((id,)) = found else {
        return reject(StatusCode::NOT_FOUND, "No such sub-strand.");
    };

    record(&state, &user, "CBC", "Competency Added", &description).await?;
    created(json!({ "id": id }))
}

pub async fn upsert_assessment(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &STAFF)?;
    let student_id = required(&body, "studentId", 60)?;
    let competency_id = required(&body, "competencyId", 60)?;
    let level = one_of(&body, "level", &["BE", "AE", "ME", "EE"])?;
    let evidence_note = optional(&body, "evidenceNote", 400)?;
    must_teach_student(&state, &user, &student_id).await?;

    let mut tx = state.db.begin().await?;
    let (year, term) = fees::current(&mut *tx).await?;
    let teacher_ids = own_records(&state.db, "teachers", &user).await?;
    let assessor = teacher_ids.first().map(|s| s.as_str());

    let updated: Option<(String,)> = sqlx::query_as(
        "INSERT INTO cbc_assessments (student_id, competency_id, term, year, level, evidence_note, assessed_by)
         SELECT s.id, c.id, $3, $4, $5, $6, (SELECT id FROM teachers WHERE id::text = $7)
         FROM students s, cbc_competencies c
         WHERE s.id::text = $1 AND c.id::text = $2
         ON CONFLICT (student_id, competency_id, term, year)
         DO UPDATE SET level = EXCLUDED.level, evidence_note = EXCLUDED.evidence_note,
                       assessed_by = EXCLUDED.assessed_by, assessed_at = now()
         RETURNING id::text",
    )
    .bind(&student_id)
    .bind(&competency_id)
    .bind(&term)
    .bind(year)
    .bind(&level)
    .bind(&evidence_note)
    .bind(assessor)
    .fetch_optional(&mut *tx)
    .await?;

    if updated.is_none() {
        return reject(StatusCode::NOT_FOUND, "Student or competency not found.");
    }
    tx.commit().await?;
    record(&state, &user, "CBC", "Competency Assessed", &format!("{level} recorded")).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn add_portfolio(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &STAFF)?;
    let student_id = required(&body, "studentId", 60)?;
    must_teach_student(&state, &user, &student_id).await?;

    let learning_area = required(&body, "learningArea", 80)?;
    let strand_id = optional(&body, "strandId", 60)?;
    let title = required(&body, "title", 140)?;
    let observation = optional(&body, "observation", 800)?;
    let evidence_type = one_of(&body, "evidenceType", &["Photo", "Document", "Observation", "Project", "Audio"])?;
    let evidence_url = optional(&body, "evidenceUrl", 400)?;

    let mut tx = state.db.begin().await?;
    let (year, term) = fees::current(&mut *tx).await?;
    let teacher_ids = own_records(&state.db, "teachers", &user).await?;
    let recorder = teacher_ids.first().map(|s| s.as_str());

    let (id,): (String,) = sqlx::query_as(
        "INSERT INTO learner_portfolios
            (student_id, learning_area, strand_id, title, observation, evidence_type, evidence_url, term, year, recorded_by)
         VALUES (
            $1::uuid, $2, NULLIF($3, '')::uuid, $4, $5, $6, $7, $8, $9,
            (SELECT id FROM teachers WHERE id::text = $10)
         )
         RETURNING id::text",
    )
    .bind(&student_id)
    .bind(&learning_area)
    .bind(&strand_id)
    .bind(&title)
    .bind(&observation)
    .bind(&evidence_type)
    .bind(&evidence_url)
    .bind(&term)
    .bind(year)
    .bind(recorder)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    record(&state, &user, "CBC", "Portfolio Entry Added", &format!("{learning_area}: {title}")).await?;
    created(json!({ "id": id }))
}

pub async fn delete_portfolio(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    allow(&user, &STAFF)?;
    let res = sqlx::query("DELETE FROM learner_portfolios WHERE id::text = $1")
        .bind(&id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return reject(StatusCode::NOT_FOUND, "Portfolio entry not found.");
    }
    record(&state, &user, "CBC", "Portfolio Entry Removed", &id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn add_scheme(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &STAFF)?;
    let grade = body["grade"].as_i64().filter(|g| (1..=6).contains(g)).map(|g| g as i32);
    let Some(grade) = grade else {
        return reject(StatusCode::BAD_REQUEST, "Choose a grade between 1 and 6.");
    };
    let area_raw = required(&body, "learningArea", 80)?;
    let Some(learning_area) = curriculum::subject(grade, &area_raw) else {
        return reject(StatusCode::BAD_REQUEST, "Learning area is not in KICD curriculum for this grade.");
    };
    let week = body["week"].as_i64().filter(|w| (1..=20).contains(w)).map(|w| w as i32);
    let Some(week) = week else {
        return reject(StatusCode::BAD_REQUEST, "Week must be between 1 and 20.");
    };
    let strand = required(&body, "strand", 140)?;
    let sub_strand = optional(&body, "subStrand", 140)?;
    let lesson_topic = required(&body, "lessonTopic", 200)?;
    let learning_outcomes = optional(&body, "learningOutcomes", 600)?;
    let resources = optional(&body, "resources", 300)?;
    let assessment_method = optional(&body, "assessmentMethod", 200)?;

    let mut tx = state.db.begin().await?;
    let (year, term) = fees::current(&mut *tx).await?;
    let teacher_ids = own_records(&state.db, "teachers", &user).await?;
    let teacher_id = teacher_ids.first().map(|s| s.as_str());

    let (id,): (String,) = sqlx::query_as(
        "INSERT INTO schemes_of_work
            (grade, learning_area, term, year, week, strand, sub_strand, lesson_topic, learning_outcomes, resources, assessment_method, teacher_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, (SELECT id FROM teachers WHERE id::text = $12))
         RETURNING id::text",
    )
    .bind(grade)
    .bind(learning_area)
    .bind(&term)
    .bind(year)
    .bind(week)
    .bind(&strand)
    .bind(&sub_strand)
    .bind(&lesson_topic)
    .bind(&learning_outcomes)
    .bind(&resources)
    .bind(&assessment_method)
    .bind(teacher_id)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    record(&state, &user, "Academics", "Scheme Entry Added", &format!("Grade {grade} {learning_area} Wk {week}")).await?;
    created(json!({ "id": id }))
}

pub async fn import_schemes(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &STAFF)?;
    let Some(rows) = body["rows"].as_array() else {
        return reject(StatusCode::BAD_REQUEST, "Provide a list of scheme rows.");
    };
    if rows.is_empty() || rows.len() > 200 {
        return reject(StatusCode::BAD_REQUEST, "Import between 1 and 200 scheme rows at a time.");
    }
    let mut tx = state.db.begin().await?;
    let (year, term) = fees::current(&mut *tx).await?;
    let teacher_ids = own_records(&state.db, "teachers", &user).await?;
    let teacher_id = teacher_ids.first().map(|s| s.as_str());
    let mut count = 0usize;

    for row in rows {
        let Some(grade) = row["grade"].as_i64().filter(|g| (1..=6).contains(g)).map(|g| g as i32) else {
            return reject(StatusCode::BAD_REQUEST, "Each row needs a grade between 1 and 6.");
        };
        let area_raw = required(row, "learningArea", 80)?;
        let Some(learning_area) = curriculum::subject(grade, &area_raw) else {
            return reject(StatusCode::BAD_REQUEST, "Learning area is not in KICD curriculum for this grade.");
        };
        let week = row["week"].as_i64().filter(|w| (1..=20).contains(w)).map(|w| w as i32).unwrap_or(1);
        let strand = required(row, "strand", 140)?;
        let sub_strand = optional(row, "subStrand", 140)?;
        let lesson_topic = required(row, "lessonTopic", 200)?;
        let learning_outcomes = optional(row, "learningOutcomes", 600)?;
        let resources = optional(row, "resources", 300)?;
        let assessment_method = optional(row, "assessmentMethod", 200)?;

        sqlx::query(
            "INSERT INTO schemes_of_work
                (grade, learning_area, term, year, week, strand, sub_strand, lesson_topic, learning_outcomes, resources, assessment_method, teacher_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, (SELECT id FROM teachers WHERE id::text = $12))",
        )
        .bind(grade)
        .bind(learning_area)
        .bind(&term)
        .bind(year)
        .bind(week)
        .bind(&strand)
        .bind(&sub_strand)
        .bind(&lesson_topic)
        .bind(&learning_outcomes)
        .bind(&resources)
        .bind(&assessment_method)
        .bind(teacher_id)
        .execute(&mut *tx)
        .await?;
        count += 1;
    }

    tx.commit().await?;
    record(&state, &user, "Academics", "Schemes Imported", &format!("{count} rows imported")).await?;
    created(json!({ "imported": count }))
}

pub async fn update_scheme_status(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &STAFF)?;
    let status = one_of(&body, "status", &["Planned", "In Progress", "Completed"])?;
    let res = sqlx::query("UPDATE schemes_of_work SET status = $2 WHERE id::text = $1")
        .bind(&id)
        .bind(&status)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return reject(StatusCode::NOT_FOUND, "Scheme entry not found.");
    }
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete_scheme(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    allow(&user, &STAFF)?;
    let res = sqlx::query("DELETE FROM schemes_of_work WHERE id::text = $1")
        .bind(&id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return reject(StatusCode::NOT_FOUND, "Scheme entry not found.");
    }
    Ok(StatusCode::NO_CONTENT)
}

pub async fn add_lesson_plan(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &STAFF)?;
    let grade = body["grade"].as_i64().filter(|g| (1..=6).contains(g)).map(|g| g as i32);
    let Some(grade) = grade else {
        return reject(StatusCode::BAD_REQUEST, "Choose a grade between 1 and 6.");
    };
    let stream = required(&body, "stream", 20)?;
    let learning_area = required(&body, "learningArea", 80)?;
    let lesson_date = date(&required(&body, "lessonDate", 10)?)?;
    let lesson_time = optional(&body, "lessonTime", 20)?;
    let objectives = required(&body, "objectives", 500)?;
    let activities = optional(&body, "activities", 800)?;
    let reflection = optional(&body, "reflection", 500)?;
    let scheme_id = optional(&body, "schemeId", 60)?;

    let teacher_ids = own_records(&state.db, "teachers", &user).await?;
    let teacher_id = teacher_ids.first().map(|s| s.as_str());

    let (id,): (String,) = sqlx::query_as(
        "INSERT INTO lesson_plans
            (scheme_id, grade, stream, learning_area, lesson_date, lesson_time, objectives, activities, reflection, teacher_id)
         VALUES (
            NULLIF($1, '')::uuid, $2, $3, $4, $5::date, $6, $7, $8, $9,
            (SELECT id FROM teachers WHERE id::text = $10)
         )
         RETURNING id::text",
    )
    .bind(&scheme_id)
    .bind(grade)
    .bind(&stream)
    .bind(&learning_area)
    .bind(lesson_date.to_string())
    .bind(&lesson_time)
    .bind(&objectives)
    .bind(&activities)
    .bind(&reflection)
    .bind(teacher_id)
    .fetch_one(&state.db)
    .await?;

    record(&state, &user, "Academics", "Lesson Plan Added", &format!("Grade {grade} {stream} {learning_area}")).await?;
    created(json!({ "id": id }))
}

pub async fn delete_lesson_plan(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    allow(&user, &STAFF)?;
    let res = sqlx::query("DELETE FROM lesson_plans WHERE id::text = $1")
        .bind(&id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return reject(StatusCode::NOT_FOUND, "Lesson plan not found.");
    }
    Ok(StatusCode::NO_CONTENT)
}
