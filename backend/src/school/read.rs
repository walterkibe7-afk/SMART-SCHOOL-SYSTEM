//! One request returns everything the signed-in person may see, and nothing else.

use super::{allow, classes_of, own_records, time_of_day, today};
use crate::{auth::User, error::Result, users::ROLES, AppState};
use axum::{extract::State, Extension, Json};
use serde_json::{json, Value};
use sqlx::PgPool;

/// Runs a query that returns one JSON array.
async fn rows(db: &PgPool, sql: &'static str, filter: Option<&[String]>) -> Result<Vec<Value>> {
    let query = sqlx::query_as::<_, (String,)>(sql);
    let query = match filter {
        Some(values) => query.bind(values.to_vec()),
        None => query,
    };
    let (text,) = query.fetch_one(db).await?;
    Ok(serde_json::from_str(&text).unwrap_or_default())
}

const STUDENTS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', s.id, 'admissionNumber', s.admission_number, 'name', s.name, 'gender', s.gender,
    'grade', s.grade, 'stream', s.stream, 'year', s.year, 'term', s.term, 'status', s.status,
    'dateAdmitted', s.date_admitted, 'passedInterview', true,
    'guardianIds', (SELECT coalesce(json_agg(g.guardian_id), '[]') FROM student_guardians g WHERE g.student_id = s.id),
    'transportRouteId', s.transport_route_id, 'boardingStatus', s.boarding_status,
    'healthNote', s.health_note, 'disciplineNote', s.discipline_note,
    'termFeeKES', s.term_fee, 'feePaidKES', s.fee_paid, 'feeBalanceKES', greatest(s.term_fee - s.fee_paid, 0),
    'kemis', json_build_object('admissionNumber', s.admission_number, 'upi', s.kemis_upi,
        'status', s.kemis_status, 'dateRegistered', coalesce(s.kemis_date::text, ''), 'note', s.kemis_note)
) ORDER BY s.admission_number DESC), '[]')::text FROM students s"#;

const GUARDIANS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', g.id, 'name', g.name, 'relationship', g.relationship, 'phone', g.phone,
    'email', g.email, 'location', g.location,
    'studentIds', (SELECT coalesce(json_agg(l.student_id), '[]') FROM student_guardians l WHERE l.guardian_id = g.id)
) ORDER BY g.name), '[]')::text FROM guardians g"#;

const TEACHERS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', t.id, 'staffNumber', t.staff_number, 'name', t.name, 'roleTitle', t.role_title,
    'phone', t.phone, 'email', t.email, 'tscNumber', t.tsc_number, 'subjects', t.subjects,
    'attendanceToday', t.attendance,
    'leaveStatus', coalesce((SELECT CASE r.status WHEN 'Rejected' THEN 'None' ELSE r.status END
        FROM leave_requests r WHERE r.teacher_id = t.id ORDER BY r.requested_at DESC LIMIT 1), 'None')
) ORDER BY t.name), '[]')::text FROM teachers t"#;

const TIMETABLE: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', l.id, 'day', l.day, 'period', l.period, 'subject', l.subject, 'teacherId', l.teacher_id,
    'teacherName', t.name, 'grade', l.grade, 'stream', l.stream, 'room', l.room
) ORDER BY array_position(ARRAY['Monday','Tuesday','Wednesday','Thursday','Friday'], l.day), l.period), '[]')::text
FROM timetable l JOIN teachers t ON t.id = l.teacher_id"#;

const STREAMS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', s.id, 'grade', s.grade, 'stream', s.stream, 'capacity', s.capacity, 'room', s.room,
    'classTeacherId', coalesce(s.class_teacher_id::text, ''), 'classTeacherName', coalesce(t.name, '')
) ORDER BY s.grade, s.stream), '[]')::text
FROM streams s LEFT JOIN teachers t ON t.id = s.class_teacher_id"#;

const CLASS_SUBJECTS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', c.id, 'grade', c.grade, 'stream', c.stream, 'subject', c.subject,
    'teacherId', c.teacher_id, 'teacherName', t.name
) ORDER BY c.grade, c.stream, c.subject), '[]')::text
FROM class_subjects c JOIN teachers t ON t.id = c.teacher_id"#;

