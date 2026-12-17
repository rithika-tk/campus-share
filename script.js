"use strict";

const ROUTING_ENDPOINT = "https://valhalla1.openstreetmap.de/route";
const ROUTE_REFRESH_DISTANCE_METERS = 20;
const ROUTE_REFRESH_INTERVAL_MS = 8000;

const elements = {
  search: document.getElementById("location-search"),
  locationList: document.getElementById("location-list"),
  gpsStatus: document.getElementById("gps-status"),
  gpsMessage: document.getElementById("gps-message"),
  latitude: document.getElementById("latitude"),
  longitude: document.getElementById("longitude"),
  accuracy: document.getElementById("accuracy"),
  startTracking: document.getElementById("start-tracking"),
  stopTracking: document.getElementById("stop-tracking"),
  routeDestination: document.getElementById("route-destination"),
  routeDistance: document.getElementById("route-distance"),
  routeDuration: document.getElementById("route-duration"),
  routeArrival: document.getElementById("route-arrival"),
  alternatesControl: document.getElementById("alternates-control"),
  routeChoice: document.getElementById("route-choice"),
  speakDirections: document.getElementById("speak-directions"),
  voiceSearch: document.getElementById("voice-search"),
  recenter: document.getElementById("recenter-button"),
  mobileStatus: document.getElementById("mobile-status"),
  dialog: document.getElementById("info-dialog"),
  categoryFilter: document.getElementById("category-filter"),
  favouritesList: document.getElementById("favourites-list"),
  recentList: document.getElementById("recent-list"),
  favouriteCount: document.getElementById("favourite-count"),
  recentCount: document.getElementById("recent-count"),
  startNavigation: document.getElementById("start-navigation"),
  stopNavigation: document.getElementById("stop-navigation"),
  recalculateRoute: document.getElementById("recalculate-route"),
  navigationStatus: document.getElementById("navigation-status"),
  assistantInput: document.getElementById("assistant-input"),
  assistantTranscript: document.getElementById("assistant-transcript"),
  assistantResponse: document.getElementById("assistant-response"),
  assistantMic: document.getElementById("assistant-mic"),
  assistantNavigate: document.getElementById("assistant-navigate"),
  profileDialog: document.getElementById("profile-dialog")
};

const state = {
  map: null,
  userMarker: null,
  accuracyCircle: null,
  routeLayers: [],
  campusMarker: null,
  locationMarkers: [],
  locations: [],
  campus: null,
  position: null,
  watchId: null,
  selectedLocation: null,
  currentRoutes: [],
  routeRequestId: 0,
  lastRoutedPosition: null,
  lastRouteRequestAt: 0,
  routeRefreshTimer: null,
  assistantRecognition: null,
  navigating: false,
  assistantCandidate: null,
  favorites: readStoredArray("campus-go-favorites"),
  recent: readStoredArray("campus-go-recent"),
  language: readStoredValue("campus-go-language", "en") === "ta" ? "ta" : "en",
  category: "",
  currentTab: "home",
  nearbyMode: false
};

function readStoredArray(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
  } catch (error) {
    console.warn(`Could not read saved ${key} from this browser.`, error);
    return [];
  }
}

function readStoredValue(key, fallback) {
  try { return localStorage.getItem(key) || fallback; }
  catch (error) {
    console.warn(`Could not read ${key} from this browser.`, error);
    return fallback;
  }
}
function setGpsStatus(status, message) {
  const labels = {
    off: "GPS is off",
    requesting: "Requesting location…",
    active: "Live location active",
    error: "GPS unavailable"
  };
  elements.gpsStatus.className = `gps-status ${status}`;
  elements.gpsStatus.querySelector("span").textContent = labels[status];
  elements.mobileStatus.lastChild.textContent = ` ${labels[status]}`;
  elements.mobileStatus.classList.toggle("active", status === "active");
  if (message) elements.gpsMessage.textContent = message;
}

function setRouteMessage(message) {
  elements.routeDistance.textContent = "--";
  elements.routeDuration.textContent = "--";
  elements.routeArrival.textContent = "--";
  elements.speakDirections.disabled = true;
  elements.alternatesControl.hidden = true;
  if (message) {
    elements.gpsMessage.textContent = message;
    elements.navigationStatus.textContent = message;
  }
}

function pauseNavigationForGpsError(message) {
  if (!state.navigating) return;
  state.navigating = false;
  elements.startNavigation.disabled = !state.selectedLocation ||
    state.selectedLocation.verification !== "officially_verified" ||
    !state.selectedLocation.coordinates;
  elements.stopNavigation.disabled = true;
  elements.navigationStatus.textContent = message;
}

function createMap() {
  if (!window.L) {
    throw new Error("Leaflet did not load. Check your internet connection and reload.");
  }
  const campusCenter = [state.campus.coordinates.latitude, state.campus.coordinates.longitude];
  state.map = L.map("map", { zoomControl: false }).setView(campusCenter, 16);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 20,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(state.map);
  L.control.zoom({ position: "bottomright" }).addTo(state.map);

  const campusIcon = L.divIcon({
    className: "campus-marker-wrapper",
    html: '<span class="campus-marker"><span>⌂</span></span>',
    iconSize: [36, 44],
    iconAnchor: [18, 40],
    popupAnchor: [0, -38]
  });
  state.campusMarker = L.marker(campusCenter, { icon: campusIcon })
    .addTo(state.map)
    .bindPopup("<strong>PSG iTech campus reference</strong><br>Campus reference only — not a building or gate.");

  state.locations.forEach((location) => {
    const coordinates = location.coordinates;
    if (location.verification !== "officially_verified" ||
        !Number.isFinite(coordinates?.latitude) ||
        !Number.isFinite(coordinates?.longitude)) return;
    const marker = L.marker([coordinates.latitude, coordinates.longitude], { icon: campusIcon }).addTo(state.map);
    const popup = document.createElement("strong");
    popup.textContent = location.name;
    marker.bindPopup(popup);
    marker.on("click", () => selectLocation(location));
    state.locationMarkers.push(marker);
  });
}

