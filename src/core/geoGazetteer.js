(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NullTrace = root.NullTrace || {};
    Object.assign(root.NullTrace, factory());
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Simplified offline continent outlines ([lon, lat] pairs) for vector radar plotting
  const WORLD_CONTINENTS = [
    // North & Central America
    [[-168, 65], [-160, 71], [-130, 70], [-95, 74], [-78, 63], [-60, 52], [-66, 44], [-75, 35], [-81, 25], [-88, 21], [-83, 9], [-78, 8], [-85, 11], [-96, 15], [-105, 20], [-115, 31], [-125, 42], [-135, 58], [-152, 60], [-168, 65]],
    // South America
    [[-79, 9], [-71, 12], [-60, 8], [-50, 1], [-35, -6], [-39, -18], [-48, -28], [-58, -38], [-66, -48], [-68, -55], [-74, -52], [-73, -38], [-71, -20], [-81, -5], [-79, 9]],
    // Europe
    [[-9, 37], [-9, 43], [-2, 44], [-5, 48], [2, 51], [8, 55], [10, 58], [5, 61], [18, 70], [32, 70], [45, 67], [58, 68], [55, 52], [44, 43], [36, 45], [29, 41], [23, 37], [16, 38], [12, 43], [5, 43], [-5, 36], [-9, 37]],
    // Africa
    [[-17, 15], [-16, 28], [-6, 36], [10, 37], [25, 32], [33, 31], [43, 12], [51, 12], [41, -2], [40, -15], [33, -26], [20, -35], [14, -22], [12, -6], [8, 4], [-8, 5], [-17, 15]],
    // Asia
    [[30, 41], [42, 42], [50, 37], [60, 25], [68, 24], [77, 8], [86, 21], [96, 16], [103, 2], [108, 12], [110, 20], [121, 31], [126, 38], [135, 44], [142, 53], [162, 60], [178, 66], [140, 72], [100, 76], [68, 70], [58, 52], [44, 43], [30, 41]],
    // Australia
    [[114, -22], [129, -14], [136, -12], [142, -11], [150, -22], [153, -29], [148, -38], [138, -35], [128, -32], [115, -34], [114, -22]],
    // UK, Japan, Madagascar, Greenland
    [[-6, 50], [1, 51], [-2, 58], [-6, 55], [-6, 50]],
    [[130, 31], [136, 34], [141, 38], [145, 44], [140, 42], [135, 36], [130, 31]],
    [[44, -25], [47, -25], [50, -13], [46, -16], [44, -25]],
    [[-52, 60], [-42, 60], [-20, 76], [-45, 83], [-70, 77], [-55, 68], [-52, 60]]
  ];

  // Offline reference catalog of major world cities [name, country, lat, lon]
  const WORLD_CITIES = [
    ['New Delhi', 'IN', 28.6139, 77.2090],
    ['Mumbai', 'IN', 19.0760, 72.8777],
    ['Bengaluru', 'IN', 12.9716, 77.5946],
    ['Hyderabad', 'IN', 17.3850, 78.4867],
    ['Chennai', 'IN', 13.0827, 80.2707],
    ['Kolkata', 'IN', 22.5726, 88.3639],
    ['Pune', 'IN', 18.5204, 73.8567],
    ['Jaipur', 'IN', 26.9124, 75.7873],
    ['London', 'UK', 51.5074, -0.1278],
    ['Manchester', 'UK', 53.4808, -2.2426],
    ['Dublin', 'IE', 53.3498, -6.2603],
    ['Paris', 'FR', 48.8566, 2.3522],
    ['Berlin', 'DE', 52.5200, 13.4050],
    ['Munich', 'DE', 48.1351, 11.5820],
    ['Amsterdam', 'NL', 52.3676, 4.9041],
    ['Zurich', 'CH', 47.3769, 8.5417],
    ['Madrid', 'ES', 40.4168, -3.7038],
    ['Rome', 'IT', 41.9028, 12.4964],
    ['Stockholm', 'SE', 59.3293, 18.0686],
    ['Warsaw', 'PL', 52.2297, 21.0122],
    ['Istanbul', 'TR', 41.0082, 28.9784],
    ['Cairo', 'EG', 30.0444, 31.2357],
    ['Dubai', 'AE', 25.2048, 55.2708],
    ['Riyadh', 'SA', 24.7136, 46.6753],
    ['Tel Aviv', 'IL', 32.0853, 34.7818],
    ['Nairobi', 'KE', -1.2921, 36.8219],
    ['Lagos', 'NG', 6.5244, 3.3792],
    ['Cape Town', 'ZA', -33.9249, 18.4241],
    ['Johannesburg', 'ZA', -26.2041, 28.0473],
    ['Tokyo', 'JP', 35.6762, 139.6503],
    ['Osaka', 'JP', 34.6937, 135.5023],
    ['Seoul', 'KR', 37.5665, 126.9780],
    ['Beijing', 'CN', 39.9042, 116.4074],
    ['Shanghai', 'CN', 31.2304, 121.4737],
    ['Shenzhen', 'CN', 22.5431, 114.0579],
    ['Taipei', 'TW', 25.0330, 121.5654],
    ['Singapore', 'SG', 1.3521, 103.8198],
    ['Bangkok', 'TH', 13.7563, 100.5018],
    ['Jakarta', 'ID', -6.2088, 106.8456],
    ['Manila', 'PH', 14.5995, 120.9842],
    ['Sydney', 'AU', -33.8688, 151.2093],
    ['Melbourne', 'AU', -37.8136, 144.9631],
    ['Auckland', 'NZ', -36.8485, 174.7633],
    ['New York', 'US', 40.7128, -74.0060],
    ['San Francisco', 'US', 37.7749, -122.4194],
    ['Los Angeles', 'US', 34.0522, -118.2437],
    ['Seattle', 'US', 47.6062, -122.3321],
    ['Chicago', 'US', 41.8781, -87.6298],
    ['Austin', 'US', 30.2672, -97.7431],
    ['Boston', 'US', 42.3601, -71.0589],
    ['Miami', 'US', 25.7617, -80.1918],
    ['Toronto', 'CA', 43.6532, -79.3832],
    ['Vancouver', 'CA', 49.2827, -123.1207],
    ['Mexico City', 'MX', 19.4326, -99.1332],
    ['Bogota', 'CO', 4.7110, -74.0721],
    ['Sao Paulo', 'BR', -23.5505, -46.6333],
    ['Rio de Janeiro', 'BR', -22.9068, -43.1729],
    ['Buenos Aires', 'AR', -34.6037, -58.3816],
    ['Santiago', 'CL', -33.4489, -70.6693]
  ];

  function toRad(deg) {
    return (deg * Math.PI) / 180;
  }

  function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  }

  function findNearestCities(lat, lon, limit = 3) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const ranked = WORLD_CITIES.map(([name, country, cLat, cLon]) => ({
      name,
      country,
      lat: cLat,
      lon: cLon,
      distanceKm: Number(haversineKm(lat, lon, cLat, cLon).toFixed(1))
    }));
    ranked.sort((a, b) => a.distanceKm - b.distanceKm);
    return ranked.slice(0, Math.max(1, limit));
  }

  return {
    WORLD_CONTINENTS,
    WORLD_CITIES,
    haversineKm,
    findNearestCities
  };
});
