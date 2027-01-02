//! One request returns everything the signed-in person may see, and nothing else.

use super::{own_buses, allow, classes_of, own_records, records, time_of_day, today};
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
    'transportRouteId', s.transport_route_id, 'stopId', s.stop_id, 'eveningStopId', s.evening_stop_id, 'boardingStatus', s.boarding_status,
    'healthNote', s.health_note, 'disciplineNote', s.discipline_note,
    'healthRecord', json_build_object(
        'bloodGroup', coalesce(hr.blood_group, ''),
        'allergies', coalesce(hr.allergies, ''),
        'chronicConditions', coalesce(hr.chronic_conditions, ''),
        'medicalNotes', coalesce(hr.medical_notes, ''),
        'lastCheckupDate', coalesce(hr.last_checkup_date::text, ''),
        'nhifNumber', coalesce(hr.nhif_number, '')
    ),
    'boarding', CASE WHEN ba.id IS NOT NULL THEN json_build_object(
        'dormitoryId', ba.dormitory_id,
        'dormitoryName', coalesce(d.name, ''),
        'bedNumber', ba.bed_number,
        'status', ba.status,
        'assignedAt', ba.assigned_at
    ) END,
    'home', CASE WHEN s.home_lat IS NOT NULL THEN
        json_build_object('lat', s.home_lat, 'lng', s.home_lng, 'landmark', s.home_landmark) END,
    'termFeeKES', s.term_fee, 'transportFeeKES', s.transport_fee, 'feePaidKES', s.fee_paid,
    'penaltiesKES', coalesce((SELECT sum(fp.amount) FROM fee_penalties fp JOIN current_term ct ON fp.year = ct.year AND fp.term = ct.term WHERE fp.student_id = s.id), 0),
    'feeBalanceKES', greatest(s.term_fee + s.transport_fee + s.fee_brought_forward + coalesce((SELECT sum(fp.amount) FROM fee_penalties fp JOIN current_term ct ON fp.year = ct.year AND fp.term = ct.term WHERE fp.student_id = s.id), 0) - s.fee_paid, 0),
    'creditKES', greatest(s.fee_paid - (s.term_fee + s.transport_fee + s.fee_brought_forward + coalesce((SELECT sum(fp.amount) FROM fee_penalties fp JOIN current_term ct ON fp.year = ct.year AND fp.term = ct.term WHERE fp.student_id = s.id), 0)), 0),
    'broughtForwardKES', s.fee_brought_forward,
    'kemis', json_build_object(
        'admissionNumber', s.admission_number,
        'upi', s.kemis_upi,
        'status', s.kemis_status,
        'dateRegistered', coalesce(s.kemis_date::text, ''),
        'note', s.kemis_note,
        'birthCertificateNumber', coalesce(gr.birth_certificate_number, ''),
        'verificationStatus', coalesce(gr.verification_status, 'pending'),
        'lastSyncedAt', coalesce(gr.last_synced_at::text, '')
    )
) ORDER BY s.admission_number DESC), '[]')::text
FROM students s
LEFT JOIN student_health_records hr ON hr.student_id = s.id
LEFT JOIN student_government_records gr ON gr.student_id = s.id
LEFT JOIN student_boarding_assignments ba ON ba.student_id = s.id
LEFT JOIN dormitories d ON d.id = ba.dormitory_id"#;

const DISCIPLINE_RECORDS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', r.id, 'studentId', r.student_id, 'incidentType', r.incident_type,
    'description', r.description, 'reportedBy', r.reported_by, 'actionTaken', r.action_taken,
    'suspensionDays', r.suspension_days, 'incidentDate', r.incident_date,
    'parentVisible', r.parent_visible, 'resolved', r.resolved, 'createdAt', r.created_at
) ORDER BY r.incident_date DESC, r.created_at DESC), '[]')::text
FROM student_discipline_records r"#;

const LEADERSHIP_ROLES: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', l.id, 'studentId', l.student_id, 'roleTitle', l.role_title, 'scope', l.scope,
    'dateAssigned', l.date_assigned, 'dateEnded', coalesce(l.date_ended::text, ''), 'notes', l.notes
) ORDER BY l.date_assigned DESC, l.created_at DESC), '[]')::text
FROM student_leadership_roles l"#;

const CLUBS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', c.id, 'name', c.name, 'category', c.category,
    'patronTeacherId', coalesce(c.patron_teacher_id::text, ''),
    'patronTeacherName', coalesce(t.name, ''),
    'meetingDay', c.meeting_day, 'description', c.description
) ORDER BY c.name), '[]')::text
FROM clubs c LEFT JOIN teachers t ON t.id = c.patron_teacher_id"#;

const CLUB_MEMBERSHIPS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', m.id, 'clubId', m.club_id, 'clubName', c.name, 'clubCategory', c.category,
    'studentId', m.student_id, 'role', m.role, 'dateJoined', m.date_joined,
    'dateLeft', coalesce(m.date_left::text, '')
) ORDER BY c.name, m.role), '[]')::text
FROM student_club_memberships m JOIN clubs c ON c.id = m.club_id"#;

