import {
  buildAddressQueries,
  getAddressGeocodeKey,
  geocodeAddressInfo,
  resetGeocoderStateForTests,
} from './mapGeocoder';

describe('mapGeocoder', () => {
  beforeEach(() => {
    resetGeocoderStateForTests();
    delete window.google;
    global.fetch = jest.fn();
  });

  test('builds cascading queries from most specific street down to postal code and city', () => {
    const queries = buildAddressQueries({
      street: 'Gerona',
      extNumber: '245',
      colony: 'Residencial San Alberto',
      municipality: 'Saltillo',
      zip: '25204',
      state: 'Coahuila',
    });

    expect(queries.map((q) => q.precision)).toEqual(['street', 'street', 'colony', 'zip', 'city']);
    expect(queries[0].query).toBe('Gerona 245, Residencial San Alberto, 25204, Saltillo, Coahuila, México');
    expect(queries[1].query).toBe('Gerona, Residencial San Alberto, 25204, Saltillo, Coahuila, México');
    expect(queries[3].query).toBe('25204, Saltillo, Coahuila, México');
  });

  test('getAddressGeocodeKey only activates with a valid 5-digit zip or street/colony + locality', () => {
    expect(getAddressGeocodeKey({ zip: '252' })).toBe('');
    expect(getAddressGeocodeKey({ street: 'Gerona' })).toBe('');
    expect(getAddressGeocodeKey({ zip: '25204' })).toBe('|||25204||');
    expect(getAddressGeocodeKey({ street: 'Gerona', municipality: 'Saltillo' })).toBe('gerona|||saltillo|'.replace('|||', '||||'));
  });

  test('falls back to Nominatim when Google Geocoder returns REQUEST_DENIED', async () => {
    window.google = {
      maps: {
        Geocoder: jest.fn().mockImplementation(() => ({
          geocode: (_req, cb) => cb([], 'REQUEST_DENIED'),
        })),
      },
    };

    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => [
        {
          lat: '25.483310',
          lon: '-100.949944',
          display_name: '25204, Saltillo, Coahuila, México',
        },
      ],
    });

    const result = await geocodeAddressInfo({
      zip: '25204',
      municipality: 'Saltillo',
      state: 'Coahuila',
    });

    expect(result).toEqual({
      lat: 25.48331,
      lng: -100.949944,
      formattedAddress: '25204, Saltillo, Coahuila, México',
      isExact: false,
      source: 'nominatim',
      zoom: 15,
      precision: 'zip',
    });
  });

  test('uses Google Geocoder first when available and returns exact zoom', async () => {
    window.google = {
      maps: {
        Geocoder: jest.fn().mockImplementation(() => ({
          geocode: (_req, cb) =>
            cb(
              [
                {
                  formatted_address: 'Gerona 245, Saltillo, Coah., México',
                  geometry: {
                    location: { lat: () => 25.48331, lng: () => -100.949944 },
                    location_type: 'ROOFTOP',
                  },
                },
              ],
              'OK'
            ),
        })),
      },
    };

    const result = await geocodeAddressInfo({
      street: 'Gerona',
      extNumber: '245',
      municipality: 'Saltillo',
      state: 'Coahuila',
    });

    expect(result.source).toBe('google');
    expect(result.zoom).toBe(18);
    expect(result.lat).toBeCloseTo(25.48331, 5);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
