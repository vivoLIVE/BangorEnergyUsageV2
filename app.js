const statusEl = document.getElementById('status');
const gpsStatusEl = document.getElementById('gpsStatus');
const dataStatusEl = document.getElementById('dataStatus');
const countStatusEl = document.getElementById('countStatus');
const nearestStatusEl = document.getElementById('nearestStatus');

//This is for Start button and overlay UI
const startButton = document.getElementById('startButton');
const overlay = document.getElementById('overlay');
const hud = document.getElementById('hud');

//This is for a root container where all AR panels are added
const panelsRoot = document.getElementById('panelsRoot');

//This value allows to ignore GPS if accuracy is worse than this which prevents wrong panels to display
const MAX_ACCURACY_METERS = 40;
const SHOW_DISTANCE_METERS = 60;
const MAX_VISIBLE_PANELS = 2;
const PANEL_HEIGHT_METERS = 4;
const PANEL_SCALE = '5.5 5.5 5.5';

//this stores building data from data.json
let buildingData = [];
let watchId = null;
let currentPosition = null;

//This stores all created panels (id to entity)
let panelRegistry = new Map();

function setStatus(message) {
  statusEl.textContent = message;
}

//This show waiting for GPS state and hide the panels
function setHudWaiting(message) {
  if (gpsStatusEl) gpsStatusEl.textContent = message;
  nearestStatusEl.textContent = 'Nearest: waiting...';
  hideAllPanels();
}

function toRad(value) {
  return (value * Math.PI) / 180;
}

//This calculate distance between 2 GPS points and returns distance in meters
function distanceInMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}
//This shows the current GPS info on screen
function updateGpsStatus(position) {
  const { latitude, longitude, accuracy } = position.coords;
  if (gpsStatusEl) {
    gpsStatusEl.textContent =
      `GPS: ${latitude.toFixed(5)}, ${longitude.toFixed(5)} (±${Math.round(accuracy)}m)`;
  }
}

//This makes panels always face the camera
if (!AFRAME.components['yaw-billboard']) {
  AFRAME.registerComponent('yaw-billboard', {
    tick: function () {
      const cameraEl = document.getElementById('camera');
      if (!cameraEl) return;

      const cameraPos = new AFRAME.THREE.Vector3();
      const objectPos = new AFRAME.THREE.Vector3();

      cameraEl.object3D.getWorldPosition(cameraPos);
      this.el.object3D.getWorldPosition(objectPos);

      const dx = cameraPos.x - objectPos.x;
      const dz = cameraPos.z - objectPos.z;

      const yaw = Math.atan2(dx, dz);
      //This rotates only on Y axis so it stays upright
      this.el.object3D.rotation.set(0, yaw, 0);
    }
  });
}

//This determine vertical offset
function getHeightOffset(building) {
  return typeof building.elevation_offset === 'number'
    ? building.elevation_offset
    : PANEL_HEIGHT_METERS;
}

//Creating a panel

function createPanel(building) {
  //Main container which is anchored to GPS location from json file
  const container = document.createElement('a-entity');
  container.setAttribute('id', `panel-${building.id}`);

  //Puts panel to real world GPS position
  container.setAttribute(
    'gps-entity-place',
    `latitude: ${building.lat}; longitude: ${building.lon};`
  );
  //Makes panel to always face the user
  container.setAttribute('yaw-billboard', '');
  container.setAttribute('position', '0 0 0');
  container.setAttribute('scale', PANEL_SCALE);
  container.setAttribute('visible', 'false');

  //The lift allows for bertical offset which helps the panel to not being stuck in ground
  const lift = getHeightOffset(building);

  //panel background
  const bg = document.createElement('a-plane');
  bg.setAttribute('width', '3.2');
  bg.setAttribute('height', '2.1');
  bg.setAttribute('position', `0 ${lift} 0`);
  bg.setAttribute('color', '#0f2130');
  bg.setAttribute('material', 'opacity: 0.92; transparent: true; side: double;');
  container.appendChild(bg);

  //title
  const title = document.createElement('a-text');
  title.setAttribute('value', building.name || 'Unknown building');
  title.setAttribute('width', '3.0');
  title.setAttribute('align', 'center');
  title.setAttribute('color', '#ffffff');
  title.setAttribute('position', `0 ${lift + 0.72} 0.01`);
  title.setAttribute('wrap-count', '22');
  title.setAttribute('font', 'mozillavr');
  container.appendChild(title);

  //subtitle
  const subtitle = document.createElement('a-text');
  subtitle.setAttribute('value', building.period || 'Energy Usage');
  subtitle.setAttribute('width', '2.8');
  subtitle.setAttribute('align', 'center');
  subtitle.setAttribute('color', '#8fd3ff');
  subtitle.setAttribute('position', `0 ${lift + 0.36} 0.01`);
  subtitle.setAttribute('wrap-count', '26');
  container.appendChild(subtitle);

  //Build dynamic energy text
  const bodyLines = [];
  if (building.electricity_kwh !== undefined && building.electricity_kwh !== null) {
    bodyLines.push(`Electricity: ${building.electricity_kwh} kWh`);
  }
  if (building.gas_kwh !== undefined && building.gas_kwh !== null) {
    bodyLines.push(`Gas: ${building.gas_kwh} kWh`);
  }
  if (building.total_kwh !== undefined && building.total_kwh !== null) {
    bodyLines.push(`Total: ${building.total_kwh} kWh`);
  }

  const body = document.createElement('a-text');
  body.setAttribute('value', bodyLines.join('\n'));
  body.setAttribute('width', '2.8');
  body.setAttribute('align', 'center');
  body.setAttribute('color', '#f4f7fb');
  body.setAttribute('position', `0 ${lift - 0.18} 0.01`);
  body.setAttribute('wrap-count', '28');
  container.appendChild(body);

  panelRegistry.set(building.id, {
    entity: container
  });

  return container;
}