const COMPETITIONS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', c.id, 'studentId', c.student_id, 'eventName', c.event_name, 'category', c.category,
    'level', c.level, 'award', c.award, 'eventDate', c.event_date, 'notes', c.notes
) ORDER BY c.event_date DESC, c.created_at DESC), '[]')::text
FROM student_competitions c"#;

const DORMITORIES: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', d.id, 'name', d.name, 'gender', d.gender, 'capacity', d.capacity,
    'houseMaster', d.house_master,
    'occupied', (SELECT count(*) FROM student_boarding_assignments ba WHERE ba.dormitory_id = d.id AND ba.status = 'Active')
) ORDER BY d.name), '[]')::text
FROM dormitories d"#;

const CBC_STRANDS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', st.id, 'learningArea', st.learning_area, 'grade', st.grade,
    'code', st.code, 'name', st.name, 'sortOrder', st.sort_order,
    'subStrands', (
        SELECT coalesce(json_agg(json_build_object(
            'id', ss.id, 'strandId', ss.strand_id, 'code', ss.code, 'name', ss.name, 'sortOrder', ss.sort_order,
            'competencies', (
                SELECT coalesce(json_agg(json_build_object(
                    'id', c.id, 'subStrandId', c.sub_strand_id, 'code', c.code,
                    'description', c.description, 'sortOrder', c.sort_order
                ) ORDER BY c.sort_order, c.code, c.description), '[]')
                FROM cbc_competencies c WHERE c.sub_strand_id = ss.id
            )
        ) ORDER BY ss.sort_order, ss.code, ss.name), '[]')
        FROM cbc_sub_strands ss WHERE ss.strand_id = st.id
    )
) ORDER BY st.grade, st.learning_area, st.sort_order, st.name), '[]')::text
FROM cbc_strands st"#;

const CBC_ASSESSMENTS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', a.id, 'studentId', a.student_id, 'competencyId', a.competency_id,
    'term', a.term, 'year', a.year, 'level', a.level,
    'evidenceNote', a.evidence_note, 'assessedBy', coalesce(a.assessed_by::text, ''),
    'assessedAt', a.assessed_at
) ORDER BY a.assessed_at DESC), '[]')::text
FROM cbc_assessments a"#;

const LEARNER_PORTFOLIOS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', p.id, 'studentId', p.student_id, 'learningArea', p.learning_area,
    'strandId', coalesce(p.strand_id::text, ''), 'title', p.title,
    'observation', p.observation, 'evidenceType', p.evidence_type,
    'evidenceUrl', p.evidence_url, 'term', p.term, 'year', p.year,
    'recordedBy', coalesce(t.name, ''), 'createdAt', p.created_at
) ORDER BY p.created_at DESC), '[]')::text
FROM learner_portfolios p LEFT JOIN teachers t ON t.id = p.recorded_by"#;

const SCHEMES_OF_WORK: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', s.id, 'grade', s.grade, 'learningArea', s.learning_area,
    'term', s.term, 'year', s.year, 'week', s.week,
    'strand', s.strand, 'subStrand', s.sub_strand, 'lessonTopic', s.lesson_topic,
    'learningOutcomes', s.learning_outcomes, 'resources', s.resources,
    'assessmentMethod', s.assessment_method, 'status', s.status,
    'teacherId', coalesce(s.teacher_id::text, ''), 'teacherName', coalesce(t.name, '')
) ORDER BY s.year DESC, s.term, s.grade, s.learning_area, s.week), '[]')::text
FROM schemes_of_work s LEFT JOIN teachers t ON t.id = s.teacher_id"#;

const LESSON_PLANS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', l.id, 'schemeId', coalesce(l.scheme_id::text, ''),
    'grade', l.grade, 'stream', l.stream, 'learningArea', l.learning_area,
    'lessonDate', l.lesson_date, 'lessonTime', l.lesson_time,
    'objectives', l.objectives, 'activities', l.activities, 'reflection', l.reflection,
    'teacherId', coalesce(l.teacher_id::text, ''), 'teacherName', coalesce(t.name, '')
) ORDER BY l.lesson_date DESC, l.created_at DESC), '[]')::text
FROM lesson_plans l LEFT JOIN teachers t ON t.id = l.teacher_id"#;

const SPECIAL_NEEDS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', sn.id, 'studentId', sn.student_id, 'category', sn.category,
    'accommodations', sn.accommodations, 'extraTimeMinutes', sn.extra_time_minutes,
    'iepGoals', sn.iep_goals, 'supportStrategies', sn.support_strategies,
    'reviewDate', coalesce(sn.review_date::text, ''), 'status', sn.status,
    'updatedBy', sn.updated_by, 'updatedAt', sn.updated_at
) ORDER BY sn.updated_at DESC), '[]')::text
FROM student_special_needs sn"#;

const EXAM_ROOMS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', r.id, 'name', r.name, 'capacity', r.capacity,
    'rowsCount', r.rows_count, 'colsCount', r.cols_count
) ORDER BY r.name), '[]')::text
FROM exam_rooms r"#;

