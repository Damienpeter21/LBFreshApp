import React, { createContext, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import Geolocation from '@react-native-community/geolocation';
import { API_SETTINGS } from '../../../app/config';
import { reverseGeocodeCoordinates } from '../services/geocodingService';
import { LocationCoordinates, UserLocation } from '../types';

export interface LocationContextType {
  location: UserLocation;
  fetchLiveGpsLocation: () => Promise<UserLocation | null>;
  setManualLocation: (
    shortAddress: string,
    fullAddress: string,
    extra?: Partial<UserLocation>,
  ) => void;
  isPickerVisible: boolean;
  openLocationPicker: () => void;
  closeLocationPicker: () => void;
}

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
};

export const LocationContext = createContext<LocationContextType | undefined>(undefined);

export const LocationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [location, setLocation] = useState<UserLocation>(DEFAULT_LOCATION);
  const [isPickerVisible, setIsPickerVisible] = useState<boolean>(false);

  const requestAndroidPermission = async (): Promise<boolean> => {
    if (Platform.OS !== 'android') return true;

    try {
      const fineCheck = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      );
      const coarseCheck = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
      );
      if (fineCheck || coarseCheck) return true;

      const results = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
      ]);

      return (
        results[PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION] ===
          PermissionsAndroid.RESULTS.GRANTED ||
        results[PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION] ===
          PermissionsAndroid.RESULTS.GRANTED
      );
    } catch (err) {
      console.warn('Location permission request error:', err);
      return false;
    }
  };

  const fetchLiveGpsLocation = async (): Promise<UserLocation | null> => {
    setLocation(prev => ({ ...prev, isLoading: true, error: null }));

    const hasPermission = await requestAndroidPermission();
    if (!hasPermission) {
      setLocation(prev => ({
        ...prev,
        isLoading: false,
        error: 'Location permission denied.',
      }));
      return null;
    }

    Geolocation.setRNConfiguration({
      skipPermissionRequests: false,
      authorizationLevel: 'whenInUse',
      locationProvider: 'auto',
    });

    const getPosition = (highAccuracy: boolean, timeoutMs: number): Promise<any> => {
      return new Promise((resolve, reject) => {
        Geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: highAccuracy,
          timeout: timeoutMs,
          maximumAge: 5000,
        });
      });
    };

    let position: any = null;

    // 1. Try high-accuracy GPS fix first (8s)
    try {
      position = await getPosition(true, 8000);
    } catch (gpsErr) {
      console.log('High accuracy GPS notice, attempting network provider:', gpsErr);
    }

    // 2. If indoors / timeout, fallback to balanced/network location provider
    if (!position) {
      try {
        position = await getPosition(false, 10000);
      } catch (netErr) {
        console.log('Network location provider error:', netErr);
      }
    }

    const rawLat = Number(position?.coords?.latitude);
    const rawLng = Number(position?.coords?.longitude);
    const hasValidCoords =
      Number.isFinite(rawLat) &&
      Number.isFinite(rawLng) &&
      !(rawLat === 0 && rawLng === 0) &&
      Math.abs(rawLat) <= 90 &&
      Math.abs(rawLng) <= 180;

    if (!hasValidCoords) {
      setLocation(prev => ({
        ...prev,
        isLoading: false,
        error: 'Unable to retrieve GPS position.',
      }));
      return null;
    }

    try {
      const coords: LocationCoordinates = {
        latitude: Number(rawLat.toFixed(7)),
        longitude: Number(rawLng.toFixed(7)),
      };

      const geocoded = await reverseGeocodeCoordinates(coords);

      const updatedLocation: UserLocation = {
        formattedAddress: geocoded.formattedAddress || 'Live GPS Location',
        shortAddress: geocoded.shortAddress || 'Current GPS Location',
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
        isLiveGps: true,
        isLoading: false,
        error: null,
      };

      setLocation(updatedLocation);
      return updatedLocation;
    } catch (err) {
      console.warn('GPS geocoding error:', err);
      setLocation(prev => ({ ...prev, isLoading: false }));
      return null;
    }
  };

  const setManualLocation = (
    shortAddress: string,
    fullAddress: string,
    extra?: Partial<UserLocation>,
  ) => {
    setLocation(prev => ({
      ...prev,
      ...extra,
      shortAddress,
      formattedAddress: fullAddress,
      isLiveGps: extra?.isLiveGps ?? false,
      isLoading: false,
      error: null,
    }));
    setIsPickerVisible(false);
  };

  return (
    <LocationContext.Provider
      value={{
        location,
        fetchLiveGpsLocation,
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