function persistList(key, values) {
  try {
    localStorage.setItem(key, JSON.stringify(values));
  } catch (error) {
    console.warn(`Could not save ${key} in this browser.`, error);
    elements.navigationStatus.textContent = "Browser storage is unavailable; this preference will not persist.";
  }
}

function renderSavedPlaces() {
  const allLocations = [state.campus, ...state.locations];
  const renderList = (container, ids, emptyText, maximum) => {
    container.replaceChildren();
    const items = ids.slice(0, maximum).map((id) => allLocations.find((item) => item.id === id)).filter(Boolean);
    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "saved-empty";
      empty.textContent = emptyText;
      container.append(empty);
      return;
    }
    items.forEach((location) => {
      const button = document.createElement("button");
      button.className = "saved-place";
      button.type = "button";
      button.textContent = location.name;
      button.addEventListener("click", () => selectLocation(location));
      container.append(button);
    });
  };
  renderList(elements.favouritesList, state.favorites, "Save places for quick access.", 8);
  renderList(elements.recentList, state.recent, "Your selected places will appear here.", 5);
  elements.favouriteCount.textContent = `${state.favorites.length} saved`;
  elements.recentCount.textContent = `${state.recent.length} places`;
}

function toggleFavourite(location) {
  const index = state.favorites.indexOf(location.id);
  if (index >= 0) state.favorites.splice(index, 1);
  else state.favorites.unshift(location.id);
  state.favorites = state.favorites.slice(0, 30);
  persistList("campus-go-favorites", state.favorites);
  renderSavedPlaces();
  renderLocations(elements.search.value);
}

function populateCategories() {
  const categories = [...new Set(state.locations.map((location) => location.category))].sort();
  categories.forEach((category) => {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category;
    elements.categoryFilter.append(option);
  });
}

function renderLocations(query = "") {
  const queryTerms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const campusOption = { ...state.campus, isCampusReference: true };
  const matches = [campusOption, ...state.locations].filter((location) => {
    const searchableText = `${location.name} ${location.category} ${location.description || ""} ${(location.aliases || []).join(" ")}`.toLocaleLowerCase();
    return (!state.category || location.category === state.category) &&
      queryTerms.every((term) => searchableText.includes(term));
  });
  if (state.nearbyMode && state.position) {
    matches.sort((first, second) => {
      const firstDistance = first.coordinates && first.verification === "officially_verified"
        ? haversineMeters(state.position, first.coordinates) : Number.POSITIVE_INFINITY;
      const secondDistance = second.coordinates && second.verification === "officially_verified"
        ? haversineMeters(state.position, second.coordinates) : Number.POSITIVE_INFINITY;
      return firstDistance - secondDistance;
    });
  }
  elements.locationList.replaceChildren();

  if (matches.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-search";
    empty.textContent = "No campus places match that search.";
    elements.locationList.append(empty);
    return;
  }

  matches.forEach((location) => {
    const verified = location.verification === "officially_verified";
    const campusReference = location.isCampusReference === true;
    const row = document.createElement("div");
    row.className = "location-option";
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", location.name);
    row.dataset.selected = String(state.selectedLocation?.id === location.id);
    const selectButton = document.createElement("button");
    selectButton.className = "location-select";
    selectButton.type = "button";
    const icon = document.createElement("span");
    icon.className = `location-option-icon ${verified || campusReference ? "is-verified" : ""}`;
    icon.textContent = location.isCampusReference ? "⌂" : location.category.charAt(0);
    const copy = document.createElement("span");
    copy.className = "location-option-copy";
    const name = document.createElement("strong");
    name.textContent = location.name;
    const category = document.createElement("small");
    const showDistance = state.nearbyMode && state.position &&
      location.verification === "officially_verified" && location.coordinates;
    category.textContent = showDistance
      ? `${location.category} · ${formatDistance(haversineMeters(state.position, location.coordinates) / 1000)} straight-line`
      : location.category;
    copy.append(name, category);
    const favorite = document.createElement("button");
    favorite.className = "favorite-toggle";
    favorite.type = "button";
    favorite.setAttribute("aria-label", state.favorites.includes(location.id) ? `Remove ${location.name} from favourites` : `Add ${location.name} to favourites`);
    favorite.setAttribute("aria-pressed", String(state.favorites.includes(location.id)));
    favorite.textContent = state.favorites.includes(location.id) ? "★" : "☆";
    favorite.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleFavourite(location);
    });
    const badge = document.createElement("span");
    const badgeState = campusReference ? "provided" : verified ? "verified" : "unverified";
    badge.className = `location-badge ${badgeState}`;
    badge.textContent = campusReference ? "provided" : verified ? "verified" : "verify";
    selectButton.append(icon, copy, badge);
    selectButton.addEventListener("click", () => selectLocation(location));
    row.append(selectButton, favorite);
    elements.locationList.append(row);
  });
}

