-- Drivers sign in with the phone number written on their bus, and see that bus only.
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN (
    'Admin', 'Registrar', 'Teacher', 'Bursar', 'Exams officer', 'Transport officer',
    'Kitchen manager', 'Sports master', 'Store keeper', 'Librarian', 'Parent', 'Driver'
));
