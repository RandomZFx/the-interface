# The Interface on the Pi alone

The server and the kitchen screen on one Raspberry Pi 4, with no other computer needed.
The ZimaOS app (`examples/zimaos/`) is unchanged and can stay until you are happy.

## Before you start

- **Raspberry Pi OS, 64-bit, with desktop**, signing in by itself. `uname -m` must say `aarch64` and `getconf LONG_BIT` must say `64`.
- **A fixed address for the Pi** (a DHCP reservation in your router). Phones, tablets and Gonzi will use it.
- A clone of this repository on the Pi, on a branch that has this folder:
  `git clone https://github.com/RandomZFx/the-interface.git`, or `git pull` in the clone you have.
- SSH turned on at the ZimaOS box, and a user there who may use `sudo`.

## Set it up

Run these on the Pi, as the desktop user (no `sudo` in front), from the repository's folder.

1. Install the server. It builds the wall's pages, starts on every boot, and leaves the screen as it was.

       sh examples/pi-standalone/install.sh --dry-run
       sh examples/pi-standalone/install.sh

2. Bring the family's data over. The old server keeps running; it asks for your password there.

       sh examples/pi-standalone/migrate.sh you@192.168.4.2

3. Open `http://localhost:7780/panel` on the Pi and check that the calendar, groceries and notes are yours.

4. Point the screen at the Pi, then reboot.

       sh examples/pi-standalone/kiosk.sh
       sudo reboot

5. Once it looks right, **stop The Interface in ZimaOS**. Two running copies drift apart, and anything written on the old one after step 2 is not on the Pi.

To start a new household instead of moving one, run `install.sh --seed` and skip step 2.

To go back to the old server: `sh examples/pi-standalone/kiosk.sh --back` and reboot.
What was written on the Pi in the meantime stays on the Pi.

If your screen used another address than `http://192.168.4.2:7780`, give it to both `install.sh` and `kiosk.sh` with `--server-url`.

## Point these at the Pi

They talk to the server, so they need `http://<the Pi's address>:7780` in place of the ZimaOS one:

- phones' and computers' bookmarks, and the Android app;
- **Gonzi**, wherever it calls The Interface (adding calendar events, reading or commanding the wall). Its token came over with the database;
- any Home Assistant automation that calls The Interface.

## When the ZimaOS box is off

Demo mode is off on the Pi (`BURROW_DEMO_MODE=off`), so the wall never fills a gap with sample data.
The family's own data (tasks, groceries, notes, timers, verses, events already synced) is on the Pi.

| What runs on the box | With the box off |
|---|---|
| Home Assistant | Lights, cameras and house speakers do not answer. Weather from HA stops: see below. Timers: with `BURROW_WALL_SATELLITE` set, if the box went off while the Pi was running, restart `interface-server` so the Pi keeps them itself. |
| Music Assistant | The Music card shows no rooms. The Pi's own Spotify, AirPlay and Bluetooth speaker keep working. |
| Jellyfin | The family music library does not play. |
| Immich | Photos already fetched stay; no new ones arrive. |
| Gonzi | The wall says Gonzi is not answering. |

Google Calendar and Open-Meteo weather come from the internet, not the box.
For weather without Home Assistant, edit `~/the-interface-data/.env`: remove `BURROW_WEATHER_ENTITY`,
set `BURROW_WEATHER_LAT`, `BURROW_WEATHER_LON` and `BURROW_WEATHER_UNIT`, then `sudo systemctl restart interface-server`.

If a service is gone for good, delete its lines from `.env`.
If it moved, or its address was a name only the box knew (`localhost`, a container's name), change the address; `migrate.sh` tells you which.

## An Android tablet (or iPad) on the Pi

Yes. Open `http://<the Pi's address>:7780/panel` on the same network (no `?voice=1`).
`BURROW_WALL_NETS=127.0.0.1,::1,private` lets any device on a private IPv4 network
(`10.x`, `172.16–31.x`, `192.168.x`) use the wall without signing in, which includes guests on your Wi-Fi.
To allow only some, list addresses instead: `BURROW_WALL_NETS=127.0.0.1,::1,192.168.4.37`.
A tablet has no Pi helper, so it has no screen, volume or Bluetooth settings and no Gonzi microphone.
Over another route (IPv6, a VPN with `100.x` addresses) it can read the board but not write.

## Looking after it

- **Update:** `sh examples/pi-standalone/update.sh`. It snapshots the database, pulls, rebuilds and restarts. After changes to Gonzi's ears, also run `examples/pi-gonzi/install.sh`.
- **Logs:** `sudo journalctl -u interface-server -n 50`
- **The server's own tools:** `sh examples/pi-standalone/run.sh server/snapshot.ts`
- **Data:** everything is in `~/the-interface-data`. `.env` holds your settings and keys; `pi.env` is rewritten by `install.sh`.
- **Backups:** snapshots are on the same SD card as the database. Copy `~/the-interface-data` somewhere else now and then; an SD card can fail without warning.
