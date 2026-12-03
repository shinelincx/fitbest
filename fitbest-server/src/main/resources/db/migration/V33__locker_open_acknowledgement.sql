ALTER TABLE locker_operations DROP CONSTRAINT locker_operations_state_check;
ALTER TABLE locker_operations ADD CONSTRAINT locker_operations_state_check
    CHECK (state IN ('pending','opened','acknowledged','not_opened','unknown','recorded'));
