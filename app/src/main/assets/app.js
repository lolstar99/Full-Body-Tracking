import * as THREE from "three";
import { GLTFLoader } from "https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/loaders/GLTFLoader.js";

const ASSET_ROOT = "https://appassets.androidplatform.net/assets/";
const VISION_VERSION = "1.5.0";
const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@" + VISION_VERSION + "/wasm";
const VISION_BUNDLE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@" + VISION_VERSION + "/vision_bundle.mjs";

const $ = (id) => document.getElementById(id);
const ui = {
  menu: $("menu"), hud: $("hud"), start: $("startVr"), exit: $("exitVr"),
  cameraPreview: $("cameraPreview"), inferenceVideo: $("inferenceVideo"),
  previewPlaceholder: $("previewPlaceholder"), startupStatus: $("startupStatus"),
  loading: $("loading"), loadingText: $("loadingText"), notice: $("notice"),
  faceBadge: $("faceBadge"), handsBadge: $("handsBadge"), poseBadge: $("poseBadge"),
  cadence: $("cadenceValue"), avatar: $("avatarValue"), fps: $("fpsValue"),
  standing: $("standingMode"), seated: $("seatedMode"), sensitivity: $("sensitivity"),
  sensitivityValue: $("sensitivityValue"), speed: $("speed"), speedValue: $("speedValue"),
  recenter: $("recenter")
};

let scene, renderer, cameraRig, leftCamera, rightCamera, avatarRoot, avatarMixer, avatarActions = {};
let rigBones = new Map(), restPose = new Map(), avatarReady = false;
let faceTask = null, handTask = null, poseTask = null, mediaStream = null;
let vrMode = false, profile = "standing", headSensitivity = 1, maxMoveSpeed = 2.5;
let neutralHead = null, headPose = { yaw: 0, pitch: 0, roll: 0 }, smoothedHead = { yaw: 0, pitch: 0, roll: 0 };
let currentHands = 0, poseState = "none", fullBodyVisible = false, faceSeen = false;
let lastVideoTime = -1, frameCounter = 0, lastUiUpdate = 0, lastRenderSecond = 0, renderFrames = 0;
let lastFrameStamp = 0, lastStepAt = 0, lastLeftRaised = false, lastRightRaised = false;
let stepEvents = [], cadence = 0, movementSpeed = 0, previousHipY = null, jumpUntil = 0;
let baselineTorso = null, crouchAmount = 0, appError = "";
let aimReticle = null, aimRaycaster = new THREE.Raycaster(), aimPoint = new THREE.Vector2(), aimedTarget = null;
let thumbClosedSince = 0, lastThumbClickAt = 0, thumbWasClosed = false, gunGestureActive = false;

function setLoading(message) {
  ui.loadingText.textContent = message;
  ui.loading.classList.remove("done");
}
function hideLoading() {
  ui.loading.classList.add("done");
  setTimeout(() => { ui.loading.style.display = "none"; }, 320);
}
function setNotice(message) { ui.notice.textContent = message; }

