package library

import (
	"bytes"
	"context"
	"errors"
	"io/fs"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/tikhonp/shelf/internal/modules/library/tagio"
	"github.com/tikhonp/shelf/internal/platform/identity"
)

func (r *rig) stageTracks(id int64, names []string, data ...[]byte) string {
	r.t.Helper()
	who := identity.Author{ID: "u-alice", Name: "alice"}
	req := uploadCreateReq{AlbumID: &id}
	for i, name := range names {
		req.Files = append(req.Files, uploadInputFile{Path: name, Size: int64(len(data[i]))})
	}
	sess := r.createUpload(who, req)
	for i, b := range data {
		r.putChunkOK(who, sess.ID, i, 0, b)
	}
	return sess.ID
}

func TestUploadTracksToAlbum(t *testing.T) {
	r, scans := newRig(t), 0
	r.m.SetScanner(func(context.Context) error { scans++; return nil })
	who := identity.Author{ID: "u-alice", Name: "alice"}
	const mbid = "01234567-aaaa-4bbb-accc-012345678901"
	const folder = "uploads/Artist - Release/"
	tags := map[string][]string{
		"ALBUM": {"Релиз"}, "ALBUMARTIST": {"Friends"}, "ALBUMARTISTS": {"One", "Two"}, "ARTIST": {"One"},
		"TITLE": {"First"}, "TRACKNUMBER": {"7"}, "DISCNUMBER": {"2"}, "DISCTOTAL": {"2"}, "ALBUMVERSION": {"Deluxe"},
		"MUSICBRAINZ_ALBUMID": {mbid}, "DATE": {"2022"}, "RELEASEDATE": {"2023-02-01"}, "COMPILATION": {"1"},
	}
	old := r.add(folder+"CD 2/07.flac", "track.flac", tags)
	tags["DISCNUMBER"], tags["TRACKNUMBER"] = []string{"1"}, []string{"12"}
	r.add(folder+"CD 1/12.flac", "track.flac", tags)
	before, err := os.ReadFile(old)
	mustOK(t, err)
	cover := jpegOf(t, 64, 64)
	r.write(folder+"cover.jpg", cover)
	r.walk()
	id := r.albumID("Релиз")
	first := makeTaggedFLAC(t, map[string][]string{
		"ALBUM": {"Another release"}, "ALBUM ARTIST": {"Other"}, "ARTIST": {"Guest"}, "TITLE": {"Новая песня"},
		"DATE": {"1999"}, "TRACKNUMBER": {"1/9"}, "TRACKTOTAL": {"9"}, "MUSICBRAINZ_ALBUMID": {"old"},
		"MUSICBRAINZ_RELEASETRACKID": {"old track"}, "MUSICBRAINZ_TRACKID": {"11111111-2222-4333-8444-555555555555"}, "BARCODE": {"999"},
	})
	second := makeTaggedFLAC(t, nil)
	sid := r.stageTracks(id, []string{"guest.flac", "Song B.flac"}, first, second)
	expectHTTP(t, r.finishUpload(identity.Author{ID: "other"}, sid), http.StatusNotFound)
	fin := r.finishUpload(who, sid)
	expectHTTP(t, fin, http.StatusOK)
	done := decode[uploadSessionJSON](t, fin)
	expectHTTP(t, r.finishUpload(who, sid), http.StatusOK)
	if scans != 1 || done.ChangeID == 0 || done.Indexed {
		t.Fatalf("scans=%d change=%d indexed=%v", scans, done.ChangeID, done.Indexed)
	}
	if _, err := os.Lstat(r.stageDir(sid)); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("staging directory survived: %v", err)
	}
	got, err := os.ReadFile(old)
	mustOK(t, err)
	gotCover, err := os.ReadFile(r.m.abs(folder + "cover.jpg"))
	mustOK(t, err)
	if !bytes.Equal(got, before) || !bytes.Equal(cover, gotCover) {
		t.Fatal("an existing file changed")
	}
	for i, name := range []string{"guest.flac", "Song B.flac"} {
		rel := folder + "CD 2/" + name
		added, err := tagio.Read(r.m.abs(rel))
		mustOK(t, err)
		v := r.m.currentRules().View(added, rel)
		if v.Album() != "Релиз" || v.AlbumArtist() != "Friends" || v.Disc() != 2 || v.Track() != 8+i ||
			v.First("musicbrainz_albumid") != mbid || v.First("albumversion") != "Deluxe" || !v.Compilation() ||
			v.First("releasedate") != "2023-02-01" || v.First("recordingdate") != "2022" || v.First("tracktotal") != "" ||
			v.First("barcode") != "" || v.First("musicbrainz_trackid") != "" || len(v.AlbumArtists()) != 2 {
			t.Fatalf("wrong release fields: %+v", added.Tags)
		}
		if i == 0 && (v.Artist() != "Guest" || v.Title() != "Новая песня" || v.First("musicbrainz_recordingid") != "11111111-2222-4333-8444-555555555555") ||
			i == 1 && (v.Title() != "Song B" || v.Artist() != "Friends") {
			t.Fatalf("wrong track fields: %+v %+v", added.Tags, v.Tags)
		}
	}
	r.walk()
	after := decode[uploadSessionJSON](t, r.getUpload(who, sid))
	if !after.Indexed || len(after.Albums) != 1 || after.Albums[0].ID != id || after.Albums[0].Tracks != 4 || r.albums("").Total != 1 {
		t.Fatalf("album not updated: %+v", after.Albums)
	}
	h := r.albumHistory(id, "")
	if len(h.Changes) != 1 || h.Changes[0].Uploaded == nil || h.Changes[0].Uploaded.AudioFiles != 2 {
		t.Fatalf("missing upload history: %+v", h.Changes)
	}
}

