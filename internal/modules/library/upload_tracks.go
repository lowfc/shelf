package library

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"github.com/tikhonp/shelf/internal/modules/library/tagio"
	"golang.org/x/sys/unix"
)

// An album ID, never a path supplied by the browser, selects the destination.
// Keep the reference revision across chunks so a concurrent edit can't silently
// retarget an upload. Disc folders belong to the same Shelf release.
type trackTarget struct {
	id                                int64
	ndID, folder, reference, revision string
	disc, last, tracks                int
}

var errAlbumChanged = lockedErr("The album changed. Refresh the library and choose the files again")

func (t trackTarget) dir() string { return path.Dir(t.reference) }

func (m *Module) resolveTrackTarget(ctx context.Context, id int64) (trackTarget, uploadErr) {
	row, err := m.store.album(ctx, id)
	if errors.Is(err, errNotFound) {
		return trackTarget{}, uploadErr{http.StatusNotFound, ReasonRefused, "This album no longer exists"}
	}
	if err != nil {
		return trackTarget{}, lockedErr("Shelf can't read the selected album")
	}
	tracks, err := m.store.albumFiles(ctx, id)
	if err != nil || len(tracks) == 0 || len(tracks) != row.Tracks {
		return trackTarget{}, errAlbumChanged
	}
	t := trackTarget{id: id, folder: row.Folder, ndID: row.NDID, tracks: len(tracks)}
	var count int
	for _, f := range tracks {
		if _, ok := validUploadPath(f.Path); !ok || f.Error != "" || releaseFolder(f.Path) != t.folder || f.Facts.AlbumID != t.ndID {
			return trackTarget{}, errAlbumChanged
		}
		disc := max(1, f.Facts.Disc)
		if disc < t.disc {
			continue
		}
		if disc > t.disc {
			t.disc, t.last, count, t.reference = disc, 0, 0, ""
		}
		count++
		if t.reference == "" || f.Facts.Track > t.last || (f.Facts.Track == t.last && f.Path < t.reference) {
			t.reference, t.revision, t.last = f.Path, f.Revision, f.Facts.Track
		}
	}
	t.last = max(t.last, count)
	if busy := m.writer(nil).Busy; busy != nil && (busy(m.abs(t.folder)) || busy(m.abs(t.dir()))) {
		return trackTarget{}, uploadErr{http.StatusConflict, ReasonBusy, "A download is writing in this folder"}
	}
	var pending []string
	if err := m.store.db.R.SelectContext(ctx, &pending, `SELECT folder FROM library_changes WHERE state IN (?, ?)`, StateQueued, StateWriting); err != nil {
		return trackTarget{}, lockedErr("Shelf can't check for pending changes")
	}
	if slices.ContainsFunc(pending, func(f string) bool { return f == t.folder || foldersOverlap(f, t.folder) }) {
		return trackTarget{}, uploadErr{http.StatusConflict, ReasonBusy, "Wait for pending changes to this album to finish"}
	}
	return t, uploadErr{}
}

