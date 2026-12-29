# The Interface on an Android tablet

A small app that shows the wall (`/panel`) full screen on an Android 8 or newer tablet, and opens
the real YouTube over it with a Home button, as the kitchen Pi does. The web client is unchanged.

## Build

Needs JDK 17 and the Android SDK (`platforms;android-36`, `build-tools;36.0.0`), by default in
`D:\AndroidDev\jdk` and `D:\AndroidDev\sdk`. `-Tools` points elsewhere.

```powershell
.\android\build.ps1
```

The APK is `android\app\build\outputs\apk\release\app-release.apk`. It is signed with the debug key
in `D:\AndroidDev\android-home\debug.keystore`. Keep that file: a build signed with another key
cannot update an installed app (uninstall first).

## Install on the tablet

1. Copy `app-release.apk` to the tablet (USB cable, or any file share).
2. Open it in the tablet's Files app and allow "Install unknown apps" for that app when asked.
3. Open **The Interface** and type the server's address, for example `192.168.1.20`.

With USB debugging on, this does the same: `adb install -r app-release.apk`.

## On the server

Writes from the wall (tasks, notes, timers, Gonzi) are only taken from `BURROW_WALL_NETS`. Give the
tablet a fixed address on the router and add it there, as the Pi's address is.

## Using it

- **Back** (swipe from the edge) opens Reload, Settings and Leave. Over YouTube it goes back a page.
- **Home** on YouTube returns to the wall. A video that is playing goes on playing.
- **Open after the tablet restarts** needs "Display over other apps" allowed for the app; Android
  does not let an app open itself otherwise. Some makers also need it excluded from battery saving.
- For a tablet that stays on the wall, leave it on its charger and turn on Android's screen pinning
  if children should not leave the app.

## What has been tested

On the build computer only: the unit tests for the address reader and the helper, Android lint, and
the unchanged wall in desktop Chromium talking to the helper code (it asked for YouTube and showed
the answer under Now playing). **The app itself has not run on any Android device or emulator**: the
computer has virtualization turned off in its BIOS, and the emulator hangs without it.

## How YouTube works here

The wall asks `http://127.0.0.1:7781` for YouTube (`examples/pi-helper`). The app answers the media
part of that API itself (`LoopbackHelper.java`), to the server's own origin only, and shows
`m.youtube.com` in a second WebView. The tablet streams straight from YouTube.

The app's Back menu says whether the wall is connected to it.

## Known limits

- **No Google sign-in.** Google refuses sign-in inside app WebViews, so YouTube is signed out: no
  subscriptions, history or Premium, and ads play. The app does not disguise itself to get round it.
- No Spotify or AirPlay speaker. Because the app answers the wall's media request, the Music screen
  opens on its Spotify tab, which says "Spotify is starting"; use the Library tab. Fixing that needs a
  small change in the web client.
- No Gonzi voice: the wall listens through the Pi's own microphone service, which the tablet lacks.
- The wall's Settings screen has no sound, Bluetooth or brightness controls; use Android's.
- Leaving the app pauses YouTube.
- Desktop Chrome blocks a LAN page from calling `127.0.0.1` without permission. Chromium says Android
  WebView grants it, for now. If a WebView update changes that, the Back menu will say "not connected".
- The wall is designed for 16:9; a 16:10 tablet shows thin black bars.

## The server on the tablet itself (no Pi or ZimaOS) — not yet tried on a tablet

Bun publishes Android builds (`bun-linux-aarch64-android`), so the server can in principle run in
[Termux](https://github.com/termux/termux-app/releases) on a 64-bit tablet. `termux/setup.sh` sets
that up. **It has only been syntax-checked**: no step of it has run on Android.

1. Install Termux from its GitHub releases or F-Droid (not the Play Store), and Termux:Boot from the
   same place if the server should start after a restart. Open Termux:Boot once.
2. In Termux: `pkg install -y git`, then `git clone` your repository into Termux's home.
3. `sh the-interface/android/termux/setup.sh` (add `--lan` so phones can reach it too).
4. `~/interface-server.sh`, and give the app the address `127.0.0.1`.

To bring your data over, stop the old server and copy its whole `var/` folder, `.env` and
`data/family.local.json` into the clone before step 3. Otherwise it starts with the demo family.
If `vite build` fails on the tablet, build on a computer (`bun run build`) and copy `client/dist`.

Exempt Termux from battery saving; Android 12 and later may otherwise kill the server.
Gonzi can stay on its own server. `ffmpeg` features need `pkg install ffmpeg` and `BURROW_FFMPEG`.
