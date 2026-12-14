// Address geocoding helpers for the last-mile delivery map picker.
// Prioritizes Google Maps Geocoder (when Geocoding API is enabled on the key)
// and falls back gracefully to Nominatim (OpenStreetMap) so auto-centering
// on typed address / postal code always works without blocking the customer.

let googleGeocoderDenied = false;

export function buildAddressQueries(addressInfo = {}) {
  const street = (addressInfo.street || '').trim();
  const extNumber = (addressInfo.extNumber || '').trim();
  const colony = (addressInfo.colony || '').trim();
  const municipality = (addressInfo.municipality || '').trim();
  const zip = (addressInfo.zip || '').replace(/\D/g, '').trim();
  const state = (addressInfo.state || '').trim();

  const hasValidZip = zip.length === 5;
  const localityParts = [municipality, state].filter(Boolean);
  const queries = [];

  const pushUnique = (query, zoom, precision) => {
    const cleaned = query.replace(/\s+/g, ' ').replace(/,\s*,/g, ',').trim();
    if (!cleaned) return;
    if (!queries.some((q) => q.query.toLowerCase() === cleaned.toLowerCase())) {
      queries.push({ query: cleaned, zoom, precision });
    }
  };

  // 1. Most specific: street + extNumber + colony + zip + municipality + state
  if (street && (colony || hasValidZip || localityParts.length > 0)) {
    const streetLine = extNumber ? `${street} ${extNumber}` : street;
    pushUnique(
      [streetLine, colony, hasValidZip ? zip : '', ...localityParts, 'México']
        .filter(Boolean)
        .join(', '),
      18,
      'street'
    );

    // 2. Street without exterior number (often succeeds when exact number isn't indexed)
    if (extNumber) {
      pushUnique(
        [street, colony, hasValidZip ? zip : '', ...localityParts, 'México']
          .filter(Boolean)
          .join(', '),
        17,
        'street'
      );
    }
  }

  // 3. Colony + zip + municipality + state
  if (colony && (hasValidZip || localityParts.length > 0)) {
    pushUnique(
      [colony, hasValidZip ? zip : '', ...localityParts, 'México']
        .filter(Boolean)
        .join(', '),
      16,
      'colony'
    );
  }

  // 4. Postal code + municipality + state
  if (hasValidZip) {
    pushUnique(
      [zip, ...localityParts, 'México'].filter(Boolean).join(', '),
      15,
      'zip'
    );
  }

  // 5. Broad fallback: municipality + state
  if (municipality && state) {
    pushUnique(`${municipality}, ${state}, México`, 13, 'city');
  }

  return queries;
}

export function getAddressGeocodeKey(addressInfo = {}) {
  const street = (addressInfo.street || '').trim().toLowerCase();
  const extNumber = (addressInfo.extNumber || '').trim().toLowerCase();
  const colony = (addressInfo.colony || '').trim().toLowerCase();
  const municipality = (addressInfo.municipality || '').trim().toLowerCase();
  const zip = (addressInfo.zip || '').replace(/\D/g, '').trim();
  const state = (addressInfo.state || '').trim().toLowerCase();

  // Need at least a 5-digit zip, or street + locality, or colony + locality, or municipality + state
  const hasEnough =
    zip.length === 5 ||
    (street.length >= 3 && (colony.length >= 3 || municipality.length >= 3 || state.length >= 3)) ||
    (colony.length >= 3 && (municipality.length >= 3 || state.length >= 3)) ||
    (municipality.length >= 3 && state.length >= 3);

  if (!hasEnough) return '';
  return [street, extNumber, colony, zip, municipality, state].join('|');
}