function selectLocation(location) {
  state.routeRequestId += 1;
  window.clearTimeout(state.routeRefreshTimer);
  clearRouteLayers();
  state.currentRoutes = [];
  state.selectedLocation = location;
  state.navigating = false;
  elements.stopNavigation.disabled = true;
  elements.recalculateRoute.disabled = true;
  elements.navigationStatus.textContent = location.description || "Destination selected.";
  state.recent = [location.id, ...state.recent.filter((id) => id !== location.id)].slice(0, 10);
  persistList("campus-go-recent", state.recent);
  renderSavedPlaces();
  elements.search.value = "";
  renderLocations();
  const isCampusReference = location.id === state.campus.id;
  const canRoute = isCampusReference || location.verification === "officially_verified";
  elements.startNavigation.disabled = !canRoute || isCampusReference || !location.coordinates;
  elements.routeDestination.replaceChildren();
  const pin = document.createElement("span");
  pin.className = "destination-pin";
  const name = document.createElement("span");
  name.textContent = location.name;
  elements.routeDestination.append(pin, name);

  if (!canRoute || !location.coordinates) {
    clearRouteLayers();
    state.currentRoutes = [];
    setRouteMessage(`${location.name} needs official coordinate verification before routing.`);
    elements.navigationStatus.textContent = `${location.description || location.name} Coordinates have not been verified, so routing is unavailable.`;
    return;
  }
  if (isCampusReference) {
    setRouteMessage("The campus reference point is not a routable building or visitor destination.");
    elements.navigationStatus.textContent = "This campus-level reference is not a destination.";
    return;
  }
  if (state.map && location.coordinates) state.map.setView([location.coordinates.latitude, location.coordinates.longitude], 18, { animate: true });
  setRouteMessage("Destination selected. Start navigation to request a mapped walking route.");
}

function clearRouteLayers() {
  state.routeLayers.forEach((layer) => state.map.removeLayer(layer));
  state.routeLayers = [];
}

function decodePolyline(encoded, precision = 6) {
  const coordinates = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;
  const factor = 10 ** precision;

  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let byte;
    do {
      if (index >= encoded.length) throw new Error("Invalid route geometry.");
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    latitude += result & 1 ? ~(result >> 1) : result >> 1;

    result = 0;
    shift = 0;
    do {
      if (index >= encoded.length) throw new Error("Invalid route geometry.");
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    longitude += result & 1 ? ~(result >> 1) : result >> 1;
    coordinates.push([latitude / factor, longitude / factor]);
  }
  return coordinates;
}

function routeToLatLngs(route) {
  const shape = route?.trip?.legs?.[0]?.shape;
  if (typeof shape !== "string" || shape.length === 0) {
    throw new Error("The routing service returned no pedestrian path.");
  }
  return decodePolyline(shape);
}

function formatDistance(kilometers) {
  if (!Number.isFinite(kilometers)) return "--";
  return kilometers < 1
    ? `${Math.max(1, Math.round(kilometers * 1000 / 10) * 10)} m`
    : `${kilometers.toFixed(1)} km`;
}

function formatDuration(seconds) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes ? `${hours} hr ${remainingMinutes} min` : `${hours} hr`;
}

function getRouteOptions(payload) {
  const primary = payload?.trip ? { trip: payload.trip } : null;
  const alternatives = Array.isArray(payload?.alternates)
    ? payload.alternates.map((item) => item.trip ? item : { trip: item })
    : [];
  return [primary, ...alternatives]
    .filter((route) => route?.trip?.legs?.[0]?.shape)
    .sort((first, second) =>
      (first.trip.summary?.length ?? Number.POSITIVE_INFINITY) -
      (second.trip.summary?.length ?? Number.POSITIVE_INFINITY));
}

function showRoutes(routes) {
  clearRouteLayers();
  state.currentRoutes = routes;
  const selectedIndex = Number(elements.routeChoice.value || 0);
  const selected = routes[selectedIndex] || routes[0];
  const bounds = [];
  routes.forEach((route, index) => {
    const points = routeToLatLngs(route);
    bounds.push(...points);
    const selectedRoute = index === selectedIndex;
    const line = L.polyline(points, {
      color: selectedRoute ? "#6554d9" : "#9b94e4",
      weight: selectedRoute ? 6 : 4,
      opacity: selectedRoute ? 0.88 : 0.4,
      dashArray: selectedRoute ? null : "8 9",
      lineCap: "round",
      lineJoin: "round"
    }).addTo(state.map);
    state.routeLayers.push(line);
  });

  const summary = selected.trip.summary;
  if (!summary || !Number.isFinite(summary.length) || !Number.isFinite(summary.time)) {
    throw new Error("The routing service returned incomplete walking directions.");
  }
  elements.routeDistance.textContent = formatDistance(summary.length);
  elements.routeDuration.textContent = formatDuration(summary.time);
  const arrival = new Date(Date.now() + summary.time * 1000);
  elements.routeArrival.textContent = arrival.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  elements.speakDirections.disabled = false;
  elements.recalculateRoute.disabled = false;
  elements.stopNavigation.disabled = !state.navigating;
  elements.alternatesControl.hidden = routes.length < 2;
  elements.routeChoice.replaceChildren();
  routes.forEach((route, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = `Route ${index + 1} · ${formatDistance(route.trip.summary.length)}`;
    elements.routeChoice.append(option);
  });
  elements.routeChoice.value = String(selectedIndex < routes.length ? selectedIndex : 0);
  const extent = L.latLngBounds([state.position.latitude, state.position.longitude], selectedLocationCoords());
  if (bounds.length > 0) extent.extend(bounds);
  state.map.fitBounds(extent.pad(0.18), { maxZoom: 18 });

  const maneuvers = selected.trip.legs[0].maneuvers || [];
  const nextInstruction = maneuvers.find((maneuver) => maneuver.instruction)?.instruction;
  elements.gpsMessage.textContent = nextInstruction
    ? `Walking route ready · ${nextInstruction}`
    : `Mapped walking route ready to ${state.selectedLocation.name}.`;
  elements.navigationStatus.textContent = state.navigating
    ? `Navigation active · ${nextInstruction || `Continue walking to ${state.selectedLocation.name}.`}`
    : `Route ready to ${state.selectedLocation.name}. Press Start Navigation to begin.`;
}

