package library

import (
	"context"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/tikhonp/shelf/internal/modules/library/tagio"
)

// Only accepted files receive a chunk index or a track number. Keep the
// manifest, byte totals, History and the expected index size in sync.
func (p *uploadPlan) skipTracks(reasons map[string]string) {
	keep := p.files[:0]
	for _, f := range p.files {
		if reason := reasons[f.DestPath]; reason != "" {
			p.skipped = append(p.skipped, uploadSkipped{Path: f.SourcePath, Reason: reason})
			p.audioFiles--
			p.totalBytes -= f.Size
			continue
		}
		f.Index = len(keep)
		keep = append(keep, f)
	}
	p.files = keep
}

// Check names before asking the client for bytes and again before publishing.
// A directory or symlink in the way is still an unsafe destination.
func (p *uploadPlan) skipExistingNames(dest *os.Root) uploadErr {
	entries, err := fs.ReadDir(dest.FS(), ".")
	if err != nil {
		return lockedErr("Shelf can't read the album folder")
	}
	existing := make(map[string]string, len(entries))
	for _, e := range entries {
		existing[strings.ToLower(e.Name())] = e.Name()
	}
	reasons := make(map[string]string)
	for _, f := range p.files {
		if name, ok := existing[strings.ToLower(f.DestPath)]; ok {
			info, err := dest.Lstat(name)
			if err != nil || !info.Mode().IsRegular() {
				return lockedErr("A destination is not a regular file")
			}
			reasons[f.DestPath] = "Filename already in use"
		}
	}
	p.skipTracks(reasons)
	return uploadErr{}
}

type audioCandidate struct {
	path     string
	existing *file
}

// Narrow comparisons by format and duration. Hash only buckets with a possible
// match, once per file. Tags, cover art and filenames do not affect AudioHash.
func (m *Module) skipMatchingAudio(ctx context.Context, sess *uploadSession) uploadErr {
	if len(sess.files) == 0 {
		return uploadErr{}
	}
	existing, err := m.store.albumFiles(ctx, sess.target.id)
	if err != nil {
		return errAlbumChanged
	}
	type key struct {
		format *tagio.Format
		ms     int64
	}
	groups := make(map[key][]audioCandidate)
	for _, f := range existing {
		if f.Error != "" || f.Facts.AlbumID != sess.target.ndID || releaseFolder(f.Path) != sess.target.folder {
			return errAlbumChanged
		}
		k := key{tagio.FormatOf(f.Path), f.Facts.LengthMS}
		groups[k] = append(groups[k], audioCandidate{path: f.Path, existing: f})
	}
	for _, f := range sess.files {
		abs := filepath.Join(sess.stageDir, f.DestPath)
		if info, err := os.Lstat(abs); err != nil || f.statInfo == nil || !os.SameFile(info, f.statInfo) || !singleLink(info) {
			return errUploadStageChanged
		}
		in, err := tagio.Read(abs)
		if err != nil {
			return errUploadStageChanged
		}
		k := key{in.Format, in.Audio.Length.Milliseconds()}
		groups[k] = append(groups[k], audioCandidate{path: f.DestPath})
	}
	reasons := make(map[string]string)
	for _, candidates := range groups {
		if len(candidates) < 2 || candidates[len(candidates)-1].existing != nil {
			continue
		}
		seen := make(map[string]string)
		for _, c := range candidates {
			abs := filepath.Join(sess.stageDir, c.path)
			if f := c.existing; f != nil {
				fh, st, err := openNoFollowUnder(m.root, f.Path)
				if err != nil {
					return errAlbumChanged
				}
				_ = fh.Close()
				if st.Size() != f.Size || st.ModTime().UnixNano() != f.ModNS {
					return errAlbumChanged
				}
				abs = m.abs(f.Path)
			}
			sum, err := tagio.AudioHash(ctx, m.FFmpeg, abs)
			if err != nil {
				return refusedErr("Shelf couldn't compare the audio in this selection")
			}
			if c.existing != nil {
				seen[sum] = "Already in this album"
			} else if reason, ok := seen[sum]; ok {
				reasons[c.path] = reason
			} else {
				seen[sum] = "Repeated audio in selection"
			}
		}
	}
	sess.skipTracks(reasons)
	return uploadErr{}
}