func TestUploadTracksValidation(t *testing.T) {
	r := newRig(t)
	r.album("Blue", nil)
	r.walk()
	id, missing := r.albumID("Blue"), int64(999)
	audio := uploadInputFile{Path: "new.flac", Size: 1}
	for _, req := range []uploadCreateReq{
		{AlbumID: &id, Folder: "Blue", Files: []uploadInputFile{audio}},
		{AlbumID: &id, Archive: true, Files: []uploadInputFile{audio}},
		{AlbumID: &id, Files: []uploadInputFile{audio, {Path: "cover.jpg", Size: 10}}},
		{AlbumID: &id, Files: []uploadInputFile{audio, {Path: ".ndignore", Size: 10}}},
		{AlbumID: &id, Files: []uploadInputFile{{Path: "nested/01.flac", Size: 10}}},
		{AlbumID: &id, Files: []uploadInputFile{{Path: "../01.flac", Size: 10}}},
		{AlbumID: &id, Files: []uploadInputFile{{Path: "01.flac"}}},
	} {
		expectHTTP(t, r.postAs(identity.Author{}, "/api/library/uploads", req), http.StatusUnprocessableEntity)
	}
	req := uploadCreateReq{AlbumID: &missing, Files: []uploadInputFile{audio}}
	expectHTTP(t, r.postAs(identity.Author{}, "/api/library/uploads", req), http.StatusNotFound)
	req.AlbumID = &id
	r.write("folk/.ndignore", []byte("*.flac\n"))
	expectHTTP(t, r.postAs(identity.Author{}, "/api/library/uploads", req), http.StatusUnprocessableEntity, "ndignore")
	mustOK(t, os.Remove(r.m.abs("folk/.ndignore")))
	req.Files[0].Path = "1.flac"
	expectHTTP(t, r.postAs(identity.Author{}, "/api/library/uploads", req), http.StatusConflict, "already exists")
}

func TestUploadTracksFailClosed(t *testing.T) {
	for _, tc := range []string{"damaged audio", "name taken", "album edited", "folder replaced", "custom grouping"} {
		t.Run(tc, func(t *testing.T) {
			r := newRig(t)
			if tc == "custom grouping" {
				r.m = r.module(func(context.Context) (tagio.NavidromeConfig, error) {
					return tagio.NavidromeConfig{AlbumPID: "artist,album"}, nil
				})
			}
			old := r.album("Blue", nil)[0]
			r.walk()
			id := r.albumID("Blue")
			b := makeTaggedFLAC(t, map[string][]string{"ARTIST": {"Guest"}})
			second := b
			if tc == "damaged audio" {
				second = []byte("broken")
			}
			sid := r.stageTracks(id, []string{"a.flac", "b.flac"}, b, second)
			code := http.StatusConflict
			switch tc {
			case "damaged audio", "custom grouping":
				code = http.StatusUnprocessableEntity
			case "name taken":
				r.write("folk/Blue/b.flac", []byte("mine"))
			case "album edited":
				writeTags(t, old, map[string][]string{"ALBUM": {"New name"}})
			case "folder replaced":
				dir := filepath.Dir(old)
				mustOK(t, os.Rename(dir, dir+"-old"))
				mustOK(t, os.Symlink(dir+"-old", dir))
			}
			expectHTTP(t, r.finishUpload(identity.Author{ID: "u-alice"}, sid), code)
			if exists(t, r, "folk/Blue/a.flac") || tc != "name taken" && exists(t, r, "folk/Blue/b.flac") {
				t.Fatal("published partial upload")
			}
			if tc == "name taken" {
				got, err := os.ReadFile(r.m.abs("folk/Blue/b.flac"))
				mustOK(t, err)
				if string(got) != "mine" {
					t.Fatal("overwrote a file")
				}
			}
		})
	}
}

func TestUploadTracksFormats(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("needs ffmpeg")
	}
	for _, name := range []string{"track.mp3", "track.m4a", "track.ogg", "track.opus", "track.wav", "track.aiff", "track.wma"} {
		t.Run(name, func(t *testing.T) {
			r := newRig(t)
			r.add("sets/First/one.flac", "track.flac", map[string][]string{"ARTIST": {"Singer"}, "ALBUM": {"First"}, "TRACKNUMBER": {"1"}, "DATE": {"2022"}})
			r.walk()
			id := r.albumID("First")
			b, err := os.ReadFile(filepath.Join("tagio", "testdata", name))
			mustOK(t, err)
			sid := r.stageTracks(id, []string{name}, b)
			expectHTTP(t, r.finishUpload(identity.Author{ID: "u-alice"}, sid), http.StatusOK)
			if st := r.walk(); st.Albums != 1 || r.albums("").Albums[0].Tracks != 2 {
				t.Fatal("split album")
			}
		})
	}
}