function initScene() {
  const host = $("viewport");
  renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  host.appendChild(renderer.domElement);
  aimReticle = document.createElement("div");
  aimReticle.id = "handReticle";
  aimReticle.innerHTML = "<span></span>";
  document.body.appendChild(aimReticle);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101d2b);
  scene.fog = new THREE.Fog(0x101d2b, 12, 42);

  const hemi = new THREE.HemisphereLight(0xb8d9ed, 0x26313b, 2.1);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffe7c4, 3.0);
  key.position.set(-4, 8, 5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0x76c5ff, 1.2);
  fill.position.set(5, 3, -4);
  scene.add(fill);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(100, 100),
    new THREE.MeshStandardMaterial({ color: 0x283945, roughness: 0.88, metalness: 0.05 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.025;
  floor.receiveShadow = true;
  scene.add(floor);

  const grid = new THREE.GridHelper(80, 80, 0x557487, 0x344c5c);
  grid.position.y = 0.002;
  grid.material.transparent = true;
  grid.material.opacity = 0.34;
  scene.add(grid);

  const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x344958, roughness: 0.86 });
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(18, 5, 0.3), wallMaterial);
  backWall.position.set(0, 2.45, -11);
  backWall.receiveShadow = true;
  scene.add(backWall);
  for (let i = -2; i <= 2; i++) {
    const block = new THREE.Mesh(
      new THREE.BoxGeometry(0.8, 0.8 + (i % 2 ? 0.4 : 0), 0.8),
      new THREE.MeshStandardMaterial({ color: i % 2 ? 0x39616d : 0x45566b, roughness: 0.55 })
    );
    block.position.set(i * 2.6, block.geometry.parameters.height / 2, -6.8 - (i % 2) * 1.1);
    block.castShadow = true;
    block.receiveShadow = true;
    block.userData.handTarget = true;
    scene.add(block);
  }
  const arch = new THREE.Mesh(
    new THREE.TorusGeometry(1.1, 0.055, 10, 64),
    new THREE.MeshStandardMaterial({ color: 0x62d7d3, emissive: 0x145b61, emissiveIntensity: 0.65, metalness: 0.45 })
  );
  arch.position.set(-3.8, 1.35, -7.5);
  arch.userData.handTarget = true;
  scene.add(arch);

  cameraRig = new THREE.Group();
  cameraRig.position.set(0, 1.62, 3.0);
  scene.add(cameraRig);
  leftCamera = new THREE.PerspectiveCamera(72, 1, 0.04, 100);
  rightCamera = new THREE.PerspectiveCamera(72, 1, 0.04, 100);
  leftCamera.position.set(-0.032, 0, 0);
  rightCamera.position.set(0.032, 0, 0);
  leftCamera.rotation.order = "YXZ";
  rightCamera.rotation.order = "YXZ";
  cameraRig.add(leftCamera, rightCamera);

  loadAvatar();
  resizeScene();
  window.addEventListener("resize", resizeScene);
  renderer.setAnimationLoop(renderFrame);
}

function loadAvatar() {
  const loader = new GLTFLoader();
  loader.load(ASSET_ROOT + "models/avatar.glb", (gltf) => {
    avatarRoot = gltf.scene;
    avatarRoot.position.set(0, 0, -3.35);
    avatarRoot.scale.setScalar(1);
    avatarRoot.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.material) {
          obj.material.side = THREE.FrontSide;
          obj.material.needsUpdate = true;
        }
      }
      if (obj.isBone) {
        rigBones.set(normalizeBoneName(obj.name), obj);
        restPose.set(obj, obj.quaternion.clone());
        const childBone = obj.children.find((child) => child.isBone);
        if (childBone) obj.userData.restChildDirection = childBone.position.clone().normalize();
      }
    });
    scene.add(avatarRoot);
    avatarMixer = new THREE.AnimationMixer(avatarRoot);
    const idle = gltf.animations.find((clip) => /idle/i.test(clip.name));
    const walk = gltf.animations.find((clip) => /walk/i.test(clip.name));
    const run = gltf.animations.find((clip) => /run/i.test(clip.name));
    const wave = gltf.animations.find((clip) => /wave/i.test(clip.name));
    if (idle) avatarActions.idle = avatarMixer.clipAction(idle);
    if (walk) avatarActions.walk = avatarMixer.clipAction(walk);
    if (run) avatarActions.run = avatarMixer.clipAction(run);
    if (wave) avatarActions.wave = avatarMixer.clipAction(wave);
    if (avatarActions.idle) avatarActions.idle.play();
    avatarReady = true;
    ui.avatar.textContent = "65 ossos";
    ui.startupStatus.innerHTML = '<i class="dot" style="background:#69e1b8"></i> Avatar rigado carregado';
  }, undefined, (error) => {
    console.error("Avatar GLB load failed", error);
    ui.avatar.textContent = "Erro no modelo";
    ui.startupStatus.textContent = "Modelo 3D não carregou. Verifique se os assets foram baixados.";
    setNotice("O avatar não foi encontrado. Feche e reconstrua o APK após executar scripts/download-assets.sh.");
  });
}