const LEAVE: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', r.id, 'teacherId', r.teacher_id, 'teacherName', t.name, 'type', r.type,
    'startDate', r.start_date, 'endDate', r.end_date, 'reason', r.reason, 'status', r.status
) ORDER BY r.requested_at DESC), '[]')::text
FROM leave_requests r JOIN teachers t ON t.id = r.teacher_id"#;

// The last 60 days is enough for the screens; older registers stay in the database.
const REGISTERS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', r.id, 'date', r.date, 'lesson', r.subject || ' (' || r.period || ')', 'subject', r.subject,
    'period', r.period, 'grade', r.grade, 'stream', r.stream, 'teacherId', coalesce(r.teacher_id::text, ''),
    'teacherName', r.teacher_name, 'note', r.note, 'submittedAt', r.submitted_at, 'syncStatus', 'synced',
    'entries', (SELECT coalesce(json_agg(json_build_object('studentId', s.id,
        'admissionNumber', s.admission_number, 'studentName', s.name, 'status', e.mark)
        ORDER BY s.admission_number), '[]')
        FROM register_entries e JOIN students s ON s.id = e.student_id WHERE e.register_id = r.id),
    'corrections', (SELECT coalesce(json_agg(json_build_object('id', c.id, 'correctedBy', c.corrected_by,
        'correctedAt', c.corrected_at, 'reason', c.reason, 'changedCount', c.changed_count)
        ORDER BY c.corrected_at DESC), '[]') FROM register_corrections c WHERE c.register_id = r.id)
) ORDER BY r.date DESC, r.period DESC), '[]')::text
FROM registers r WHERE r.date > current_date - 60"#;

const AUDIT: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', a.id, 'timestamp', a.created_at, 'actor', a.actor, 'role', a.role,
    'domain', a.domain, 'action', a.action, 'detail', a.detail
) ORDER BY a.created_at DESC), '[]')::text
FROM (SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 300) a"#;

fn text<'a>(row: &'a Value, key: &str) -> &'a str {
    row[key].as_str().unwrap_or("")
}

fn class_of(row: &Value) -> String {
    format!("{}-{}", row["grade"], text(row, "stream"))
}

fn has(list: &[String], value: &str) -> bool {
    list.iter().any(|x| x == value)
}

fn linked(row: &Value, key: &str, ids: &[String]) -> bool {
    row[key].as_array().is_some_and(|a| a.iter().any(|v| v.as_str().is_some_and(|v| has(ids, v))))
}

/// Blanks what the role has no business seeing. The fields stay, so screens need no special cases.
fn trim_student(student: &mut Value, role: &str) {
    let fees = matches!(role, "Admin" | "Registrar" | "Bursar" | "Parent");
    if !fees {
        for key in ["termFeeKES", "feePaidKES", "feeBalanceKES"] {
            student[key] = json!(0);
        }
    }
    if !matches!(role, "Admin" | "Registrar") {
        let admission = student["admissionNumber"].clone();
        student["kemis"] = json!({ "admissionNumber": admission, "upi": "", "status": "Not registered",
            "dateRegistered": "", "note": "" });
    }
    if !matches!(role, "Admin" | "Teacher") {
        student["healthNote"] = json!("");
        student["disciplineNote"] = json!("");
    }
    if !matches!(role, "Admin" | "Registrar" | "Teacher" | "Bursar" | "Parent") {
        student["guardianIds"] = json!([]);
    }
}

