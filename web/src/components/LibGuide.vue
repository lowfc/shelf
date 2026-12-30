<script setup lang="ts">
import { pasteKey } from '../lib/cover-input'
import { tr } from '../lib/i18n'
import { useInbox } from '../stores/inbox'

const inbox = useInbox()
</script>

<template>
  <div class="lib-guide">
    <div>
      <h3 class="px t3">{{ tr('How Navidrome sees an album') }}</h3>
      <ul><li>{{ tr('Navidrome groups music by tags alone, and ignores folder and file names.') }}</li><li>{{ tr('An album holds together when every track has the same Album and Album Artist.') }}</li><li>{{ tr('A multi-disc album stays one album while every disc keeps the same Album.') }}</li></ul>
      <h3 class="px t3">{{ tr('Working through an album') }}</h3>
      <ol><li>{{ tr('Press Fix on each issue. A Fix stages edits and writes nothing.') }}</li><li>{{ tr('Set Album Artist first, on All tracks.') }}</li><li>{{ tr('Take suggestions one by one. Release fields all come from one release, so their IDs can\'t mix.') }}</li><li>{{ tr('Read the amber fields, then press Save. One Save is one undo step.') }}</li><li>{{ tr('After the scan, check the album in Navidrome under Get Info, Raw Tags.') }}</li></ol>
    </div>
    <div>
      <h3 class="px t3">{{ tr('Tags every track needs') }}</h3>
      <ul><li>{{ tr('Every track needs Title, Artist, Album, Album Artist and Track. Genre, dates and Disc are optional.') }}</li><li>{{ tr('Set Album Artist even when it matches Artist.') }}</li><li>{{ tr('Replace blanks and values such as Unknown Artist with real ones.') }}</li><li>{{ tr('Keep spelling the same everywhere. A trailing space or different capitals make a duplicate.') }}</li></ul>
      <h3 class="px t3">{{ tr('Several artists') }}</h3>
      <ul><li>{{ tr('ARTISTS and ALBUMARTISTS hold one artist per value, and Navidrome never splits them. They are the preferred way.') }}</li><li>{{ tr('ARTIST then stays the display name, such as Alice feat. Bob.') }}</li><li>{{ tr('ARTIST alone gets split on / feat. ft. and ; with spaces around them. AC/DC stays whole, and Foo; Bar breaks.') }}</li><li>{{ tr('For a single with guests, Album Artist is the main artist alone, so the release stays under them. Artist holds the full credit and Artists the list.') }}</li></ul>
      <h3 class="px t3">{{ tr('Compilations') }}</h3>
      <ul><li>{{ tr('Album Artist is Various Artists, and the compilation flag is on for every track.') }}</li></ul>
    </div>
    <div>
      <h3 class="px t3">{{ tr('Dates') }}</h3>
      <ul><li>{{ tr('A date is YYYY, YYYY-MM or YYYY-MM-DD.') }}</li><li>{{ tr('RELEASEDATE is this edition, ORIGINALDATE is the first release, and DATE is the recording date. A plain YEAR counts as the release date.') }}</li><li>{{ tr('While ORIGINALDATE is set and no release date exists, Navidrome reads DATE as the release date.') }}</li></ul>
      <h3 class="px t3">{{ tr('Covers') }}</h3>
      <ul><li>{{ tr('A cover of 500x500 to 1000x1000 is plenty. Shelf stops embedded art at 1000x1000 and keeps the folder file at full size.') }}</li><li>{{ tr('A cover edit changes the folder image and existing embedded art.') }}</li><li>{{ tr('Select a track to edit only its embedded image. Navidrome may still show the folder cover first.') }}</li><li>{{ tr('Open the cover, then choose a JPEG or PNG, drop it into this window or paste it with {0}.', pasteKey) }}</li></ul>
      <template v-if="inbox.enabled">
        <h3 class="px t3">{{ tr('Agents') }}</h3>
        <ul><li>{{ tr('An agent can research tags, such as performers, and propose them. Proposals show beside fields and in the Inbox.') }}</li></ul>
      </template>
    </div>
  </div>
  <p class="t2 sm source">{{ tr('Based on') }} <a href="https://www.navidrome.org/docs/usage/library/tagging/" target="_blank" rel="noopener">{{ tr('Navidrome\'s tagging guidelines') }}</a>.</p>
</template>

<style scoped>
.rs h3 { padding: 10px 0 6px; font-size: 12px; }
.rs .source { padding: 0 18px 16px; }
.rs .source a { color: var(--sun-text); }
</style>