const EXAM_SEATING_PLANS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', sp.id, 'examName', sp.exam_name, 'roomId', sp.room_id,
    'roomName', r.name, 'studentId', sp.student_id,
    'studentName', s.name, 'admissionNumber', s.admission_number,
    'seatNumber', sp.seat_number, 'seatLabel', sp.seat_label,
    'grade', sp.grade, 'stream', sp.stream
) ORDER BY sp.exam_name, r.name, sp.seat_number), '[]')::text
FROM exam_seating_plans sp
JOIN exam_rooms r ON r.id = sp.room_id
JOIN students s ON s.id = sp.student_id"#;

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
    'teacherName', r.teacher_name, 'note', r.note, 'submittedAt', r.submitted_at, 'updatedAt', r.updated_at, 'syncStatus', 'synced',
    'entries', (SELECT coalesce(json_agg(json_build_object('studentId', s.id,
        'admissionNumber', s.admission_number, 'studentName', s.name, 'status', e.mark)
        ORDER BY s.admission_number), '[]')
        FROM register_entries e JOIN students s ON s.id = e.student_id WHERE e.register_id = r.id),
    'corrections', (SELECT coalesce(json_agg(json_build_object('id', c.id, 'correctedBy', c.corrected_by,
        'correctedAt', c.corrected_at, 'reason', c.reason, 'changedCount', c.changed_count)
        ORDER BY c.corrected_at DESC), '[]') FROM register_corrections c WHERE c.register_id = r.id)
) ORDER BY r.date DESC, r.period DESC), '[]')::text
FROM registers r WHERE r.date > current_date - 60"#;

const PAYMENTS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', p.id, 'receiptCode', p.receipt_code, 'accountNumber', p.account_number, 'payerName', p.payer_name,
    'payerPhone', p.payer_phone, 'amountKES', p.amount, 'paidAt', p.paid_at, 'matchedStudentId', p.student_id,
    'status', CASE WHEN p.student_id IS NULL THEN 'Unmatched' ELSE 'Matched' END, 'method', p.method,
    'allocations', (SELECT coalesce(json_agg(json_build_object('votehead', pa.votehead, 'amountKES', pa.amount)
        ORDER BY pa.created_at, pa.votehead), '[]') FROM payment_allocations pa WHERE pa.payment_id = p.id)
) ORDER BY p.paid_at DESC), '[]')::text FROM payments p"#;

// $1 holds today's date and the time. "missing" counts the pupils of a paper that has started
// who have no mark and were not marked absent.
const EXAMS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', e.id, 'name', e.name, 'kind', e.kind, 'subject', e.subject, 'grade', e.grade, 'stream', e.stream,
    'date', e.date, 'time', e.time, 'venue', e.venue, 'term', e.term, 'year', e.year, 'missing', e.missing,
    'published', EXISTS (SELECT 1 FROM result_publications r
        WHERE (r.year, r.term, r.name, r.grade, r.stream) = (e.year, e.term, e.name, e.grade, e.stream)),
    'supervisorId', coalesce(e.supervisor_id::text, ''), 'supervisorName', coalesce(t.name, ''),
    'submittedAt', e.submitted_at, 'submittedBy', e.submitted_by, 'started', e.started,
    'absentIds', (SELECT coalesce(json_agg(a.student_id), '[]') FROM exam_absences a WHERE a.exam_id = e.id),
    'status', CASE WHEN NOT e.started THEN 'Scheduled' WHEN e.submitted_at IS NOT NULL THEN 'Submitted'
        WHEN e.missing > 0 THEN 'Marks Missing' ELSE 'Ready to submit' END
) ORDER BY e.date DESC, e.time, e.grade, e.stream), '[]')::text
FROM (SELECT y.*, CASE WHEN NOT y.started THEN 0 ELSE
        (SELECT count(*) FROM students s WHERE s.grade = y.grade AND s.stream = y.stream AND s.status = 'Active'
         AND NOT EXISTS (SELECT 1 FROM exam_marks m WHERE m.exam_id = y.id AND m.student_id = s.id)
         AND NOT EXISTS (SELECT 1 FROM exam_absences a WHERE a.exam_id = y.id AND a.student_id = s.id)) END AS missing
      FROM (SELECT x.*, (x.date::text, x.time) <= (($1::text[])[1], ($1::text[])[2]) AS started FROM exams x) y) e
LEFT JOIN teachers t ON t.id = e.supervisor_id"#;

const MARKS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', m.exam_id || ':' || m.student_id, 'examId', m.exam_id, 'studentId', m.student_id, 'score', m.score,
    'admissionNumber', s.admission_number, 'studentName', s.name, 'grade', s.grade, 'stream', s.stream,
    'subject', e.subject, 'examName', e.name, 'kind', e.kind, 'date', e.date, 'term', e.term, 'year', e.year
) ORDER BY e.date DESC, e.subject), '[]')::text
FROM exam_marks m JOIN exams e ON e.id = m.exam_id JOIN students s ON s.id = m.student_id"#;

const PUBLICATIONS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'year', r.year, 'term', r.term, 'name', r.name, 'grade', r.grade, 'stream', r.stream,
    'publishedAt', r.published_at, 'publishedBy', r.published_by
)), '[]')::text FROM result_publications r"#;

const REMARKS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'studentId', r.student_id, 'year', r.year, 'term', r.term, 'body', r.body, 'writtenBy', r.written_by
)), '[]')::text FROM report_remarks r"#;

