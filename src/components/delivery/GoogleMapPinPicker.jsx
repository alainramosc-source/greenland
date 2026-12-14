'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Maximize2,
  X,
  Crosshair,
  Navigation,
  Search,
  Layers,
  Plus,
  Minus,
  Check,
  Loader2,
  MapPin,
  AlertTriangle,
} from 'lucide-react';
import {
  geocodeAddressInfo,
  geocodeFreeText,
  getAddressGeocodeKey,
  reverseGeocodeCoords,
} from './mapGeocoder';

const DEFAULT_CENTER = { lat: 25.4232, lng: -100.9921 }; // Saltillo, Coahuila
const DEFAULT_ZOOM = 13;

// Singleton Google Maps JS API loader
let googleMapsPromise = null;

function loadGoogleMapsScript(apiKey) {
  if (typeof window === 'undefined') return Promise.reject(new Error('SSR'));
  if (window.google?.maps?.Map) return Promise.resolve(window.google.maps);
  if (!apiKey) return Promise.reject(new Error('MISSING_KEY'));
  if (googleMapsPromise) return googleMapsPromise;

  googleMapsPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById('google-maps-js-sdk');
    if (existing) {
      existing.addEventListener('load', () => {
        if (window.google?.maps?.Map) resolve(window.google.maps);
        else reject(new Error('LOAD_FAILED'));
      });
      existing.addEventListener('error', () => {
        googleMapsPromise = null;
        reject(new Error('LOAD_FAILED'));
      });
      return;
    }

    const script = document.createElement('script');
    script.id = 'google-maps-js-sdk';
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      apiKey
    )}&language=es&region=MX&v=weekly`;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.maps?.Map) {
        resolve(window.google.maps);
      } else {
        googleMapsPromise = null;
        reject(new Error('LOAD_FAILED'));
      }
    };
    script.onerror = () => {
      googleMapsPromise = null;
      reject(new Error('LOAD_FAILED'));
    };
    document.head.appendChild(script);
  });

  return googleMapsPromise;
}

function buildGreenlandPinIcon(googleMaps) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="38" height="48" viewBox="0 0 38 48">
    <path d="M19 2C10.163 2 3 9.163 3 18c0 11.2 14.1 26.2 15.1 27.2a1.3 1.3 0 0 0 1.8 0C20.9 44.2 35 29.2 35 18 35 9.163 27.837 2 19 2z" fill="#6a9a04" stroke="#ffffff" stroke-width="3"/>
    <circle cx="19" cy="18" r="6" fill="#ffffff"/>
  </svg>`;
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: new googleMaps.Size(38, 48),
    anchor: new googleMaps.Point(19, 46),
  };
}

