# Mobile VR — Full Body Tracking

Android app that turns a phone into a stereoscopic viewer and uses the front camera with on-device MediaPipe Vision tasks to track the face, hands/fingers and, when the whole body is visible, body pose.

> **Hardware truth:** when the phone is mounted as a headset, its front camera is close to and facing the user's face. It cannot simultaneously see the user's legs or full body behind the phone. This project therefore reports body/leg tracking only when those landmarks are actually visible (for example, with the phone on a stand); it never fabricates full-body tracking in visor mode.

## Build

1. Install JDK 17, Android SDK 36 and Gradle 8.13.
2. Run `bash scripts/download-assets.sh` to fetch the licensed, rigged 65-bone GLB avatar and MediaPipe task models.
3. Run `gradle assembleDebug`.
4. Install `app/build/outputs/apk/debug/app-debug.apk`.

The GitHub Actions workflow builds the APK and publishes it as an artifact on every push to `main` and on manual runs.

## Features

- Side-by-side stereoscopic 3D viewer (two eye cameras).
- Front-camera face landmarks for head-relative view control and recenter calibration.
- Hand landmarks for separate finger-joint retargeting on a skinned humanoid avatar.
- Pose landmarks for shoulders, arms, torso, hips and legs only while visible to the camera.
- Walking cadence estimation from visible leg landmarks; crouch/jump/lean only when supported by visible pose landmarks.
- Seated/standing profiles, sensitivity and locomotion settings, tracking diagnostics.

## Models and licences

The bundled avatar is **Average Man** from Vinish.Dev's Base Bodies collection. It has a skinned 65-bone humanoid rig with three joints per finger and starter animations. Licence: CC BY 4.0. Attribution is shown in the app and in `app/src/main/assets/MODEL_CREDITS.txt`.

MediaPipe Tasks Vision models are downloaded from Google's official MediaPipe model storage and run in the app's WebView. Vision inference is performed on-device; the first launch requires internet to fetch the MediaPipe WebAssembly runtime. See Google's MediaPipe Tasks privacy notice.

## Controls

- Tap **Iniciar VR** to request the front camera and enter stereo mode.
- **Recalibrar cabeça** sets the current face pose as neutral.
- **Sentado / Em pé** changes which pose signals are expected.
- Place the phone on a stand and stand back in view to test full-body pose and marching. In visor mode, use the available face and hand tracking; out-of-frame body parts are marked unavailable.

## Status

This repository contains an installable Android host and the live tracking/3D application. Device-specific latency, camera visibility, and actual APK output must still be verified on a physical Android phone; GitHub Actions is the reproducible build path.