function selectedLocationCoords() {
  const coordinates = state.selectedLocation.coordinates;
  return [coordinates.latitude, coordinates.longitude];
}

async function requestWalkingRoutes() {
  if (!state.position || !state.selectedLocation?.coordinates || state.selectedLocation.id === state.campus.id) return;
  const requestId = ++state.routeRequestId;
  const originPosition = { ...state.position };
  state.lastRouteRequestAt = Date.now();
  state.lastRoutedPosition = originPosition;
  elements.gpsMessage.textContent = "Finding a mapped pedestrian route…";
  elements.navigationStatus.textContent = "Requesting pedestrian directions from the routing service…";
  elements.speakDirections.disabled = true;
  const body = {
    locations: [
      { lat: originPosition.latitude, lon: originPosition.longitude, type: "break" },
      {
        lat: state.selectedLocation.coordinates.latitude,
        lon: state.selectedLocation.coordinates.longitude,
        type: "break"
      }
    ],
    costing: "pedestrian",
    units: "kilometers",
    alternates: 2,
    directions_options: { units: "kilometers" }
  };

  try {
    const url = `${ROUTING_ENDPOINT}?json=${encodeURIComponent(JSON.stringify(body))}`;
    const response = await fetch(url, { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`Walking route service returned HTTP ${response.status}.`);
    const payload = await response.json();
    if (requestId !== state.routeRequestId) return;
    const routes = getRouteOptions(payload);
    if (routes.length === 0) {
      throw new Error(payload?.error || "No mapped pedestrian route is available for this location.");
    }
    showRoutes(routes);
  } catch (error) {
    if (requestId !== state.routeRequestId) return;
    clearRouteLayers();
    state.currentRoutes = [];
    setRouteMessage(`${error.message} No straight-line fallback is shown.`);
    elements.navigationStatus.textContent = `${error.message} Indoor routing is unavailable; only mapped outdoor pedestrian routes can be shown.`;
  }
}

function haversineMeters(first, second) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const latitudeDifference = radians(second.latitude - first.latitude);
  const longitudeDifference = radians(second.longitude - first.longitude);
  const a = Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(first.latitude)) * Math.cos(radians(second.latitude)) *
    Math.sin(longitudeDifference / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function maybeRefreshRoute() {
  if (!state.navigating || !state.selectedLocation?.coordinates || !state.position) return;
  if (!state.lastRoutedPosition) {
    requestWalkingRoutes();
    return;
  }
  if (!state.lastRoutedPosition ||
      haversineMeters(state.lastRoutedPosition, state.position) >= ROUTE_REFRESH_DISTANCE_METERS) {
    const remaining = ROUTE_REFRESH_INTERVAL_MS - (Date.now() - state.lastRouteRequestAt);
    if (remaining <= 0) {
      requestWalkingRoutes();
      return;
    }
    window.clearTimeout(state.routeRefreshTimer);
    state.routeRefreshTimer = window.setTimeout(() => {
      if (state.position && state.lastRoutedPosition &&
          haversineMeters(state.lastRoutedPosition, state.position) >= ROUTE_REFRESH_DISTANCE_METERS) {
        requestWalkingRoutes();
      }
    }, remaining);
  }
}

function handlePosition(position) {
  const { latitude, longitude, accuracy } = position.coords;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !Number.isFinite(accuracy)) {
    setGpsStatus("error", "GPS returned invalid coordinates. Please try again.");
    return;
  }
  state.position = { latitude, longitude, accuracy };
  elements.latitude.textContent = latitude.toFixed(6);
  elements.longitude.textContent = longitude.toFixed(6);
  elements.accuracy.textContent = `±${Math.round(accuracy)} m`;

  const positionLatLng = [latitude, longitude];
  if (!state.userMarker) {
    const userIcon = L.divIcon({
      className: "user-marker-wrapper",
      html: '<span class="user-marker"><span></span></span>',
      iconSize: [24, 24],
      iconAnchor: [12, 12]
    });
    state.userMarker = L.marker(positionLatLng, { icon: userIcon, zIndexOffset: 1000 })
      .addTo(state.map)
      .bindPopup("<strong>Your live location</strong>");
    state.accuracyCircle = L.circle(positionLatLng, {
      radius: accuracy,
      color: "#3787f6",
      fillColor: "#3787f6",
      fillOpacity: 0.1,
      weight: 1
    }).addTo(state.map);
    state.map.setView(positionLatLng, Math.max(state.map.getZoom(), 16));
  } else {
    state.userMarker.setLatLng(positionLatLng);
    state.accuracyCircle.setLatLng(positionLatLng).setRadius(accuracy);
  }
  setGpsStatus("active", "Your live location is updating. GPS is never simulated.");
  if (state.nearbyMode) renderLocations(elements.search.value);
  maybeRefreshRoute();
}

