package library

import (
	"bytes"
	"context"
	"errors"
	"io/fs"
	"net/http"
	"os"
	"os/exec"
	"testing"

	"github.com/tikhonp/shelf/internal/modules/library/tagio"
)

func moveURL(id int64) string { return "/api/library/tracks/" + itoa(id) + "/move" }

func TestMoveTrack(t *testing.T) {
	r, scans := newRig(t), 0
	r.m.SetScanner(func(context.Context) error { scans++; return nil })
	const (
		old       = "uploads/Old/01.flac"
		album     = "uploads/New/"
		moved     = album + "CD 2/01 (2).flac"
		recording = "11111111-2222-4333-8444-555555555555"
		release   = "01234567-aaaa-4bbb-accc-012345678901"
	)
	source := r.add(old, "track-550.flac", map[string][]string{
		"TITLE": {"Новая песня"}, "ARTIST": {"Guest"}, "ALBUM": {"Old"}, "ALBUMARTIST": {"One"},
		"DATE": {"2000"}, "TRACKNUMBER": {"1/2"}, "DISCNUMBER": {"1"}, "MUSICBRAINZ_ALBUMID": {"old"},
		"MUSICBRAINZ_TRACKID": {recording}, "MUSICBRAINZ_RELEASETRACKID": {"old track"}, "BARCODE": {"999"},
	})
	embedded, cover := jpegOf(t, 64, 64), jpegOf(t, 88, 88)
	embedCover(t, source, embedded)
	r.write("uploads/Old/cover.jpg", embedded)
	r.write("uploads/Old/01.lrc", []byte("lyrics"))
	r.add("uploads/Old/02.flac", "track-660.flac", map[string][]string{"ALBUM": {"Old"}, "ALBUMARTIST": {"One"}, "MUSICBRAINZ_ALBUMID": {"old"}, "TRACKNUMBER": {"2"}, "DISCNUMBER": {"1"}, "DATE": {"2000"}})
	tags := map[string][]string{
		"ALBUM": {"Destination"}, "ALBUMARTIST": {"Friends"}, "ARTIST": {"Two"}, "TRACKNUMBER": {"1"}, "DISCNUMBER": {"2"},
		"ALBUMVERSION": {"Deluxe"}, "MUSICBRAINZ_ALBUMID": {release}, "DATE": {"2022"}, "RELEASEDATE": {"2023-02-01"}, "COMPILATION": {"1"},
	}
	target := r.add(album+"CD 2/01.flac", "track.flac", tags)
	tags["DISCNUMBER"], tags["TRACKNUMBER"] = []string{"1"}, []string{"15"}
	r.add(album+"CD 1/15.flac", "track.flac", tags)
	r.write(album+"cover.jpg", cover)
	r.walk()
	from, to := r.albumID("Old"), r.albumID("Destination")
	track := r.open(from).Tracks[0]
	if track.Path != old {
		t.Fatalf("wrong fixture track: %s", track.Path)
	}
	original, err := r.m.store.fileByID(bg, track.ID)
	mustOK(t, err)
	before, err := os.ReadFile(target)
	mustOK(t, err)
	req := moveRequest{SourceAlbumID: from, AlbumID: to, Revision: track.Revision}
	res := r.post(moveURL(track.ID), req)
	expectHTTP(t, res, http.StatusOK)
	result := decode[moveResult](t, res)
	if !result.Indexed || result.AlbumID != to || result.TrackID != track.ID || result.Disc != 2 || result.Number != 2 || result.ChangeID == 0 || scans != 1 {
		t.Fatalf("move=%+v scans=%d", result, scans)
	}
	for _, rel := range []string{old, "uploads/Old/01.lrc"} {
		if _, err := os.Lstat(r.m.abs(rel)); !errors.Is(err, fs.ErrNotExist) {
			t.Fatalf("%s still exists: %v", rel, err)
		}
	}
	for rel, want := range map[string][]byte{
		album + "CD 2/01.flac": before, album + "CD 2/01 (2).lrc": []byte("lyrics"), album + "cover.jpg": cover, "uploads/Old/cover.jpg": embedded,
	} {
		got, err := os.ReadFile(r.m.abs(rel))
		mustOK(t, err)
		if !bytes.Equal(got, want) {
			t.Fatalf("unexpected contents of %s", rel)
		}
	}
	after, err := r.m.store.fileByID(bg, track.ID)
	mustOK(t, err)
	if after.Path != moved || after.FirstSeen != original.FirstSeen || !bytes.Equal(front(t, r.m.abs(moved)), embedded) {
		t.Fatalf("wrong path, first-seen date or artwork for %s", after.Path)
	}
	file, err := tagio.Read(r.m.abs(moved))
	mustOK(t, err)
	v := r.m.currentRules().View(file, moved)
	if v.Title() != "Новая песня" || v.Artist() != "Guest" || v.First("musicbrainz_recordingid") != recording ||
		v.Album() != "Destination" || v.AlbumArtist() != "Friends" || v.First("musicbrainz_albumid") != release ||
		v.First("musicbrainz_trackid") != "" || v.First("barcode") != "" || !v.Compilation() || v.First("albumversion") != "Deluxe" ||
		v.First("releasedate") != "2023-02-01" || v.First("recordingdate") != "2022" || v.Disc() != 2 || v.Track() != 2 {
		t.Fatalf("wrong tags: %+v", file.Tags)
	}
	r.walk()
	if len(r.open(from).Tracks) != 1 || len(r.open(to).Tracks) != 3 {
		t.Fatal("wrong album counts")
	}
	for _, id := range []int64{from, to} {
		history := r.albumHistory(id, "").Changes
		if len(history) != 1 || history[0].ID != result.ChangeID || history[0].Uploaded == nil || history[0].Uploaded.Move == nil {
			t.Fatalf("wrong history for %d: %+v", id, history)
		}
		entry := history[0].Uploaded.Move
		if entry.SourceAlbumID != from || entry.Title != "Новая песня" || entry.From != old || entry.To != moved {
			t.Fatalf("move entry: %+v", entry)
		}
	}
	expectHTTP(t, r.post(moveURL(track.ID), req), http.StatusConflict)
	if scans != 1 {
		t.Fatal("retry triggered another scan")
	}
}