// Walk from the music root without accepting symlinks, including at the leaf.
// Load the same inherited .ndignore rules the index will apply to the new files.
func (m *Module) openTrackDestination(t trackTarget, files []uploadFileJSON) (dest *os.Root, ue uploadErr) {
	if m.root == "" || dirOnlyErr(os.Lstat(filepath.Clean(m.root))) != nil {
		return nil, lockedErr("The music folder is not available")
	}
	root, err := os.OpenRoot(m.root)
	if err != nil {
		return nil, errAlbumChanged
	}
	defer func() {
		if dest == nil && root != nil {
			_ = root.Close()
		}
	}()
	var ic ignoreChecker
	rel := "."
	for _, part := range strings.Split(t.reference, "/") {
		patterns, skipAll := loadIgnorePatternsFromRoot(root)
		ic.pushPatterns(patterns)
		rel = path.Join(rel, part)
		if skipAll || ic.ignored(rel) {
			return nil, refusedErr("This album is ignored by .ndignore")
		}
		if rel == t.reference {
			break
		}
		info, err := root.Lstat(part)
		if dirOnlyErr(info, err) != nil {
			return nil, errAlbumChanged
		}
		child, err := root.OpenRoot(part)
		if err != nil {
			return nil, errAlbumChanged
		}
		_ = root.Close()
		root = child
		if cur, err := root.Lstat("."); err != nil || !os.SameFile(info, cur) {
			return nil, errAlbumChanged
		}
	}
	if info, err := root.Lstat(path.Base(t.reference)); err != nil || !info.Mode().IsRegular() {
		return nil, errAlbumChanged
	}
	if !tagio.WritableDir(m.abs(t.dir())) {
		return nil, lockedErr("Shelf can't write in this album folder")
	}
	for _, f := range files {
		if ic.ignored(path.Join(t.dir(), f.DestPath)) {
			return nil, refusedErr(fmt.Sprintf("Audio file %s is ignored by .ndignore", f.SourcePath))
		}
	}
	return root, uploadErr{}
}

func trackNameConflict(name string) uploadErr {
	return uploadErr{http.StatusConflict, uploadReasonExists, fmt.Sprintf("A file named %s already exists in this album", name)}
}

func albumUploadEdits(ref, song tagio.View, in tagio.File, disc, track int) []tagio.Edit {
	var edits []tagio.Edit
	set := func(field string, values ...string) {
		edits = append(edits, tagio.Edit{Field: field, Values: values})
	}
	// M4A and WMA expose DATE as both a recording and a release date.
	// Use independent keys when the two differ. An extra release date can
	// change Navidrome's album ID, even when the year is correct.
	sharedDate := len(tagio.FieldsOf(in.Format, "DATE")) > 1
	if sharedDate {
		for key := range in.Tags {
			for _, field := range tagio.FieldsOf(in.Format, key) {
				if field.Name == "releasedate" || field.Name == "recordingdate" {
					if !strings.EqualFold(key, "DATE") && !strings.EqualFold(key, "RECORDINGDATE") && !strings.EqualFold(key, "RELEASEDATE") {
						edits = append(edits, tagio.Edit{Key: key})
					}
					break
				}
			}
		}
		released, recorded := ref.Tags["releasedate"], ref.Tags["recordingdate"]
		date := released
		if !in.Format.Custom {
			// WMA supports WM/Year but drops custom date fields.
			released, recorded = nil, nil
		} else if slices.Equal(recorded, released) {
			recorded = nil
		} else if len(recorded) != 0 {
			date = nil
		}
		edits = append(edits, tagio.Edit{Key: "DATE", Values: date}, tagio.Edit{Key: "RELEASEDATE", Values: released},
			tagio.Edit{Key: "RECORDINGDATE", Values: recorded})
	}
	// Copy missing fields too, clearing stale release IDs, dates and aliases.
	// Keep the incoming recording identity, artist credits and embedded art.
	for _, list := range [][]string{shared, releaseIDs, {"album", "albumsort", "albumartistsort", "albumartistssort", "recordingdate", "discsubtitle"}} {
		for _, field := range list {
			if sharedDate && (field == "releasedate" || field == "recordingdate") {
				continue
			}
			values := ref.Tags[field]
			if field == "albumartist" && len(values) == 0 && len(ref.Tags["albumartists"]) == 0 {
				values = []string{ref.AlbumArtist()}
			}
			set(field, values...)
		}
	}
	if ref.First("musicbrainz_albumid") == "" || ref.First("musicbrainz_albumid") != song.First("musicbrainz_albumid") {
		set("musicbrainz_trackid")
	}
	if song.First("title") == "" {
		set("title", song.Title())
	}
	if song.First("artist") == "" && song.First("artists") == "" {
		set("artist", ref.AlbumArtist())
	}
	set("disc", strconv.Itoa(disc))
	set("track", strconv.Itoa(track))
	set("tracktotal")
	return edits
}

