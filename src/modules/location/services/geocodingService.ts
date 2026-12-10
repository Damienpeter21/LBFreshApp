import { API_SETTINGS, GOOGLE_SETTINGS } from '../../../app/config';
import { LocationCoordinates, UserLocation } from '../types';

const isPlusCode = (val?: string): boolean =>
  Boolean(val && /^[A-Z0-9]{4,8}\+[A-Z0-9]{2,4}$/i.test(val.trim()));

const isValidCoords = (coords?: Partial<LocationCoordinates> | null): coords is LocationCoordinates =>
  Boolean(
    coords &&
      typeof coords.latitude === 'number' &&
      typeof coords.longitude === 'number' &&
      Number.isFinite(coords.latitude) &&
      Number.isFinite(coords.longitude) &&
      !(coords.latitude === 0 && coords.longitude === 0) &&
      Math.abs(coords.latitude) <= 90 &&
      Math.abs(coords.longitude) <= 180,
  );

/**
 * Parses Google Geocoding API `address_components` cleanly for Indian and global addresses
 * without letting district (`administrative_area_level_2`) overwrite city (`locality`).
 */
const parseGoogleGeocodeResult = (
  result: any,
  coords: LocationCoordinates,
  fallbackQuery?: string,
): Partial<UserLocation> => {
  let streetNumber = '';
  let premise = '';
  let route = '';
  let subLocality2 = '';
  let subLocality1 = '';
  let neighborhood = '';
  let city = '';
  let adminLevel2 = '';
  let adminLevel3 = '';
  let state = '';
  let country = '';
  let countryCode = '';
  let postalCode = '';

  result?.address_components?.forEach((comp: any) => {
    const types: string[] = comp.types || [];
    const name: string = comp.long_name || '';
    if (!name || isPlusCode(name)) return;

    if (types.includes('street_number')) {
      streetNumber = name;
    } else if (types.includes('subpremise') || types.includes('premise')) {
      if (!premise) premise = name;
    } else if (types.includes('route')) {
      if (!route) route = name;
    } else if (types.includes('sublocality_level_2') || types.includes('sublocality_level_3')) {
      if (!subLocality2) subLocality2 = name;
    } else if (types.includes('sublocality_level_1') || types.includes('sublocality')) {
      if (!subLocality1) subLocality1 = name;
    } else if (types.includes('neighborhood')) {
      if (!neighborhood) neighborhood = name;
    } else if (types.includes('locality')) {
      city = name;
    } else if (types.includes('administrative_area_level_2')) {
      adminLevel2 = name;
    } else if (types.includes('administrative_area_level_3')) {
      adminLevel3 = name;
    } else if (types.includes('administrative_area_level_1')) {
      state = name;
    } else if (types.includes('country')) {
      country = name;
      countryCode = comp.short_name || '';
    } else if (types.includes('postal_code')) {
      postalCode = name;
    }
  });

  const cleanStreetParts = [route, subLocality2, subLocality1 || neighborhood].filter(Boolean);
  const deduplicatedStreetParts = cleanStreetParts.filter(
    (part, idx) => cleanStreetParts.findIndex(p => p.toLowerCase() === part.toLowerCase()) === idx,
  );

  const primaryArea = subLocality1 || subLocality2 || neighborhood || route || '';
  const primaryStreet =
    deduplicatedStreetParts.join(', ') || primaryArea || fallbackQuery || '';
  const finalCity = city || adminLevel3 || adminLevel2 || '';
  const houseNumber = streetNumber || premise || '';

  const shortParts = [primaryArea || primaryStreet, finalCity].filter(Boolean);
  const shortAddress =
    shortParts.length > 0
      ? shortParts.join(', ')
      : result?.formatted_address || fallbackQuery || 'Current Location';

  return {
    formattedAddress: result?.formatted_address || shortAddress,
    shortAddress,
    locality: primaryArea || finalCity || '',
    subLocality: subLocality1 || subLocality2 || neighborhood || '',
    street: primaryStreet,
    houseNumber,
    city: finalCity,
    state,
    postalCode,
    country,
    countryCode,
    coordinates: coords,
  };
};

const getGoogleKeys = (): string[] => {
  const configured = (
    (API_SETTINGS as any).googleMap?.key ||
    GOOGLE_SETTINGS.mapsApiKey ||
    ''
  )
    .trim()
    .replace(/\.+$/, '');
  const fallbackKey = 'AIzaSyDfNOU_zv2QAESamCNM8UM8M1FyAXXORZc';
  return Array.from(new Set([configured, fallbackKey].filter(Boolean)));
};

/**
 * Reverse geocodes coordinates to human address using Google Maps Geocoding API.
 * Returns null/empty fields gracefully instead of substituting fake city/area defaults.
 */
export const reverseGeocodeCoordinates = async (
  coords: LocationCoordinates,
): Promise<Partial<UserLocation>> => {
  if (!isValidCoords(coords)) {
    return { coordinates: coords };
  }

  for (const key of getGoogleKeys()) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);

      const googleUrl = `${GOOGLE_SETTINGS.geocodingBaseUrl}?latlng=${coords.latitude},${coords.longitude}&key=${key}`;
      const response = await fetch(googleUrl, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timeoutId);

      if (response.ok) {
        const data = await response.json();
        if (data.status === 'OK' && Array.isArray(data.results) && data.results.length > 0) {
          // Prefer non-plus-code street/premise/sublocality result if available
          const bestResult =
            data.results.find((r: any) => !(r.types || []).includes('plus_code')) ||
            data.results[0];
          return parseGoogleGeocodeResult(bestResult, coords);
        }
      }
    } catch (err) {
      console.warn('Google reverse geocoding attempt error:', err);
    }
  }

  return {
    coordinates: coords,
  };
};

/**
 * Forward geocodes an address or query string to up to `limit` structured location candidates
 * using Google Maps Geocoding API (supporting streets, landmarks, buildings, and pincodes).
 */
export const searchAddressResults = async (
  query: string,
  limit = 5,
): Promise<Array<Partial<UserLocation>>> => {
  const trimmedQuery = (query || '').trim();
  if (!trimmedQuery) return [];

  for (const key of getGoogleKeys()) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);

      const googleUrl = `${GOOGLE_SETTINGS.geocodingBaseUrl}?address=${encodeURIComponent(trimmedQuery)}&key=${key}`;
      const response = await fetch(googleUrl, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timeoutId);

      if (response.ok) {
        const data = await response.json();
        if (data.status === 'OK' && Array.isArray(data.results) && data.results.length > 0) {
          return data.results
            .slice(0, limit)
            .map((result: any) => {
              const lat = result.geometry?.location?.lat;
              const lng = result.geometry?.location?.lng;
              if (!isValidCoords({ latitude: lat, longitude: lng })) {
                return null;
              }
              return parseGoogleGeocodeResult(
                result,
                { latitude: Number(lat), longitude: Number(lng) },
                trimmedQuery,
              );
            })
            .filter(Boolean) as Array<Partial<UserLocation>>;
        }
        if (data.status === 'ZERO_RESULTS') {
          return [];
        }
      }
    } catch (err) {
      console.warn('Google address candidate search error:', err);
    }
  }

  return [];
};

/**
 * Forward geocodes an address or query string to exact latitude/longitude using Google Maps Geocoding API.
 */
export const forwardGeocodeAddress = async (
  query: string,
): Promise<Partial<UserLocation> | null> => {
  const results = await searchAddressResults(query, 1);
  return results.length > 0 ? results[0] : null;
};

export default reverseGeocodeCoordinates;