func TestMoveLastTrack(t *testing.T) {
	testMoveLastTrack(t, "Solo.flac", "track-550.flac")
}

func TestMoveLastTrackMP3(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("needs ffmpeg")
	}
	testMoveLastTrack(t, "Solo.mp3", "track.mp3")
}

func testMoveLastTrack(t *testing.T, name, fixture string) {
	t.Helper()
	for _, folder := range []string{"uploads/Target/", "uploads/Source/"} {
		t.Run(folder, func(t *testing.T) {
			r := newRig(t)
			r.add("uploads/Source/"+name, fixture, map[string][]string{"ALBUM": {"Solo"}, "ARTIST": {"Artist"}})
			r.write("uploads/Source/cover.jpg", jpegOf(t, 32, 32))
			r.add(folder+"Other.flac", "track.flac", map[string][]string{"ALBUM": {"Other"}, "ALBUMARTIST": {"Other artist"}})
			r.walk()
			from, to := r.albumID("Solo"), r.albumID("Other")
			tr := r.open(from).Tracks[0]
			res := r.post(moveURL(tr.ID), moveRequest{SourceAlbumID: from, AlbumID: to, Revision: tr.Revision})
			expectHTTP(t, res, http.StatusOK)
			result := decode[moveResult](t, res)
			if !result.Indexed || result.Number != 2 || r.albums("").Total != 1 || len(r.open(to).Tracks) != 2 {
				t.Fatalf("incorrect regrouping: %+v", result)
			}
			file, err := r.m.store.fileByID(bg, tr.ID)
			mustOK(t, err)
			if file.Path != folder+name {
				t.Fatalf("incorrect path: %s", file.Path)
			}
			_, err = os.Stat(r.m.abs("uploads/Source/cover.jpg"))
			mustOK(t, err)
		})
	}
}