function startNavigation() {
  const destination = state.selectedLocation;
  if (!destination) {
    elements.navigationStatus.textContent = "Select a destination before starting navigation.";
    return;
  }
  if (!destination.coordinates || destination.verification !== "officially_verified") {
    elements.navigationStatus.textContent = `${destination.name} cannot be routed until its coordinates are verified. No indoor route is available.`;
    return;
  }
  state.navigating = true;
  state.lastRoutedPosition = null;
  state.lastRouteRequestAt = 0;
  elements.startNavigation.disabled = true;
  elements.stopNavigation.disabled = false;
  if (!state.position) {
    elements.navigationStatus.textContent = "Starting live GPS first. Allow location access to request a walking route.";
    startTracking();
    return;
  }
  requestWalkingRoutes();
}

function stopNavigation() {
  state.navigating = false;
  state.routeRequestId += 1;
  window.clearTimeout(state.routeRefreshTimer);
  clearRouteLayers();
  state.currentRoutes = [];
  state.lastRoutedPosition = null;
  elements.startNavigation.disabled = !state.selectedLocation ||
    state.selectedLocation.id === state.campus.id ||
    state.selectedLocation.verification !== "officially_verified" ||
    !state.selectedLocation.coordinates;
  elements.stopNavigation.disabled = true;
  elements.recalculateRoute.disabled = true;
  elements.speakDirections.disabled = true;
  elements.routeDistance.textContent = "--";
  elements.routeDuration.textContent = "--";
  elements.routeArrival.textContent = "--";
  elements.navigationStatus.textContent = "Navigation stopped. Live GPS tracking can continue.";
}

function recalculateRoute() {
  if (!state.selectedLocation) {
    elements.navigationStatus.textContent = "Choose a destination first.";
    return;
  }
  if (!state.position) {
    elements.navigationStatus.textContent = "Start GPS tracking before recalculating the route.";
    return;
  }
  if (!state.selectedLocation.coordinates || state.selectedLocation.verification !== "officially_verified") {
    elements.navigationStatus.textContent = "This place has no verified coordinates, so a route cannot be calculated.";
    return;
  }
  requestWalkingRoutes();
}

function handlePositionError(error) {
  const messages = {
    1: "Location permission was denied. Allow location access in your browser settings, then try again.",
    2: "Your position could not be determined. Check that device location services are enabled.",
    3: "GPS timed out. Move to a place with a clearer signal and try again."
  };
  const message = messages[error.code] || `GPS error: ${error.message || "unknown location error"}`;
  setGpsStatus("error", message);
  elements.startTracking.disabled = false;
  elements.stopTracking.disabled = true;
  pauseNavigationForGpsError(message);
  if (state.watchId !== null) {
    navigator.geolocation.clearWatch(state.watchId);
    state.watchId = null;
  }
}

function startTracking() {
  if (!navigator.geolocation) {
    const message = "This browser does not support GPS location.";
    setGpsStatus("error", message);
    pauseNavigationForGpsError(message);
    return;
  }
  if (!window.isSecureContext) {
    const message = "GPS requires HTTPS or localhost. Open this app from a local web server.";
    setGpsStatus("error", message);
    pauseNavigationForGpsError(message);
    return;
  }
  if (state.watchId !== null) return;

  setGpsStatus("requesting", "Waiting for your GPS location. Your browser may ask for permission.");
  elements.startTracking.disabled = true;
  elements.stopTracking.disabled = false;
  try {
    state.watchId = navigator.geolocation.watchPosition(
      handlePosition,
      handlePositionError,
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 }
    );
  } catch (error) {
    state.watchId = null;
    elements.startTracking.disabled = false;
    elements.stopTracking.disabled = true;
    setGpsStatus("error", `Could not start GPS tracking: ${error.message}`);
    pauseNavigationForGpsError(`Could not start GPS tracking: ${error.message}`);
  }
}

function stopTracking() {
  if (state.watchId !== null) {
    navigator.geolocation.clearWatch(state.watchId);
    state.watchId = null;
  }
  window.clearTimeout(state.routeRefreshTimer);
  state.routeRequestId += 1;
  elements.startTracking.disabled = false;
  elements.stopTracking.disabled = true;
  if (state.navigating) {
    state.navigating = false;
    elements.startNavigation.disabled = false;
    elements.stopNavigation.disabled = true;
    elements.navigationStatus.textContent = "GPS tracking stopped; navigation is paused. Start navigation again to resume updates.";
  }
  if (state.position) {
    setGpsStatus("off", "GPS tracking stopped. The last location is retained on the map.");
  } else {
    setGpsStatus("off", "Allow location access to see your position on the map.");
  }
}

function recenterToUser() {
  if (!state.position) {
    setGpsStatus("off", "Requesting your current location. Allow GPS access when prompted.");
    startTracking();
    return;
  }
  state.map.setView([state.position.latitude, state.position.longitude], 18, { animate: true });
  state.userMarker?.openPopup();
}

