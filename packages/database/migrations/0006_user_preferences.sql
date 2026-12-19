-- Language, appearance and date format belong to a person, not an account.
ALTER TABLE users ADD COLUMN theme TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN date_format TEXT NOT NULL DEFAULT '';
-- Carry each person's choices over from their personal account's settings.
-- A custom theme from the previous design becomes the mode it was based on.
UPDATE users SET
  theme = COALESCE((
    SELECT CASE json_extract(s.payload, '$.theme')
      WHEN 'custom' THEN COALESCE(NULLIF(json_extract(s.payload, '$.customMode'), ''), 'light')
      WHEN 'purple' THEN 'light'
      WHEN 'light' THEN 'light'
      WHEN 'dark' THEN 'dark'
      ELSE 'system' END
    FROM application_settings s
    JOIN account_members m ON m.account_id = s.account_id AND m.kind = 'personal'
    WHERE m.user_id = users.id), ''),
  date_format = COALESCE((
    SELECT json_extract(s.payload, '$.dateFormat')
    FROM application_settings s
    JOIN account_members m ON m.account_id = s.account_id AND m.kind = 'personal'
    WHERE m.user_id = users.id), '')
WHERE id <> 'system';