func TestMoveTrackRefusals(t *testing.T) {
	for _, tc := range []struct {
		name   string
		status int
		reason string
	}{
		{"same album", 422, "refused"}, {"unknown album", 404, "refused"}, {"missing track", 404, "refused"},
		{"unknown field", 400, ""}, {"missing revision", 400, ""}, {"stale revision", 409, "conflict"}, {"wrong album", 409, "conflict"},
		{"source changed", 409, "conflict"}, {"destination changed", 409, "conflict"}, {"sibling changed", 409, "conflict"}, {"new file", 409, "conflict"},
		{"duplicate", 409, "duplicate"}, {"pending upload", 409, "busy"}, {"walk in progress", 409, "busy"},
		{"hard link", 409, "locked"}, {"symlink", 409, "conflict"}, {"lyrics symlink", 409, "locked"},
		{"ignored name", 422, "refused"}, {"shared lyrics", 422, "refused"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r, scans := newRig(t), 0
			r.m.SetScanner(func(context.Context) error { scans++; return nil })
			const src = "uploads/Source/01.flac"
			original := r.add(src, "track-550.flac", map[string][]string{"ALBUM": {"Source"}, "ARTIST": {"Alice"}})
			fixture := "track.flac"
			if tc.name == "duplicate" {
				fixture = "track-550.flac"
			}
			r.add("uploads/Dest/song.flac", fixture, map[string][]string{"ALBUM": {"Dest"}, "TRACKNUMBER": {"2"}, "ARTIST": {"Bob"}, "TITLE": {"Other title"}})
			r.add("uploads/Dest/start.flac", "track-660.flac", map[string][]string{"ALBUM": {"Dest"}, "TRACKNUMBER": {"1"}, "ARTIST": {"Bob"}})
			r.walk()
			from, to := r.albumID("Source"), r.albumID("Dest")
			tr := r.open(from).Tracks[0]
			id := tr.ID
			req := map[string]any{"source_album_id": from, "album_id": to, "revision": tr.Revision}
			switch tc.name {
			case "same album":
				req["album_id"] = from
			case "unknown album":
				req["album_id"] = 999
			case "missing track":
				id = 999
			case "unknown field":
				req["path"] = "../outside"
			case "missing revision":
				delete(req, "revision")
			case "stale revision":
				req["revision"] = "stale"
			case "wrong album":
				req["source_album_id"] = 999
			case "source changed":
				r.write(src, []byte("changed"))
			case "destination changed":
				r.write("uploads/Dest/song.flac", []byte("changed"))
			case "sibling changed":
				r.write("uploads/Dest/start.flac", []byte("changed"))
			case "new file":
				r.add("uploads/Dest/new.flac", "track-550.flac", map[string][]string{"ALBUM": {"Dest"}, "TRACKNUMBER": {"3"}, "ARTIST": {"Bob"}})
			case "pending upload":
				r.stageTracks(to, []string{"extra.flac"}, makeTaggedFLAC(t, nil))
			case "walk in progress":
				r.m.ix.media.RLock()
				defer r.m.ix.media.RUnlock()
			case "hard link":
				mustOK(t, os.Link(original, r.m.abs("uploads/Source/link.flac")))
			case "symlink":
				mustOK(t, os.Rename(original, original+".moved"))
				mustOK(t, os.Symlink(original+".moved", original))
			case "lyrics symlink":
				mustOK(t, os.Symlink(original, r.m.abs("uploads/Source/01.lrc")))
			case "ignored name":
				r.write("uploads/Dest/.ndignore", []byte("01.flac\n"))
			case "shared lyrics":
				r.write("uploads/Source/01.lrc", []byte("lyrics"))
				r.add("uploads/Source/01.mp3", "track.mp3", nil)
			}
			before, err := os.ReadFile(original)
			mustOK(t, err)
			expectHTTP(t, r.post(moveURL(id), req), tc.status, tc.reason)
			after, err := os.ReadFile(original)
			mustOK(t, err)
			if !bytes.Equal(before, after) || scans != 0 || len(r.albumHistory(to, "").Changes) != 0 {
				t.Fatal("failed move changed the library")
			}
			if _, err := os.Lstat(r.m.abs("uploads/Dest/01.flac")); !errors.Is(err, fs.ErrNotExist) {
				t.Fatalf("destination changed: %v", err)
			}
		})
	}
}

func TestMoveRollbackOnLateCollision(t *testing.T) {
	for _, collision := range []string{"01.flac", "01.lrc"} {
		t.Run(collision, func(t *testing.T) {
			src, err := os.OpenRoot(t.TempDir())
			mustOK(t, err)
			defer func() { _ = src.Close() }()
			dst, err := os.OpenRoot(t.TempDir())
			mustOK(t, err)
			defer func() { _ = dst.Close() }()
			mustOK(t, src.WriteFile("01.flac", []byte("source"), 0o644))
			mustOK(t, src.WriteFile("01.lrc", []byte("lyrics"), 0o644))
			mustOK(t, src.WriteFile(".tmp", []byte("prepared"), 0o644))
			mustOK(t, dst.WriteFile(collision, []byte("newcomer"), 0o644))
			song, err := src.Lstat("01.flac")
			mustOK(t, err)
			lyrics, err := src.Lstat("01.lrc")
			mustOK(t, err)
			tmp, err := src.Lstat(".tmp")
			mustOK(t, err)
			move := trackMove{src: src, dst: dst, name: "01.flac", dest: "01.flac", original: song, lyrics: "01.lrc", lyricInfo: lyrics}
			err = move.publish(".tmp", tagio.File{Size: tmp.Size(), ModTime: tmp.ModTime()}, false, nil)
			if !errors.Is(err, fs.ErrExist) {
				t.Fatalf("collision was not caught: %v", err)
			}
			for _, name := range []string{"01.flac", "01.lrc"} {
				if _, err := src.Lstat(name); err != nil {
					t.Fatal(err)
				}
			}
			names, err := fs.ReadDir(dst.FS(), ".")
			mustOK(t, err)
			data, err := dst.ReadFile(collision)
			mustOK(t, err)
			if len(names) != 1 || string(data) != "newcomer" {
				t.Fatalf("collision overwritten or extra files: %v", names)
			}
		})
	}
}

