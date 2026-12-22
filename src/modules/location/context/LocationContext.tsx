import React, { createContext, useCallback, useRef, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import DeviceInfo from 'react-native-device-info';
import Geolocation from '@react-native-community/geolocation';
import { API_SETTINGS } from '../../../app/config';
import { reverseGeocodeCoordinates } from '../services/geocodingService';
import {
  GpsFetchResult,
  LocationCoordinates,
  LocationErrorCode,
  UserLocation,
} from '../types';

export interface LocationContextType {
  location: UserLocation;
  fetchLiveGpsLocation: () => Promise<UserLocation | null>;
  fetchLiveGpsDetailed: () => Promise<GpsFetchResult>;
  setManualLocation: (
    shortAddress: string,
    fullAddress: string,
    extra?: Partial<UserLocation>,
  ) => void;
  isPickerVisible: boolean;
  openLocationPicker: () => void;
  closeLocationPicker: () => void;
}

const MAX_ACCEPTABLE_ACCURACY_METERS = 3000;
const APPROXIMATE_ACCURACY_THRESHOLD_METERS = 150;

const isValidCoordPair = (lat: number, lng: number): boolean =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  !(lat === 0 && lng === 0) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lng) <= 180;

const DEFAULT_LOCATION: UserLocation = {
  shortAddress: '',
  formattedAddress: '',
  locality: '',
  city: API_SETTINGS.defaultCity,
  state: API_SETTINGS.defaultState,
  postalCode: API_SETTINGS.defaultPostalCode,
  country: API_SETTINGS.defaultCountry,
  coordinates: API_SETTINGS.defaultCoordinates,
  isLiveGps: false,
  isLoading: false,
  error: null,
  errorCode: null,
};

export const LocationContext = createContext<LocationContextType | undefined>(undefined);