function normalizeBoneName(name) {
  return String(name).replace(/^mixamorig:?/i, "").replace(/[^a-z0-9]/gi, "").toLowerCase();
}
function findBone(name) {
  const key = normalizeBoneName(name);
  if (rigBones.has(key)) return rigBones.get(key);
  for (const [boneKey, bone] of rigBones.entries()) {
    if (boneKey.endsWith(key)) return bone;
  }
  return null;
}
function setBoneDirection(name, from, to) {
  const bone = findBone(name);
  if (!bone || !bone.userData.restChildDirection || !from || !to) return;
  const targetWorld = to.clone().sub(from);
  if (targetWorld.lengthSq() < 0.00001) return;
  const parentQ = new THREE.Quaternion();
  if (bone.parent) bone.parent.getWorldQuaternion(parentQ);
  targetWorld.applyQuaternion(parentQ.invert()).normalize();
  bone.quaternion.setFromUnitVectors(bone.userData.restChildDirection, targetWorld);
}
function landmarkVector(point, scale) {
  return new THREE.Vector3((0.5 - point.x) * scale, (0.5 - point.y) * scale, -(point.z || 0) * scale);
}
function pointVisible(point, threshold) {
  return !!point && (point.visibility === undefined || point.visibility >= (threshold || 0.35));
}
function resetTrackedBones() {
  for (const [bone, quaternion] of restPose.entries()) bone.quaternion.copy(quaternion);
}

function resizeScene() {
  if (!renderer) return;
  const width = Math.max(1, $("viewport").clientWidth);
  const height = Math.max(1, $("viewport").clientHeight);
  renderer.setSize(width, height, false);
  const aspect = (width / 2) / height;
  leftCamera.aspect = aspect;
  rightCamera.aspect = aspect;
  leftCamera.updateProjectionMatrix();
  rightCamera.updateProjectionMatrix();
}

function renderFrame(time) {
  if (!renderer) return;
  const dt = lastFrameStamp ? Math.min((time - lastFrameStamp) / 1000, 0.05) : 0.016;
  lastFrameStamp = time;
  if (avatarMixer) avatarMixer.update(dt);
  const targetYaw = headPose.yaw * headSensitivity;
  const targetPitch = headPose.pitch * headSensitivity;
  const targetRoll = headPose.roll * headSensitivity;
  const blend = 1 - Math.exp(-dt / 0.075);
  smoothedHead.yaw += (targetYaw - smoothedHead.yaw) * blend;
  smoothedHead.pitch += (targetPitch - smoothedHead.pitch) * blend;
  smoothedHead.roll += (targetRoll - smoothedHead.roll) * blend;

  cameraRig.rotation.order = "YXZ";
  cameraRig.rotation.y = THREE.MathUtils.clamp(smoothedHead.yaw, -0.9, 0.9);
  cameraRig.rotation.x = THREE.MathUtils.clamp(smoothedHead.pitch - crouchAmount, -0.65, 0.65);
  cameraRig.rotation.z = THREE.MathUtils.clamp(smoothedHead.roll * 0.45, -0.45, 0.45);

  if (movementSpeed > 0 && profile === "standing") {
    cameraRig.position.x += Math.sin(cameraRig.rotation.y) * movementSpeed * dt;
    cameraRig.position.z -= Math.cos(cameraRig.rotation.y) * movementSpeed * dt;
  }
  if (time > jumpUntil && cameraRig.position.y > 1.62) {
    cameraRig.position.y += (1.62 - cameraRig.position.y) * Math.min(1, dt * 9);
  }
  renderStereo();
  renderFrames++;
  const now = performance.now();
  if (now - lastRenderSecond > 1000) {
    ui.fps.textContent = String(renderFrames);
    renderFrames = 0;
    lastRenderSecond = now;
  }
}

function renderStereo() {
  const width = renderer.domElement.width / (renderer.getPixelRatio() || 1);
  const height = renderer.domElement.height / (renderer.getPixelRatio() || 1);
  const half = Math.floor(width / 2);
  renderer.setScissorTest(true);
  renderer.setViewport(0, 0, half, height);
  renderer.setScissor(0, 0, half, height);
  renderer.render(scene, leftCamera);
  renderer.setViewport(half, 0, width - half, height);
  renderer.setScissor(half, 0, width - half, height);
  renderer.render(scene, rightCamera);
  renderer.setScissorTest(false);
}