//Hide panels
function hideAllPanels() {
  for (const { entity } of panelRegistry.values()) {
    entity.setAttribute('visible', 'false');
  }
  if (countStatusEl) {
  countStatusEl.textContent = 'Visible panels: 0';
}
}

//LoadData
async function loadData() {
  const response = await fetch('data.json', { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Could not load data.json (${response.status})`);
  }

  const json = await response.json();
  if (!Array.isArray(json.buildings)) {
    throw new Error('data must contain a array of buildings.');
  }

  buildingData = json.buildings;
  if (dataStatusEl) {
  dataStatusEl.textContent = `Data: loaded ${buildingData.length} building entries`;
  }

  panelsRoot.innerHTML = '';
  panelRegistry.clear();

  for (const building of buildingData) {
    panelsRoot.appendChild(createPanel(building));
  }

  if (countStatusEl) {
  countStatusEl.textContent = 'Visible panels: 0'; 
  }
}

function updatePanelVisibility(position) {
  currentPosition = position;
  updateGpsStatus(position);

  const { latitude, longitude, accuracy } = position.coords;

  if (accuracy > MAX_ACCURACY_METERS) {
    nearestStatusEl.textContent =
      `Nearest: hidden until GPS improves (need ≤ ${MAX_ACCURACY_METERS}m)`;
    hideAllPanels();
    return;
  }

  //This doees the calculate distances to all buildings
  const distances = buildingData
    .map((building) => ({
      building,
      distance: distanceInMeters(latitude, longitude, building.lat, building.lon)
    }))
    .sort((a, b) => a.distance - b.distance);

    //This ipdate nearest building text
  const nearest = distances[0];
  if (nearest) {
    nearestStatusEl.textContent =
      `Nearest: ${nearest.building.name} (${Math.round(nearest.distance)}m)`;
  } else {
    nearestStatusEl.textContent = 'Nearest: none';
  }

  let visibleCount = 0;

  //This Shows only the closest buildings within limits
  for (const item of distances) {
    const registryItem = panelRegistry.get(item.building.id);
    if (!registryItem) continue;

    const isVisible =
      item.distance <= SHOW_DISTANCE_METERS &&
      visibleCount < MAX_VISIBLE_PANELS;

    registryItem.entity.setAttribute('visible', isVisible ? 'true' : 'false');

    if (isVisible) {
      visibleCount += 1;
    }
  }

  if (countStatusEl) {
  countStatusEl.textContent = `Visible panels: ${visibleCount}`;
  }
}

//GPS tracking
function startGpsWatch() {
  if (!('geolocation' in navigator)) {
    throw new Error('This browser does not support geolocation.');
  }

  watchId = navigator.geolocation.watchPosition(
    (position) => updatePanelVisibility(position),
    (error) => {
      if (gpsStatusEl) {
      gpsStatusEl.textContent = `GPS error: ${error.message}`;
      }
      nearestStatusEl.textContent = 'Nearest: unavailable';
      hideAllPanels();
    },
    {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 20000
    }
  );
}

//App Start
async function startApp() {
  try {
    startButton.disabled = true;
    setStatus('Requesting permissions');

    await loadData();
    startGpsWatch();

    //This allows to switch UI from overlay to the AR view
    overlay.classList.add('hidden');
    hud.classList.remove('hidden');

    setStatus('Move outdoors for accurate GPS.');
    setHudWaiting('GPS: waiting for accurate fix');
  } catch (error) {
    console.error(error);
    setStatus(error.message);
    startButton.disabled = false;
  }
}
//This is the start app on button click
startButton.addEventListener('click', startApp);

//This Cleans up GPS watcher when leaving page
window.addEventListener('beforeunload', () => {
  if (watchId !== null) {
    navigator.geolocation.clearWatch(watchId);
  }
});