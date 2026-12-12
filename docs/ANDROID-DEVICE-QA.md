# HAVANA NICE V2 — Android device acceptance gate

Baseline: signed 0.0.49, CI 26/26. No physical measurements claimed by automated checks. Run on an authorized test member and a reference Samsung, with the existing session and pending drafts preserved. Do not uninstall, clear app data, or test destructive operations against real files.

| Area | Reproducible device procedure | Acceptance |
|---|---|---|
| G1–G2 | Update 0.0.49 in place; open with a saved session, draft and selected media; repeat online and offline | Same authorized identity, draft and originals; no new login on a healthy installation |
| G3–G6 | Test revoked session and different authorized test identity | No old private content or newly registered push for revoked identity; history and catalogs remain scoped |
| G7–G9 | Verify CI security, signature, package name and encrypted storage on test fixture | No plaintext token in current four protected records; old bytes retained on migration failure; backup disabled; no secret output |
| H1 | Compare launcher icon in Samsung One UI circular and squircle masks | Full original gold brand within safe zone; no stretched HN, no change to iPhone or status-bar HN |
| H2–H8 | Open all modules, keyboard/reply/reactions, dialogs, Back, TalkBack, large font | No overlap, clipping, inaccessible actions, unintended navigation or broken uploads |
| I startup | 10 warm and 10 cold launches, same device/network and account | Record median and p95; target warm <500 ms and cold <2 s, not assumed |
| I media | Local cached image openings, real photo/video/voice uploads, offline/reconnect, kill/relaunch, storage pressure | No loss of confirmed originals, no duplicate messages; capture median/p95 and compare 0.0.49 |
| I push | Locked screen, ordinary app swipe-away, foreground/background, permissions, FCM update tap | Correct module, HN glyph, read reconciliation; Android force-stop is an OS constraint |
| I resources | Compare 30 min idle and 30 min normal usage with 0.0.49, using adb/dumpsys on test phone | Report CPU, RAM, traffic and battery; no regression beyond measurement noise |
| I release | Apply only additive 0045 after schema check; deploy exact audited Worker; verify all 10 bindings, health and auth; sign and publish single 0.0.50 | CI and APK gates pass; previous 0.0.49 recovery retained; no new release claimed before physical QA |

Actual measurements: **pending**. Current code-level checks do not prove physical device performance, background transfer continuity, or hardware-backed key availability. The encrypted records are not readable by older binaries; a future recovery build must retain the storage reader. A device uninstall or storage reset destroys its AndroidKeyStore key and local-only data. Historical SQLite pages/backups from previous versions are not claimed to be cryptographically erased.