function setupVoiceSearch() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    elements.voiceSearch.title = "Voice search is not supported in this browser";
    elements.voiceSearch.addEventListener("click", () => setAssistantMessage("Voice search is not supported in this browser. Type your request below."));
    elements.assistantMic.addEventListener("click", () => setAssistantMessage("Voice recognition is not supported here. Use the text box instead."));
    return;
  }
  state.assistantRecognition = new SpeechRecognition();
  state.assistantRecognition.lang = state.language === "ta" ? "ta-IN" : "en-IN";
  state.assistantRecognition.interimResults = false;
  state.assistantRecognition.maxAlternatives = 1;
  state.assistantRecognition.addEventListener("start", () => {
    elements.voiceSearch.classList.add("listening");
    elements.assistantMic.classList.add("listening");
    setAssistantMessage(state.language === "ta" ? "கேட்கிறேன்… பேசுங்கள்." : "Listening… say a campus place.");
  });
  state.assistantRecognition.addEventListener("end", () => {
    elements.voiceSearch.classList.remove("listening");
    elements.assistantMic.classList.remove("listening");
  });
  state.assistantRecognition.addEventListener("error", (event) => {
    elements.voiceSearch.classList.remove("listening");
    elements.assistantMic.classList.remove("listening");
    const message = event.error === "not-allowed"
      ? "Microphone permission was denied. Allow microphone access or type your request."
      : `Voice recognition unavailable (${event.error}). Type your request instead.`;
    setAssistantMessage(message);
  });
  state.assistantRecognition.addEventListener("result", (event) => {
    const transcript = event.results[0][0].transcript;
    elements.assistantTranscript.textContent = `Recognized: ${transcript}`;
    elements.assistantInput.value = transcript;
    elements.search.value = transcript;
    renderLocations(transcript);
    handleAssistantQuery(transcript);
  });
  const startListening = () => {
    state.assistantRecognition.lang = state.language === "ta" ? "ta-IN" : "en-IN";
    try { state.assistantRecognition.start(); }
    catch (error) { setAssistantMessage(`Could not start voice recognition: ${error.message}`); }
  };
  elements.voiceSearch.addEventListener("click", startListening);
  elements.assistantMic.addEventListener("click", startListening);
}

function setAssistantMessage(message) {
  elements.assistantResponse.textContent = message;
}

function findLocationForQuery(query) {
  const normalized = query.toLocaleLowerCase().replace(/[.,?!]/g, " ").replace(/\s+/g, " ").trim();
  if (/(கேன்டீன்|கேண்டீன்|canteen|food court)/i.test(normalized)) return state.locations.find((item) => item.id === "canteen");
  if (/(லைப்ரரி|நூலகம்|library)/i.test(normalized)) return state.locations.find((item) => item.id === "library");
  if (/(boys hostel|boy hostel|ஆண்கள் விடுதி)/i.test(normalized)) return state.locations.find((item) => item.id === "boys-hostel");
  if (/(girls hostel|girl hostel|பெண்கள் விடுதி)/i.test(normalized)) return state.locations.find((item) => item.id === "girls-hostel");
  if (/(medical centre|medical center|மருத்துவ மையம்)/i.test(normalized)) return state.locations.find((item) => item.id === "medical-centre");
  return state.locations.find((location) => {
    const terms = [location.name, ...(location.aliases || [])].map((term) => term.toLocaleLowerCase());
    return terms.some((term) => normalized.includes(term) || term.includes(normalized));
  });
}

function handleAssistantQuery(query) {
  const normalized = query.toLocaleLowerCase();
  const tamil = state.language === "ta";
  if (/(where am i|my location|எங்கே இருக்கிறேன்|நான் எங்கே)/i.test(normalized)) {
    if (!state.position) {
      setAssistantMessage(tamil ? "உங்கள் இருப்பிடத்தைப் பார்க்க முதலில் GPS tracking-ஐ தொடங்கவும்." : "Start GPS tracking to see your current position.");
      return;
    }
    setAssistantMessage(tamil
      ? `உங்கள் GPS இடம் ${state.position.latitude.toFixed(5)}, ${state.position.longitude.toFixed(5)}. துல்லியம் சுமார் ${Math.round(state.position.accuracy)} மீட்டர்.`
      : `Your live GPS position is ${state.position.latitude.toFixed(5)}, ${state.position.longitude.toFixed(5)} (accuracy ±${Math.round(state.position.accuracy)} m).`);
    recenterToUser();
    return;
  }
  const destination = findLocationForQuery(query);
  if (!destination) {
    setAssistantMessage(tamil
      ? "அந்த இடம் பட்டியலில் இல்லை. வேறு பெயரை முயற்சிக்கவும் அல்லது தேடல் பெட்டியைப் பயன்படுத்தவும்."
      : "I couldn’t match that to a listed place. Try a block, hostel, library, canteen, or use search.");
    elements.assistantNavigate.hidden = true;
    return;
  }
  state.assistantCandidate = destination;
  selectLocation(destination);
  elements.assistantNavigate.hidden = destination.verification !== "officially_verified" || !destination.coordinates;
  const canNavigate = destination.verification === "officially_verified" && destination.coordinates;
  setAssistantMessage(tamil
    ? canNavigate
      ? `${destination.name} தேர்ந்தெடுக்கப்பட்டது. GPS வழிசெலுத்தலைத் தொடங்க கீழே உறுதிசெய்யவும்.`
      : `${destination.name} பட்டியலில் உள்ளது; ஆனால் அதன் GPS ஆயத்தொகுப்புகள் சரிபார்க்கப்படவில்லை. நிர்வாகி சரியான இடத்தை உறுதிப்படுத்தும் வரை வழிகாட்ட முடியாது.`
    : canNavigate
      ? `${destination.name} is selected. Confirm below to start GPS navigation.`
      : `${destination.name} is listed, but verified coordinates are not available. I can’t show a route until an administrator confirms its location.`);
  if (/(how far|distance|எவ்வளவு தூரம்)/i.test(normalized)) {
    if (!state.position) {
      setAssistantMessage(tamil
        ? "உங்கள் இருப்பிடத்திலிருந்து தூரத்தைக் கணக்கிட முதலில் நேரடி GPS-ஐத் தொடங்கவும்."
        : "Start live GPS tracking to calculate distance from your current position.");
    } else if (destination.coordinates && destination.verification === "officially_verified") {
      const distance = formatDistance(haversineMeters(state.position, destination.coordinates) / 1000);
      setAssistantMessage(tamil
        ? `${destination.name} வரை நேர்கோட்டுத் தூரம்: ${distance}. நடைப்பாதைத் தூரத்திற்கு வரைபட வழி தேவை.`
        : `Straight-line distance to ${destination.name}: ${distance}. Walking-route distance requires a mapped route.`);
    } else {
      setAssistantMessage(tamil
        ? `${destination.name} வரை தூரத்தைக் கணக்கிட முடியாது; அதன் GPS ஆயத்தொகுப்புகள் சரிபார்க்கப்படவில்லை.`
        : `I can’t calculate distance to ${destination.name} because its coordinates are not verified.`);
    }
  }
}