async function createVisionTask(TaskClass, vision, modelFile, taskOptions) {
  const common = { runningMode: "VIDEO", ...taskOptions };
  try {
    return await TaskClass.createFromOptions(vision, {
      ...common,
      baseOptions: { modelAssetPath: ASSET_ROOT + "models/" + modelFile, delegate: "GPU" }
    });
  } catch (gpuError) {
    console.warn("GPU delegate unavailable; retrying on CPU", modelFile, gpuError);
    return await TaskClass.createFromOptions(vision, {
      ...common,
      baseOptions: { modelAssetPath: ASSET_ROOT + "models/" + modelFile, delegate: "CPU" }
    });
  }
}

async function initializeTracking() {
  if (faceTask && handTask && poseTask) return;
  setLoading("Carregando IA de rosto, mãos e pose…");
  const visionModule = await import(VISION_BUNDLE);
  const vision = await visionModule.FilesetResolver.forVisionTasks(WASM_URL);
  const [face, hands, pose] = await Promise.all([
    createVisionTask(visionModule.FaceLandmarker, vision, "face_landmarker.task", {
      numFaces: 1, outputFaceBlendshapes: false, outputFacialTransformationMatrixes: false,
      minFaceDetectionConfidence: 0.45, minFacePresenceConfidence: 0.45, minTrackingConfidence: 0.45
    }),
    createVisionTask(visionModule.HandLandmarker, vision, "hand_landmarker.task", {
      numHands: 2, minHandDetectionConfidence: 0.42, minHandPresenceConfidence: 0.42, minTrackingConfidence: 0.42
    }),
    createVisionTask(visionModule.PoseLandmarker, vision, "pose_landmarker_lite.task", {
      numPoses: 1, outputSegmentationMasks: false,
      minPoseDetectionConfidence: 0.42, minPosePresenceConfidence: 0.42, minTrackingConfidence: 0.42
    })
  ]);
  faceTask = face;
  handTask = hands;
  poseTask = pose;
}

async function startVr() {
  if (vrMode) return;
  ui.start.disabled = true;
  ui.start.textContent = "Iniciando…";
  setLoading("Solicitando câmera frontal…");
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("Este WebView não disponibilizou a câmera. Atualize o Android System WebView.");
    }
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { exact: "user" },
        width: { ideal: 640 }, height: { ideal: 480 },
        frameRate: { ideal: 30, max: 30 }
      }
    });
    ui.inferenceVideo.srcObject = mediaStream;
    ui.cameraPreview.srcObject = mediaStream;
    await Promise.all([ui.inferenceVideo.play(), ui.cameraPreview.play()]);
    ui.cameraPreview.style.display = "block";
    ui.previewPlaceholder.style.display = "none";
    await initializeTracking();
    vrMode = true;
    ui.menu.classList.add("hidden");
    ui.hud.classList.remove("hidden");
    document.body.classList.add("vr-mode");
    ui.start.disabled = false;
    ui.start.textContent = "Iniciar VR";
    setNotice("Rosto: controle de visão ativo. Mostre as mãos; para pernas, use a câmera afastada em um suporte.");
    hideLoading();
    requestAnimationFrame(trackingLoop);
  } catch (error) {
    console.error(error);
    appError = error.message || String(error);
    ui.start.disabled = false;
    ui.start.textContent = "Tentar novamente";
    ui.startupStatus.textContent = "Falha ao iniciar: " + appError;
    setLoading("Não foi possível iniciar. Verifique permissões e internet.");
    ui.loadingText.textContent = appError;
    setTimeout(hideLoading, 3200);
  }
}

