# Music Shelf

[Русский](README.md) · **English**

Music Shelf manages your Navidrome library. Upload albums, play tracks, edit tags, replace covers and build [smart playlists](docs/smart-playlists.md) in the browser. Shelf runs as one Go binary with an embedded web app and a SQLite database.

![Music Shelf with Blue Hour selected in the album list and Northbound open in the tag editor. The Tracks panel shows Add tracks, Move to album and the player.](docs/ui/library-editor.en.png)

The [Library](docs/tags.md) works with downloads off. You can check tags against Navidrome's rules, review suggestions, measure ReplayGain across albums and undo tag changes. Shelf asks Navidrome to scan after writes when connected.

**What this [fork](https://github.com/lowfc/shelf) adds to [tikhonp/shelf](https://github.com/tikhonp/shelf)**

- **[Add tracks](docs/tags.md#adding-tracks-to-an-album).** Open an album and choose one or more files. Shelf copies the shared album tags and continues the numbering on the last disc. It skips files with conflicting names or identical encoded audio, adds the rest and explains each skip.
- **[Move to album](docs/tags.md#moving-a-track).** Search for the destination by album or artist. Shelf updates the album tags and track number while keeping the song title, performers and embedded artwork. A separate `.lrc` lyrics file moves with the track.
- **[Album and track covers](docs/tags.md#covers).** Choose a JPEG or PNG from disk, paste an image from the clipboard or drop it into the browser window. Preview the cover before saving.
- **Two interface languages.** The updated light and dark themes work on desktop and mobile. English is the default. Select **RU** beside **?** in the header to switch to Russian. Your browser remembers the choice.

## Quick start

The Docker Compose example uses `ghcr.io/lowfc/shelf:v1.0.0` for `linux/amd64` and `linux/arm64`.

1. Copy [compose.example.yaml](compose.example.yaml) to `compose.yaml` in a separate deployment directory. The repository's [compose.yaml](compose.yaml) runs the development stack.
2. Replace `/path/to/music` with the folder Navidrome reads. Give Shelf [write access](docs/deployment.md#music-folder-permissions). The container uses user and group IDs `10001:10001` by default.
3. Set `SHELF_NAVIDROME_URL` in the Compose file to an address the container can reach. Put `SHELF_NAVIDROME_USER` and `SHELF_NAVIDROME_PASSWORD` in a `.env` file beside `compose.yaml`. Shelf uses a Navidrome administrator account to read tag settings and request scans.
4. Set `SHELF_PUBLIC_URL` to the HTTPS address of your [reverse proxy](docs/deployment.md#reverse-proxy). For a local trial without authentication, keep the port bound to `127.0.0.1` and set `SHELF_AUTH_PROVIDER: none` and `SHELF_PUBLIC_URL: ""` in the Compose file.
5. Create the data directory and start Shelf. If you changed the container user, use the same IDs here.

```sh
sudo install -d -o 10001 -g 10001 -m 755 ./data
docker compose up -d
```

The example enables [accounts](docs/auth.md) and disables browser registration. Create your first account with the command below, replacing `Alice` with your username. Skip this step for the local trial and open [localhost](http://127.0.0.1:8080).

```sh
docker exec -it shelf shelf manage users add Alice
```

## Optional tools

- Set `SHELF_DOWNLOADS_ENABLED=true` to search [Qobuz](docs/sources/qobuz.md) or [Apple Music](docs/sources/apple-music.md), download music and use the [Telegram bot](docs/telegram.md). Each release folder includes a [provenance file](docs/provenance.md).
- Set `SHELF_AGENT_ENABLED=true` to connect [external agents](docs/agents.md). Review their tag and artwork proposals in the Inbox.

See [deployment](docs/deployment.md) for container images, standalone builds and backups. The [configuration reference](docs/architecture.md#configuration) lists the settings in [.env.example](.env.example).

## Development

Install FFmpeg to run all audio checks. If `ffmpeg` is missing, `make check` skips the tests that need it. GitHub Actions installs it automatically.

```sh
make dev          # Run the development stack on port 8080
make check        # Check Go formatting, run vet and test with the race detector
make lint         # Run the Go linter and vulnerability checks in Docker
make web-check    # Install dependencies, check types, run tests and build the web app
make contract     # Test library writes and playlists against scratch Navidrome instances
```

[Documentation](docs/README.md) · [Releases](https://github.com/lowfc/shelf/releases) · [AGPL-3.0 license](LICENSE.md)
