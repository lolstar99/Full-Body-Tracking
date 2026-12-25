#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ASSETS="$ROOT/app/src/main/assets"
mkdir -p "$ASSETS/models" "$ASSETS/vendor"
fetch() {
  local url="$1"
  local destination="$2"
  echo "Downloading $(basename "$destination")"
  curl --fail --location --retry 4 --retry-delay 2 --silent --show-error "$url" -o "$destination"
  test -s "$destination"
}
# Vinish.Dev Average Man: skinned 65-bone humanoid, including three joints per finger.
fetch "https://characters.vinish.dev/h1-base-bodies/man-average.glb" "$ASSETS/models/avatar.glb"
# Official MediaPipe Tasks model files. Inference runs locally on the device.
fetch "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task" "$ASSETS/models/face_landmarker.task"
fetch "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task" "$ASSETS/models/hand_landmarker.task"
fetch "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task" "$ASSETS/models/pose_landmarker_lite.task"
# Vendor Three.js so the 3D viewer and avatar load from the APK without an external JS dependency.
THREE_VERSION="0.180.0"
fetch "https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/build/three.module.js" "$ASSETS/vendor/three.module.js"
fetch "https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/examples/jsm/loaders/GLTFLoader.js" "$ASSETS/vendor/GLTFLoader.js"
echo "Assets ready."