function exitVr() {
  vrMode = false;
  if (mediaStream) {
    mediaStream.getTracks().forEach((track) => track.stop());
    mediaStream = null;
  }
  ui.inferenceVideo.srcObject = null;
  ui.cameraPreview.srcObject = null;
  ui.cameraPreview.style.display = "none";
  ui.previewPlaceholder.style.display = "flex";
  ui.hud.classList.add("hidden");
  ui.menu.classList.remove("hidden");
  document.body.classList.remove("vr-mode");
  movementSpeed = 0;
  headPose = { yaw: 0, pitch: 0, roll: 0 };
  setNotice("Câmera desligada.");
  if (ui.start) ui.start.disabled = false;
}
window.MobileVR = { exitVr };

function faceMetrics(landmarks) {
  if (!landmarks || landmarks.length < 264) return null;
  const eyeL = landmarks[33], eyeR = landmarks[263], nose = landmarks[1], chin = landmarks[152];
  const centerX = (eyeL.x + eyeR.x) * 0.5;
  const centerY = (eyeL.y + eyeR.y) * 0.5;
  const eyeSpan = Math.max(0.001, Math.abs(eyeR.x - eyeL.x));
  const faceHeight = Math.max(0.001, chin.y - centerY);
  const yaw = THREE.MathUtils.clamp(((nose.x - centerX) / eyeSpan) * 2.3, -0.9, 0.9);
  const pitch = THREE.MathUtils.clamp((((nose.y - centerY) / faceHeight) - 0.34) * 3.0, -0.75, 0.75);
  const roll = THREE.MathUtils.clamp(Math.atan2(eyeR.y - eyeL.y, eyeR.x - eyeL.x), -0.7, 0.7);
  return { yaw, pitch, roll };
}

function updateFace(result) {
  const landmarks = result && result.faceLandmarks && result.faceLandmarks[0];
  if (!landmarks) return false;
  const metrics = faceMetrics(landmarks);
  if (!metrics) return false;
  if (!neutralHead) neutralHead = { ...metrics };
  const rollDelta = metrics.roll - neutralHead.roll;
  headPose = {
    yaw: THREE.MathUtils.clamp((metrics.yaw - neutralHead.yaw) * 1.45 + rollDelta * 0.35, -0.85, 0.85),
    pitch: THREE.MathUtils.clamp((metrics.pitch - neutralHead.pitch) * 1.25, -0.65, 0.65),
    roll: THREE.MathUtils.clamp(rollDelta * 0.35, -0.25, 0.25)
  };
  const head = findBone("Head");
  if (head) {
    const rest = restPose.get(head);
    if (rest) {
      const delta = new THREE.Quaternion().setFromEuler(new THREE.Euler(-headPose.pitch * 0.5, -headPose.yaw * 0.5, headPose.roll * 0.4, "YXZ"));
      head.quaternion.copy(rest).multiply(delta);
    }
  }
  return true;
}

function pointDistance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
}

function aimWithIndex(points) {
  const tip = points[8];
  if (!tip || !aimReticle) return;
  const screenX = THREE.MathUtils.clamp(1 - tip.x, 0.015, 0.985);
  const screenY = THREE.MathUtils.clamp(tip.y, 0.02, 0.98);
  aimReticle.style.left = (screenX * 100) + "vw";
  aimReticle.style.top = (screenY * 100) + "vh";
  aimReticle.classList.add("visible");
  aimPoint.set(screenX * 2 - 1, 1 - screenY * 2);
  aimRaycaster.setFromCamera(aimPoint, leftCamera);
  const targets = [];
  scene.traverse((obj) => { if (obj.userData && obj.userData.handTarget) targets.push(obj); });
  const hits = aimRaycaster.intersectObjects(targets, true);
  aimedTarget = hits.length ? hits[0].object : null;
  aimReticle.classList.toggle("on-target", !!aimedTarget);
}

function fireHandClick() {
  if (!aimedTarget) {
    setNotice("Clique detectado! Aponte o indicador para um objeto do cenário.");
    return;
  }
  let target = aimedTarget;
  while (target && !(target.userData && target.userData.handTarget)) target = target.parent;
  if (target) {
    const material = target.material;
    if (material && material.emissive) {
      const oldColor = material.emissive.clone();
      material.emissive.set(0x55fff0);
      material.emissiveIntensity = 1.5;
      setTimeout(() => {
        if (material.emissive) {
          material.emissive.copy(oldColor);
          material.emissiveIntensity = 0.65;
        }
      }, 180);
    }
    setNotice("Alvo atingido! Abra o polegar para preparar o próximo clique.");
  }
}