// Lessons counted for a report card, by the calendar's term dates. A date in no entered term falls back
// to January–April, May–August or September–December.
const TERM_ATTENDANCE: &str = r#"
SELECT coalesce(json_agg(a), '[]')::text FROM (
    SELECT e.student_id AS "studentId", extract(year FROM r.date)::int AS year,
        coalesce((SELECT c.title FROM calendar_entries c WHERE c.kind = 'Term' AND r.date BETWEEN c.starts AND c.ends),
            'Term ' || ((extract(month FROM r.date)::int - 1) / 4 + 1)) AS term,
        count(*) FILTER (WHERE e.mark = 'Present') AS present,
        count(*) FILTER (WHERE e.mark = 'Late') AS late,
        count(*) FILTER (WHERE e.mark = 'Absent') AS absent
    FROM register_entries e JOIN registers r ON r.id = e.register_id GROUP BY 1, 2, 3
) a"#;

const DEPARTMENTS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', d.id, 'name', d.name,
    'subjects', (SELECT coalesce(json_agg(s.subject ORDER BY s.subject), '[]') FROM department_subjects s WHERE s.department_id = d.id)
) ORDER BY d.name), '[]')::text FROM departments d"#;

const CALENDAR: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', c.id, 'kind', c.kind, 'title', c.title, 'starts', c.starts, 'ends', c.ends
) ORDER BY c.starts, c.ends, c.title), '[]')::text FROM calendar_entries c"#;

const TRIPS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', t.id, 'date', t.date, 'shift', t.shift, 'busId', t.bus_id, 'routeId', t.route_id,
    'regNumber', t.reg_number, 'routeName', t.route_name, 'driverName', t.driver_name, 'note', t.note,
    'startedAt', t.started_at, 'endedAt', t.ended_at,
    'pupils', (SELECT coalesce(json_agg(json_build_object('studentId', s.id, 'studentName', s.name,
        'status', p.status, 'boardedAt', p.boarded_at, 'droppedAt', p.dropped_at, 'updatedAt', p.updated_at) ORDER BY s.name), '[]')
        FROM bus_trip_pupils p JOIN students s ON s.id = p.student_id WHERE p.trip_id = t.id)
) ORDER BY t.started_at DESC), '[]')::text
FROM bus_trips t WHERE t.date > ($1::text[])[1]::date - 30"#;

const TRANSPORT_REQUESTS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', q.id, 'studentIds', (SELECT coalesce(json_agg(p.student_id), '[]') FROM transport_request_pupils p WHERE p.request_id = q.id),
    'routeId', q.route_id, 'stopId', q.stop_id,
    'apart', (SELECT coalesce(json_agg(DISTINCT s.name || ' rides ' || (r.data->>'name')), '[]')
        FROM transport_request_pupils p JOIN student_guardians a ON a.student_id = p.student_id
        JOIN student_guardians b ON b.guardian_id = a.guardian_id JOIN students s ON s.id = b.student_id
        JOIN records r ON r.id::text = s.transport_route_id::text
        WHERE p.request_id = q.id AND s.status = 'Active' AND s.transport_route_id::text <> q.route_id::text
            AND NOT EXISTS (SELECT 1 FROM transport_request_pupils x WHERE x.request_id = q.id AND x.student_id = s.id)), 'eveningStopId', q.evening_stop_id,
    'pickup', (SELECT json_build_object('lat', s.home_lat, 'lng', s.home_lng, 'landmark', s.home_landmark)
        FROM transport_request_pupils p JOIN students s ON s.id = p.student_id
        WHERE p.request_id = q.id AND s.home_lat IS NOT NULL LIMIT 1),
    'status', q.status, 'reason', q.reason, 'requestedBy', q.requested_by, 'requestedAt', q.requested_at
) ORDER BY q.requested_at DESC), '[]')::text FROM transport_requests q"#;

const STOPS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', p.id, 'routeId', p.route_id, 'name', p.name, 'lat', p.lat, 'lng', p.lng, 'private', p.private
) ORDER BY p.position), '[]')::text FROM route_stops p"#;

const NOTES: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', n.id, 'studentId', n.student_id, 'studentName', s.name, 'guardianId', n.guardian_id,
    'guardianName', g.name, 'teacherId', n.teacher_id, 'teacherName', t.name, 'body', n.body,
    'sentAt', n.sent_at, 'readAt', n.read_at
) ORDER BY n.sent_at DESC), '[]')::text
FROM parent_notes n JOIN students s ON s.id = n.student_id JOIN guardians g ON g.id = n.guardian_id
JOIN teachers t ON t.id = n.teacher_id"#;

const FEES: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', 'fs-' || f.grade, 'grade', f.grade, 'tuitionKES', f.tuition, 'mealsKES', f.meals,
    'activityKES', f.activity, 'booksLevyKES', f.books, 'examKES', f.exam, 'developmentKES', f.development
) ORDER BY f.grade), '[]')::text FROM term_fees f"#;

const VOTEHEAD_PRIORITIES: &str = r#"
SELECT coalesce(json_agg(vp.votehead ORDER BY vp.priority), '[]')::text FROM votehead_priorities vp"#;

const PENALTIES: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', fp.id, 'studentId', fp.student_id, 'admissionNumber', s.admission_number,
    'studentName', s.name, 'year', fp.year, 'term', fp.term,
    'amountKES', fp.amount, 'category', fp.category, 'reason', fp.reason,
    'recordedBy', fp.recorded_by, 'createdAt', fp.created_at
) ORDER BY fp.created_at DESC), '[]')::text
FROM fee_penalties fp JOIN students s ON s.id = fp.student_id"#;

