-- Each person's colour scheme, and whether accounts may show their own.
ALTER TABLE users ADD COLUMN color_scheme TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN same_colors_everywhere INTEGER NOT NULL DEFAULT 0;