func TestUploadTracksPreserveSeparateDates(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("needs ffmpeg")
	}
	r := newRig(t)
	r.album("Blue", map[string][]string{"DATE": {"1971"}, "RELEASEDATE": {"2024-12-05"}})
	r.walk()
	id := r.albumID("Blue")
	src, err := os.ReadFile(filepath.Join("tagio", "testdata", "track.m4a"))
	mustOK(t, err)
	tmp := filepath.Join(t.TempDir(), "song.m4a")
	mustOK(t, os.WriteFile(tmp, src, 0o644))
	writeTags(t, tmp, map[string][]string{"DATE": {"1989"}, "RELEASEDATE": {"1989"}, "TITLE": {"Other"}, "ARTIST": {"Guest"}})
	b, err := os.ReadFile(tmp)
	mustOK(t, err)
	sid := r.stageTracks(id, []string{"song.m4a"}, b)
	expectHTTP(t, r.finishUpload(identity.Author{ID: "u-alice"}, sid), http.StatusOK)
	added, err := tagio.Read(r.m.abs("folk/Blue/song.m4a"))
	mustOK(t, err)
	view := r.m.currentRules().View(added, "folk/Blue/song.m4a")
	if !hasKey(added, "RELEASEDATE") || view.First("releasedate") != "2024-12-05" || view.First("recordingdate") != "1971" {
		t.Fatalf("dates changed: %v", added.Tags)
	}
}

func TestUploadTracksRollback(t *testing.T) {
	stage, err := os.OpenRoot(t.TempDir())
	mustOK(t, err)
	defer func() { _ = stage.Close() }()
	dest, err := os.OpenRoot(t.TempDir())
	mustOK(t, err)
	defer func() { _ = dest.Close() }()
	var files []uploadFileJSON
	for _, name := range []string{"first.mp3", "taken.mp3"} {
		mustOK(t, stage.WriteFile(name, []byte("new"), 0o644))
		st, err := stage.Lstat(name)
		mustOK(t, err)
		files = append(files, uploadFileJSON{DestPath: name, statInfo: st})
	}
	mustOK(t, dest.WriteFile("taken.mp3", []byte("original"), 0o644))
	if ue := linkAlbumTracks(stage, dest, files); ue.reason != uploadReasonExists {
		t.Fatalf("collision: %v", ue)
	}
	if _, err := dest.Lstat("first.mp3"); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("first file survived rollback: %v", err)
	}
	got, err := dest.ReadFile("taken.mp3")
	mustOK(t, err)
	if string(got) != "original" {
		t.Fatal("existing file changed")
	}
}

func TestUploadTracksSameFolderAndBusy(t *testing.T) {
	r := newRig(t)
	r.add("sets/mixed/a.flac", "track.flac", map[string][]string{"ALBUM": {"A"}, "ARTIST": {"First"}, "TRACKNUMBER": {"1"}})
	r.add("sets/mixed/b.flac", "track.flac", map[string][]string{"ALBUM": {"B"}, "ARTIST": {"Second"}, "TRACKNUMBER": {"7"}})
	r.walk()
	who := identity.Author{ID: "u-alice"}
	id := r.albumID("B")
	data := makeTaggedFLAC(t, map[string][]string{"ARTIST": {"Guest"}, "ALBUM": {"A"}})
	sid := r.stageTracks(id, []string{"add.flac"}, data)
	req := uploadCreateReq{AlbumID: &id, Files: []uploadInputFile{{Path: "add-again.flac", Size: int64(len(data))}}}
	expectHTTP(t, r.postAs(identity.Author{ID: "u-bob"}, "/api/library/uploads", req), http.StatusConflict, "in progress")
	r.m.SetBusy(func(dir string) bool { return dir == r.m.abs("sets/mixed") })
	expectHTTP(t, r.finishUpload(who, sid), http.StatusConflict, "busy")
	r.m.SetBusy(nil)
	expectHTTP(t, r.finishUpload(who, sid), http.StatusOK)
	r.walk()
	done := decode[uploadSessionJSON](t, r.getUpload(who, sid))
	if !done.Indexed || len(done.Albums) != 1 || done.Albums[0].ID != id || done.Albums[0].Tracks != 2 || r.albums("").Total != 2 {
		t.Fatalf("wrong album: %v", done.Albums)
	}
	got, err := tagio.Read(r.m.abs("sets/mixed/add.flac"))
	mustOK(t, err)
	view := r.m.currentRules().View(got, "sets/mixed/add.flac")
	if view.AlbumArtist() != "Second" || view.Artist() != "Guest" || view.Track() != 8 {
		t.Fatalf("wrong fallback or numbering: %v", got.Tags)
	}
}