func (m *Module) publishAlbumTracks(ctx context.Context, sess *uploadSession, ur, sr *os.Root, uploadsAbs string) (string, string, uploadErr) {
	m.ix.media.RLock()
	defer m.ix.media.RUnlock()
	t := *sess.target
	current, ue := m.resolveTrackTarget(ctx, t.id)
	if ue.status != 0 {
		return "", "", ue
	}
	if current != t {
		return "", "", errAlbumChanged
	}
	if _, _, err := m.verifyStagedUpload(sess, ur, sr, uploadsAbs); err != nil {
		return "", "", refusedErr(capFirst(err.Error()))
	}
	if m.uploads.afterVerify != nil {
		m.uploads.afterVerify(sess)
	}
	initial, ue := m.openTrackDestination(t, sess.files)
	if ue.status != 0 {
		return "", "", ue
	}
	if ue := sess.skipExistingNames(initial); ue.status != 0 {
		_ = initial.Close()
		return "", "", ue
	}
	before, err := initial.Lstat(path.Base(t.reference))
	_ = initial.Close()
	if err != nil || !before.Mode().IsRegular() {
		return "", "", errAlbumChanged
	}
	rules := m.currentRules()
	src, err := tagio.Read(m.abs(t.reference))
	if err != nil || src.Revision() != t.revision {
		return "", "", errAlbumChanged
	}
	ref := rules.View(src, t.reference)
	if ref.AlbumID() != t.ndID {
		return "", "", errAlbumChanged
	}
	if ue := m.skipMatchingAudio(ctx, t, sess.stageDir, &sess.uploadPlan); ue.status != 0 {
		return "", "", ue
	}
	for len(sess.files) > 0 {
		if ue := m.prepareAlbumTracks(ctx, sess, sr, ref, rules); ue.status != 0 {
			return "", "", ue
		}
		ue = m.publishTrackSelection(ctx, sess, sr, before, rules)
		if ue.status == 0 {
			break
		}
		if ue.reason != uploadReasonExists {
			return "", "", ue
		}
		// A file appeared during tagging. The exclusive link operation
		// rolled back this attempt. Renumber just the remaining tracks.
	}
	if !removeVerifiedStageDir(ur, m.root, sess.uploadDir, sess.stageBase, sess.id, os.Getuid(), m.uploads.beforeStageRemove) {
		m.log.Warn("library: could not clean up track upload", "folder", sess.relFolder)
	}
	return ref.Album(), ref.AlbumArtist(), uploadErr{}
}

func (m *Module) publishTrackSelection(ctx context.Context, sess *uploadSession, sr *os.Root, before fs.FileInfo, rules *tagio.Rules) uploadErr {
	t := *sess.target
	// The staged files have been rewritten. From here on a failed finish
	// discards the session instead of offering a retry with stale byte offsets.
	current, ue := m.resolveTrackTarget(ctx, t.id)
	if ue.status != 0 || current != t || rules.ID() != m.currentRules().ID() {
		return errAlbumChanged
	}
	dest, ue := m.openTrackDestination(t, sess.files)
	if ue.status != 0 {
		return ue
	}
	defer func() { _ = dest.Close() }()
	info, err := dest.Lstat(path.Base(t.reference))
	if err != nil || !os.SameFile(info, before) || info.Size() != before.Size() || !info.ModTime().Equal(before.ModTime()) {
		return errAlbumChanged
	}
	if !verifyStageMarker(sr, sess.id, os.Getuid()) {
		return errUploadStageChanged
	}
	ue = linkAlbumTracks(sr, dest, sess.files)
	if ue.reason == uploadReasonExists {
		count := len(sess.files)
		if conflict := sess.skipExistingNames(dest); conflict.status != 0 {
			return conflict
		}
		if count == len(sess.files) {
			return errAlbumChanged
		}
	}
	return ue
}

