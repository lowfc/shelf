package library

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/labstack/echo/v5"
	"github.com/tikhonp/shelf/internal/modules/library/tagio"
	"github.com/tikhonp/shelf/internal/platform/identity"
	"golang.org/x/sys/unix"
)

type moveRequest struct {
	SourceAlbumID int64  `json:"source_album_id"`
	AlbumID       int64  `json:"album_id"`
	Revision      string `json:"revision"`
}

type storedMove struct {
	SourceAlbumID int64  `json:"source_album_id"`
	Title         string `json:"title"`
	From          string `json:"from"`
	To            string `json:"to"`
}

type moveResult struct {
	AlbumID  int64 `json:"album_id"`
	TrackID  int64 `json:"track_id"`
	Disc     int   `json:"disc"`
	Number   int   `json:"track"`
	Indexed  bool  `json:"indexed"`
	ChangeID int64 `json:"change_id,omitempty"`
}

var (
	errMoveScan    = uploadErr{http.StatusServiceUnavailable, "scan", "Navidrome couldn't finish the move scan. The track is back in its original album."}
	errMoveRestore = uploadErr{http.StatusConflict, "recovery", "The files changed during the move. Check both album folders before trying again."}
	errMoving      = uploadErr{http.StatusConflict, ReasonBusy, "The library is busy. Wait a moment and try again."}
	errMoveChanged = uploadErr{http.StatusConflict, ReasonConflict, "The track or album changed. Refresh the library and try again."}
	errMoveLocked  = lockedErr("Shelf needs a writable track and two writable album folders on the same filesystem.")
)

func (m *Module) moveTrack(c *echo.Context) error {
	id, err := idParam(c, "track")
	if err != nil {
		return err
	}
	var req moveRequest
	dec := json.NewDecoder(c.Request().Body)
	dec.DisallowUnknownFields()
	if dec.Decode(&req) != nil || dec.Decode(new(any)) != io.EOF || req.SourceAlbumID <= 0 || req.AlbumID <= 0 || req.Revision == "" {
		return echo.NewHTTPError(http.StatusBadRequest, "Choose a track and a destination album.")
	}
	if req.SourceAlbumID == req.AlbumID {
		return refusedErr("Choose another album.").reply(c)
	}
	ctx := c.Request().Context()
	result, ue := m.relocateTrack(ctx, id, req)
	if ue == errAlbumChanged || ue == errUploadStageChanged || ue == errMoveChanged {
		m.Kick()
		return errMoveChanged.reply(c)
	}
	if ue.status != 0 {
		return ue.reply(c)
	}
	m.scanAfterMove(context.WithoutCancel(ctx))
	return c.JSON(http.StatusOK, result)
}

func (m *Module) scanAfterMove(ctx context.Context) {
	if nav := m.navidrome(); nav != nil && nav.ScanNow != nil {
		if err := nav.ScanNow(ctx); err == nil {
			return
		} else {
			m.log.Warn("library: immediate scan after track move", "error", err)
		}
	}
	m.scanNavidrome(ctx)
}