export const LocationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [location, setLocation] = useState<UserLocation>(DEFAULT_LOCATION);
  const [isPickerVisible, setIsPickerVisible] = useState<boolean>(false);

  // Monotonic sequence ID to ignore stale GPS / geocoding responses if user switches or edits location
  const activeRequestIdRef = useRef<number>(0);

  const checkOrRequestAndroidPermission = useCallback(async (): Promise<
    'granted' | 'denied' | 'blocked'
  > => {
    if (Platform.OS !== 'android') return 'granted';

    try {
      const fineCheck = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      );
      const coarseCheck = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
      );
      if (fineCheck || coarseCheck) return 'granted';

      const results = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
      ]);

      const fineRes = results[PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
      const coarseRes = results[PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION];

      if (
        fineRes === PermissionsAndroid.RESULTS.GRANTED ||
        coarseRes === PermissionsAndroid.RESULTS.GRANTED
      ) {
        return 'granted';
      }

      if (
        fineRes === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ||
        coarseRes === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN
      ) {
        return 'blocked';
      }

      return 'denied';
    } catch (err) {
      console.warn('Location permission request error:', err);
      return 'denied';
    }
  }, []);

  const fetchLiveGpsDetailed = useCallback(async (): Promise<GpsFetchResult> => {
    const requestId = ++activeRequestIdRef.current;
    setLocation(prev => ({ ...prev, isLoading: true, error: null, errorCode: null }));

    const failWith = (errorCode: LocationErrorCode, errorMessage: string): GpsFetchResult => {
      if (requestId === activeRequestIdRef.current) {
        setLocation(prev => ({
          ...prev,
          isLoading: false,
          error: errorMessage,
          errorCode,
        }));
      }
      return { ok: false, errorCode, errorMessage };
    };

    const permStatus = await checkOrRequestAndroidPermission();
    if (requestId !== activeRequestIdRef.current) {
      return { ok: false, errorCode: 'POSITION_UNAVAILABLE', errorMessage: 'Cancelled by newer request' };
    }
    if (permStatus === 'blocked') {
      return failWith(
        'PERMISSION_BLOCKED',
        'Location permission is blocked in device settings. Please enable location access in Settings.',
      );
    }
    if (permStatus === 'denied') {
      return failWith(
        'PERMISSION_DENIED',
        'Location permission was denied. Allow location access or enter your address manually.',
      );
    }

    try {
      const gpsHardwareEnabled = await DeviceInfo.isLocationEnabled();
      if (!gpsHardwareEnabled) {
        return failWith(
          'GPS_DISABLED',
          'Device location (GPS) is turned off. Please enable Location services.',
        );
      }
    } catch {
      // Proceed to Geolocation call if DeviceInfo check is unsupported
    }

    Geolocation.setRNConfiguration({
      skipPermissionRequests: false,
      authorizationLevel: 'whenInUse',
      locationProvider: 'auto',
    });

    const getPosition = (
      highAccuracy: boolean,
      timeoutMs: number,
      maximumAgeMs: number,
    ): Promise<any> => {
      return new Promise((resolve, reject) => {
        Geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: highAccuracy,
          timeout: timeoutMs,
          maximumAge: maximumAgeMs,
        });
      });
    };

    let position: any = null;
    let lastGeoErrCode: number | undefined;

    // 1. Prefer fresh high-accuracy satellite/fused fix (10s timeout, maximumAge 0)
    try {
      position = await getPosition(true, 10000, 0);
    } catch (gpsErr: any) {
      lastGeoErrCode = gpsErr?.code;
      console.log('High accuracy GPS notice, attempting indoor/balanced provider:', gpsErr);
    }

    if (requestId !== activeRequestIdRef.current) {
      return { ok: false, errorCode: 'POSITION_UNAVAILABLE', errorMessage: 'Cancelled by newer request' };
    }

    // 2. Indoor fallback to network/Wi-Fi provider when satellite fix times out
    if (!position) {
      try {
        position = await getPosition(false, 8000, 15000);
      } catch (netErr: any) {
        lastGeoErrCode = netErr?.code ?? lastGeoErrCode;
        console.log('Network location provider error:', netErr);
      }
    }

    if (requestId !== activeRequestIdRef.current) {
      return { ok: false, errorCode: 'POSITION_UNAVAILABLE', errorMessage: 'Cancelled by newer request' };
    }

    if (!position?.coords) {
      if (lastGeoErrCode === 1) {
        return failWith('PERMISSION_DENIED', 'Location permission denied by system.');
      }
      if (lastGeoErrCode === 3) {
        return failWith(
          'TIMEOUT',
          'GPS signal timed out indoors. Move near a window or enter your address manually.',
        );
      }
      return failWith(
        'POSITION_UNAVAILABLE',
        'Unable to acquire device location. Check GPS signal or enter your address manually.',
      );
    }

    const rawLat = Number(position.coords.latitude);
    const rawLng = Number(position.coords.longitude);
    if (!isValidCoordPair(rawLat, rawLng)) {
      return failWith(
        'INVALID_COORDINATES',
        'Device returned invalid GPS coordinates. Please retry or enter your address manually.',
      );
    }

    const rawAccuracy = Number(position.coords.accuracy);
    const accuracyMeters =
      Number.isFinite(rawAccuracy) && rawAccuracy > 0 ? Math.round(rawAccuracy) : undefined;

    if (accuracyMeters !== undefined && accuracyMeters > MAX_ACCEPTABLE_ACCURACY_METERS) {
      return failWith(
        'POOR_ACCURACY',
        `Detected location accuracy is too coarse (±${accuracyMeters}m). Please turn on high-accuracy GPS or enter your address manually.`,
      );
    }

    const isApproximate =
      accuracyMeters !== undefined && accuracyMeters > APPROXIMATE_ACCURACY_THRESHOLD_METERS;

    const coords: LocationCoordinates = {
      latitude: Number(rawLat.toFixed(7)),
      longitude: Number(rawLng.toFixed(7)),
    };

    try {
      const geocoded = await reverseGeocodeCoordinates(coords);

      if (requestId !== activeRequestIdRef.current) {
        return { ok: false, errorCode: 'POSITION_UNAVAILABLE', errorMessage: 'Superseded by newer location' };
      }

      const geocodeFailed = Boolean(
        !geocoded.street && !geocoded.locality && !geocoded.city && !geocoded.postalCode,
      );

      const updatedLocation: UserLocation = {
        formattedAddress:
          geocoded.formattedAddress ||
          (geocodeFailed
            ? `${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`
            : 'Current Location'),
        shortAddress:
          geocoded.shortAddress ||
          (geocodeFailed
            ? isApproximate
              ? 'Approximate GPS Area'
              : 'GPS Coordinates Detected'
            : 'Current GPS Location'),
        locality: geocoded.locality || geocoded.subLocality || '',
        subLocality: geocoded.subLocality || '',
        street: geocoded.street || '',
        houseNumber: geocoded.houseNumber || '',
        city: geocoded.city || '',
        state: geocoded.state || '',
        postalCode: geocoded.postalCode || '',
        country: geocoded.country || '',
        countryCode: geocoded.countryCode || '',
        coordinates: coords,
        accuracyMeters,
        isApproximate,
        geocodeFailed,
        timestamp: typeof position.timestamp === 'number' ? position.timestamp : Date.now(),
        isLiveGps: true,
        isLoading: false,
        error: null,
        errorCode: null,
      };

      setLocation(updatedLocation);
      return { ok: true, location: updatedLocation };
    } catch (err) {
      console.warn('GPS geocoding error:', err);
      const fallbackLoc: UserLocation = {
        formattedAddress: `${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`,
        shortAddress: isApproximate ? 'Approximate GPS Area' : 'GPS Coordinates Detected',
        coordinates: coords,
        accuracyMeters,
        isApproximate,
        geocodeFailed: true,
        timestamp: typeof position.timestamp === 'number' ? position.timestamp : Date.now(),
        isLiveGps: true,
        isLoading: false,
        error: null,
        errorCode: null,
      };
      if (requestId === activeRequestIdRef.current) {
        setLocation(fallbackLoc);
      }
      return { ok: true, location: fallbackLoc };
    }
  }, [checkOrRequestAndroidPermission]);

  const fetchLiveGpsLocation = useCallback(async (): Promise<UserLocation | null> => {
    const res = await fetchLiveGpsDetailed();
    return res.ok && res.location ? res.location : null;
  }, [fetchLiveGpsDetailed]);

  const setManualLocation = useCallback(
    (shortAddress: string, fullAddress: string, extra?: Partial<UserLocation>) => {
      // Cancel any in-flight GPS response so it cannot overwrite manual user selection
      activeRequestIdRef.current += 1;
      setLocation(prev => ({
        ...prev,
        ...extra,
        shortAddress,
        formattedAddress: fullAddress,
        isLiveGps: extra?.isLiveGps ?? false,
        isApproximate: extra?.isApproximate ?? false,
        geocodeFailed: false,
        isLoading: false,
        error: null,
        errorCode: null,
      }));
      setIsPickerVisible(false);
    },
    [],
  );

  return (
    <LocationContext.Provider
      value={{
        location,
        fetchLiveGpsLocation,
        fetchLiveGpsDetailed,
        setManualLocation,
        isPickerVisible,
        openLocationPicker: () => setIsPickerVisible(true),
        closeLocationPicker: () => setIsPickerVisible(false),
      }}
    >
      {children}
    </LocationContext.Provider>
  );
};