function speakDirections() {
  if (!state.currentRoutes.length || !window.speechSynthesis) {
    setAssistantMessage("Text-to-speech is not available in this browser.");
    return;
  }
  const routeIndex = Number(elements.routeChoice.value || 0);
  const route = state.currentRoutes[routeIndex] || state.currentRoutes[0];
  const maneuvers = route.trip.legs[0].maneuvers || [];
  const instructions = maneuvers.map((maneuver) => maneuver.instruction).filter(Boolean);
  const routeSummary = `Walk ${formatDistance(route.trip.summary.length)} to ${state.selectedLocation.name}.`;
  const utterance = new SpeechSynthesisUtterance([routeSummary, ...instructions].join(" "));
  utterance.lang = state.language === "ta" ? "ta-IN" : "en-IN";
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}

function showNearbyLocations() {
  state.nearbyMode = true;
  elements.search.value = "";
  state.category = "";
  elements.categoryFilter.value = "";
  const verified = state.locations.filter((location) =>
    location.verification === "officially_verified" &&
    Number.isFinite(location.coordinates?.latitude) &&
    Number.isFinite(location.coordinates?.longitude));
  if (!verified.length) {
    elements.locationList.replaceChildren();
    const empty = document.createElement("p");
    empty.className = "empty-search";
    empty.textContent = "Nearby sorting is unavailable until campus locations have verified coordinates.";
    elements.locationList.append(empty);
    setAssistantMessage("No campus locations have verified coordinates for nearby sorting yet.");
    return;
  }
  if (!state.position) {
    setGpsStatus("off", "Allow location access to sort verified places by distance.");
    startTracking();
    return;
  }
  renderLocations();
  setAssistantMessage("Verified locations are sorted by distance from your live GPS position.");
}

function setTheme() {
  const enabled = document.body.classList.toggle("dark-mode");
  document.getElementById("theme-toggle").setAttribute("aria-pressed", String(enabled));
  document.getElementById("theme-toggle").textContent = enabled ? "Light mode" : "Dark mode";
  try { localStorage.setItem("campus-go-theme", enabled ? "dark" : "light"); }
  catch (error) { console.warn("Could not save theme preference.", error); }
}

function applyLanguage() {
  const tamil = state.language === "ta";
  document.documentElement.lang = tamil ? "ta" : "en";
  document.getElementById("language-toggle").textContent = tamil ? "English" : "தமிழ்";
  document.querySelector(".welcome h1").innerHTML = tamil
    ? 'வழி தேடுங்கள்<br /><span>எளிதாக.</span>'
    : 'Find your<br /><span>way around.</span>';
  document.querySelector(".welcome-copy").textContent = tamil
    ? "PSG iTech வளாகத்தில் நேரடி GPS மற்றும் நடை வழிகாட்டுதல்."
    : "Live GPS and walking directions around PSG iTech.";
  document.getElementById("destination-heading").textContent = tamil ? "எங்கே செல்ல வேண்டும்?" : "Where to?";
  elements.search.placeholder = tamil ? "வளாக இடத்தைத் தேடுங்கள்" : "Search campus places";
  document.querySelector(".filter-label").textContent = tamil ? "வகையின்படி வடிகட்டு" : "Filter by category";
  document.querySelector(".gps-title h2").textContent = tamil ? "உங்கள் நேரடி இருப்பிடம்" : "Your live location";
  document.querySelector("#route-heading").textContent = tamil ? "உங்கள் பாதை" : "Your route";
  document.querySelector("#assistant-heading").textContent = tamil ? "Campus Go உதவியாளர்" : "Campus Go Assistant";
  elements.assistantInput.placeholder = tamil ? "உதா. நூலகம் எங்கே?" : "e.g. Where is the library?";
  const labels = tamil ? ["முகப்பு", "ஆராயுங்கள்", "வழிசெல்", "உதவியாளர்", "சுயவிவரம்"] : ["Home", "Explore", "Navigate", "Assistant", "Profile"];
  document.querySelectorAll(".bottom-nav-item span").forEach((item, index) => { item.textContent = labels[index]; });
  document.getElementById("open-assistant").textContent = tamil ? "உதவியாளரிடம் கேளுங்கள்" : "Ask Assistant";
  document.getElementById("explore-campus").textContent = tamil ? "வளாகத்தை ஆராயுங்கள்" : "Explore campus";
  try { localStorage.setItem("campus-go-language", state.language); }
  catch (error) { console.warn("Could not save language preference.", error); }
}