// Moves share the release fields, disc numbering and audio comparison with
// Add tracks. Both paths are resolved from the index, never from user input.
func (m *Module) relocateTrack(ctx context.Context, id int64, req moveRequest) (moveResult, uploadErr) {
	var result moveResult
	if !m.ix.status().Ready || !m.ix.media.TryLock() {
		return result, errMoving
	}
	defer m.ix.media.Unlock()
	src, err := m.store.fileByID(ctx, id)
	if errors.Is(err, errNotFound) {
		return result, uploadErr{http.StatusNotFound, ReasonRefused, "This track no longer exists."}
	}
	if err != nil || src.Error != "" || src.Revision != req.Revision {
		return result, errMoveChanged
	}
	if album, err := m.store.albumOf(ctx, src.Path); err != nil || album != req.SourceAlbumID {
		return result, errMoveChanged
	}
	from, ue := m.resolveTrackTarget(ctx, req.SourceAlbumID)
	if ue.status != 0 {
		return result, ue
	}
	to, ue := m.resolveTrackTarget(ctx, req.AlbumID)
	if ue.status != 0 {
		return result, ue
	}
	if m.uploads.addingTo(from.folder, to.folder) {
		return result, errMoving
	}
	source := from
	source.reference, source.revision = src.Path, src.Revision
	sr, ue := m.openTrackDestination(source, nil)
	if ue.status != 0 {
		return result, ue
	}
	defer func() { _ = sr.Close() }()
	dr, ue := m.openTrackDestination(to, nil)
	if ue.status != 0 {
		return result, ue
	}
	defer func() { _ = dr.Close() }()

	name := path.Base(src.Path)
	st, err := sr.Lstat(name)
	if err != nil || !st.Mode().IsRegular() || st.Size() != src.Size || st.ModTime().UnixNano() != src.ModNS {
		return result, errMoveChanged
	}
	if !singleLink(st) || tagio.Locked(st, os.Getuid()) {
		return result, errMoveLocked
	}
	rules := m.currentRules()
	input, err := tagio.Read(m.abs(src.Path))
	if err != nil || input.Revision() != req.Revision {
		return result, errMoveChanged
	}
	song := rules.View(input, src.Path)
	if song.AlbumID() != from.ndID || releaseFolder(src.Path) != from.folder {
		return result, errMoveChanged
	}
	reference, err := tagio.Read(m.abs(to.reference))
	if err != nil || reference.Revision() != to.revision {
		return result, errMoveChanged
	}
	ref := rules.View(reference, to.reference)
	if ref.AlbumID() != to.ndID {
		return result, errMoveChanged
	}
	plan := uploadPlan{files: []uploadFileJSON{{SourcePath: name, DestPath: name, Size: src.Size, statInfo: st}}, audioFiles: 1, totalBytes: src.Size}
	if ue := m.skipMatchingAudio(ctx, to, m.abs(source.dir()), &plan); ue.status != 0 {
		return result, ue
	}
	if len(plan.files) == 0 {
		return result, uploadErr{http.StatusConflict, "duplicate", "This recording is already in the selected album. The original was left in place."}
	}

	move := trackMove{src: sr, dst: dr, name: name, dest: name, original: st}
	if source.dir() != to.dir() {
		if ue := move.chooseName(id); ue.status != 0 {
			return result, ue
		}
	}
	destPath := path.Join(to.dir(), move.dest)
	if destPath != src.Path && m.ix.files[destPath] != nil {
		return result, errMoveChanged
	}
	fc := tagio.FileChange{Path: m.abs(src.Path), Revision: req.Revision, Edits: albumUploadEdits(ref, song, input, to.disc, to.last+1)}
	var size int64
	scanStarted := false
	err = m.writer(nil).StageMove(ctx, fc, func(tmp string, out tagio.File) error {
		view := rules.View(out, destPath)
		if !matchesTrackTarget(view, ref, to, to.last+1) {
			return refusedErr("This track would not join the selected album under the current Navidrome rules.")
		}
		// Check the pinned folders, the reference and the source again after
		// the slow copy. A racing upload or tag edit must not change the target.
		if ue := m.checkMoveFolder(ctx, from, source, sr, ""); ue.status != 0 {
			return ue
		}
		if ue := m.checkMoveFolder(ctx, to, to, dr, move.dest); ue.status != 0 {
			return ue
		}
		if m.uploads.addingTo(from.folder, to.folder) {
			return errMoving
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		size = out.Size
		return move.publish(filepath.Base(tmp), out, destPath == src.Path, func() error {
			nav := m.navidrome()
			if nav == nil || nav.ScanMove == nil {
				return nil
			}
			bg := context.WithoutCancel(ctx)
			scanStarted = true
			if err := nav.ScanMove(bg); err != nil {
				m.log.Warn("library: scan moved track", "track", id, "error", err)
				return errMoveScan
			}
			if ue := m.checkMoveFolder(bg, to, to, dr, move.dest); ue.status != 0 || m.uploads.addingTo(from.folder, to.folder) {
				return errMoveChanged
			}
			return nil
		})
	})
	if err != nil {
		if scanStarted || errors.Is(err, errMoveRestore) {
			m.Kick()
			m.scanAfterMove(context.WithoutCancel(ctx))
		}
		var failure uploadErr
		switch {
		case errors.As(err, &failure):
			return result, failure
		case errors.Is(err, tagio.ErrConflict), errors.Is(err, fs.ErrExist):
			return result, errMoveChanged
		case errors.Is(err, tagio.ErrBusy):
			return result, errMoving
		case errors.Is(err, tagio.ErrLocked), errors.Is(err, fs.ErrPermission), errors.Is(err, unix.EXDEV):
			return result, errMoveLocked
		case errors.Is(err, unix.ENOSPC):
			return result, uploadErr{http.StatusInsufficientStorage, ReasonLocked, "Not enough space to move the track."}
		default:
			return result, refusedErr("Shelf couldn't write and verify this track. The original was left in place.")
		}
	}
	// The filesystem commit succeeded. A disconnected browser or an index
	// failure must never turn this into a second attempt to move the song.
	bg := context.WithoutCancel(ctx)
	result = moveResult{AlbumID: to.id, TrackID: id, Disc: to.disc, Number: to.last + 1}
	entry := storedUpload{Files: 1, AudioFiles: 1, Bytes: size, Move: &storedMove{SourceAlbumID: from.id, Title: song.Title(), From: src.Path, To: destPath}}
	if cr, err := m.recordAddition(bg, identity.From(ctx), to.id, to.folder, ref.Album(), ref.AlbumArtist(), entry); err != nil {
		m.log.Error("library: record track move", "track", id, "error", err)
	} else {
		result.ChangeID = cr.ID
		m.publishChange(bg, cr)
	}
	// Preserve Shelf's track ID and first-seen date when the path changes.
	// Force one fresh read even if the new file has the same size and mtime.
	delete(m.ix.files, src.Path)
	m.ix.files[destPath] = &file{ID: id, Path: destPath, FirstSeen: src.FirstSeen, Version: -1}
	if err := m.ix.walkLocked(bg); err != nil {
		m.log.Error("library: index track move", "track", id, "error", err)
	} else {
		album, err := m.store.albumOf(bg, destPath)
		result.Indexed = err == nil && album == to.id
	}
	if !result.Indexed {
		// A walk can fail between reading a file and committing the index batch.
		// Never reuse a new path that has not reached the database.
		if f := m.ix.files[destPath]; f != nil {
			f.Version = -1
		}
		m.Kick()
	}
	return result, uploadErr{}
}

func (um *uploadManager) addingTo(a, b string) bool {
	um.mu.Lock()
	defer um.mu.Unlock()
	for _, s := range um.sessions {
		if s.target != nil && (s.relFolder == a || s.relFolder == b) && (s.state == uploadStateUploading || s.state == uploadStateFinishing) {
			return true
		}
	}
	return false
}

func (m *Module) checkMoveFolder(ctx context.Context, expected, dir trackTarget, root *os.Root, dest string) uploadErr {
	current, ue := m.resolveTrackTarget(ctx, expected.id)
	if ue.status != 0 {
		return ue
	}
	if current != expected {
		return errMoveChanged
	}
	var files []uploadFileJSON
	if dest != "" {
		files = []uploadFileJSON{{SourcePath: dest, DestPath: dest}}
		// Another disc may have changed without touching the reference.
		members, err := m.store.albumFiles(ctx, expected.id)
		if err != nil || len(members) != expected.tracks {
			return errMoveChanged
		}
		for _, member := range members {
			fh, st, err := openNoFollowUnder(m.root, member.Path)
			if err != nil {
				return errMoveChanged
			}
			_ = fh.Close()
			if st.Size() != member.Size || st.ModTime().UnixNano() != member.ModNS {
				return errMoveChanged
			}
		}
	}
	fresh, ue := m.openTrackDestination(dir, files)
	if ue.status != 0 {
		return ue
	}
	defer func() { _ = fresh.Close() }()
	a, err := fresh.Lstat(".")
	b, otherErr := root.Lstat(".")
	if err != nil || otherErr != nil || !os.SameFile(a, b) {
		return errMoveChanged
	}
	if dest != "" {
		// An SFTP transfer or completed upload can be ahead of the index. Wait
		// for it to be indexed before choosing a number or comparing recordings.
		entries, err := fs.ReadDir(fresh.FS(), ".")
		if err != nil {
			return errMoveLocked
		}
		for _, e := range entries {
			name := e.Name()
			if name == dest || dotEntry(name) || !e.Type().IsRegular() || tagio.FormatOf(name) == nil {
				continue
			}
			rel := path.Join(dir.dir(), name)
			if m.ix.files[rel] == nil {
				ic, ignored := ignoreForDir(m.root, dir.dir())
				if !ignored && !ic.ignored(rel) {
					return errMoveChanged
				}
			}
		}
	}
	ref, err := tagio.Read(m.abs(dir.reference))
	if err != nil || ref.Revision() != dir.revision {
		return errMoveChanged
	}
	return uploadErr{}
}

type trackMove struct {
	src, dst   *os.Root
	name, dest string
	original   fs.FileInfo
	lyrics     string
	lyricInfo  fs.FileInfo
}

func trackStem(name string) string { return strings.TrimSuffix(name, path.Ext(name)) }

// A filename collision is not proof of duplicate audio. Keep both songs,
// and never attach another recording's sidecar lyrics to the moved file.
func (m *trackMove) chooseName(id int64) uploadErr {
	stem, ext := trackStem(m.name), path.Ext(m.name)
	entries, err := fs.ReadDir(m.src.FS(), ".")
	if err != nil {
		return errMoveLocked
	}
	shared := false
	for _, e := range entries {
		if !strings.EqualFold(trackStem(e.Name()), stem) {
			continue
		}
		if e.Name() != m.name && tagio.FormatOf(e.Name()) != nil {
			shared = true
		}
		if strings.EqualFold(path.Ext(e.Name()), ".lrc") {
			info, err := m.src.Lstat(e.Name())
			if err != nil || m.lyrics != "" || !info.Mode().IsRegular() || !ownedBySelf(info) || !singleLink(info) {
				return lockedErr("Shelf can't safely move this track's lyrics file.")
			}
			m.lyrics, m.lyricInfo = e.Name(), info
		}
	}
	if shared && m.lyrics != "" {
		return refusedErr("More than one track shares this lyrics file.")
	}
	entries, err = fs.ReadDir(m.dst.FS(), ".")
	if err != nil {
		return errMoveLocked
	}
	taken := make(map[string]bool, len(entries))
	for _, e := range entries {
		if strings.EqualFold(path.Ext(e.Name()), ".lrc") || tagio.FormatOf(e.Name()) != nil {
			taken[strings.ToLower(trackStem(e.Name()))] = true
		}
	}
	for i := 2; taken[strings.ToLower(trackStem(m.dest))]; i++ {
		m.dest = fmt.Sprintf("%s (%d)%s", stem, i, ext)
		if len(m.dest) > 250 {
			m.dest = fmt.Sprintf("Track %d (%d)%s", id, i, ext)
		}
	}
	return uploadErr{}
}

func sameEntry(root *os.Root, name string, info fs.FileInfo) bool {
	got, err := root.Lstat(name)
	return err == nil && got.Mode().IsRegular() && os.SameFile(info, got) && got.Size() == info.Size() && got.ModTime().Equal(info.ModTime())
}

func unchangedEntry(root *os.Root, name string, previous fs.FileInfo) bool {
	st, err := root.Lstat(name)
	return err == nil && st.Mode().IsRegular() && singleLink(st) && os.SameFile(st, previous) &&
		tagio.FileIdentity(st) == tagio.FileIdentity(previous)
}

// The recording must keep its old tags until Navidrome has seen the path
// change. Use no-replace renames in both directions. If the scan fails or
// another writer intervenes, never overwrite a replacement on either side.
func (m *trackMove) publish(tmp string, out tagio.File, inPlace bool, scan func() error) (err error) {
	fresh, err := m.src.Lstat(tmp)
	if err != nil || !fresh.Mode().IsRegular() || !singleLink(fresh) || !ownedBySelf(fresh) ||
		fresh.Size() != out.Size || !fresh.ModTime().Equal(out.ModTime) || !unchangedEntry(m.src, m.name, m.original) {
		return errMoveChanged
	}
	from, err := m.src.Open(".")
	if err != nil {
		return err
	}
	defer func() { _ = from.Close() }()
	if inPlace {
		if err := m.src.Rename(tmp, m.name); err != nil {
			return err
		}
		_ = from.Sync()
		return nil
	}
	to, err := m.dst.Open(".")
	if err != nil {
		return err
	}
	defer func() { _ = to.Close() }()
	srcFD, dstFD := int(from.Fd()), int(to.Fd())
	if err := renameExclusive(srcFD, m.name, dstFD, m.dest); err != nil {
		return err
	}
	lyricDest := trackStem(m.dest) + ".lrc"
	lyricsMoved := false
	defer func() {
		if err != nil {
			restore := func(oldName, newName string, info fs.FileInfo) bool {
				return sameEntry(m.dst, newName, info) && renameExclusive(dstFD, newName, srcFD, oldName) == nil
			}
			if !restore(m.name, m.dest, m.original) || (lyricsMoved && !restore(m.lyrics, lyricDest, m.lyricInfo)) {
				err = errMoveRestore
			}
		}
		_ = to.Sync()
		_ = from.Sync()
	}()
	if m.lyrics != "" {
		if !unchangedEntry(m.src, m.lyrics, m.lyricInfo) {
			return errMoveChanged
		}
		if err := renameExclusive(srcFD, m.lyrics, dstFD, lyricDest); err != nil {
			return err
		}
		lyricsMoved = true
	}
	if err := to.Sync(); err != nil {
		return err
	}
	if err := from.Sync(); err != nil {
		return err
	}
	moved, err := m.dst.Lstat(m.dest)
	if err != nil || !singleLink(moved) || !sameEntry(m.dst, m.dest, m.original) {
		return errMoveChanged
	}
	if scan != nil {
		if err := scan(); err != nil {
			return err
		}
	}
	// Recheck identity after the potentially slow remote scan, including ctime.
	if !unchangedEntry(m.src, tmp, fresh) || !unchangedEntry(m.dst, m.dest, moved) ||
		(lyricsMoved && !sameEntry(m.dst, lyricDest, m.lyricInfo)) {
		return errMoveChanged
	}
	if _, err := m.src.Lstat(m.name); !errors.Is(err, fs.ErrNotExist) {
		return errMoveChanged
	}
	return unix.Renameat(srcFD, tmp, dstFD, m.dest)
}
