(() => {
  const BD_DEFAULT_CENTER = [24.31425, 88.341064];
  const BD_DEFAULT_ZOOM = 7;

  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text == null ? "" : String(text);
    return div.innerHTML;
  }

  function debounce(fn, delay) {
    let timer = null;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    };
  }

  function initLocationPicker(root) {
    const mode = root.dataset.mode || "listing";
    const apiDivisions = root.dataset.apiDivisions;
    const apiDistrictsTpl = root.dataset.apiDistricts;
    const apiUpazilasTpl = root.dataset.apiUpazilas;
    const apiSearch = root.dataset.apiSearch;
    const apiReverse = root.dataset.apiReverse;
    const displayMode = mode === "display";

    const divSelect = root.querySelector("[data-bd-division]");
    const distSelect = root.querySelector("[data-bd-district]");
    const upazilaSelect = root.querySelector("[data-bd-upazila]");
    const addAreaBtn = root.querySelector("[data-bd-add-area]");
    const pillsContainer = root.querySelector("[data-bd-pills]");
    const searchInput = root.querySelector("[data-bd-search]");
    const resultsBox = root.querySelector("[data-bd-results]");
    const mapContainer = root.querySelector("[data-bd-map]");
    const coordReadout = root.querySelector("[data-bd-coord-readout]");
    const summaryBox = root.querySelector("[data-bd-summary]");
    const errorBanner = root.querySelector("[data-bd-error]");

    // Bound form inputs
    const serviceAreaInput = root.dataset.serviceAreaId
      ? document.getElementById(root.dataset.serviceAreaId)
      : null;
    const latInput = root.dataset.latId ? document.getElementById(root.dataset.latId) : null;
    const lonInput = root.dataset.lonId ? document.getElementById(root.dataset.lonId) : null;

    const addressInput = root.dataset.addressId ? document.getElementById(root.dataset.addressId) : null;
    const cityInput = root.dataset.cityId ? document.getElementById(root.dataset.cityId) : null;
    const countryInput = root.dataset.countryId ? document.getElementById(root.dataset.countryId) : null;

    if (mode === "listing" && countryInput && !countryInput.value.trim()) {
      countryInput.value = "Bangladesh";
    }

    function showError(msg) {
      if (!errorBanner) return;
      if (msg) {
        errorBanner.textContent = msg;
        errorBanner.classList.add("is-visible");
      } else {
        errorBanner.textContent = "";
        errorBanner.classList.remove("is-visible");
      }
    }

    // --- Listing Mode: Selected Location Summary Card ---
    let summaryState = {
      address: addressInput ? addressInput.value.trim() : "",
      upazila: "",
      district: cityInput ? cityInput.value.trim() : "",
      country: (countryInput && countryInput.value.trim()) || "Bangladesh",
    };

    function renderListingSummary() {
      if (mode !== "listing" || !summaryBox) return;
      const hasLocation = Boolean(summaryState.address && summaryState.district);
      if (divSelect) {
        divSelect.required = !hasLocation;
      }
      if (!hasLocation) {
        summaryBox.classList.add("is-empty");
        summaryBox.innerHTML = `
          <div class="bd-location-summary-title">Selected Location Summary *</div>
          <div class="bd-loc-hint">No location selected yet. Search above, pick Division → District → Upazila, or click the map pin.</div>
        `;
        return;
      }
      summaryBox.classList.remove("is-empty");
      const pills = [
        summaryState.address ? `<span class="bd-loc-pill">${escapeHtml(summaryState.address)}</span>` : "",
        summaryState.upazila ? `<span class="bd-loc-pill">Upazila: ${escapeHtml(summaryState.upazila)}</span>` : "",
        summaryState.district ? `<span class="bd-loc-pill">District / City: ${escapeHtml(summaryState.district)}</span>` : "",
        `<span class="bd-loc-pill">${escapeHtml(summaryState.country || "Bangladesh")}</span>`,
      ].filter(Boolean).join("");
      summaryBox.innerHTML = `
        <div class="bd-location-summary-title">Selected Location Summary</div>
        <div class="bd-location-summary-pills">${pills}</div>
      `;
    }

    if (mode === "listing") {
      renderListingSummary();
    }

    // --- Shared 2D / 3D map surface ---
    let map = null;
    let map2dGoogle = null;
    let marker = null;
    let map3d = null;
    let marker3d = null;
    let selectedMapMode = "2d";
    let tiltIsTopDown = false;
    let initial3dCamera = null;

    function setupMapControls() {
      if (!mapContainer) return;
      const shell = document.createElement("div");
      shell.className = "bd-map-shell";
      mapContainer.parentNode.insertBefore(shell, mapContainer);
      shell.appendChild(mapContainer);
      const toolbar = document.createElement("div");
      toolbar.className = "bd-map-toolbar";
      const toggle = document.createElement("div");
      toggle.className = "bd-map-toggle";
      toggle.setAttribute("role", "group");
      toggle.setAttribute("aria-label", "Map display mode");
      toggle.innerHTML = '<button type="button" class="is-active" data-map-mode="2d" aria-pressed="true">2D Map</button><button type="button" data-map-mode="3d" aria-pressed="false">3D Earth</button>';
      toolbar.appendChild(toggle);
      {
        const controls = document.createElement("div");
        controls.className = "bd-map-camera-controls";
        controls.innerHTML = '<button type="button" data-camera="orbit">Orbit 360°</button><button type="button" data-camera="tilt">Top-Down</button><button type="button" data-camera="reset">Reset View</button>';
        toolbar.appendChild(controls);
      }
      shell.insertBefore(toolbar, mapContainer);
      const earth = document.createElement("div");
      earth.className = "bd-map-box bd-map-box--earth";
      earth.hidden = true;
      earth.setAttribute("aria-label", "Interactive 3D Earth map");
      earth.setAttribute("aria-live", "polite");
      shell.appendChild(earth);
      mapContainer.classList.add("bd-map-box--2d");
      toggle.addEventListener("click", (event) => {
        const button = event.target.closest("[data-map-mode]");
        if (!button) return;
        selectedMapMode = button.dataset.mapMode;
        toggle.querySelectorAll("button").forEach((item) => {
          const active = item === button;
          item.classList.toggle("is-active", active);
          item.setAttribute("aria-pressed", String(active));
        });
        const isEarth = selectedMapMode === "3d";
        mapContainer.hidden = isEarth;
        earth.hidden = !isEarth;
        if (isEarth) initMapLibre(earth);
        else if (map2dGoogle && window.google && window.google.maps) setTimeout(() => window.google.maps.event.trigger(map2dGoogle, "resize"), 0);
        else if (map) setTimeout(() => map.invalidateSize(), 0);
      });
      toolbar.querySelectorAll("[data-camera]").forEach((button) => button.addEventListener("click", () => {
        if (!map3d) return;
        const camera = map3d;
        if (button.dataset.camera === "orbit") {
          camera.easeTo({ bearing: camera.getBearing() + 360, duration: 4500 });
        }
        if (button.dataset.camera === "tilt") {
          tiltIsTopDown = !tiltIsTopDown;
          camera.easeTo({ pitch: tiltIsTopDown ? 0 : 62, duration: 900 });
          button.textContent = tiltIsTopDown ? "Tilt 3D" : "Top-Down";
        }
        if (button.dataset.camera === "reset") {
          tiltIsTopDown = false;
          button.parentElement.querySelector('[data-camera="tilt"]').textContent = "Top-Down";
          if (initial3dCamera) camera.easeTo({ ...initial3dCamera, duration: 900 });
        }
      }));
      return earth;
    }

    const earthContainer = setupMapControls();

    function show3dNotice(container, message = "3D Earth map could not load. Check your connection and try again.") {
      if (!container) return;
      const notice = document.createElement("div");
      notice.className = "bd-map-3d-notice";
      notice.setAttribute("role", "status");
      notice.textContent = message;
      container.replaceChildren(notice);
    }

    function flyMapLibre(center, zoom = 16.5, pitch = 62, bearing = -24, duration = 1000) {
      if (!map3d || !center || selectedMapMode !== "3d") return;
      map3d.flyTo({ center: [Number(center.lng), Number(center.lat)], zoom, pitch, bearing, duration });
    }

    function getDisplayCoordinates() {
      const coordinates = [];
      try {
        const points = JSON.parse(root.dataset.mapPoints || "[]");
        const routes = JSON.parse(root.dataset.mapRoutes || "[]");
        points.forEach((point) => coordinates.push({ lat: Number(point.lat), lng: Number(point.lng) }));
        routes.forEach((route) => (route.path || []).forEach((point) => coordinates.push({ lat: Number(point.lat), lng: Number(point.lng) })));
      } catch (_) { return []; }
      return coordinates.filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng) && point.lat >= -90 && point.lat <= 90 && point.lng >= -180 && point.lng <= 180);
    }

    function getDisplayCamera() {
      const coordinates = getDisplayCoordinates();
      if (!coordinates.length) return { center: { lat: BD_DEFAULT_CENTER[0], lng: BD_DEFAULT_CENTER[1], altitude: 0 }, range: 16000 };
      const lats = coordinates.map((point) => point.lat);
      const lngs = coordinates.map((point) => point.lng);
      const center = { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lng: (Math.min(...lngs) + Math.max(...lngs)) / 2, altitude: 0 };
      const spanMeters = Math.max((Math.max(...lats) - Math.min(...lats)) * 111000, (Math.max(...lngs) - Math.min(...lngs)) * 102000);
      return { center, range: Math.max(1200, spanMeters * 1.8 + 800) };
    }

    function getRouteLabel(route) {
      if (route.label) return String(route.label);
      const distance = route.distance_label || route.distance;
      const eta = route.eta_label || route.eta;
      return [distance, eta].filter(Boolean).join(" · ");
    }

    function currentPin() {
      const lat = latInput?.value ? Number(latInput.value) : NaN;
      const lng = lonInput?.value ? Number(lonInput.value) : NaN;
      return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
    }

    function createMapLibreMarkerElement(kind = "pickup") {
      const element = document.createElement("div");
      element.className = `bd-maplibre-pin bd-maplibre-pin--${kind}`;
      element.setAttribute("role", kind === "pickup" ? "button" : "img");
      element.setAttribute("aria-label", kind === "pickup" ? "Draggable selected location pin" : `${kind} location`);
      if (kind === "pickup") {
        element.tabIndex = 0;
        element.addEventListener("keydown", (event) => {
          const deltas = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
          const delta = deltas[event.key];
          if (!delta || !marker3d) return;
          event.preventDefault();
          const position = marker3d.getLngLat();
          const step = event.shiftKey ? 0.001 : 0.0001;
          setMapPin(position.lat + delta[1] * step, position.lng + delta[0] * step, 16.5, true);
        });
      }
      return element;
    }

    function syncMapLibreMarker(lat, lng) {
      if (!map3d || !window.maplibregl || displayMode) return;
      if (!marker3d) {
        marker3d = new window.maplibregl.Marker({ element: createMapLibreMarkerElement(), anchor: "bottom", draggable: true })
          .setLngLat([lng, lat])
          .addTo(map3d);
        marker3d.on("dragend", () => {
          const position = marker3d.getLngLat();
          setMapPin(position.lat, position.lng, 16.5, true);
        });
      } else {
        marker3d.setLngLat([lng, lat]);
      }
    }

    function ensure3dBuildingsLayer() {
      if (!map3d) return;
      const style = map3d.getStyle();
      const layers = style?.layers || [];
      if (map3d.getLayer("3d-buildings")) {
        map3d.setLayoutProperty("3d-buildings", "visibility", "visible");
        return;
      }
      const existing = layers.find((layer) => layer.type === "fill-extrusion" && layer["source-layer"] === "building");
      let layerDefinition;
      if (existing) {
        layerDefinition = { ...existing, id: "3d-buildings", layout: { ...(existing.layout || {}), visibility: "visible" } };
        map3d.removeLayer(existing.id);
      } else {
        const sourceId = style?.sources?.openmaptiles
          ? "openmaptiles"
          : Object.keys(style?.sources || {}).find((id) => style.sources[id]?.type === "vector");
        if (!sourceId) return;
        layerDefinition = {
          id: "3d-buildings",
          type: "fill-extrusion",
          source: sourceId,
          "source-layer": "building",
          minzoom: 14,
          layout: { visibility: "visible" },
          paint: {
            "fill-extrusion-color": "#a8b6a6",
            "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
            "fill-extrusion-height": ["coalesce", ["get", "render_height"], 0],
            "fill-extrusion-opacity": 0.88,
          },
        };
      }
      const firstSymbol = (map3d.getStyle()?.layers || []).find((layer) => layer.type === "symbol");
      map3d.addLayer(layerDefinition, firstSymbol?.id);
    }

    function addDisplayRoutes() {
      if (!map3d || !displayMode) return;
      try {
        JSON.parse(root.dataset.mapRoutes || "[]").forEach((route, index) => {
          if (!Array.isArray(route.path) || route.path.length < 2) return;
          const sourceId = `bd-route-${index}`;
          if (map3d.getSource(sourceId)) return;
          map3d.addSource(sourceId, {
            type: "geojson",
            data: { type: "Feature", geometry: { type: "LineString", coordinates: route.path.map((point) => [Number(point.lng), Number(point.lat)]) } },
          });
          map3d.addLayer({ id: `${sourceId}-line`, type: "line", source: sourceId, paint: { "line-color": "#27a65a", "line-width": 4 } });
        });
      } catch (_) { /* Invalid optional display data should not stop the map. */ }
    }

    function googleMapStylesForTheme() {
      const theme = document.documentElement.dataset.theme || "";
      if (theme !== "dark" && theme !== "forest") return null;
      const forest = theme === "forest";
      const base = forest ? "#0f2b1e" : "#212121";
      const water = forest ? "#071a11" : "#000000";
      const road = forest ? "#1d4630" : "#2c2c2c";
      const roadStroke = forest ? "#0b2417" : "#1f1f1f";
      const park = forest ? "#123524" : "#181818";
      return [
        { elementType: "geometry", stylers: [{ color: base }] },
        { elementType: "labels.icon", stylers: [{ visibility: "off" }] },
        { elementType: "labels.text.fill", stylers: [{ color: "#9db3a8" }] },
        { elementType: "labels.text.stroke", stylers: [{ color: base }] },
        { featureType: "administrative", elementType: "geometry", stylers: [{ color: "#8a9a90" }] },
        { featureType: "administrative.country", elementType: "labels.text.fill", stylers: [{ color: "#b9c6be" }] },
        { featureType: "administrative.locality", elementType: "labels.text.fill", stylers: [{ color: "#d7e2da" }] },
        { featureType: "poi", elementType: "labels.text.fill", stylers: [{ color: "#8fa398" }] },
        { featureType: "poi.park", elementType: "geometry", stylers: [{ color: park }] },
        { featureType: "poi.park", elementType: "labels.text.fill", stylers: [{ color: "#7fae8c" }] },
        { featureType: "road", elementType: "geometry.fill", stylers: [{ color: road }] },
        { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: roadStroke }] },
        { featureType: "road", elementType: "labels.text.fill", stylers: [{ color: "#a9bab0" }] },
        { featureType: "road.arterial", elementType: "geometry", stylers: [{ color: forest ? "#26573c" : "#373737" }] },
        { featureType: "road.highway", elementType: "geometry", stylers: [{ color: forest ? "#2e6647" : "#3c3c3c" }] },
        { featureType: "road.highway", elementType: "labels.text.fill", stylers: [{ color: "#e8d9ae" }] },
        { featureType: "transit", elementType: "geometry.fill", stylers: [{ color: "#2c2c2c" }] },
        { featureType: "water", elementType: "geometry", stylers: [{ color: water }] },
        { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: "#5f7a6c" }] },
        { featureType: "water", elementType: "labels.text.stroke", stylers: [{ color: water }] },
      ];
    }

    function initGoogleMap2d() {
      if (!mapContainer || !window.google || !window.google.maps || !window.google.maps.Map || !root.dataset.googleMapsKey) return false;
      try {
        const points = JSON.parse(root.dataset.mapPoints || "[]")
          .map((point) => ({ lat: Number(point.lat), lng: Number(point.lng), label: point.label || "Location" }))
          .filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng) && point.lat >= -90 && point.lat <= 90 && point.lng >= -180 && point.lng <= 180);
        const single = points.length === 1 ? points[0] : null;
        map2dGoogle = new window.google.maps.Map(mapContainer, {
          center: single ? { lat: single.lat, lng: single.lng } : { lat: BD_DEFAULT_CENTER[0], lng: BD_DEFAULT_CENTER[1] },
          zoom: single ? 14 : BD_DEFAULT_ZOOM,
          styles: googleMapStylesForTheme(),
          zoomControl: true,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
        });
        const infoWindow = new window.google.maps.InfoWindow();
        const bounds = new window.google.maps.LatLngBounds();
        points.forEach((point) => {
          const position = { lat: point.lat, lng: point.lng };
          const facilityMarker = new window.google.maps.Marker({ position, map: map2dGoogle, title: point.label });
          facilityMarker.addListener("click", () => {
            infoWindow.setContent(`<div class="bd-google-info-window"><strong>${escapeHtml(point.label)}</strong></div>`);
            infoWindow.open(map2dGoogle, facilityMarker);
          });
          bounds.extend(position);
        });
        if (points.length > 1) map2dGoogle.fitBounds(bounds);
        if (window.MutationObserver) {
          new window.MutationObserver(() => {
            if (map2dGoogle) map2dGoogle.setOptions({ styles: googleMapStylesForTheme() });
          }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
        }
        return true;
      } catch (_) {
        map2dGoogle = null;
        return false;
      }
    }

    function initMapLibre(container) {
      if (!container) return;
      if (!window.maplibregl?.Map) {
        show3dNotice(container, "MapLibre GL JS could not load. Check your connection and try again.");
        return;
      }
      if (map3d) {
        map3d.resize();
        const pin = currentPin();
        if (pin) {
          syncMapLibreMarker(pin.lat, pin.lng);
          flyMapLibre(pin);
        }
        return;
      }
      const displayCamera = displayMode ? getDisplayCamera() : null;
      const pin = currentPin();
      const center = displayCamera
        ? [displayCamera.center.lng, displayCamera.center.lat]
        : pin ? [pin.lng, pin.lat] : [BD_DEFAULT_CENTER[1], BD_DEFAULT_CENTER[0]];
      const zoom = displayCamera
        ? Math.max(14, 16.5 - Math.log2(Math.max(1, displayCamera.range / 1200)))
        : 16.5;
      try {
        map3d = new window.maplibregl.Map({
          container,
          style: "https://tiles.openfreemap.org/styles/liberty",
          center,
          zoom,
          pitch: displayMode ? 48 : 62,
          bearing: -24,
          antialias: true,
        });
      } catch (_) {
        map3d = null;
        show3dNotice(container);
        return;
      }
      initial3dCamera = { center, zoom, pitch: displayMode ? 48 : 62, bearing: -24 };
      map3d.addControl(new window.maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
      map3d.on("style.load", () => {
        ensure3dBuildingsLayer();
        addDisplayRoutes();
      });
      map3d.on("load", () => {
        if (!displayMode && pin) syncMapLibreMarker(pin.lat, pin.lng);
      });
      map3d.on("error", () => {
        if (!map3d || map3d.isStyleLoaded()) return;
        map3d.remove();
        map3d = null;
        marker3d = null;
        show3dNotice(container);
      });
      map3d.on("click", (event) => {
        if (!displayMode && event.lngLat) setMapPin(event.lngLat.lat, event.lngLat.lng, 16.5, true);
      });
      if (displayMode) {
        try {
          JSON.parse(root.dataset.mapPoints || "[]").forEach((point) => {
            const element = createMapLibreMarkerElement(point.kind === "campus" ? "campus" : "facility");
            new window.maplibregl.Marker({ element, anchor: "bottom" })
              .setLngLat([Number(point.lng), Number(point.lat)])
              .setPopup(new window.maplibregl.Popup({ offset: 18 }).setText(point.label || "Location"))
              .addTo(map3d);
          });
        } catch (_) { /* Invalid optional display data should not stop the map. */ }
      }
    }

    function createPinIcon() {
      return window.L.divIcon({
        className: "bd-emerald-pin",
        html: '<div class="bd-emerald-pin-dot"></div>',
        iconSize: [18, 18],
        iconAnchor: [9, 9],
      });
    }

    function updateCoordinateDisplay(lat, lon) {
      const latFixed = Number(lat).toFixed(6);
      const lonFixed = Number(lon).toFixed(6);
      if (latInput) latInput.value = latFixed;
      if (lonInput) lonInput.value = lonFixed;
      if (coordReadout) {
        coordReadout.textContent = `${latFixed}, ${lonFixed}`;
      }
      showError("");
    }

    async function reverseGeocodePin(lat, lon) {
      if (mode !== "listing" || !apiReverse) return;
      try {
        const url = `${apiReverse}?lat=${encodeURIComponent(lat.toFixed(6))}&lon=${encodeURIComponent(lon.toFixed(6))}`;
        const data = await fetchJson(url);
        if (data && data.formatted_address) {
          const fallbackDist = (distSelect && distSelect.value) || data.city || data.district || "Dhaka";
          const fallbackUpa = (upazilaSelect && upazilaSelect.value) || data.upazila || "";
          const resolvedCity = data.city || data.district || fallbackDist;
          if (addressInput) addressInput.value = data.formatted_address;
          if (cityInput) cityInput.value = resolvedCity;
          if (countryInput) countryInput.value = data.country || "Bangladesh";
          summaryState = {
            address: data.formatted_address,
            upazila: fallbackUpa,
            district: resolvedCity,
            country: data.country || "Bangladesh",
          };
          renderListingSummary();
          showError("");
        }
      } catch (err) {
        // Offline fallback using dropdowns or coordinates
        const fallbackDist = (distSelect && distSelect.value) || (cityInput && cityInput.value) || "Dhaka";
        const fallbackUpa = (upazilaSelect && upazilaSelect.value) || "";
        const fallbackAddr = fallbackUpa
          ? `${fallbackUpa}, ${fallbackDist} (${lat.toFixed(5)}, ${lon.toFixed(5)})`
          : `Pinned Location (${lat.toFixed(5)}, ${lon.toFixed(5)})`;
        if (addressInput) addressInput.value = fallbackAddr;
        if (cityInput) cityInput.value = fallbackDist;
        if (countryInput) countryInput.value = "Bangladesh";
        summaryState = {
          address: fallbackAddr,
          upazila: fallbackUpa,
          district: fallbackDist,
          country: "Bangladesh",
        };
        renderListingSummary();
      }
    }

    function setMapPin(lat, lon, zoom = 15, triggerReverse = false) {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      if (map && window.L) {
        if (!marker) {
          marker = window.L.marker([lat, lon], {
            draggable: true,
            icon: createPinIcon(),
          }).addTo(map);
          marker.on("dragend", () => {
            const pos = marker.getLatLng();
            setMapPin(pos.lat, pos.lng, map.getZoom(), true);
          });
        } else {
          marker.setLatLng([lat, lon]);
        }
        map.setView([lat, lon], zoom);
      }
      if (map3d) {
        syncMapLibreMarker(lat, lon);
        flyMapLibre({ lat, lng: lon }, 16.5, 62, -24, 900);
      }
      updateCoordinateDisplay(lat, lon);
      if (triggerReverse && mode === "listing") {
        reverseGeocodePin(lat, lon);
      }
    }

    function syncAdministrativeSelection(lat, lon, zoom, address, district, upazila) {
      if (Number.isFinite(lat) && Number.isFinite(lon)) setMapPin(lat, lon, zoom, false);
      if (mode !== "listing") return;
      const selectedAddress = address || [upazila, district].filter(Boolean).join(", ");
      if (selectedAddress && addressInput) addressInput.value = selectedAddress;
      if (district && cityInput) cityInput.value = district;
      if (countryInput) countryInput.value = "Bangladesh";
      summaryState = {
        address: selectedAddress || summaryState.address,
        upazila: upazila || "",
        district: district || summaryState.district,
        country: "Bangladesh",
      };
      renderListingSummary();
      showError("");
    }

    const googleMapReady = initGoogleMap2d();
    if (mapContainer && window.L && !googleMapReady) {
      const initialLat = latInput && latInput.value ? parseFloat(latInput.value) : NaN;
      const initialLon = lonInput && lonInput.value ? parseFloat(lonInput.value) : NaN;
      const hasInitialCoords = Number.isFinite(initialLat) && Number.isFinite(initialLon);

      map = window.L.map(mapContainer, {
        center: hasInitialCoords ? [initialLat, initialLon] : BD_DEFAULT_CENTER,
        zoom: hasInitialCoords ? 14 : BD_DEFAULT_ZOOM,
        scrollWheelZoom: false,
      });

      const tileAttribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';
      const cartoStyleForTheme = () => {
        const theme = document.documentElement.dataset.theme || "";
        return theme === "dark" || theme === "forest" ? "dark_all" : "light_all";
      };
      const cartoTileUrl = (style) => `https://{s}.basemaps.cartocdn.com/${style}/{z}/{x}/{y}{r}.png?key=cb1_5oqy_1_c50cd1f75755952ca0feec63`;
      const fallbackTileUrl = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
      let tileLayer = null;
      let tileErrorCount = 0;
      let usingFallbackTiles = false;
      const handleTileError = (event) => {
        const tile = event && event.tile;
        if (tile && tile.tagName === "IMG") {
          tile.removeAttribute("src");
          tile.style.display = "none";
        }
        tileErrorCount += 1;
        if (!usingFallbackTiles && tileErrorCount >= 4) {
          usingFallbackTiles = true;
          tileErrorCount = 0;
          if (tileLayer) tileLayer.setUrl(fallbackTileUrl);
        }
      };
      const attachTileLayer = (layer) => {
        layer.on("tilecreate", (event) => {
          const tile = event.tile;
          if (tile && tile.tagName === "IMG") {
            tile.alt = "";
            tile.referrerPolicy = "strict-origin-when-cross-origin";
            tile.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
          }
        });
        layer.on("tileerror", handleTileError);
        layer.on("load", () => { tileErrorCount = 0; });
      };
      tileLayer = window.L.tileLayer(cartoTileUrl(cartoStyleForTheme()), {
        maxZoom: 19,
        subdomains: "abcd",
        attribution: tileAttribution,
        referrerPolicy: "strict-origin-when-cross-origin",
      }).addTo(map);
      attachTileLayer(tileLayer);
      if (window.MutationObserver) {
        new window.MutationObserver(() => {
          if (!tileLayer || usingFallbackTiles) return;
          const nextUrl = cartoTileUrl(cartoStyleForTheme());
          if (tileLayer._url !== nextUrl) tileLayer.setUrl(nextUrl);
        }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      }

      if (displayMode) {
        try {
          const displayCoordinates = getDisplayCoordinates();
          const displayBounds = displayCoordinates.map((point) => [point.lat, point.lng]);
          JSON.parse(root.dataset.mapPoints || "[]").forEach((point) => {
            if (Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lng))) {
              window.L.marker([Number(point.lat), Number(point.lng)], { icon: createPinIcon() }).addTo(map).bindTooltip(escapeHtml(point.label || "Location"));
            }
          });
          JSON.parse(root.dataset.mapRoutes || "[]").forEach((route) => {
            if (Array.isArray(route.path) && route.path.length > 1) {
              const path = route.path.map((point) => [Number(point.lat), Number(point.lng)]);
              window.L.polyline(path, { color: "#27a65a", weight: 5, opacity: 0.85 }).addTo(map);
              const routeLabel = getRouteLabel(route);
              if (routeLabel) {
                const midpoint = path[Math.floor(path.length / 2)];
                const labelIcon = window.L.divIcon({ className: "bd-route-badge-icon", html: `<span class="bd-route-badge">${escapeHtml(routeLabel)}</span>`, iconSize: null });
                window.L.marker(midpoint, { icon: labelIcon, interactive: false, keyboard: false }).addTo(map);
              }
            }
          });
          if (displayBounds.length === 1) map.setView(displayBounds[0], 14);
          else if (displayBounds.length > 1) map.fitBounds(window.L.latLngBounds(displayBounds), { padding: [28, 28], maxZoom: 15 });
        } catch (_) { /* Malformed optional display data should not break the keyless map. */ }
      }

      if (hasInitialCoords) {
        setMapPin(initialLat, initialLon, 14, false);
      }

      map.on("click", (ev) => {
        const { lat, lng } = ev.latlng;
        setMapPin(lat, lng, Math.max(map.getZoom(), 14), true);
      });

      const syncFromInputs = () => {
        if (!latInput || !lonInput) return;
        const lat = parseFloat(latInput.value);
        const lon = parseFloat(lonInput.value);
        if (Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
          setMapPin(lat, lon, Math.max(map.getZoom(), 13), false);
        }
      };
      if (latInput) latInput.addEventListener("change", syncFromInputs);
      if (lonInput) lonInput.addEventListener("change", syncFromInputs);
    }

    // --- Partner Mode: Service Area Pills ---
    let selectedAreas = [];

    function parseInitialAreas() {
      if (!serviceAreaInput || !serviceAreaInput.value) return [];
      const raw = serviceAreaInput.value
        .split(/[\n;]+/)
        .map((chunk) => chunk.trim())
        .filter(Boolean);
      if (raw.length === 1 && raw[0].includes(",")) {
        const parts = raw[0].split(",").map((p) => p.trim()).filter(Boolean);
        if (parts.length <= 2) {
          return [parts.join(", ")];
        }
        return parts;
      }
      return raw;
    }

    function syncServiceAreaField() {
      if (serviceAreaInput) {
        serviceAreaInput.value = selectedAreas.join("; ");
      }
    }

    function renderPills() {
      if (!pillsContainer) return;
      pillsContainer.innerHTML = "";
      if (selectedAreas.length === 0) {
        const empty = document.createElement("span");
        empty.className = "bd-loc-pills-empty";
        empty.textContent = "No operational areas added yet. Select a division, district, and upazila above.";
        pillsContainer.appendChild(empty);
        return;
      }
      selectedAreas.forEach((area, idx) => {
        const pill = document.createElement("span");
        pill.className = "bd-loc-pill";
        pill.innerHTML = `<span>${escapeHtml(area)}</span>`;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "bd-loc-pill-remove";
        btn.setAttribute("aria-label", `Remove ${area}`);
        btn.textContent = "×";
        btn.addEventListener("click", () => {
          selectedAreas.splice(idx, 1);
          syncServiceAreaField();
          renderPills();
        });
        pill.appendChild(btn);
        pillsContainer.appendChild(pill);
      });
    }

    if (mode === "partner" && pillsContainer) {
      selectedAreas = parseInitialAreas();
      renderPills();
    }

    function updateAddButtonState() {
      if (!addAreaBtn) return;
      addAreaBtn.disabled = !(distSelect && distSelect.value);
    }

    if (addAreaBtn) {
      addAreaBtn.addEventListener("click", () => {
        const dist = distSelect ? distSelect.value.trim() : "";
        const upazila = upazilaSelect ? upazilaSelect.value.trim() : "";
        if (!dist) return;
        const label = upazila ? `${upazila}, ${dist}` : dist;
        if (!selectedAreas.some((a) => a.toLowerCase() === label.toLowerCase())) {
          selectedAreas.push(label);
          syncServiceAreaField();
          renderPills();
          showError("");
        }
      });
    }

    // --- Cascading Division -> District -> Upazila ---
    async function fetchJson(url) {
      const resp = await fetch(url, { headers: { Accept: "application/json" } });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return resp.json();
    }

    async function loadDivisions() {
      if (!divSelect || !apiDivisions) return;
      try {
        const data = await fetchJson(apiDivisions);
        const divisions = data.divisions || [];
        divSelect.innerHTML = '<option value="">Select Division</option>';
        divisions.forEach((d) => {
          const opt = document.createElement("option");
          opt.value = d.name;
          opt.textContent = d.name;
          if (d.lat != null && d.lon != null) {
            opt.dataset.lat = d.lat;
            opt.dataset.lon = d.lon;
          }
          divSelect.appendChild(opt);
        });
      } catch (err) {
        console.warn("Failed to load divisions:", err);
      }
    }

    async function loadDistricts(division) {
      if (!distSelect) return;
      distSelect.innerHTML = '<option value="">Select District</option>';
      distSelect.disabled = true;
      if (upazilaSelect) {
        upazilaSelect.innerHTML = '<option value="">Select Upazila / Thana</option>';
        upazilaSelect.disabled = true;
      }
      updateAddButtonState();
      if (!division || !apiDistrictsTpl) return;

      try {
        const url = apiDistrictsTpl.replace("__DIV__", encodeURIComponent(division));
        const data = await fetchJson(url);
        const districts = data.districts || [];
        districts.forEach((d) => {
          const opt = document.createElement("option");
          opt.value = d.name;
          opt.textContent = d.name;
          if (d.lat != null && d.lon != null) {
            opt.dataset.lat = d.lat;
            opt.dataset.lon = d.lon;
          }
          distSelect.appendChild(opt);
        });
        distSelect.disabled = districts.length === 0;
      } catch (err) {
        console.warn("Failed to load districts:", err);
      }
    }

    async function loadUpazilas(district) {
      if (!upazilaSelect) return;
      upazilaSelect.innerHTML = '<option value="">Select Upazila / Thana</option>';
      upazilaSelect.disabled = true;
      if (!district || !apiUpazilasTpl) return;

      try {
        const url = apiUpazilasTpl.replace("__DIST__", encodeURIComponent(district));
        const data = await fetchJson(url);
        const upazilas = data.upazilas || [];
        upazilas.forEach((u) => {
          const opt = document.createElement("option");
          opt.value = u;
          opt.textContent = u;
          upazilaSelect.appendChild(opt);
        });
        upazilaSelect.disabled = upazilas.length === 0;
        if (map && data.lat != null && data.lon != null) {
          map.setView([Number(data.lat), Number(data.lon)], 11);
        }
      } catch (err) {
        console.warn("Failed to load upazilas:", err);
      }
    }

    if (divSelect) {
      loadDivisions();
      divSelect.addEventListener("change", () => {
        const selectedOpt = divSelect.options[divSelect.selectedIndex];
        if (selectedOpt && selectedOpt.dataset.lat && selectedOpt.dataset.lon) {
          const lat = Number(selectedOpt.dataset.lat);
          const lon = Number(selectedOpt.dataset.lon);
          syncAdministrativeSelection(lat, lon, 9, divSelect.value, divSelect.value, "");
        }
        loadDistricts(divSelect.value);
      });
    }

    if (distSelect) {
      distSelect.addEventListener("change", () => {
        const selectedOpt = distSelect.options[distSelect.selectedIndex];
        if (selectedOpt && selectedOpt.dataset.lat && selectedOpt.dataset.lon) {
          const lat = Number(selectedOpt.dataset.lat);
          const lon = Number(selectedOpt.dataset.lon);
          const division = divSelect ? divSelect.value : "";
          syncAdministrativeSelection(lat, lon, 11, division ? `${distSelect.value}, ${division} Division` : distSelect.value, distSelect.value, "");
        }
        if (mode === "listing" && distSelect.value) {
          const divName = divSelect ? divSelect.value : "";
          const addr = divName ? `${distSelect.value}, ${divName} Division` : distSelect.value;
          if (addressInput) addressInput.value = addr;
          if (cityInput) cityInput.value = distSelect.value;
          if (countryInput) countryInput.value = "Bangladesh";
          summaryState = {
            address: addr,
            upazila: "",
            district: distSelect.value,
            country: "Bangladesh",
          };
          renderListingSummary();
          showError("");
        }
        updateAddButtonState();
        loadUpazilas(distSelect.value);
      });
    }

    if (upazilaSelect) {
      upazilaSelect.addEventListener("change", () => {
        if (upazilaSelect.value) {
          const center = map ? map.getCenter() : map3d?.getCenter() || currentPin();
          if (center) syncAdministrativeSelection(center.lat, center.lng, 15, "", distSelect ? distSelect.value : "", upazilaSelect.value);
        }
        if (mode === "listing" && upazilaSelect.value) {
          const dist = distSelect ? distSelect.value : "";
          const divName = divSelect ? divSelect.value : "";
          const addr = dist
            ? `${upazilaSelect.value}, ${dist}${divName ? `, ${divName} Division` : ""}`
            : upazilaSelect.value;
          if (addressInput) addressInput.value = addr;
          if (cityInput && dist) cityInput.value = dist;
          if (countryInput) countryInput.value = "Bangladesh";
          summaryState = {
            address: addr,
            upazila: upazilaSelect.value,
            district: dist,
            country: "Bangladesh",
          };
          renderListingSummary();
          showError("");
        }
      });
    }

    // --- Autocomplete Search (Nominatim / Photon Proxy) ---
    function closeResults() {
      if (resultsBox) {
        resultsBox.classList.remove("is-open");
        resultsBox.innerHTML = "";
      }
    }

    function applySearchResult(item) {
      if (searchInput) {
        searchInput.value = item.name || item.formatted_address || item.display_name;
      }
      if (Number.isFinite(item.lat) && Number.isFinite(item.lon)) {
        setMapPin(item.lat, item.lon, 16, false);
      }
      if (mode === "listing") {
        const resolvedAddress = item.formatted_address || item.display_name || "";
        const resolvedCity = item.city || item.district || item.upazila || "";
        const resolvedCountry = item.country || "Bangladesh";
        if (addressInput) addressInput.value = resolvedAddress;
        if (cityInput) cityInput.value = resolvedCity;
        if (countryInput) countryInput.value = resolvedCountry;
        summaryState = {
          address: resolvedAddress,
          upazila: item.upazila || "",
          district: resolvedCity,
          country: resolvedCountry,
        };
        renderListingSummary();
        showError("");
      }
      closeResults();
    }

    const performSearch = debounce(async (query) => {
      if (!resultsBox || !apiSearch) return;
      const q = query.trim();
      if (q.length < 2) {
        closeResults();
        return;
      }
      resultsBox.innerHTML = '<div class="bd-autocomplete-status">Searching Bangladesh locations…</div>';
      resultsBox.classList.add("is-open");

      try {
        const data = await fetchJson(`${apiSearch}?q=${encodeURIComponent(q)}`);
        const items = data.results || [];
        resultsBox.innerHTML = "";
        if (items.length === 0) {
          resultsBox.innerHTML = '<div class="bd-autocomplete-status">No matching campus, road, or landmark found. Try clicking the map pin.</div>';
          return;
        }
        items.forEach((item) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "bd-autocomplete-item";
          const title = item.name || item.formatted_address || item.display_name;
          const sub = item.display_name || [item.upazila, item.city, item.postcode].filter(Boolean).join(", ");
          btn.innerHTML = `<span class="bd-autocomplete-title">${escapeHtml(title)}</span><span class="bd-autocomplete-sub">${escapeHtml(sub)}</span>`;
          btn.addEventListener("click", () => applySearchResult(item));
          resultsBox.appendChild(btn);
        });
      } catch (err) {
        resultsBox.innerHTML = '<div class="bd-autocomplete-status">Search unavailable right now. Use the map pin or dropdowns.</div>';
      }
    }, 320);

    if (searchInput && resultsBox) {
      searchInput.addEventListener("input", (e) => performSearch(e.target.value));
      searchInput.addEventListener("keydown", (e) => {
        if (e.key === "Escape") closeResults();
      });
      document.addEventListener("click", (e) => {
        if (!root.contains(e.target)) closeResults();
      });
    }

    // --- Mandatory Location Validation on Form Submit ---
    const parentForm = root.closest("form");
    if (parentForm) {
      parentForm.addEventListener("submit", (e) => {
        if (mode === "listing") {
          const hasAddr = addressInput && addressInput.value.trim().length > 0;
          const hasCity = cityInput && cityInput.value.trim().length > 0;
          if (!hasAddr || !hasCity) {
            e.preventDefault();
            showError("Location is required. Please search for your campus/street, choose Division → District → Upazila, or click the map pin.");
            root.scrollIntoView({ behavior: "smooth", block: "center" });
            return;
          }
        } else if (mode === "partner") {
          syncServiceAreaField();
          const hasAreas = selectedAreas.length > 0;
          const latVal = latInput ? parseFloat(latInput.value) : NaN;
          const lonVal = lonInput ? parseFloat(lonInput.value) : NaN;
          const hasCoords = Number.isFinite(latVal) && Number.isFinite(lonVal);
          if (!hasAreas || !hasCoords) {
            e.preventDefault();
            const missing = [];
            if (!hasAreas) missing.push("add at least one operational service area");
            if (!hasCoords) missing.push("set your pickup hub Latitude & Longitude via search or map pin");
            showError(`Required: Please ${missing.join(" and ")}.`);
            root.scrollIntoView({ behavior: "smooth", block: "center" });
            return;
          }
        }
        showError("");
      });
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-bd-location-picker]").forEach(initLocationPicker);
  });
})();
