# Third-party notices

RoamEtch is licensed under GPL-3.0-only. The native shell also contains the
third-party components below; their own licenses continue to apply.

## Capacitor 8

- Packages: `@capacitor/core`, `@capacitor/android`, `@capacitor/ios`,
  `@capacitor/cli`, and `@capacitor/app`.
- Copyright: 2017-present Drifty Co.; 2020-present Ionic.
- License: MIT. The complete license text is in
  [`THIRD_PARTY_LICENSES/MIT.txt`](THIRD_PARTY_LICENSES/MIT.txt).
- Source: <https://github.com/ionic-team/capacitor>

## @capgo/background-geolocation 8.6.5

- Upstream project: <https://github.com/Cap-go/capacitor-background-geolocation>
- Package author: Martin Donadieu
- License: Mozilla Public License, version 2.0. The complete license text is in
  [`THIRD_PARTY_LICENSES/MPL-2.0.txt`](THIRD_PARTY_LICENSES/MPL-2.0.txt).
- Source: <https://github.com/Cap-go/capacitor-background-geolocation>

RoamEtch applies the local patch in
`patches/@capgo+background-geolocation+8.6.5.patch`. The patch makes the native
location-log append finish before the plugin emits its WebView callback, and
suppresses that callback when the durable append fails. This preserves the
upstream MPL-2.0 licensing and copyright notices. The corresponding modified
Android and iOS source files remain available in this repository's installed
dependency source and are reproduced by `npm ci` through the `postinstall`
script. The upstream source at version 8.6.5 plus this patch is the corresponding
source for the native plugin used by RoamEtch.
