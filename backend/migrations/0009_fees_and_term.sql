-- What each grade pays for a term. The amounts that were in the code, adding up to what pupils were charged.
CREATE TABLE term_fees (
    grade integer PRIMARY KEY CHECK (grade BETWEEN 1 AND 6),
    tuition numeric(12, 2) NOT NULL CHECK (tuition >= 0),
    meals numeric(12, 2) NOT NULL CHECK (meals >= 0),
    activity numeric(12, 2) NOT NULL CHECK (activity >= 0),
    books numeric(12, 2) NOT NULL CHECK (books >= 0)
);
INSERT INTO term_fees (grade, tuition, meals, activity, books) VALUES
    (1, 25000, 6500, 2500, 2000),
    (2, 24000, 6500, 2500, 3000),
    (3, 26000, 6500, 2500, 4000),
    (4, 27000, 6500, 3500, 5000),
    (5, 29000, 6500, 3500, 6000),
    (6, 31000, 6500, 3500, 7000);

-- The one current term.
CREATE TABLE current_term (
    only_one boolean PRIMARY KEY DEFAULT true CHECK (only_one),
    year integer NOT NULL,
    term text NOT NULL CHECK (term IN ('Term 1', 'Term 2', 'Term 3')),
    started date
);
INSERT INTO current_term (year, term) VALUES (2026, 'Term 3');

-- Owed from earlier terms. Below zero when more was paid than charged.
ALTER TABLE students ADD COLUMN fee_brought_forward numeric(12, 2) NOT NULL DEFAULT 0;