pub async fn school(State(state): State<AppState>, Extension(user): Extension<User>) -> Result<Json<Value>> {
    allow(&user, &ROLES)?;
    let db = &state.db;
    let role = user.role.as_str();

    let teacher_ids = if role == "Teacher" { own_records(db, "teachers", &user).await? } else { Vec::new() };
    let guardian_ids = if role == "Parent" { own_records(db, "guardians", &user).await? } else { Vec::new() };
    let classes = classes_of(db, &teacher_ids).await?;

    let mut streams = rows(db, STREAMS, None).await?;
    // The class a teacher is in charge of. Much of what they see stops at it.
    let in_charge: Vec<String> =
        streams.iter().filter(|s| has(&teacher_ids, text(s, "classTeacherId"))).map(class_of).collect();

    let mut students = rows(db, STUDENTS, None).await?;
    match role {
        "Teacher" => students.retain(|s| has(&classes, &class_of(s))),
        "Parent" => students.retain(|s| linked(s, "guardianIds", &guardian_ids)),
        _ => {}
    }
    let student_ids: Vec<String> = students.iter().map(|s| text(s, "id").to_owned()).collect();

    let mut guardians = rows(db, GUARDIANS, None).await?;
    match role {
        "Admin" | "Registrar" | "Bursar" => {}
        // Parents' contacts are for the class teacher.
        "Teacher" => {
            let own: Vec<String> = students
                .iter()
                .filter(|s| has(&in_charge, &class_of(s)))
                .map(|s| text(s, "id").to_owned())
                .collect();
            guardians.retain(|g| linked(g, "studentIds", &own));
        }
        "Parent" => guardians.retain(|g| has(&guardian_ids, text(g, "id"))),
        _ => guardians.clear(),
    }

    for student in &mut students {
        // The screens show one guardian; for a parent that is always themselves.
        let first = match role {
            "Parent" => guardian_ids.first().cloned(),
            _ => student["guardianIds"][0].as_str().map(str::to_owned),
        };
        student["guardianId"] = json!(first.unwrap_or_default());
        trim_student(student, role);
        // Health notes matter to anyone teaching the pupil; discipline notes only to their class teacher.
        if role == "Teacher" && !has(&in_charge, &class_of(student)) {
            student["disciplineNote"] = json!("");
            student["guardianId"] = json!("");
            student["guardianIds"] = json!([]);
        }
        if role == "Parent" {
            student["guardianIds"] = json!(guardian_ids);
        }
    }

    let mut teachers = rows(db, TEACHERS, None).await?;
    let mut timetable = rows(db, TIMETABLE, None).await?;
    let mut leave = rows(db, LEAVE, None).await?;
    let mut subjects = rows(db, CLASS_SUBJECTS, None).await?;
    match role {
        "Admin" => {}
        "Teacher" => {
            teachers.retain(|t| has(&teacher_ids, text(t, "id")));
            // A class teacher follows everything taught in their class; others only their own subjects.
            let theirs = |l: &Value| has(&teacher_ids, text(l, "teacherId")) || has(&in_charge, &class_of(l));
            timetable.retain(&theirs);
            subjects.retain(&theirs);
            leave.retain(|l| has(&teacher_ids, text(l, "teacherId")));
        }
        _ => {
            teachers.clear();
            timetable.clear();
            // The exams office needs to know who enters which marks, and the registrar who teaches a class.
            if !matches!(role, "Registrar" | "Exams officer") {
                subjects.clear();
            }
            // A parent knows their own child's class teacher, and nobody else's.
            let own: Vec<String> = students.iter().map(class_of).collect();
            if !matches!(role, "Registrar" | "Exams officer") {
                for stream in &mut streams {
                    if role != "Parent" || !has(&own, &class_of(stream)) {
                        stream["classTeacherId"] = json!("");
                        stream["classTeacherName"] = json!("");
                    }
                }
            }
            leave.clear();
        }
    }

    let mut registers = rows(db, REGISTERS, None).await?;
    match role {
        "Admin" => {}
        // Their own lessons, and everything about the class they are in charge of.
        "Teacher" => {
            registers.retain(|r| has(&teacher_ids, text(r, "teacherId")) || has(&in_charge, &class_of(r)));
        }
        "Parent" => {
            // Only their own children's lines: never the rest of the class.
            registers.retain_mut(|r| {
                let Some(entries) = r["entries"].as_array_mut() else { return false };
                entries.retain(|e| has(&student_ids, text(e, "studentId")));
                let own = !entries.is_empty();
                r["corrections"] = json!([]);
                // Teachers' notes are between staff.
                r["note"] = json!("");
                own
            });
        }
        _ => registers.clear(),
    }

    let audit = if role == "Admin" { rows(db, AUDIT, None).await? } else { Vec::new() };

    Ok(Json(json!({
        "today": today(&state).to_string(),
        "time": time_of_day(&state).format("%H:%M:%S").to_string(),
        "teacherId": teacher_ids.first(),
        "guardianId": guardian_ids.first(),
        "students": students,
        "guardians": guardians,
        "teachers": teachers,
        "timetable": timetable,
        "streams": streams,
        "classSubjects": subjects,
        "leaveRequests": leave,
        "registerSubmissions": registers,
        "auditLogs": audit,
    })))
}