func (m *Module) prepareAlbumTracks(ctx context.Context, sess *uploadSession, sr *os.Root, ref tagio.View, rules *tagio.Rules) uploadErr {
	t := sess.target
	var change tagio.Change
	for i, f := range sess.files {
		abs := filepath.Join(sess.stageDir, f.DestPath)
		if info, err := os.Lstat(abs); err != nil || f.statInfo == nil || !os.SameFile(info, f.statInfo) || !singleLink(info) {
			return errUploadStageChanged
		}
		in, err := tagio.Read(abs)
		if err != nil {
			return errUploadStageChanged
		}
		song := rules.View(in, path.Join(t.dir(), f.DestPath))
		edits := albumUploadEdits(ref, song, in, t.disc, t.last+i+1)
		change.Files = append(change.Files, tagio.FileChange{Path: abs, Revision: in.Revision(), Edits: edits})
	}
	if _, err := m.writer(nil).Write(ctx, change); err != nil {
		var fe *tagio.FileError
		if errors.As(err, &fe) {
			return refusedErr(fmt.Sprintf("Shelf couldn't update and verify the tags in %s", filepath.Base(fe.Path)))
		}
		return refusedErr("Shelf couldn't verify the new audio files and tags")
	}
	// Navidrome's ID may depend on the directory. Always test the final
	// library path, never the temporary staging path.
	for i := range sess.files {
		f := &sess.files[i]
		abs := change.Files[i].Path
		info, err := sr.Lstat(f.DestPath)
		if err != nil || !info.Mode().IsRegular() || !ownedBySelf(info) || !singleLink(info) {
			return errUploadStageChanged
		}
		out, err := tagio.Read(abs)
		if err != nil {
			return errUploadStageChanged
		}
		if actual, err := os.Lstat(abs); err != nil || !os.SameFile(info, actual) || info.Size() != out.Size || !info.ModTime().Equal(out.ModTime) {
			return errUploadStageChanged
		}
		rel := path.Join(t.dir(), f.DestPath)
		view := rules.View(out, rel)
		if !matchesTrackTarget(view, ref, *t, t.last+i+1) {
			return refusedErr(fmt.Sprintf("%s would not join this album under the current Navidrome rules", f.SourcePath))
		}
		f.statInfo = info
	}
	return uploadErr{}
}

func matchesTrackTarget(v, ref tagio.View, t trackTarget, number int) bool {
	return releaseFolder(v.Path) == t.folder && v.AlbumID() == t.ndID && v.Album() == ref.Album() &&
		v.AlbumArtist() == ref.AlbumArtist() && v.Disc() == t.disc && v.Track() == number
}

// Link into the pinned destination without overwriting even a racing writer.
// Keep the originals in staging until all links are in place, so rollback
// only needs to unlink entries which still point to our own inodes.
func linkAlbumTracks(sr, dest *os.Root, files []uploadFileJSON) uploadErr {
	from, err := sr.Open(".")
	if err != nil {
		return errUploadStageChanged
	}
	defer func() { _ = from.Close() }()
	to, err := dest.Open(".")
	if err != nil {
		return errAlbumChanged
	}
	defer func() { _ = to.Close() }()
	published := 0
	defer func() {
		for _, f := range files[:published] {
			if got, err := dest.Lstat(f.DestPath); err == nil && os.SameFile(got, f.statInfo) {
				_ = dest.Remove(f.DestPath)
			}
		}
	}()
	for _, f := range files {
		name := f.DestPath
		got, err := sr.Lstat(name)
		if err != nil || !os.SameFile(got, f.statInfo) || !singleLink(got) || got.Size() != f.statInfo.Size() || !got.ModTime().Equal(f.statInfo.ModTime()) {
			return errUploadStageChanged
		}
		if err := unix.Linkat(int(from.Fd()), name, int(to.Fd()), name, 0); err != nil {
			if errors.Is(err, fs.ErrExist) {
				return trackNameConflict(name)
			}
			return lockedErr("Shelf needs a writable album on the same filesystem as the upload folder")
		}
		published++
	}
	if err := to.Sync(); err != nil {
		return lockedErr("Shelf couldn't sync the album folder")
	}
	published = 0
	return uploadErr{}
}
