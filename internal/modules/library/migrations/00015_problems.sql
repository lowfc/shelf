-- +goose Up
ALTER TABLE library_albums ADD COLUMN problems INTEGER NOT NULL DEFAULT 0;
UPDATE library_albums SET problems = (
    SELECT count(*) FROM json_each(library_albums.issues)
    WHERE json_extract(value, '$.kind') NOT GLOB 'guide_*'
      AND json_extract(value, '$.kind') <> 'no_releasedate'
);
UPDATE library_albums SET lamp = (problems > 0) WHERE lamp <> (problems > 0);

-- +goose Down
UPDATE library_albums SET lamp = 1 WHERE instr(kinds, ',no_releasedate,') > 0;
ALTER TABLE library_albums DROP COLUMN problems;
