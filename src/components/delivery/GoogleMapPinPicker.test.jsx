import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import GoogleMapPinPicker from './GoogleMapPinPicker';
import { resetGeocoderStateForTests } from './mapGeocoder';

function installGoogleMapsMock({ geocodeLat = 25.48331, geocodeLng = -100.949944 } = {}) {
  const mapInstances = [];

  class MockMap {
    constructor(el, opts) {
      this.el = el;
      this.center = opts.center;
      this.zoom = opts.zoom;
      this.mapTypeId = opts.mapTypeId;
      this.listeners = {};
      mapInstances.push(this);
    }
    addListener(event, cb) {
      this.listeners[event] = cb;
      return { event, cb };
    }
    panTo(pos) {
      this.center = pos;
      if (this.listeners.center_changed) this.listeners.center_changed();
      if (this.listeners.idle) this.listeners.idle();
    }
    setCenter(pos) {
      this.center = pos;
    }
    getCenter() {
      return { lat: () => this.center.lat, lng: () => this.center.lng };
    }
    setZoom(z) {
      this.zoom = z;
    }
    getZoom() {
      return this.zoom;
    }
    setMapTypeId(t) {
      this.mapTypeId = t;
    }
  }

  class MockMarker {
    constructor(opts) {
      this.position = opts.position;
      this.map = opts.map;
      this.listeners = {};
    }
    addListener(event, cb) {
      this.listeners[event] = cb;
      return { event, cb };
    }
    setPosition(pos) {
      this.position = pos;
    }
    getPosition() {
      return { lat: () => this.position.lat, lng: () => this.position.lng };
    }
    setMap(m) {
      this.map = m;
    }
    getMap() {
      return this.map;
    }
  }

  window.google = {
    maps: {
      Map: MockMap,
      Marker: MockMarker,
      Size: function Size(w, h) {
        return { w, h };
      },
      Point: function Point(x, y) {
        return { x, y };
      },
      ControlPosition: { LEFT_TOP: 1 },
      event: { removeListener: jest.fn() },
      Geocoder: jest.fn().mockImplementation(() => ({
        geocode: (req, cb) => {
          if (req.location) {
            cb([{ formatted_address: 'Calle Gerona 245, Saltillo, Coah.' }], 'OK');
            return;
          }
          cb(
            [
              {
                formatted_address: 'Calle Gerona 245, Saltillo, Coah.',
                geometry: {
                  location: { lat: () => geocodeLat, lng: () => geocodeLng },
                  location_type: 'ROOFTOP',
                },
              },
            ],
            'OK'
          );
        },
      })),
    },
  };

  return { mapInstances };
}

describe('GoogleMapPinPicker', () => {
  const originalKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY = 'TEST_FAKE_KEY';
    resetGeocoderStateForTests();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY = originalKey;
    delete window.google;
  });

  test('opens fullscreen Uber-style modal, updates center when panning, and confirms pin', async () => {
    const { mapInstances } = installGoogleMapsMock();
    const onPinPlaced = jest.fn();

    render(
      <GoogleMapPinPicker
        lat={null}
        lng={null}
        addressInfo={{}}
        onPinPlaced={onPinPlaced}
      />
    );

    const openBtn = screen.getByRole('button', {
      name: /Abrir mapa grande y colocar pin/i,
    });
    await waitFor(() => expect(openBtn).not.toBeDisabled());
    fireEvent.click(openBtn);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/Coloca el pin en el domicilio/i)).toBeInTheDocument();

    // Fullscreen map is the second Map instance created
    const fsMap = mapInstances[1];
    expect(fsMap).toBeDefined();

    // Simulate user dragging/panning map to new house coordinate
    act(() => {
      fsMap.panTo({ lat: 25.48331, lng: -100.949944 });
    });

    const confirmBtn = screen.getByRole('button', {
      name: /Confirmar esta ubicación/i,
    });
    fireEvent.click(confirmBtn);

    expect(onPinPlaced).toHaveBeenCalledWith(25.48331, -100.949944);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('auto-centers map when customer fills address / postal code', async () => {
    const { mapInstances } = installGoogleMapsMock({
      geocodeLat: 25.48331,
      geocodeLng: -100.949944,
    });
    const onPinPlaced = jest.fn();

    render(
      <GoogleMapPinPicker
        lat={null}
        lng={null}
        addressInfo={{
          street: 'Gerona',
          extNumber: '245',
          colony: 'San Alberto',
          municipality: 'Saltillo',
          zip: '25204',
          state: 'Coahuila',
        }}
        onPinPlaced={onPinPlaced}
      />
    );

    // Wait for SDK ready + preview map mount
    await waitFor(() => expect(mapInstances.length).toBeGreaterThan(0));

    // Advance past 900ms debounce
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    await waitFor(() => {
      expect(mapInstances[0].center).toEqual({ lat: 25.48331, lng: -100.949944 });
    });

    // Should auto-center preview WITHOUT silently bypassing customer pin confirmation
    expect(onPinPlaced).not.toHaveBeenCalled();
  });
});