function activateTab(tab, updateHistory = true) {
  state.currentTab = tab;
  document.querySelectorAll(".bottom-nav-item").forEach((item) => {
    const active = item.dataset.tab === tab;
    item.classList.toggle("active", active);
    item.setAttribute("aria-pressed", String(active));
  });
  if (updateHistory) history.pushState({ campusTab: tab }, "", `#${tab}`);
  const destinations = {
    home: document.querySelector(".welcome"),
    explore: document.querySelector(".search-section"),
    navigate: document.querySelector(".route-card"),
    assistant: document.getElementById("assistant-card"),
    profile: null
  };
  if (tab === "profile") {
    if (!elements.profileDialog.open) elements.profileDialog.showModal();
    return;
  }
  if (tab === "assistant") elements.assistantInput.focus({ preventScroll: true });
  destinations[tab]?.scrollIntoView({ behavior: "smooth", block: "start" });
  if (tab === "home") window.setTimeout(() => state.map.invalidateSize(), 200);
}

async function initialize() {
  try {
    let data = window.CAMPUS_LOCATION_DATA;
    if (!data) {
      const response = await fetch("campus-locations.json");
      if (!response.ok) throw new Error(`Could not load campus locations (HTTP ${response.status}).`);
      data = await response.json();
    }
    if (!data.campus?.coordinates || !Array.isArray(data.locations)) {
      throw new Error("Campus location data is incomplete or invalid.");
    }
    state.campus = data.campus;
    state.locations = data.locations;
    populateCategories();
    renderSavedPlaces();
    createMap();
    renderLocations();
    if (readStoredValue("campus-go-theme", "light") === "dark") document.body.classList.add("dark-mode");
    document.getElementById("theme-toggle").setAttribute("aria-pressed", String(document.body.classList.contains("dark-mode")));
    document.getElementById("theme-toggle").textContent = document.body.classList.contains("dark-mode") ? "Light mode" : "Dark mode";
    applyLanguage();
    elements.search.addEventListener("input", () => {
      state.nearbyMode = false;
      renderLocations(elements.search.value);
    });
    elements.categoryFilter.addEventListener("change", () => {
      state.category = elements.categoryFilter.value;
      state.nearbyMode = false;
      renderLocations(elements.search.value);
    });
    document.getElementById("nearby-locations").addEventListener("click", showNearbyLocations);
    elements.startTracking.addEventListener("click", startTracking);
    elements.stopTracking.addEventListener("click", stopTracking);
    elements.recenter.addEventListener("click", recenterToUser);
    elements.startNavigation.addEventListener("click", startNavigation);
    elements.stopNavigation.addEventListener("click", stopNavigation);
    elements.recalculateRoute.addEventListener("click", recalculateRoute);
    elements.routeChoice.addEventListener("change", () => {
      if (state.currentRoutes.length) showRoutes(state.currentRoutes);
    });
    elements.speakDirections.addEventListener("click", speakDirections);
    elements.assistantNavigate.addEventListener("click", () => {
      if (!state.assistantCandidate) return;
      startNavigation();
      elements.assistantNavigate.hidden = true;
    });
    document.getElementById("assistant-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const query = elements.assistantInput.value.trim();
      elements.assistantTranscript.textContent = query ? `You asked: ${query}` : "Enter a place or ask a question.";
      if (query) handleAssistantQuery(query);
    });
    document.getElementById("stop-speaking").addEventListener("click", () => {
      if (window.speechSynthesis) window.speechSynthesis.cancel();
      setAssistantMessage("Speech stopped.");
    });
    document.getElementById("help-button").addEventListener("click", () => elements.dialog.showModal());
    document.querySelectorAll(".bottom-nav-item").forEach((button) => {
      button.addEventListener("click", () => activateTab(button.dataset.tab));
    });
    document.getElementById("nav-locations").addEventListener("click", () => elements.search.focus({ preventScroll: true }));
    document.getElementById("nav-navigation").addEventListener("click", () => {
      if (state.selectedLocation) elements.navigationStatus.textContent = `Ready to navigate to ${state.selectedLocation.name}.`;
    });
    document.getElementById("open-assistant").addEventListener("click", () => activateTab("assistant"));
    document.getElementById("explore-campus").addEventListener("click", () => activateTab("explore"));
    document.getElementById("theme-toggle").addEventListener("click", setTheme);
    document.getElementById("profile-theme").addEventListener("click", setTheme);
    const switchLanguage = () => {
      state.language = state.language === "en" ? "ta" : "en";
      if (state.assistantRecognition) state.assistantRecognition.lang = state.language === "ta" ? "ta-IN" : "en-IN";
      applyLanguage();
    };
    document.getElementById("language-toggle").addEventListener("click", switchLanguage);
    document.getElementById("profile-language").addEventListener("click", switchLanguage);
    document.getElementById("back-button").addEventListener("click", () => {
      if (history.state?.campusTab && history.state.campusTab !== "home") history.back();
      else activateTab("home");
    });
    window.addEventListener("popstate", (event) => activateTab(event.state?.campusTab || "home", false));
    state.campusMarker.on("click", () => selectLocation({ ...state.campus, isCampusReference: true }));
    setupVoiceSearch();
    window.addEventListener("resize", () => state.map.invalidateSize());
  } catch (error) {
    document.body.innerHTML = `<main class="startup-error"><h1>CAMPUS GO couldn’t start</h1><p>${error.message}</p><p>Serve the project from localhost and check your internet connection for the map library.</p></main>`;
    console.error(error);
  }
}

initialize();