function updateHandGunControl(points, timestamp) {
  const wrist = points[0];
  const indexExtended = pointDistance(points[8], wrist) > pointDistance(points[6], wrist) * 1.12;
  const middleFolded = pointDistance(points[12], wrist) < pointDistance(points[10], wrist) * 1.08;
  const ringFolded = pointDistance(points[16], wrist) < pointDistance(points[14], wrist) * 1.08;
  const pinkyFolded = pointDistance(points[20], wrist) < pointDistance(points[18], wrist) * 1.08;
  const palmWidth = pointDistance(points[5], points[17]);
  const thumbClosed = pointDistance(points[4], points[5]) < Math.max(0.035, palmWidth * 0.58);
  gunGestureActive = indexExtended && middleFolded && ringFolded && pinkyFolded;
  if (!gunGestureActive) {
    thumbClosedSince = 0;
    thumbWasClosed = false;
    if (aimReticle) aimReticle.classList.remove("visible", "on-target");
    aimedTarget = null;
    return;
  }
  aimWithIndex(points);
  if (thumbClosed) {
    if (!thumbClosedSince) thumbClosedSince = timestamp;
    if (!thumbWasClosed && timestamp - thumbClosedSince >= 110 && timestamp - lastThumbClickAt >= 420) {
      fireHandClick();
      lastThumbClickAt = timestamp;
      thumbWasClosed = true;
    }
  } else {
    thumbClosedSince = 0;
    thumbWasClosed = false;
  }
}

function updateHands(result) {
  const hands = result && result.landmarks ? result.landmarks : [];
  const handedness = result && result.handednesses ? result.handednesses : [];
  currentHands = hands.length;
  let controlHandFound = false;
  for (let h = 0; h < hands.length; h++) {
    const points = hands[h];
    if (!points || points.length < 21) continue;
    const category = handedness[h] && handedness[h][0] && handedness[h][0].categoryName
      ? handedness[h][0].categoryName.toLowerCase() : "";
    const side = category.includes("left") ? "Left" : "Right";
    const p = points.map((point) => landmarkVector(point, 1.15));
    setBoneDirection(side + "Hand", p[0], p[9]);
    const fingers = [
      { name: "Thumb", ids: [1, 2, 3, 4] },
      { name: "Index", ids: [5, 6, 7, 8] },
      { name: "Middle", ids: [9, 10, 11, 12] },
      { name: "Ring", ids: [13, 14, 15, 16] },
      { name: "Pinky", ids: [17, 18, 19, 20] }
    ];
    for (const finger of fingers) {
      for (let segment = 0; segment < 3; segment++) {
        setBoneDirection(side + "Hand" + finger.name + (segment + 1), p[finger.ids[segment]], p[finger.ids[segment + 1]]);
      }
    }
    if (!controlHandFound) {
      updateHandGunControl(points, performance.now());
      controlHandFound = gunGestureActive;
    }
  }
  if (!controlHandFound && aimReticle) {
    aimReticle.classList.remove("visible", "on-target");
    aimedTarget = null;
    thumbClosedSince = 0;
    thumbWasClosed = false;
  }
}