export default function GoogleMapPinPicker({ lat, lng, addressInfo, onPinPlaced }) {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || '';

  const [sdkReady, setSdkReady] = useState(false);
  const [mapError, setMapError] = useState(null); // null | 'missing_key' | 'auth_failed' | 'load_failed'
  const [mapType, setMapType] = useState('roadmap'); // 'roadmap' | 'hybrid'
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Current viewport center & zoom shared between preview and fullscreen
  const [viewCenter, setViewCenter] = useState(() =>
    lat != null && lng != null ? { lat, lng } : DEFAULT_CENTER
  );
  const [viewZoom, setViewZoom] = useState(() => (lat != null && lng != null ? 17 : DEFAULT_ZOOM));

  // Auto-geocode / search / GPS feedback states
  const [locatingAddress, setLocatingAddress] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [autoCenteredLabel, setAutoCenteredLabel] = useState('');

  // Fullscreen Uber-style pin state
  const [fsCenter, setFsCenter] = useState(viewCenter);
  const [fsDragging, setFsDragging] = useState(false);
  const [fsAddressHint, setFsAddressHint] = useState('');
  const [fsSearchText, setFsSearchText] = useState('');
  const [fsSearching, setFsSearching] = useState(false);
  const [fsSearchError, setFsSearchError] = useState('');

  // Refs
  const previewContainerRef = useRef(null);
  const previewMapRef = useRef(null);
  const previewMarkerRef = useRef(null);

  const fsContainerRef = useRef(null);
  const fsMapRef = useRef(null);
  const fsReverseTimerRef = useRef(null);

  const onPinPlacedRef = useRef(onPinPlaced);
  onPinPlacedRef.current = onPinPlaced;

  const addressInfoRef = useRef(addressInfo);
  addressInfoRef.current = addressInfo;

  const lastAutoGeocodedKeyRef = useRef('');
  const geocodeReqIdRef = useRef(0);
  const hasConfirmedPin = lat !== null && lat !== undefined && lng !== null && lng !== undefined;
  const addressKey = getAddressGeocodeKey(addressInfo);

  // 1. Load Google Maps SDK & listen for auth failures
  useEffect(() => {
    if (!apiKey) {
      setMapError('missing_key');
      return;
    }

    let cancelled = false;
    const prevAuthFailure = window.gm_authFailure;
    window.gm_authFailure = () => {
      if (!cancelled) setMapError('auth_failed');
      if (typeof prevAuthFailure === 'function') prevAuthFailure();
    };

    loadGoogleMapsScript(apiKey)
      .then(() => {
        if (!cancelled) setSdkReady(true);
      })
      .catch((err) => {
        if (!cancelled) {
          setMapError(err?.message === 'MISSING_KEY' ? 'missing_key' : 'load_failed');
        }
      });

    return () => {
      cancelled = true;
      window.gm_authFailure = prevAuthFailure;
    };
  }, [apiKey]);

  // Helper to move active maps smoothly
  const moveMapsTo = useCallback((nextLat, nextLng, nextZoom) => {
    const pos = { lat: nextLat, lng: nextLng };
    setViewCenter(pos);
    if (nextZoom) setViewZoom(nextZoom);

    if (previewMapRef.current) {
      previewMapRef.current.panTo(pos);
      if (nextZoom) previewMapRef.current.setZoom(nextZoom);
    }
    if (fsMapRef.current) {
      fsMapRef.current.panTo(pos);
      if (nextZoom) fsMapRef.current.setZoom(nextZoom);
      setFsCenter(pos);
    }
  }, []);

  // 2. Initialize inline preview Google Map
  useEffect(() => {
    if (!sdkReady || mapError || !previewContainerRef.current || previewMapRef.current) return;
    const gm = window.google?.maps;
    if (!gm?.Map) return;

    const map = new gm.Map(previewContainerRef.current, {
      center: viewCenter,
      zoom: viewZoom,
      mapTypeId: mapType,
      disableDefaultUI: true,
      zoomControl: true,
      zoomControlOptions: { position: gm.ControlPosition.LEFT_TOP },
      gestureHandling: 'cooperative',
      clickableIcons: false,
      streetViewControl: false,
      fullscreenControl: false,
    });
    previewMapRef.current = map;

    const marker = new gm.Marker({
      position: viewCenter,
      map: hasConfirmedPin ? map : null,
      draggable: true,
      icon: buildGreenlandPinIcon(gm),
      title: 'Ubicación de entrega',
    });
    previewMarkerRef.current = marker;

    const dragListener = marker.addListener('dragend', () => {
      const pos = marker.getPosition();
      if (!pos) return;
      const nextLat = pos.lat();
      const nextLng = pos.lng();
      setViewCenter({ lat: nextLat, lng: nextLng });
      onPinPlacedRef.current(nextLat, nextLng);
    });

    const clickListener = map.addListener('click', (e) => {
      if (!e?.latLng) return;
      const clickLat = e.latLng.lat();
      const clickLng = e.latLng.lng();
      marker.setPosition({ lat: clickLat, lng: clickLng });
      marker.setMap(map);
      setViewCenter({ lat: clickLat, lng: clickLng });
      onPinPlacedRef.current(clickLat, clickLng);
    });

    return () => {
      gm.event.removeListener(dragListener);
      gm.event.removeListener(clickListener);
      marker.setMap(null);
      previewMarkerRef.current = null;
      previewMapRef.current = null;
    };
  }, [sdkReady, mapError]);

  // Keep preview marker & mapType synced with props/state
  useEffect(() => {
    if (previewMapRef.current) {
      previewMapRef.current.setMapTypeId(mapType);
    }
    if (fsMapRef.current) {
      fsMapRef.current.setMapTypeId(mapType);
    }
  }, [mapType]);

  useEffect(() => {
    const map = previewMapRef.current;
    const marker = previewMarkerRef.current;
    if (!map || !marker) return;

    if (hasConfirmedPin) {
      const pos = { lat, lng };
      marker.setPosition(pos);
      if (!marker.getMap()) marker.setMap(map);
    } else {
      marker.setMap(null);
    }
  }, [hasConfirmedPin, lat, lng]);

  // 3. Auto-jump map to the typed address / postal code (when pin isn't confirmed yet)
  useEffect(() => {
    if (!addressKey || hasConfirmedPin) return;
    if (addressKey === lastAutoGeocodedKeyRef.current) return;

    const timer = setTimeout(async () => {
      const currentInfo = addressInfoRef.current;
      const reqId = ++geocodeReqIdRef.current;
      setLocatingAddress(true);
      const result = await geocodeAddressInfo(currentInfo);
      if (reqId !== geocodeReqIdRef.current) return;
      setLocatingAddress(false);

      if (result) {
        lastAutoGeocodedKeyRef.current = addressKey;
        moveMapsTo(result.lat, result.lng, result.zoom);
        const labelByPrecision = {
          street: 'Mapa centrado en tu calle',
          colony: 'Mapa centrado en tu colonia',
          zip: `Mapa centrado en CP ${currentInfo?.zip || ''}`.trim(),
          city: `Mapa centrado en ${currentInfo?.municipality || 'tu ciudad'}`,
        };
        setAutoCenteredLabel(labelByPrecision[result.precision] || 'Mapa centrado en tu zona');
      }
    }, 900);

    return () => clearTimeout(timer);
  }, [addressKey, hasConfirmedPin, moveMapsTo]);

  // Manual "Ir a mi dirección" action (works both inline & fullscreen)
  const handleCenterOnTypedAddress = useCallback(async () => {
    if (!addressKey) {
      alert('Primero captura al menos tu código postal, colonia o calle arriba.');
      return;
    }
    const currentInfo = addressInfoRef.current;
    const reqId = ++geocodeReqIdRef.current;
    setLocatingAddress(true);
    setFsSearchError('');
    const result = await geocodeAddressInfo(currentInfo);
    if (reqId !== geocodeReqIdRef.current) return;
    setLocatingAddress(false);

    if (result) {
      lastAutoGeocodedKeyRef.current = addressKey;
      moveMapsTo(result.lat, result.lng, result.zoom);
      setAutoCenteredLabel('Mapa centrado en tu dirección');
      if (isFullscreen && result.formattedAddress) {
        setFsAddressHint(result.formattedAddress);
      }
    } else {
      setFsSearchError('No encontramos esa dirección exacta. Mueve el mapa o busca una avenida cercana.');
    }
  }, [addressKey, isFullscreen, moveMapsTo]);

  // GPS action
  const handleUseMyLocation = useCallback(
    ({ confirmImmediately = false } = {}) => {
      if (!navigator.geolocation) {
        alert('Tu navegador no soporta geolocalización.');
        return;
      }
      setLocatingGps(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setLocatingGps(false);
          const myLat = pos.coords.latitude;
          const myLng = pos.coords.longitude;
          moveMapsTo(myLat, myLng, 18);
          setAutoCenteredLabel('');
          if (confirmImmediately) {
            onPinPlacedRef.current(myLat, myLng);
          }
        },
        () => {
          setLocatingGps(false);
          alert('No se pudo obtener tu ubicación GPS. Verifica los permisos de ubicación de tu navegador.');
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 }
      );
    },
    [moveMapsTo]
  );

  // 4. Fullscreen Uber-style modal lifecycle & Google Map init
  const openFullscreen = () => {
    const startCenter = hasConfirmedPin ? { lat, lng } : viewCenter;
    setFsCenter(startCenter);
    setFsSearchError('');
    setIsFullscreen(true);
  };

  useEffect(() => {
    if (!isFullscreen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    if (!sdkReady || mapError || !fsContainerRef.current || !window.google?.maps?.Map) {
      return () => {
        document.body.style.overflow = prevOverflow;
      };
    }

    let cancelled = false;
    const gm = window.google.maps;
    const startCenter = hasConfirmedPin ? { lat, lng } : viewCenter;
    const startZoom = hasConfirmedPin ? Math.max(viewZoom, 17) : Math.max(viewZoom, 15);

    const map = new gm.Map(fsContainerRef.current, {
      center: startCenter,
      zoom: startZoom,
      mapTypeId: mapType,
      disableDefaultUI: true,
      gestureHandling: 'greedy',
      clickableIcons: false,
      streetViewControl: false,
      fullscreenControl: false,
    });
    fsMapRef.current = map;

    const dragStartListener = map.addListener('dragstart', () => {
      setFsDragging(true);
    });

    const centerChangedListener = map.addListener('center_changed', () => {
      const c = map.getCenter();
      if (c) {
        setFsCenter({ lat: c.lat(), lng: c.lng() });
      }
    });

    const idleListener = map.addListener('idle', () => {
      setFsDragging(false);
      const c = map.getCenter();
      if (!c) return;
      const cLat = c.lat();
      const cLng = c.lng();
      setFsCenter({ lat: cLat, lng: cLng });

      if (fsReverseTimerRef.current) clearTimeout(fsReverseTimerRef.current);
      fsReverseTimerRef.current = setTimeout(async () => {
        const hint = await reverseGeocodeCoords(cLat, cLng);
        if (!cancelled && hint) setFsAddressHint(hint);
      }, 350);
    });

    const clickListener = map.addListener('click', (e) => {
      if (e?.latLng) {
        map.panTo(e.latLng);
      }
    });

    // Initial reverse geocode hint
    reverseGeocodeCoords(startCenter.lat, startCenter.lng).then((hint) => {
      if (!cancelled && hint) setFsAddressHint(hint);
    });

    return () => {
      cancelled = true;
      document.body.style.overflow = prevOverflow;
      if (fsReverseTimerRef.current) clearTimeout(fsReverseTimerRef.current);
      gm.event.removeListener(dragStartListener);
      gm.event.removeListener(centerChangedListener);
      gm.event.removeListener(idleListener);
      gm.event.removeListener(clickListener);
      fsMapRef.current = null;
    };
  }, [isFullscreen, sdkReady, mapError]);

  const handleFullscreenSearch = async (e) => {
    e?.preventDefault?.();
    if (!fsSearchText.trim() || fsSearching) return;
    setFsSearching(true);
    setFsSearchError('');
    const result = await geocodeFreeText(fsSearchText, addressInfo);
    setFsSearching(false);

    if (result) {
      moveMapsTo(result.lat, result.lng, result.zoom);
      if (result.formattedAddress) setFsAddressHint(result.formattedAddress);
    } else {
      setFsSearchError('No se encontró ese lugar. Intenta con calle y colonia, o código postal.');
    }
  };

  const handleConfirmFullscreenPin = () => {
    const finalZoom = fsMapRef.current?.getZoom?.() || Math.max(viewZoom, 17);
    setViewCenter(fsCenter);
    setViewZoom(finalZoom);
    if (previewMapRef.current) {
      previewMapRef.current.setCenter(fsCenter);
      previewMapRef.current.setZoom(finalZoom);
    }
    onPinPlacedRef.current(fsCenter.lat, fsCenter.lng);
    setAutoCenteredLabel('');
    setIsFullscreen(false);
  };

  const toggleMapType = () => {
    setMapType((prev) => (prev === 'roadmap' ? 'hybrid' : 'roadmap'));
  };

  const handleFsZoom = (delta) => {
    if (!fsMapRef.current) return;
    const current = fsMapRef.current.getZoom() || 16;
    fsMapRef.current.setZoom(Math.min(20, Math.max(5, current + delta)));
  };

  return (
    <div className="space-y-2.5">
      {/* Inline Map Preview Card */}
      <div className="relative rounded-2xl overflow-hidden border border-slate-300 bg-slate-100 shadow-inner">
        {mapError ? (
          <div className="h-56 flex flex-col items-center justify-center p-5 text-center bg-slate-50 gap-2">
            <AlertTriangle className="w-7 h-7 text-amber-500" />
            <p className="text-xs font-bold text-slate-700">
              No se pudo cargar Google Maps en este momento.
            </p>
            <p className="text-[11px] text-slate-500 max-w-xs">
              Puedes usar el botón de GPS abajo para capturar tu ubicación exacta y completar tu pedido.
            </p>
          </div>
        ) : (
          <>
            <div
              ref={previewContainerRef}
              className="w-full h-64"
              style={{ minHeight: '256px', width: '100%' }}
            />

            {!sdkReady && (
              <div className="absolute inset-0 bg-slate-100/90 flex flex-col items-center justify-center gap-2 z-10">
                <Loader2 className="w-6 h-6 animate-spin text-[#6a9a04]" />
                <span className="text-xs font-semibold text-slate-500">Cargando Google Maps...</span>
              </div>
            )}

            {/* Top-right floating controls on inline preview */}
            {sdkReady && (
              <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleMapType}
                  className="px-2.5 py-1.5 text-[11px] font-bold bg-white/95 text-slate-700 rounded-lg shadow-md border border-slate-200 hover:bg-slate-50 cursor-pointer flex items-center gap-1"
                  title="Cambiar vista Mapa / Satélite"
                >
                  <Layers size={13} className="text-[#6a9a04]" />
                  {mapType === 'hybrid' ? 'Mapa' : 'Satélite'}
                </button>
                <button
                  type="button"
                  onClick={openFullscreen}
                  className="px-2.5 py-1.5 text-[11px] font-bold bg-[#6a9a04] text-white rounded-lg shadow-md border-none hover:bg-[#5a8403] cursor-pointer flex items-center gap-1"
                  title="Abrir mapa en pantalla completa"
                >
                  <Maximize2 size={13} />
                  Ampliar
                </button>
              </div>
            )}

            {/* Subtle status banner when auto-geocoding or auto-centered */}
            {(locatingAddress || (autoCenteredLabel && !hasConfirmedPin)) && (
              <div className="absolute bottom-2.5 left-2.5 right-2.5 z-10 pointer-events-none flex justify-center">
                <div className="px-3 py-1.5 rounded-full bg-slate-900/85 text-white text-[11px] font-semibold shadow-lg flex items-center gap-1.5 backdrop-blur-sm">
                  {locatingAddress ? (
                    <>
                      <Loader2 size={12} className="animate-spin text-[#a3e635]" />
                      <span>Ubicando tu dirección en el mapa...</span>
                    </>
                  ) : (
                    <>
                      <MapPin size={12} className="text-[#a3e635] shrink-0" />
                      <span className="truncate">{autoCenteredLabel} · Amplía para confirmar el pin</span>
                    </>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Primary Action Buttons below preview (touch-friendly, never cover the map) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {!mapError && (
          <button
            type="button"
            onClick={openFullscreen}
            disabled={!sdkReady}
            className="w-full py-2.5 px-3.5 rounded-xl bg-[#6a9a04] hover:bg-[#5a8403] text-white text-xs font-bold shadow-sm transition-all cursor-pointer border-none flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Maximize2 size={15} />
            {hasConfirmedPin ? 'Ajustar pin en pantalla grande' : 'Abrir mapa grande y colocar pin'}
          </button>
        )}

        <button
          type="button"
          onClick={() => handleUseMyLocation({ confirmImmediately: true })}
          disabled={locatingGps}
          className="w-full py-2.5 px-3.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold shadow-sm border border-slate-300 transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {locatingGps ? (
            <Loader2 size={15} className="animate-spin text-[#6a9a04]" />
          ) : (
            <Navigation size={15} className="text-[#6a9a04]" />
          )}
          {locatingGps ? 'Obteniendo GPS...' : 'Usar mi ubicación GPS actual'}
        </button>
      </div>

      {/* Quick button to re-center on typed address */}
      {!mapError && addressKey && (
        <button
          type="button"
          onClick={handleCenterOnTypedAddress}
          disabled={locatingAddress}
          className="w-full py-2 px-3 rounded-xl bg-purple-50 hover:bg-purple-100/80 text-purple-800 text-[11px] font-bold border border-purple-200 transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          {locatingAddress ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <Crosshair size={13} />
          )}
          Centrar mapa en la dirección / CP capturado arriba
        </button>
      )}

      {/* Confirmation status */}
      {hasConfirmedPin && (
        <p className="text-[11px] text-[#6a9a04] font-bold flex items-center gap-1.5 bg-green-50 border border-green-200 rounded-xl px-3 py-2">
          <Check size={14} className="shrink-0" />
          <span>Pin confirmado:</span>
          <span className="font-mono text-[10px]">
            {lat.toFixed(6)}, {lng.toFixed(6)}
          </span>
        </p>
      )}

      {/* ============================================================ */}
      {/* FULLSCREEN MODAL — UBER-STYLE FIXED CENTER PIN               */}
      {/* ============================================================ */}
      {isFullscreen && (
        <div
          className="fixed inset-0 z-[9999] bg-white flex flex-col"
          style={{ height: '100dvh' }}
          role="dialog"
          aria-modal="true"
          aria-label="Seleccionar ubicación en mapa"
        >
          {/* Top Header + Search Bar */}
          <div className="bg-white border-b border-slate-200 px-3 pt-3 pb-2.5 shadow-sm z-30 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setIsFullscreen(false)}
                  className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center border-none cursor-pointer shrink-0"
                  aria-label="Cerrar mapa"
                >
                  <X size={18} />
                </button>
                <div className="min-w-0">
                  <p className="text-sm font-black text-slate-900 truncate m-0">
                    Coloca el pin en el domicilio
                  </p>
                  <p className="text-[11px] text-slate-500 truncate m-0">
                    Arrastra el mapa o toca un punto para centrar el pin
                  </p>
                </div>
              </div>
            </div>

            {/* Search bar inside fullscreen */}
            <div className="flex gap-1.5">
              <div className="relative flex-1">
                <Search
                  size={15}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                />
                <input
                  type="text"
                  value={fsSearchText}
                  onChange={(e) => setFsSearchText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleFullscreenSearch();
                    }
                  }}
                  placeholder="Buscar calle, colonia, fraccionamiento o CP..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-[#6a9a04]/30 focus:border-[#6a9a04] text-slate-800 placeholder:text-slate-400"
                />
              </div>
              <button
                type="button"
                onClick={handleFullscreenSearch}
                disabled={fsSearching || !fsSearchText.trim()}
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold border-none cursor-pointer disabled:opacity-40 shrink-0 flex items-center gap-1"
              >
                {fsSearching ? <Loader2 size={14} className="animate-spin" /> : 'Buscar'}
              </button>
            </div>
            {fsSearchError && (
              <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 m-0">
                {fsSearchError}
              </p>
            )}
          </div>

          {/* Fullscreen Map Canvas + Fixed Uber-style Center Pin */}
          <div className="relative flex-1 w-full bg-slate-100">
            <div ref={fsContainerRef} className="w-full h-full" />

            {/* Fixed Center Pin (Uber-style) */}
            <div className="pointer-events-none absolute left-1/2 top-1/2 z-20">
              {/* Ground target dot */}
              <div
                className={`absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/35 transition-all duration-150 ${
                  fsDragging ? 'w-2.5 h-1.5 opacity-60' : 'w-3.5 h-2 opacity-45'
                }`}
              />
              {/* Teardrop Pin whose tip touches exact center */}
              <div
                className={`absolute left-0 top-0 -translate-x-1/2 transition-transform duration-150 ease-out drop-shadow-lg ${
                  fsDragging ? '-translate-y-[calc(100%+12px)] scale-110' : '-translate-y-full scale-100'
                }`}
              >
                <svg width="42" height="52" viewBox="0 0 38 48" xmlns="http://www.w3.org/2000/svg">
                  <path
                    d="M19 2C10.163 2 3 9.163 3 18c0 11.2 14.1 26.2 15.1 27.2a1.3 1.3 0 0 0 1.8 0C20.9 44.2 35 29.2 35 18 35 9.163 27.837 2 19 2z"
                    fill="#6a9a04"
                    stroke="#ffffff"
                    strokeWidth="3"
                  />
                  <circle cx="19" cy="18" r="6" fill="#ffffff" />
                </svg>
              </div>
            </div>

            {/* Right-side Floating Map Controls */}
            <div className="absolute right-3 top-3 z-20 flex flex-col gap-2">
              <button
                type="button"
                onClick={toggleMapType}
                className="px-3 py-2 rounded-xl bg-white/95 hover:bg-white text-slate-800 text-xs font-bold shadow-lg border border-slate-200 cursor-pointer flex items-center gap-1.5"
                title="Cambiar entre Mapa y Satélite"
              >
                <Layers size={15} className="text-[#6a9a04]" />
                <span>{mapType === 'hybrid' ? 'Mapa' : 'Satélite'}</span>
              </button>

              {addressKey && (
                <button
                  type="button"
                  onClick={handleCenterOnTypedAddress}
                  disabled={locatingAddress}
                  className="px-3 py-2 rounded-xl bg-white/95 hover:bg-white text-purple-800 text-xs font-bold shadow-lg border border-purple-200 cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                  title="Ir a la dirección que escribiste"
                >
                  {locatingAddress ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <Crosshair size={15} />
                  )}
                  <span>Mi dirección</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handleUseMyLocation({ confirmImmediately: false })}
                disabled={locatingGps}
                className="px-3 py-2 rounded-xl bg-white/95 hover:bg-white text-slate-800 text-xs font-bold shadow-lg border border-slate-200 cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                title="Ir a mi ubicación GPS actual"
              >
                {locatingGps ? (
                  <Loader2 size={15} className="animate-spin text-[#6a9a04]" />
                ) : (
                  <Navigation size={15} className="text-[#6a9a04]" />
                )}
                <span>Mi GPS</span>
              </button>
            </div>

            {/* Zoom +/- Controls bottom-right */}
            <div className="absolute right-3 bottom-4 z-20 flex flex-col bg-white/95 rounded-xl shadow-lg border border-slate-200 overflow-hidden">
              <button
                type="button"
                onClick={() => handleFsZoom(1)}
                className="w-10 h-10 flex items-center justify-center text-slate-700 hover:bg-slate-100 border-none border-b border-slate-200 cursor-pointer bg-transparent"
                aria-label="Acercar"
              >
                <Plus size={18} />
              </button>
              <button
                type="button"
                onClick={() => handleFsZoom(-1)}
                className="w-10 h-10 flex items-center justify-center text-slate-700 hover:bg-slate-100 border-none cursor-pointer bg-transparent"
                aria-label="Alejar"
              >
                <Minus size={18} />
              </button>
            </div>
          </div>

          {/* Bottom Confirmation Sheet */}
          <div className="bg-white border-t border-slate-200 px-4 py-3.5 shadow-[0_-6px_20px_rgba(0,0,0,0.08)] z-30 space-y-2.5">
            <div className="flex items-start gap-2">
              <MapPin size={16} className="text-[#6a9a04] shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-slate-800 m-0 truncate">
                  {fsDragging
                    ? 'Soltando pin...'
                    : fsAddressHint || 'Ubicación seleccionada en el mapa'}
                </p>
                <p className="text-[11px] font-mono text-slate-500 m-0">
                  {fsCenter.lat.toFixed(6)}, {fsCenter.lng.toFixed(6)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleConfirmFullscreenPin}
              disabled={fsDragging}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#6a9a04] to-[#5a8403] hover:shadow-lg text-white text-sm font-black border-none cursor-pointer transition-all disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <Check size={18} />
              Confirmar esta ubicación
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