const FEE_LEDGER_SNAPSHOTS: &str = r#"
SELECT coalesce(json_agg(json_build_object(
    'id', l.id, 'studentId', l.student_id, 'year', l.year, 'term', l.term,
    'grade', l.grade, 'stream', l.stream, 'broughtForwardKES', l.brought_forward,
    'tuitionKES', l.tuition, 'mealsKES', l.meals, 'activityKES', l.activity,
    'booksLevyKES', l.books, 'examKES', l.exam, 'developmentKES', l.development,
    'transportKES', l.transport, 'penaltiesKES', l.penalties,
    'paidKES', l.paid, 'closingBalanceKES', l.closing_balance, 'closedAt', l.closed_at
) ORDER BY l.year DESC, l.term DESC), '[]')::text
FROM fee_ledger_snapshots l"#;

const VOTEHEAD_COLLECTIONS: &str = r#"
WITH cur AS (SELECT year, term FROM current_term),
charges AS (
    SELECT 'Brought Forward' AS votehead, coalesce(sum(greatest(s.fee_brought_forward, 0)), 0) AS charged
    FROM students s WHERE s.status = 'Active'
    UNION ALL
    SELECT 'Penalty', coalesce((SELECT sum(fp.amount) FROM fee_penalties fp, cur WHERE fp.year = cur.year AND fp.term = cur.term), 0)
    UNION ALL
    SELECT 'Lunch/Kitchen', coalesce(sum(f.meals), 0) FROM students s JOIN term_fees f ON f.grade = s.grade WHERE s.status = 'Active'
    UNION ALL
    SELECT 'Transport', coalesce(sum(s.transport_fee), 0) FROM students s WHERE s.status = 'Active'
    UNION ALL
    SELECT 'Tuition', coalesce(sum(f.tuition), 0) FROM students s JOIN term_fees f ON f.grade = s.grade WHERE s.status = 'Active'
    UNION ALL
    SELECT 'Exam', coalesce(sum(f.exam), 0) FROM students s JOIN term_fees f ON f.grade = s.grade WHERE s.status = 'Active'
    UNION ALL
    SELECT 'Activity', coalesce(sum(f.activity), 0) FROM students s JOIN term_fees f ON f.grade = s.grade WHERE s.status = 'Active'
    UNION ALL
    SELECT 'Books', coalesce(sum(f.books), 0) FROM students s JOIN term_fees f ON f.grade = s.grade WHERE s.status = 'Active'
    UNION ALL
    SELECT 'Development', coalesce(sum(f.development), 0) FROM students s JOIN term_fees f ON f.grade = s.grade WHERE s.status = 'Active'
),
collected AS (
    SELECT pa.votehead, coalesce(sum(pa.amount), 0) AS paid
    FROM payment_allocations pa, cur
    WHERE pa.year = cur.year AND pa.term = cur.term
    GROUP BY pa.votehead
)
SELECT coalesce(json_agg(json_build_object(
    'votehead', vp.votehead,
    'priority', vp.priority,
    'chargedKES', coalesce(ch.charged, 0),
    'collectedKES', coalesce(co.paid, 0),
    'outstandingKES', greatest(coalesce(ch.charged, 0) - coalesce(co.paid, 0), 0)
) ORDER BY vp.priority), '[]')::text
FROM votehead_priorities vp
LEFT JOIN charges ch ON ch.votehead = vp.votehead
LEFT JOIN collected co ON co.votehead = vp.votehead"#;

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
        for key in ["termFeeKES", "transportFeeKES", "feePaidKES", "penaltiesKES", "feeBalanceKES", "creditKES", "broughtForwardKES"] {
            student[key] = json!(0);
        }
    }
    if !matches!(role, "Admin" | "Registrar") {
        let admission = student["admissionNumber"].clone();
        student["kemis"] = json!({
            "admissionNumber": admission, "upi": "", "status": "Not registered",
            "dateRegistered": "", "note": "", "birthCertificateNumber": "",
            "verificationStatus": "pending", "lastSyncedAt": ""
        });
    }
    if !matches!(role, "Admin" | "Registrar" | "Teacher" | "Parent") {
        student["healthRecord"] = json!({
            "bloodGroup": "", "allergies": "", "chronicConditions": "",
            "medicalNotes": "", "lastCheckupDate": "", "nhifNumber": ""
        });
        student["boarding"] = Value::Null;
    }
    if !matches!(role, "Admin" | "Teacher") {
        student["healthNote"] = json!("");
        student["disciplineNote"] = json!("");
    }
    // A child's home is their pick-up point: for the office, their parent, and the bus crew while they ride.
    let crew = matches!(role, "Transport officer" | "Driver");
    if !matches!(role, "Admin" | "Registrar" | "Parent") {
        if !crew || student["transportRouteId"].is_null() {
            student["home"] = Value::Null;
        }
        if !crew {
            student["stopId"] = Value::Null;
            student["eveningStopId"] = Value::Null;
        }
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
    let mut classes = classes_of(db, &teacher_ids).await?;
    // On the day they supervise a paper, a teacher also gets that class's list.
    let supervised: Vec<String> = sqlx::query_scalar(
        "SELECT DISTINCT grade || '-' || stream FROM exams WHERE supervisor_id::text = ANY($1) AND date = $2::text::date",
    )
    .bind(&teacher_ids)
    .bind(today(&state).to_string())
    .fetch_all(db)
    .await?;
    classes.extend(supervised);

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
            // The exams office picks supervisors by name, and needs nothing else about a teacher.
            if role == "Exams officer" {
                for teacher in &mut teachers {
                    for key in ["staffNumber", "roleTitle", "phone", "email", "tscNumber", "attendanceToday", "leaveStatus"] {
                        teacher[key] = json!("");
                    }
                    teacher["subjects"] = json!([]);
                }
            } else {
                teachers.clear();
            }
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

    let day = [today(&state).to_string()];
    let mut payments = match role {
        "Admin" | "Bursar" | "Parent" => rows(db, PAYMENTS, None).await?,
        _ => Vec::new(),
    };
    let mut exams = Vec::new();
    let mut marks = Vec::new();
    if matches!(role, "Admin" | "Exams officer" | "Teacher" | "Parent") {
        let now = [day[0].clone(), time_of_day(&state).format("%H:%M").to_string()];
        exams = rows(db, EXAMS, Some(&now)).await?;
        marks = rows(db, MARKS, None).await?;
    }
    let (mut publications, mut remarks, mut attendance) = (Vec::new(), Vec::new(), Vec::new());
    if matches!(role, "Admin" | "Exams officer" | "Teacher" | "Parent") {
        publications = rows(db, PUBLICATIONS, None).await?;
        remarks = rows(db, REMARKS, None).await?;
        attendance = rows(db, TERM_ATTENDANCE, None).await?;
    }
    let mut trips = match role {
        "Admin" | "Transport officer" | "Driver" | "Parent" => rows(db, TRIPS, Some(&day)).await?,
        _ => Vec::new(),
    };
    let mut requests = match role {
        "Admin" | "Transport officer" | "Parent" => rows(db, TRANSPORT_REQUESTS, None).await?,
        _ => Vec::new(),
    };
    // Between a parent and the class teacher: not even an Admin reads them here.
    let mut notes = match role {
        "Teacher" | "Parent" => rows(db, NOTES, None).await?,
        _ => Vec::new(),
    };
    let mut lists = records::visible(db, role).await?;
    if let Some(routes) = lists.get_mut("routes").and_then(Value::as_array_mut).filter(|r| !r.is_empty()) {
        let mut stops = rows(db, STOPS, None).await?;
        if role == "Parent" {
            // Another family's own gate is their home.
            let own = |stop: &Value| students.iter().any(|s| s["stopId"] == stop["id"] || s["eveningStopId"] == stop["id"]);
            stops.retain(|stop| stop["private"] != true || own(stop));
        }
        for route in routes {
            route["stops"] = stops.iter().filter(|s| s["routeId"] == route["id"]).cloned().collect();
        }
    }

    // Whether an exam is sat by one of these classes.
    let sits = |e: &Value, classes: &[String]| match text(e, "stream") {
        "" => classes.iter().any(|c| c.starts_with(&format!("{}-", e["grade"]))),
        _ => has(classes, &class_of(e)),
    };
    match role {
        "Teacher" => {
            let subject = |row: &Value| text(row, "subject").to_lowercase();
            exams.retain(|e| sits(e, &classes));
            marks.retain(|m| {
                has(&in_charge, &class_of(m))
                    || subjects.iter().any(|s| {
                        has(&teacher_ids, text(s, "teacherId")) && class_of(s) == class_of(m) && subject(s) == subject(m)
                    })
            });
            notes.retain(|n| has(&teacher_ids, text(n, "teacherId")));
            // Report cards are the class teacher's.
            let own: Vec<String> = students
                .iter()
                .filter(|s| has(&in_charge, &class_of(s)))
                .map(|s| text(s, "id").to_owned())
                .collect();
            remarks.retain(|r| has(&own, text(r, "studentId")));
            attendance.retain(|a| has(&own, text(a, "studentId")));
        }
        "Parent" => {
            let own_classes: Vec<String> = students.iter().map(class_of).collect();
            exams.retain(|e| sits(e, &own_classes));
            publications.retain(|p| has(&own_classes, &class_of(p)));
            // A paper's results are released once it is submitted and its exam published.
            let released: Vec<String> = exams
                .iter()
                .filter(|e| e["published"] == true && !e["submittedAt"].is_null())
                .map(|e| text(e, "id").to_owned())
                .collect();
            for exam in &mut exams {
                if !has(&released, text(exam, "id")) {
                    exam["absentIds"] = json!([]);
                }
                exam["missing"] = json!(0);
                if let Some(absent) = exam["absentIds"].as_array_mut() {
                    absent.retain(|id| id.as_str().is_some_and(|id| has(&student_ids, id)));
                }
                // Which member of staff does what is not a parent's business.
                for key in ["supervisorId", "supervisorName", "submittedBy"] {
                    exam[key] = json!("");
                }
            }
            marks.retain(|m| has(&student_ids, text(m, "studentId")) && has(&released, text(m, "examId")));
            // A remark is shown with the results of its term.
            remarks.retain(|r| {
                has(&student_ids, text(r, "studentId"))
                    && students.iter().filter(|s| s["id"] == r["studentId"]).any(|s| {
                        publications.iter().any(|p| class_of(p) == class_of(s) && p["year"] == r["year"] && p["term"] == r["term"])
                    })
            });
            attendance.retain(|a| has(&student_ids, text(a, "studentId")));
            notes.retain(|n| has(&guardian_ids, text(n, "guardianId")));
            payments.retain_mut(|p| {
                // Someone else may have paid; who is not this parent's business.
                p["payerName"] = json!("");
                p["payerPhone"] = json!("");
                has(&student_ids, text(p, "matchedStudentId"))
            });
            trips.retain_mut(|t| {
                let Some(pupils) = t["pupils"].as_array_mut() else { return false };
                pupils.retain(|p| has(&student_ids, text(p, "studentId")));
                let own = !pupils.is_empty();
                t["note"] = json!("");
                own
            });
            requests.retain(|r| linked(r, "studentIds", &student_ids));
            let own_routes: Vec<String> = students.iter().map(|s| text(s, "transportRouteId").to_owned()).collect();
            if let Some(routes) = lists.get_mut("routes").and_then(Value::as_array_mut) {
                // Every route can be asked for, but which bus runs it is for its riders.
                for route in routes.iter_mut().filter(|r| !has(&own_routes, text(r, "id"))) {
                    route["assignedBusId"] = json!("");
                }
            }
            if let Some(buses) = lists.get_mut("buses").and_then(Value::as_array_mut) {
                buses.retain_mut(|b| {
                    b["insuranceExpiry"] = json!("");
                    b["inspectionExpiry"] = json!("");
                    text(b, "routeId") != "" && has(&own_routes, text(b, "routeId"))
                });
            }
        }
        // Their own bus, its route, and the pupils who ride it.
        "Driver" => {
            let own = own_buses(db, &user).await?;
            if let Some(buses) = lists.get_mut("buses").and_then(Value::as_array_mut) {
                buses.retain(|b| has(&own, text(b, "id")));
            }
            let own_routes: Vec<String> = lists["buses"].as_array().into_iter().flatten()
                .map(|b| text(b, "routeId").to_owned()).filter(|r| !r.is_empty()).collect();
            if let Some(routes) = lists.get_mut("routes").and_then(Value::as_array_mut) {
                routes.retain(|r| has(&own_routes, text(r, "id")));
            }
            trips.retain(|t| has(&own, text(t, "busId")));
            let aboard: Vec<String> = trips.iter().flat_map(|t| t["pupils"].as_array().into_iter().flatten())
                .map(|p| text(p, "studentId").to_owned()).collect();
            students.retain(|s| has(&own_routes, text(s, "transportRouteId")) || has(&aboard, text(s, "id")));
        }
        _ => {}
    }

    let fees = if matches!(role, "Admin" | "Registrar" | "Bursar" | "Parent") { rows(db, FEES, None).await? } else { Vec::new() };
    let votehead_priorities = if matches!(role, "Admin" | "Bursar" | "Kitchen manager") {
        rows(db, VOTEHEAD_PRIORITIES, None).await?
    } else {
        Vec::new()
    };
    let votehead_collections = if matches!(role, "Admin" | "Bursar" | "Kitchen manager") {
        rows(db, VOTEHEAD_COLLECTIONS, None).await?
    } else {
        Vec::new()
    };
    let mut penalties = if matches!(role, "Admin" | "Bursar" | "Parent") {
        rows(db, PENALTIES, None).await?
    } else {
        Vec::new()
    };
    let mut ledger_snapshots = if matches!(role, "Admin" | "Registrar" | "Bursar" | "Parent") {
        rows(db, FEE_LEDGER_SNAPSHOTS, None).await?
    } else {
        Vec::new()
    };
    if role == "Parent" {
        penalties.retain(|p| has(&student_ids, text(p, "studentId")));
        ledger_snapshots.retain(|l| has(&student_ids, text(l, "studentId")));
    }
    let mut discipline_records = if matches!(role, "Admin" | "Registrar" | "Teacher" | "Parent") {
        rows(db, DISCIPLINE_RECORDS, None).await?
    } else {
        Vec::new()
    };
    match role {
        "Teacher" => {
            let own: Vec<String> = students
                .iter()
                .filter(|s| has(&in_charge, &class_of(s)))
                .map(|s| text(s, "id").to_owned())
                .collect();
            discipline_records.retain(|r| has(&own, text(r, "studentId")));
        }
        "Parent" => {
            discipline_records.retain(|r| has(&student_ids, text(r, "studentId")) && r["parentVisible"] == true);
        }
        _ => {}
    }

    let mut leadership_roles = if matches!(role, "Admin" | "Registrar" | "Teacher" | "Parent" | "Exams officer" | "Sports master") {
        rows(db, LEADERSHIP_ROLES, None).await?
    } else {
        Vec::new()
    };
    let clubs = if matches!(role, "Admin" | "Registrar" | "Teacher" | "Parent" | "Exams officer" | "Sports master") {
        rows(db, CLUBS, None).await?
    } else {
        Vec::new()
    };
    let mut club_memberships = if matches!(role, "Admin" | "Registrar" | "Teacher" | "Parent" | "Exams officer" | "Sports master") {
        rows(db, CLUB_MEMBERSHIPS, None).await?
    } else {
        Vec::new()
    };
    let mut competitions = if matches!(role, "Admin" | "Registrar" | "Teacher" | "Parent" | "Exams officer" | "Sports master") {
        rows(db, COMPETITIONS, None).await?
    } else {
        Vec::new()
    };
    if matches!(role, "Teacher" | "Parent") {
        leadership_roles.retain(|r| has(&student_ids, text(r, "studentId")));
        club_memberships.retain(|r| has(&student_ids, text(r, "studentId")));
        competitions.retain(|r| has(&student_ids, text(r, "studentId")));
    }
    let dormitories = if matches!(role, "Admin" | "Registrar" | "Teacher" | "Parent") {
        rows(db, DORMITORIES, None).await?
    } else {
        Vec::new()
    };

    let cbc_strands = if matches!(role, "Admin" | "Exams officer" | "Teacher" | "Parent") {
        rows(db, CBC_STRANDS, None).await?
    } else {
        Vec::new()
    };
    let mut cbc_assessments = if matches!(role, "Admin" | "Exams officer" | "Teacher" | "Parent") {
        rows(db, CBC_ASSESSMENTS, None).await?
    } else {
        Vec::new()
    };
    let mut learner_portfolios = if matches!(role, "Admin" | "Exams officer" | "Teacher" | "Parent") {
        rows(db, LEARNER_PORTFOLIOS, None).await?
    } else {
        Vec::new()
    };
    let schemes_of_work = if matches!(role, "Admin" | "Exams officer" | "Teacher") {
        rows(db, SCHEMES_OF_WORK, None).await?
    } else {
        Vec::new()
    };
    let lesson_plans = if matches!(role, "Admin" | "Exams officer" | "Teacher") {
        rows(db, LESSON_PLANS, None).await?
    } else {
        Vec::new()
    };
    let mut special_needs = if matches!(role, "Admin" | "Registrar" | "Exams officer" | "Teacher" | "Parent") {
        rows(db, SPECIAL_NEEDS, None).await?
    } else {
        Vec::new()
    };
    if matches!(role, "Teacher" | "Parent") {
        cbc_assessments.retain(|r| has(&student_ids, text(r, "studentId")));
        learner_portfolios.retain(|r| has(&student_ids, text(r, "studentId")));
        special_needs.retain(|r| has(&student_ids, text(r, "studentId")));
    }
    let exam_rooms = if matches!(role, "Admin" | "Exams officer" | "Teacher") {
        rows(db, EXAM_ROOMS, None).await?
    } else {
        Vec::new()
    };
    let exam_seating_plans = if matches!(role, "Admin" | "Exams officer" | "Teacher") {
        rows(db, EXAM_SEATING_PLANS, None).await?
    } else {
        Vec::new()
    };

    let (year, term, started): (i32, String, Option<String>) =
        sqlx::query_as("SELECT year, term, started::text FROM current_term").fetch_one(db).await?;
    let audit = if role == "Admin" { rows(db, AUDIT, None).await? } else { Vec::new() };

    let mut all = json!({
        "today": today(&state).to_string(),
        "calendar": rows(db, CALENDAR, None).await?,
        "departments": if role == "Admin" { rows(db, DEPARTMENTS, None).await? } else { Vec::new() },
        "time": time_of_day(&state).format("%H:%M:%S").to_string(),
        "teacherId": teacher_ids.first(),
        "guardianId": guardian_ids.first(),
        "year": year,
        "term": term,
        "termStarted": started,
        "feeStructures": fees,
        "voteheadPriorities": votehead_priorities,
        "voteheadCollections": votehead_collections,
        "feePenalties": penalties,
        "feeLedgerSnapshots": ledger_snapshots,
        "students": students,
        "disciplineRecords": discipline_records,
        "leadershipRoles": leadership_roles,
        "clubs": clubs,
        "clubMemberships": club_memberships,
        "competitions": competitions,
        "dormitories": dormitories,
        "guardians": guardians,
        "teachers": teachers,
        "timetable": timetable,
        "streams": streams,
        "classSubjects": subjects,
        "leaveRequests": leave,
        "registerSubmissions": registers,
        "payments": payments,
        "examEvents": exams,
        "examMarks": marks,
        "reportRemarks": remarks,
        "termAttendance": attendance,
        "trips": trips,
        "transportRequests": requests,
        "parentNotes": notes,
        "auditLogs": audit,
    });
    if let Some(all) = all.as_object_mut() {
        all.insert("cbcStrands".into(), json!(cbc_strands));
        all.insert("cbcAssessments".into(), json!(cbc_assessments));
        all.insert("learnerPortfolios".into(), json!(learner_portfolios));
        all.insert("schemesOfWork".into(), json!(schemes_of_work));
        all.insert("lessonPlans".into(), json!(lesson_plans));
        all.insert("specialNeeds".into(), json!(special_needs));
        all.insert("examRooms".into(), json!(exam_rooms));
        all.insert("examSeatingPlans".into(), json!(exam_seating_plans));
        all.append(&mut lists);
    }
    Ok(Json(all))
}