function updatePose(result, timestamp) {
  const pose = result && result.landmarks && result.landmarks[0];
  if (!pose || pose.length < 29) {
    poseState = "none";
    fullBodyVisible = false;
    movementSpeed = 0;
    cadence = 0;
    return;
  }
  const visible = pose.map((point) => pointVisible(point, 0.35));
  const shouldersVisible = visible[11] && visible[12];
  const hipsVisible = visible[23] && visible[24];
  const kneesVisible = visible[25] && visible[26];
  const anklesVisible = visible[27] && visible[28];
  fullBodyVisible = hipsVisible && kneesVisible && anklesVisible;
  poseState = fullBodyVisible ? "full" : (shouldersVisible || hipsVisible ? "partial" : "none");

  const p = pose.map((point) => landmarkVector(point, 2.1));
  const centerShoulders = p[11].clone().add(p[12]).multiplyScalar(0.5);
  const centerHips = p[23].clone().add(p[24]).multiplyScalar(0.5);

  if (visible[11] && visible[13] && visible[15]) {
    setBoneDirection("LeftArm", p[11], p[13]);
    setBoneDirection("LeftForeArm", p[13], p[15]);
  }
  if (visible[12] && visible[14] && visible[16]) {
    setBoneDirection("RightArm", p[12], p[14]);
    setBoneDirection("RightForeArm", p[14], p[16]);
  }
  if (hipsVisible && shouldersVisible) setBoneDirection("Spine", centerHips, centerShoulders);
  if (shouldersVisible && visible[0]) setBoneDirection("Neck", centerShoulders, p[0]);

  if (fullBodyVisible && profile === "standing") {
    setBoneDirection("LeftUpLeg", p[23], p[25]);
    setBoneDirection("LeftLeg", p[25], p[27]);
    setBoneDirection("RightUpLeg", p[24], p[26]);
    setBoneDirection("RightLeg", p[26], p[28]);
    estimateLocomotion(p, timestamp);
    updateCrouchAndJump(p, timestamp);
  } else {
    movementSpeed = 0;
    cadence = 0;
    crouchAmount = 0;
    if (profile === "seated") {
      setNotice("Perfil sentado: rosto, braços e mãos ativos. Pernas não são estimadas.");
    } else if (!fullBodyVisible) {
      setNotice("Corpo parcial: aproxime a câmera do corpo inteiro para ativar pernas, marcha e agachamento.");
    }
  }
}

function estimateLocomotion(points, timestamp) {
  const leftHipY = points[23].y, rightHipY = points[24].y;
  const leftAnkleY = points[27].y, rightAnkleY = points[28].y;
  const leftRaised = leftAnkleY < leftHipY + 0.23;
  const rightRaised = rightAnkleY < rightHipY + 0.23;
  if (leftRaised && !lastLeftRaised) stepEvents.push(timestamp);
  if (rightRaised && !lastRightRaised) stepEvents.push(timestamp);
  lastLeftRaised = leftRaised;
  lastRightRaised = rightRaised;
  stepEvents = stepEvents.filter((time) => timestamp - time < 2200);
  cadence = Math.round(stepEvents.length * 60 / 2.2);
  if (stepEvents.length > 0) lastStepAt = timestamp;
  if (timestamp - lastStepAt > 1100) {
    movementSpeed = 0;
    cadence = 0;
  } else {
    const ratio = THREE.MathUtils.clamp(cadence / 145, 0, 1);
    movementSpeed = ratio * maxMoveSpeed;
    if (cadence > 155) setNotice("Correndo — cadência " + cadence + " passos/min.");
    else setNotice("Marcha detectada — " + cadence + " passos/min.");
  }
  if (ui.cadence) ui.cadence.textContent = cadence ? String(cadence) : "—";
}

function updateCrouchAndJump(points, timestamp) {
  const hipY = (points[23].y + points[24].y) * 0.5;
  const shoulderY = (points[11].y + points[12].y) * 0.5;
  const torso = Math.abs(hipY - shoulderY);
  if (baselineTorso === null) baselineTorso = torso;
  const ratio = torso / Math.max(0.001, baselineTorso);
  crouchAmount = ratio < 0.78 ? Math.min(0.35, (0.78 - ratio) * 1.4) : 0;

  if (previousHipY !== null && previousHipY - hipY > 0.10) {
    jumpUntil = timestamp + 260;
    cameraRig.position.y = 1.9;
    setNotice("Pulo detectado pela elevação do quadril.");
  }
  previousHipY = hipY;
}

