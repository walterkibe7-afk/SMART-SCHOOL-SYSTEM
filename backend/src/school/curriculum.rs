//! What each grade learns, as KICD's curriculum designs (revised 2024) set it out. See `docs/exams.md`.

/// Has a lesson on the timetable, but is a programme rather than a learning area, so it has no papers.
pub const PASTORAL: &str = "Pastoral Programme";

const LOWER: &[&str] = &[
    "English", "Kiswahili", "Kenya Sign Language", "Mathematics", "Religious Education",
    "Environmental Activities", "Indigenous Language", "Creative Activities",
];

/// The languages after Religious Education are offered besides the lesson allocation.
const UPPER: &[&str] = &[
    "English", "Kiswahili", "Kenya Sign Language", "Mathematics", "Religious Education",
    "Science and Technology", "Agriculture", "Social Studies", "Creative Arts",
    "Indigenous Language", "Arabic", "French", "German", "Mandarin",
];

/// The official spelling of a subject a class of this grade may be given, or nothing if KICD has no such one.
pub fn subject(grade: i32, name: &str) -> Option<&'static str> {
    let areas = if grade <= 3 { LOWER } else { UPPER };
    areas.iter().chain([&PASTORAL]).find(|area| area.eq_ignore_ascii_case(name)).copied()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_grade_has_its_own_learning_areas() {
        assert_eq!(subject(1, "creative activities"), Some("Creative Activities"));
        assert_eq!(subject(1, "Agriculture"), None);
        assert_eq!(subject(4, "Agriculture"), Some("Agriculture"));
        assert_eq!(subject(4, "Environmental Activities"), None);
        assert_eq!(subject(6, PASTORAL), Some(PASTORAL));
    }
}