func TestMoveScanBoundary(t *testing.T) {
	for _, tc := range []string{"success", "scan failed", "source replaced", "target replaced", "reference changed"} {
		t.Run(tc, func(t *testing.T) {
			r := newRig(t)
			const source = "uploads/A/01.flac"
			const dest = "uploads/B/01.flac"
			original := r.add(source, "track-550.flac", map[string][]string{"ALBUM": {"Old"}, "TITLE": {"Song"}, "ARTIST": {"Guest"}})
			r.write("uploads/A/01.lrc", []byte("lyrics"))
			r.add("uploads/B/02.flac", "track.flac", map[string][]string{"ALBUM": {"New"}, "ALBUMARTIST": {"Band"}, "TRACKNUMBER": {"2"}})
			before, err := os.ReadFile(original)
			mustOK(t, err)
			r.walk()
			from, to := r.albumID("Old"), r.albumID("New")
			tr := r.open(from).Tracks[0]
			scans, final := 0, 0
			r.m.SetNavidrome(Navidrome{
				ScanNow: func(context.Context) error { final++; return nil },
				ScanMove: func(context.Context) error {
					scans++
					if _, err := os.Stat(original); !errors.Is(err, fs.ErrNotExist) {
						t.Fatalf("old path still present: %v", err)
					}
					raw, err := os.ReadFile(r.m.abs(dest))
					mustOK(t, err)
					if !bytes.Equal(raw, before) {
						t.Fatal("the first scan must see the identical recording")
					}
					switch tc {
					case "scan failed":
						return context.DeadlineExceeded
					case "source replaced":
						r.write(source, []byte("replacement"))
					case "target replaced":
						mustOK(t, os.Rename(r.m.abs(dest), r.m.abs(dest+".saved")))
						r.write(dest, []byte("replacement"))
					case "reference changed":
						r.write("uploads/B/02.flac", []byte("replacement"))
					}
					return nil
				},
			})
			res := r.post(moveURL(tr.ID), moveRequest{SourceAlbumID: from, AlbumID: to, Revision: tr.Revision})
			switch tc {
			case "success":
				expectHTTP(t, res, http.StatusOK)
				file, err := tagio.Read(r.m.abs(dest))
				mustOK(t, err)
				if r.m.currentRules().View(file, dest).Album() != "New" {
					t.Fatal("second scan did not see new tags")
				}
			case "scan failed", "reference changed":
				if tc == "scan failed" {
					expectHTTP(t, res, 503, "scan")
				} else {
					expectHTTP(t, res, 409, "conflict")
				}
				restored, err := os.ReadFile(original)
				mustOK(t, err)
				lyric, err := os.ReadFile(r.m.abs("uploads/A/01.lrc"))
				mustOK(t, err)
				if !bytes.Equal(restored, before) || string(lyric) != "lyrics" {
					t.Fatal("rollback lost original files")
				}
				for _, rel := range []string{dest, "uploads/B/01.lrc"} {
					if _, err := os.Stat(r.m.abs(rel)); !errors.Is(err, fs.ErrNotExist) {
						t.Fatalf("rollback left %s", rel)
					}
				}
			default:
				expectHTTP(t, res, 409, "recovery")
				newPath, saved := source, dest
				if tc == "target replaced" {
					newPath, saved = dest, dest+".saved"
				}
				replacement, err := os.ReadFile(r.m.abs(newPath))
				mustOK(t, err)
				data, err := os.ReadFile(r.m.abs(saved))
				mustOK(t, err)
				if !bytes.Equal(before, data) || string(replacement) != "replacement" {
					t.Fatal("a racing file or the original was overwritten")
				}
			}
			if tc != "success" && len(r.albumHistory(to, "").Changes) != 0 {
				t.Fatal("failed move recorded as successful")
			}
			if scans != 1 || final != 1 {
				t.Fatalf("intermediate=%d final=%d", scans, final)
			}
		})
	}
}