function trackingLoop() {
  if (!vrMode) return;
  const video = ui.inferenceVideo;
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const timestamp = Math.round(performance.now());
    try {
      const faceResult = faceTask.detectForVideo(video, timestamp);
      const handsResult = handTask.detectForVideo(video, timestamp);
      updateFace(faceResult);
      updateHands(handsResult);
      if (frameCounter % 2 === 0) {
        const poseResult = poseTask.detectForVideo(video, timestamp);
        updatePose(poseResult, timestamp);
      }
      updateBadges();
      frameCounter++;
    } catch (error) {
      console.error("Inference error", error);
      setNotice("Falha no rastreamento: " + (error.message || String(error)));
    }
  }
  requestAnimationFrame(trackingLoop);
}

function updateBadges() {
  const faceVisible = faceSeen;
  ui.faceBadge.classList.toggle("good", faceVisible);
  ui.faceBadge.classList.toggle("warn", !faceVisible);
  ui.handsBadge.classList.toggle("good", currentHands > 0);
  ui.handsBadge.classList.toggle("warn", currentHands === 0);
  ui.poseBadge.classList.toggle("good", fullBodyVisible);
  ui.poseBadge.classList.toggle("warn", poseState !== "full");
  ui.handsBadge.textContent = "Mãos " + currentHands + "/2";
  ui.poseBadge.textContent = poseState === "full" ? "Corpo inteiro" : (poseState === "partial" ? "Corpo parcial" : "Corpo —");
  if (ui.cadence) ui.cadence.textContent = cadence ? String(cadence) : "—";
}

function calibrateHead() {
  if (!faceTask || !ui.inferenceVideo || ui.inferenceVideo.readyState < 2) {
    setNotice("A câmera ainda não detectou um rosto para calibrar.");
    return;
  }
  try {
    const result = faceTask.detectForVideo(ui.inferenceVideo, Math.round(performance.now()));
    const landmarks = result.faceLandmarks && result.faceLandmarks[0];
    const metrics = faceMetrics(landmarks);
    if (!metrics) {
      setNotice("Nenhum rosto detectado. Olhe para a câmera e tente novamente.");
      return;
    }
    neutralHead = { ...metrics };
    headPose = { yaw: 0, pitch: 0, roll: 0 };
    smoothedHead = { yaw: 0, pitch: 0, roll: 0 };
    setNotice("Cabeça recalibrada. Olhe para frente para definir a posição neutra.");
  } catch (error) {
    setNotice("Não foi possível recalibrar: " + error.message);
  }
}

function setProfile(nextProfile) {
  profile = nextProfile;
  ui.standing.classList.toggle("active", profile === "standing");
  ui.seated.classList.toggle("active", profile === "seated");
  if (profile === "seated") {
    movementSpeed = 0;
    cadence = 0;
    setNotice("Perfil sentado ativado. A câmera continua rastreando rosto e mãos.");
  } else {
    setNotice("Perfil em pé. Pernas só são ativadas quando joelhos e tornozelos estão no enquadramento.");
  }
}

ui.start.addEventListener("click", startVr);
ui.exit.addEventListener("click", exitVr);
ui.recenter.addEventListener("click", calibrateHead);
ui.standing.addEventListener("click", () => setProfile("standing"));
ui.seated.addEventListener("click", () => setProfile("seated"));
ui.sensitivity.addEventListener("input", () => {
  headSensitivity = Number(ui.sensitivity.value);
  ui.sensitivityValue.textContent = headSensitivity.toFixed(1).replace(".", ",") + "×";
});
ui.speed.addEventListener("input", () => {
  maxMoveSpeed = Number(ui.speed.value);
  ui.speedValue.textContent = maxMoveSpeed.toFixed(1).replace(".", ",") + " m/s";
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && mediaStream) mediaStream.getVideoTracks().forEach((track) => track.enabled = false);
  else if (mediaStream) mediaStream.getVideoTracks().forEach((track) => track.enabled = true);
});

async function boot() {
  try {
    setLoading("Carregando ambiente 3D…");
    initScene();
    hideLoading();
    ui.startupStatus.innerHTML = '<i class="dot" style="background:#69e1b8"></i> Ambiente 3D pronto';
  } catch (error) {
    console.error(error);
    ui.startupStatus.textContent = "Erro ao iniciar o ambiente 3D: " + error.message;
    hideLoading();
  }
}

boot();