function geocodeWithGoogle(query) {
  return new Promise((resolve) => {
    if (
      googleGeocoderDenied ||
      typeof window === 'undefined' ||
      !window.google?.maps?.Geocoder
    ) {
      resolve(null);
      return;
    }

    try {
      const geocoder = new window.google.maps.Geocoder();
      geocoder.geocode(
        {
          address: query,
          componentRestrictions: { country: 'MX' },
          region: 'MX',
        },
        (results, status) => {
          if (status === 'OK' && results && results[0]?.geometry?.location) {
            const loc = results[0].geometry.location;
            const locType = results[0].geometry.location_type;
            resolve({
              lat: loc.lat(),
              lng: loc.lng(),
              formattedAddress: results[0].formatted_address || '',
              isExact: locType === 'ROOFTOP' || locType === 'RANGE_INTERPOLATED',
              source: 'google',
            });
            return;
          }
          if (status === 'REQUEST_DENIED' || status === 'OVER_DAILY_LIMIT') {
            googleGeocoderDenied = true;
          }
          resolve(null);
        }
      );
    } catch {
      resolve(null);
    }
  });
}

async function geocodeWithNominatim(query) {
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=mx&limit=1&addressdetails=0&q=${encodeURIComponent(
      query
    )}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (Array.isArray(data) && data.length > 0) {
      const lat = parseFloat(data[0].lat);
      const lng = parseFloat(data[0].lon);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return {
          lat,
          lng,
          formattedAddress: data[0].display_name || '',
          isExact: false,
          source: 'nominatim',
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function geocodeAddressInfo(addressInfo) {
  const candidates = buildAddressQueries(addressInfo);
  if (candidates.length === 0) return null;

  // Try Google Geocoder first (most accurate for Mexican streets & fraccionamientos)
  if (!googleGeocoderDenied && typeof window !== 'undefined' && window.google?.maps?.Geocoder) {
    for (const candidate of candidates) {
      const hit = await geocodeWithGoogle(candidate.query);
      if (hit) {
        return {
          ...hit,
          zoom: hit.isExact ? Math.max(candidate.zoom, 18) : candidate.zoom,
          precision: candidate.precision,
        };
      }
      if (googleGeocoderDenied) break;
    }
  }

  // Fallback to Nominatim if Google Geocoder wasn't enabled or returned nothing
  for (const candidate of candidates) {
    const hit = await geocodeWithNominatim(candidate.query);
    if (hit) {
      return {
        ...hit,
        zoom: candidate.zoom,
        precision: candidate.precision,
      };
    }
  }

  return null;
}

export async function geocodeFreeText(searchText, contextInfo = {}) {
  const trimmed = (searchText || '').trim();
  if (!trimmed) return null;

  const locality = [contextInfo.municipality, contextInfo.state, 'México']
    .filter(Boolean)
    .join(', ');
  const fullQuery = trimmed.toLowerCase().includes('méxico') || trimmed.toLowerCase().includes('mexico')
    ? trimmed
    : locality
    ? `${trimmed}, ${locality}`
    : `${trimmed}, México`;

  const googleHit = await geocodeWithGoogle(fullQuery);
  if (googleHit) {
    return {
      ...googleHit,
      zoom: googleHit.isExact ? 18 : 16,
    };
  }

  const nomHit = await geocodeWithNominatim(fullQuery);
  if (nomHit) {
    return {
      ...nomHit,
      zoom: 16,
    };
  }

  // Try raw text + México without locality constraint (in case user searched another city)
  if (locality) {
    const fallbackQuery = `${trimmed}, México`;
    const googleBroad = await geocodeWithGoogle(fallbackQuery);
    if (googleBroad) return { ...googleBroad, zoom: 16 };
    const nomBroad = await geocodeWithNominatim(fallbackQuery);
    if (nomBroad) return { ...nomBroad, zoom: 16 };
  }

  return null;
}

export function reverseGeocodeCoords(lat, lng) {
  return new Promise((resolve) => {
    if (
      googleGeocoderDenied ||
      typeof window === 'undefined' ||
      !window.google?.maps?.Geocoder
    ) {
      resolve('');
      return;
    }

    try {
      const geocoder = new window.google.maps.Geocoder();
      geocoder.geocode({ location: { lat, lng } }, (results, status) => {
        if (status === 'OK' && results && results[0]?.formatted_address) {
          resolve(results[0].formatted_address);
          return;
        }
        if (status === 'REQUEST_DENIED' || status === 'OVER_DAILY_LIMIT') {
          googleGeocoderDenied = true;
        }
        resolve('');
      });
    } catch {
      resolve('');
    }
  });
}

export function resetGeocoderStateForTests() {
  googleGeocoderDenied = false;
}
