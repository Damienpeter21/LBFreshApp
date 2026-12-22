import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { API_SETTINGS, GOOGLE_SETTINGS } from '../../../app/config';
import {
  AppHeader,
  InteractiveMapPickerModal,
  SelectedLocationData,
  useStatusModal,
} from '../../../components';
import { forwardGeocodeAddress, useLocation, UserLocation } from '../../location';
import { useTheme } from '../../../theme';
import { useAuth } from '../../auth';
import { useAddress } from '../context/AddressContext';
import { CustomerService, OdooCountry, OdooState } from '../services/customerService';
import { AddressType, SavedAddress } from '../types/address';

interface AddressFormScreenProps {
  addressToEdit?: SavedAddress;
  onBack: () => void;
  onAddressSaved: () => void;
}

const isValidCoordPair = (lat?: number | null, lng?: number | null): boolean =>
  typeof lat === 'number' &&
  typeof lng === 'number' &&
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  !(lat === 0 && lng === 0) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lng) <= 180;

const buildLocationSignature = (
  area: string,
  cityVal: string,
  stateVal: string,
  pinVal: string,
): string =>
  `${area.trim().toLowerCase()}|${cityVal.trim().toLowerCase()}|${stateVal.trim().toLowerCase()}|${pinVal.trim()}`;

const buildFullAddressSignature = (
  flatVal: string,
  areaVal: string,
  cityVal: string,
  stateVal: string,
  pinVal: string,
  countryVal: string,
): string =>
  `${flatVal.trim().toLowerCase()}|${areaVal.trim().toLowerCase()}|${cityVal.trim().toLowerCase()}|${stateVal.trim().toLowerCase()}|${pinVal.trim()}|${countryVal.trim().toLowerCase()}`;

export const AddressFormScreen: React.FC<AddressFormScreenProps> = ({
  addressToEdit,
  onBack,
  onAddressSaved,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, borderRadius } = useTheme();
  const { user } = useAuth();
  const { location, fetchLiveGpsDetailed, setManualLocation } = useLocation();
  const { addresses, addAddress, updateAddress, setDefaultAddress, selectAddress } = useAddress();
  const { showStatusModal } = useStatusModal();
  const { width: windowWidth } = useWindowDimensions();
  const isTablet = windowWidth >= 600;

  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const phoneInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const flatNoInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const streetAreaInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const cityInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const pincodeInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const isEditing = Boolean(addressToEdit);

  const initialUseLiveLoc = !isEditing && location.isLiveGps;

  // Form State initialized from addressToEdit or live GPS (avoiding stale defaults when adding manually)
  const [receiverName, setReceiverName] = useState<string>(
    addressToEdit?.name || user?.name || '',
  );
  const [receiverPhone, setReceiverPhone] = useState<string>(
    addressToEdit?.phone || user?.phone || '',
  );
  const [pincode, setPincode] = useState<string>(
    addressToEdit?.pincode || (initialUseLiveLoc ? location.postalCode || '' : ''),
  );
  const [city, setCity] = useState<string>(
    addressToEdit?.city || (initialUseLiveLoc ? location.city || '' : ''),
  );
  const [country, setCountry] = useState<string>(
    addressToEdit?.country || (initialUseLiveLoc && location.country ? location.country : ''),
  );
  const [countryId, setCountryId] = useState<number | undefined>(
    addressToEdit?.countryId,
  );
  const [state, setState] = useState<string>(
    addressToEdit?.state || (initialUseLiveLoc ? location.state || '' : ''),
  );
  const [stateId, setStateId] = useState<number | undefined>(
    addressToEdit?.stateId,
  );
  const [flatNo, setFlatNo] = useState<string>(
    addressToEdit?.flatNo || (initialUseLiveLoc ? location.houseNumber || '' : ''),
  );
  const [streetArea, setStreetArea] = useState<string>(
    addressToEdit?.streetArea ||
      (initialUseLiveLoc ? location.street || location.locality || location.shortAddress || '' : ''),
  );
  const [addressType, setAddressType] = useState<AddressType>(addressToEdit?.type || 'HOME');
  const [isDefault, setIsDefault] = useState<boolean>(
    addressToEdit ? addressToEdit.isDefault : addresses.length === 0,
  );

  // Coordinate state paired with exact address signature so manual edits auto-forward-geocode
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(() => {
    if (isEditing && isValidCoordPair(addressToEdit?.latitude, addressToEdit?.longitude)) {
      return {
        latitude: Number(addressToEdit!.latitude!.toFixed(7)),
        longitude: Number(addressToEdit!.longitude!.toFixed(7)),
      };
    }
    if (
      initialUseLiveLoc &&
      isValidCoordPair(location.coordinates?.latitude, location.coordinates?.longitude)
    ) {
      return {
        latitude: Number(location.coordinates!.latitude.toFixed(7)),
        longitude: Number(location.coordinates!.longitude.toFixed(7)),
      };
    }
    return null;
  });

  const [hasLiveGpsCoords, setHasLiveGpsCoords] = useState<boolean>(
    Boolean(
      (isEditing && isValidCoordPair(addressToEdit?.latitude, addressToEdit?.longitude)) ||
        (initialUseLiveLoc &&
          isValidCoordPair(location.coordinates?.latitude, location.coordinates?.longitude)),
    ),
  );

  const gpsCoordsSignatureRef = useRef<string>(
    isEditing && isValidCoordPair(addressToEdit?.latitude, addressToEdit?.longitude)
      ? buildLocationSignature(
          addressToEdit?.streetArea || '',
          addressToEdit?.city || '',
          addressToEdit?.state || '',
          addressToEdit?.pincode || '',
        )
      : initialUseLiveLoc
      ? buildLocationSignature(
          location.street || location.locality || location.shortAddress || '',
          location.city || '',
          location.state || '',
          location.postalCode || '',
        )
      : '',
  );

  const resolvedManualSignatureRef = useRef<string>(
    isEditing && isValidCoordPair(addressToEdit?.latitude, addressToEdit?.longitude)
      ? buildFullAddressSignature(
          addressToEdit?.flatNo || '',
          addressToEdit?.streetArea || '',
          addressToEdit?.city || '',
          addressToEdit?.state || '',
          addressToEdit?.pincode || '',
          addressToEdit?.country || '',
        )
      : '',
  );

  // Odoo Country and State selection list state
  const [countriesList, setCountriesList] = useState<OdooCountry[]>([]);
  const [statesList, setStatesList] = useState<OdooState[]>([]);
  const [loadingLocations, setLoadingLocations] = useState<boolean>(false);
  const [loadingStates, setLoadingStates] = useState<boolean>(false);
  const [showCountryPicker, setShowCountryPicker] = useState<boolean>(false);
  const [showStatePicker, setShowStatePicker] = useState<boolean>(false);
  const [countrySearch, setCountrySearch] = useState<string>('');
  const [stateSearch, setStateSearch] = useState<string>('');

  const countriesListRef = useRef<OdooCountry[]>([]);
  countriesListRef.current = countriesList;
  const countryIdRef = useRef<number | undefined>(countryId);
  countryIdRef.current = countryId;

  const initialCountryIdRef = useRef(countryId);
  const initialCountryNameRef = useRef(country);
  const initialStateRef = useRef(state);

  // Fetch Odoo Countries and States on mount
  useEffect(() => {
    let isMounted = true;

    const loadCountriesAndStates = async () => {
      setLoadingLocations(true);
      const initCountryId = initialCountryIdRef.current;
      const initCountryName = initialCountryNameRef.current;
      const initState = initialStateRef.current;
      let resolvedCountryId = initCountryId;
      try {
        const fetchedCountries = await CustomerService.getCountries();
        if (isMounted && fetchedCountries.length > 0) {
          setCountriesList(fetchedCountries);
          countriesListRef.current = fetchedCountries;
          if (!resolvedCountryId) {
            const matchedCountry =
              (initCountryName
                ? fetchedCountries.find(
                    c => c.name.toLowerCase() === initCountryName.toLowerCase(),
                  )
                : undefined) ||
              fetchedCountries.find(
                c => c.code?.toUpperCase() === 'IN' || c.name.toLowerCase() === 'india',
              ) ||
              fetchedCountries[0];
            if (matchedCountry) {
              resolvedCountryId = matchedCountry.id;
              setCountryId(matchedCountry.id);
              if (!initCountryName) {
                setCountry(matchedCountry.name);
              }
            }
          }
        }

        if (resolvedCountryId) {
          setLoadingStates(true);
          const fetchedStates = await CustomerService.getStates(resolvedCountryId);
          if (isMounted && fetchedStates.length > 0) {
            setStatesList(fetchedStates);
            if (initState) {
              const matched = fetchedStates.find(
                s =>
                  s.name.toLowerCase() === initState.toLowerCase() ||
                  initState.toLowerCase().includes(s.name.toLowerCase()) ||
                  (s.code && initState.toUpperCase() === s.code.toUpperCase()),
              );
              if (matched) {
                setStateId(matched.id);
                setState(matched.name);
              }
            }
          }
        }
      } catch (err) {
        console.warn('Error loading countries and states:', err);
      } finally {
        if (isMounted) {
          setLoadingLocations(false);
          setLoadingStates(false);
        }
      }
    };

    loadCountriesAndStates();

    return () => {
      isMounted = false;
    };
  }, []);

  // Re-match stateId cleanly whenever statesList loads or state name changes via GPS
  useEffect(() => {
    if (!state.trim() || statesList.length === 0) return;
    const normalized = state.trim().toLowerCase();
    const matched = statesList.find(
      s =>
        s.name.toLowerCase() === normalized ||
        normalized.includes(s.name.toLowerCase()) ||
        (s.code && state.trim().toUpperCase() === s.code.toUpperCase()),
    );
    if (matched) {
      setStateId(matched.id);
    }
  }, [statesList, state]);

  const filteredCountries = useMemo(() => {
    if (!countrySearch.trim()) return countriesList;
    const q = countrySearch.toLowerCase();
    return countriesList.filter(
      c => c.name.toLowerCase().includes(q) || (c.code && c.code.toLowerCase().includes(q)),
    );
  }, [countriesList, countrySearch]);

  const filteredStates = useMemo(() => {
    if (!stateSearch.trim()) return statesList;
    const q = stateSearch.toLowerCase();
    return statesList.filter(
      s => s.name.toLowerCase().includes(q) || (s.code && s.code.toLowerCase().includes(q)),
    );
  }, [statesList, stateSearch]);

  const handleSelectCountry = async (selected: OdooCountry) => {
    manualEditDirtyRef.current = true;
    forwardGeocodeSeqRef.current += 1;
    setCountry(selected.name);
    setCountryId(selected.id);
    setShowCountryPicker(false);
    setCountrySearch('');

    setLoadingStates(true);
    try {
      const newStates = await CustomerService.getStates(selected.id);
      setStatesList(newStates);
      if (newStates.length > 0) {
        setState(newStates[0].name);
        setStateId(newStates[0].id);
      } else {
        setState('');
        setStateId(undefined);
      }
    } catch (err) {
      console.warn('Error fetching states for country:', err);
    } finally {
      setLoadingStates(false);
    }
  };

  const clearAddressFieldErrors = (field?: string) => {
    setErrors(prev => {
      if (!prev.coordinates && (!field || !prev[field])) return prev;
      const next = { ...prev };
      if (field) delete next[field];
      delete next.coordinates;
      return next;
    });
  };

  const handleSelectState = (selected: OdooState) => {
    manualEditDirtyRef.current = true;
    forwardGeocodeSeqRef.current += 1;
    setGeocodeFailed(false);
    setState(selected.name);
    setStateId(selected.id);
    setShowStatePicker(false);
    setStateSearch('');
    clearAddressFieldErrors('state');
  };

  // Focus & Validation state
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ [key: string]: string }>({});
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [isResolvingCoords, setIsResolvingCoords] = useState<boolean>(false);
  const [gpsDetected, setGpsDetected] = useState<boolean>(
    Boolean(
      initialUseLiveLoc &&
        (location.street ||
          location.shortAddress ||
          isValidCoordPair(location.coordinates?.latitude, location.coordinates?.longitude)),
    ),
  );
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | undefined>(
    initialUseLiveLoc ? location.accuracyMeters : undefined,
  );
  const [isGpsApproximate, setIsGpsApproximate] = useState<boolean>(
    Boolean(initialUseLiveLoc && location.isApproximate),
  );
  const [geocodeFailed, setGeocodeFailed] = useState<boolean>(
    Boolean(initialUseLiveLoc && location.geocodeFailed),
  );
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [mapZoom, setMapZoom] = useState<number>(16);
  const [mapImageLoading, setMapImageLoading] = useState<boolean>(true);
  const [mapImageError, setMapImageError] = useState<boolean>(false);
  const [mapRetryNonce, setMapRetryNonce] = useState<number>(0);
  const [showFullScreenMap, setShowFullScreenMap] = useState<boolean>(false);

  // Race-condition & lifecycle guards for GPS detection vs manual typing/forward geocoding
  const isMountedRef = useRef<boolean>(true);
  const gpsGenerationRef = useRef<number>(0);
  const forwardGeocodeSeqRef = useRef<number>(0);
  const manualEditDirtyRef = useRef<boolean>(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      gpsGenerationRef.current += 1;
      forwardGeocodeSeqRef.current += 1;
    };
  }, []);

  const handleZoomIn = () => {
    setMapZoom(prev => Math.min(prev + 1, 19));
  };

  const handleZoomOut = () => {
    setMapZoom(prev => Math.max(prev - 1, 10));
  };

  const googleApiKey = (
    (API_SETTINGS as any).googleMap?.key ||
    GOOGLE_SETTINGS.mapsApiKey ||
    'AIzaSyDfNOU_zv2QAESamCNM8UM8M1FyAXXORZc'
  )
    .trim()
    .replace(/\.+$/, '');

  const googleMapUri = useMemo(() => {
    const fallbackLat = API_SETTINGS.defaultCoordinates?.latitude || 13.0827;
    const fallbackLon = API_SETTINGS.defaultCoordinates?.longitude || 80.2707;
    const lat = coords && isValidCoordPair(coords.latitude, coords.longitude) ? coords.latitude : fallbackLat;
    const lon = coords && isValidCoordPair(coords.latitude, coords.longitude) ? coords.longitude : fallbackLon;
    return `https://maps.googleapis.com/maps/api/staticmap?center=${lat},${lon}&zoom=${mapZoom}&size=640x360&scale=2&maptype=roadmap&format=png&visual_refresh=true&key=${googleApiKey}`;
  }, [coords, mapZoom, googleApiKey]);

  useEffect(() => {
    setMapImageError(false);
    setMapImageLoading(true);
  }, [googleMapUri, mapRetryNonce]);

  // Sync GPS geocoded country cleanly with Odoo countries & states
  const syncCountryFromGeocode = async (countryName?: string, countryCode?: string) => {
    if (!countryName && !countryCode) return;
    let availableCountries = countriesListRef.current;
    if (availableCountries.length === 0) {
      try {
        availableCountries = await CustomerService.getCountries();
        if (availableCountries.length > 0) {
          setCountriesList(availableCountries);
          countriesListRef.current = availableCountries;
        }
      } catch {
        return;
      }
    }
    const matchedCountry = availableCountries.find(
      c =>
        (countryCode && c.code?.toUpperCase() === countryCode.toUpperCase()) ||
        (countryName && c.name.toLowerCase() === countryName.toLowerCase()),
    );
    if (matchedCountry && matchedCountry.id !== countryIdRef.current) {
      setCountry(matchedCountry.name);
      setCountryId(matchedCountry.id);
      setLoadingStates(true);
      try {
        const fetchedStates = await CustomerService.getStates(matchedCountry.id);
        setStatesList(fetchedStates);
      } catch {
        // Keep current state name cleanly even if remote country state lookup unavailable
      } finally {
        setLoadingStates(false);
      }
    } else if (countryName && !matchedCountry) {
      setCountry(countryName);
    }
  };

  // Bind reverse-geocoded GPS data directly into form inputs + lock exact coordinates signature
  const bindLocationToFields = (loc: Partial<UserLocation>) => {
    manualEditDirtyRef.current = false;
    forwardGeocodeSeqRef.current += 1;

    const resolvedStreet =
      loc.street ||
      loc.subLocality ||
      loc.locality ||
      loc.shortAddress ||
      '';
    const resolvedCity = loc.city || '';
    const resolvedState = loc.state || '';
    const resolvedPostalCode = loc.postalCode || '';

    if (resolvedStreet) {
      setStreetArea(resolvedStreet);
    }
    if (resolvedCity) {
      setCity(resolvedCity);
    }
    if (resolvedState) {
      setState(resolvedState);
      const matched = statesList.find(
        s =>
          s.name.toLowerCase() === resolvedState.toLowerCase() ||
          resolvedState.toLowerCase().includes(s.name.toLowerCase()) ||
          (s.code && resolvedState.toUpperCase() === s.code.toUpperCase()),
      );
      setStateId(matched ? matched.id : undefined);
    }
    if (resolvedPostalCode) {
      setPincode(resolvedPostalCode);
    }
    if (loc.houseNumber && !flatNo.trim()) {
      setFlatNo(loc.houseNumber);
    }
    if (loc.country || loc.countryCode) {
      syncCountryFromGeocode(loc.country, loc.countryCode).catch(() => {});
    }

    setGpsAccuracyMeters(loc.accuracyMeters);
    setIsGpsApproximate(Boolean(loc.isApproximate));
    setGeocodeFailed(Boolean(loc.geocodeFailed));

    if (loc.coordinates && isValidCoordPair(loc.coordinates.latitude, loc.coordinates.longitude)) {
      const nextLat = Number(loc.coordinates.latitude.toFixed(7));
      const nextLng = Number(loc.coordinates.longitude.toFixed(7));
      setCoords({ latitude: nextLat, longitude: nextLng });
      setHasLiveGpsCoords(true);
      gpsCoordsSignatureRef.current = buildLocationSignature(
        resolvedStreet || streetArea,
        resolvedCity || city,
        resolvedState || state,
        resolvedPostalCode || pincode,
      );
      resolvedManualSignatureRef.current = buildFullAddressSignature(
        loc.houseNumber || flatNo,
        resolvedStreet || streetArea,
        resolvedCity || city,
        resolvedState || state,
        resolvedPostalCode || pincode,
        loc.country || country,
      );
      setGpsDetected(true);
    }

      // Cancel any earlier background GPS detection if user explicitly confirmed a map pin
      setErrors(prev => {
        const next = { ...prev };
        if (resolvedStreet) delete next.streetArea;
        if (resolvedCity) delete next.city;
        if (resolvedState) delete next.state;
        if (resolvedPostalCode) delete next.pincode;
        if (loc.houseNumber) delete next.flatNo;
        if (loc.coordinates && isValidCoordPair(loc.coordinates.latitude, loc.coordinates.longitude)) {
          delete next.coordinates;
        }
        return next;
      });
    };

  const handleMapLocationSelected = (selected: SelectedLocationData) => {
    gpsGenerationRef.current += 1;
    forwardGeocodeSeqRef.current += 1;
    manualEditDirtyRef.current = false;

    const resolvedStreet =
      selected.street ||
      selected.subLocality ||
      selected.locality ||
      selected.shortAddress ||
      '';
    const resolvedCity = selected.city || '';
    const resolvedState = selected.state || '';
    const resolvedPostalCode = selected.postalCode || '';
    const resolvedFlat = selected.houseNumber || '';
    const resolvedCountry = selected.country || '';

    if (resolvedStreet) setStreetArea(resolvedStreet);
    if (resolvedCity) setCity(resolvedCity);
    if (resolvedState) {
      setState(resolvedState);
      const matched = statesList.find(
        s =>
          s.name.toLowerCase() === resolvedState.toLowerCase() ||
          resolvedState.toLowerCase().includes(s.name.toLowerCase()) ||
          (s.code && resolvedState.toUpperCase() === s.code.toUpperCase()),
      );
      setStateId(matched ? matched.id : undefined);
    }
    if (resolvedPostalCode) setPincode(resolvedPostalCode);
    if (resolvedFlat) setFlatNo(resolvedFlat);
    if (selected.country || selected.countryCode) {
      syncCountryFromGeocode(selected.country, selected.countryCode).catch(() => {});
    }

    setGpsAccuracyMeters(undefined);
    setIsGpsApproximate(false);
    setGeocodeFailed(Boolean(selected.geocodeFailed));

    if (isValidCoordPair(selected.latitude, selected.longitude)) {
      const nextLat = Number(selected.latitude.toFixed(7));
      const nextLng = Number(selected.longitude.toFixed(7));
      setCoords({ latitude: nextLat, longitude: nextLng });
      setHasLiveGpsCoords(true);
      setGpsDetected(true);

      const nextStreet = resolvedStreet || streetArea;
      const nextCity = resolvedCity || city;
      const nextState = resolvedState || state;
      const nextPin = resolvedPostalCode || pincode;
      gpsCoordsSignatureRef.current = buildLocationSignature(
        nextStreet,
        nextCity,
        nextState,
        nextPin,
      );
      resolvedManualSignatureRef.current = buildFullAddressSignature(
        resolvedFlat || flatNo,
        nextStreet,
        nextCity,
        nextState,
        nextPin,
        resolvedCountry || country,
      );
    }

    setErrors(prev => {
      const next = { ...prev };
      if (resolvedStreet) delete next.streetArea;
      if (resolvedCity) delete next.city;
      if (resolvedState) delete next.state;
      if (resolvedPostalCode) delete next.pincode;
      if (resolvedFlat) delete next.flatNo;
      if (isValidCoordPair(selected.latitude, selected.longitude)) {
        delete next.coordinates;
      }
      return next;
    });
  };

  const showPermissionRequiredModal = () => {
    showStatusModal({
      type: 'warning',
      iconName: 'shield-checkmark-outline',
      title: 'Location Permission Needed',
      message:
        'LBFresh needs location permission to auto-fill your current delivery address and capture exact GPS coordinates.',
      confirmText: 'Open Settings',
      cancelText: 'Enter Manually',
      onConfirm: () => {
        Linking.openSettings().catch(() => {});
      },
    });
  };

  const showGpsTurnOnModal = () => {
    showStatusModal({
      type: 'warning',
      iconName: 'location-outline',
      title: 'Turn On Device Location',
      message:
        'Please enable GPS / Location on your device to detect your current delivery address automatically.',
      confirmText: 'Open Settings',
      cancelText: 'Enter Manually',
      onConfirm: () => {
        if (Platform.OS === 'android') {
          Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS').catch(() => {
            Linking.openSettings().catch(() => {});
          });
        } else {
          Linking.openSettings().catch(() => {});
        }
      },
    });
  };

  const handleUseCurrentLocation = async (isAutoMount = false) => {
    const requestGen = ++gpsGenerationRef.current;
    forwardGeocodeSeqRef.current += 1;

    if (!isAutoMount) {
      manualEditDirtyRef.current = false;
    }

    try {
      setIsLocating(true);
      const result = await fetchLiveGpsDetailed();

      if (!isMountedRef.current || requestGen !== gpsGenerationRef.current) {
        return;
      }

      // Never overwrite fields if the user already started editing manually
      if (manualEditDirtyRef.current) {
        return;
      }

      if (
        result.location &&
        isValidCoordPair(result.location.coordinates?.latitude, result.location.coordinates?.longitude)
      ) {
        bindLocationToFields(result.location);
        return;
      }

      if (isAutoMount) {
        return;
      }

      switch (result.errorCode) {
        case 'PERMISSION_BLOCKED':
        case 'PERMISSION_DENIED':
          showPermissionRequiredModal();
          break;
        case 'GPS_DISABLED':
          showGpsTurnOnModal();
          break;
        case 'POOR_ACCURACY':
          showStatusModal({
            type: 'warning',
            iconName: 'radio-outline',
            title: 'Weak GPS Accuracy',
            message:
              'Your device returned an approximate location (>3 km radius). Please move near a window or outdoors, or enter your address details below.',
            confirmText: 'Enter Manually',
          });
          break;
        default:
          showStatusModal({
            type: 'warning',
            title: 'GPS Signal Unavailable',
            message:
              'Could not acquire live GPS signal. Please enter your address details below—we will match coordinates automatically when you save.',
            buttonText: 'OK',
          });
          break;
      }
    } catch (err) {
      console.warn('handleUseCurrentLocation error:', err);
    } finally {
      if (isMountedRef.current && requestGen === gpsGenerationRef.current) {
        setIsLocating(false);
      }
    }
  };

  const locationRef = useRef(location);
  locationRef.current = location;
  const bindLocationRef = useRef(bindLocationToFields);
  bindLocationRef.current = bindLocationToFields;
  const useCurrentLocationRef = useRef(handleUseCurrentLocation);
  useCurrentLocationRef.current = handleUseCurrentLocation;

  // Auto-detect current GPS on mount when adding a new address
  useEffect(() => {
    if (!isEditing) {
      const currentLoc = locationRef.current;
      if (currentLoc.isLiveGps && (currentLoc.street || currentLoc.locality || currentLoc.shortAddress)) {
        bindLocationRef.current(currentLoc);
      } else {
        useCurrentLocationRef.current(true);
      }
    }
  }, [isEditing]);

  // Clear validation errors automatically when navigating away or back
  useFocusEffect(
    useCallback(() => {
      setErrors({});
      setFocusedField(null);
      return () => {
        setErrors({});
        setFocusedField(null);
      };
    }, []),
  );

  // Form Validation
  const validate = () => {
    const errs: { [key: string]: string } = {};
    if (!receiverName.trim()) {
      errs.receiverName = 'Please enter receiver full name';
    }
    const cleanPhone = receiverPhone.replace(/\D/g, '');
    if (!cleanPhone) {
      errs.receiverPhone = 'Mobile number is required';
    } else if (cleanPhone.length !== 10) {
      errs.receiverPhone = 'Enter a valid 10-digit mobile number';
    }
    if (!pincode.trim() || pincode.replace(/\D/g, '').length < 5) {
      errs.pincode = 'Enter a valid Pincode / ZIP';
    }
    if (!flatNo.trim()) {
      errs.flatNo = 'House / Flat / Building No. is required';
    }
    if (!streetArea.trim()) {
      errs.streetArea = 'Road / Street / Area is required';
    }
    if (!city.trim()) {
      errs.city = 'City is required';
    }
    if (!state.trim()) {
      errs.state = 'State is required';
    }

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  /**
   * Forward-geocodes entered address fields into validated 7-decimal coordinates.
   * Clears stale mismatch coordinates cleanly when an address cannot be resolved.
   */
  const geocodeEnteredAddress = async (fields: {
    flat: string;
    street: string;
    cityVal: string;
    stateVal: string;
    pinVal: string;
    countryVal: string;
  }): Promise<{ latitude: number; longitude: number } | null> => {
    const queries = Array.from(
      new Set(
        [
          [
            fields.flat.trim(),
            fields.street.trim(),
            fields.cityVal.trim(),
            fields.stateVal.trim(),
            fields.pinVal.trim(),
            fields.countryVal.trim(),
          ]
            .filter(Boolean)
            .join(', '),
          [
            fields.street.trim(),
            fields.cityVal.trim(),
            fields.stateVal.trim(),
            fields.pinVal.trim(),
            fields.countryVal.trim(),
          ]
            .filter(Boolean)
            .join(', '),
          [fields.cityVal.trim(), fields.stateVal.trim(), fields.pinVal.trim(), fields.countryVal.trim()]
            .filter(Boolean)
            .join(', '),
        ].filter(Boolean),
      ),
    );

    if (queries.length === 0) {
      return null;
    }

    const seq = ++forwardGeocodeSeqRef.current;
    const sig = buildFullAddressSignature(
      fields.flat,
      fields.street,
      fields.cityVal,
      fields.stateVal,
      fields.pinVal,
      fields.countryVal,
    );

    setIsResolvingCoords(true);
    try {
      for (const q of queries) {
        const resolved = await forwardGeocodeAddress(q);
        if (!isMountedRef.current || seq !== forwardGeocodeSeqRef.current) {
          return null;
        }
        if (
          resolved?.coordinates &&
          isValidCoordPair(resolved.coordinates.latitude, resolved.coordinates.longitude)
        ) {
          const finalLat = Number(resolved.coordinates.latitude.toFixed(7));
          const finalLng = Number(resolved.coordinates.longitude.toFixed(7));
          setCoords({ latitude: finalLat, longitude: finalLng });
          resolvedManualSignatureRef.current = sig;
          setErrors(prev => {
            if (!prev.coordinates) return prev;
            const next = { ...prev };
            delete next.coordinates;
            return next;
          });
          return { latitude: finalLat, longitude: finalLng };
        }
      }

      if (isMountedRef.current && seq === forwardGeocodeSeqRef.current) {
        resolvedManualSignatureRef.current = '';
        setCoords(null);
        setHasLiveGpsCoords(false);
        setErrors(prev => ({
          ...prev,
          coordinates:
            'Could not find Latitude and Longitude for this address. Verify street, city, state & pincode or tap Use Current GPS.',
        }));
      }
      return null;
    } finally {
      if (isMountedRef.current && seq === forwardGeocodeSeqRef.current) {
        setIsResolvingCoords(false);
      }
    }
  };

  const coordsRef = useRef(coords);
  coordsRef.current = coords;
  const geocodeEnteredAddressRef = useRef(geocodeEnteredAddress);
  geocodeEnteredAddressRef.current = geocodeEnteredAddress;

  // Automatically fetch/update Latitude & Longitude whenever user enters or modifies address details
  useEffect(() => {
    if (isLocating) return;

    const gpsSig = buildLocationSignature(streetArea, city, state, pincode);
    if (
      hasLiveGpsCoords &&
      coordsRef.current &&
      isValidCoordPair(coordsRef.current.latitude, coordsRef.current.longitude) &&
      gpsSig === gpsCoordsSignatureRef.current
    ) {
      return;
    }

    const manualSig = buildFullAddressSignature(flatNo, streetArea, city, state, pincode, country);
    if (
      manualSig === resolvedManualSignatureRef.current &&
      coordsRef.current &&
      isValidCoordPair(coordsRef.current.latitude, coordsRef.current.longitude)
    ) {
      return;
    }

    const hasMinimumAddress =
      pincode.trim().length >= 5 ||
      (city.trim().length >= 2 && (streetArea.trim().length >= 3 || state.trim().length >= 2));

    if (!hasMinimumAddress) {
      forwardGeocodeSeqRef.current += 1;
      resolvedManualSignatureRef.current = '';
      setIsResolvingCoords(false);
      if (!hasLiveGpsCoords && coordsRef.current) {
        setCoords(null);
      }
      return;
    }

    const timerId = setTimeout(() => {
      geocodeEnteredAddressRef.current({
        flat: flatNo,
        street: streetArea,
        cityVal: city,
        stateVal: state,
        pinVal: pincode,
        countryVal: country,
      });
    }, 600);

    return () => {
      clearTimeout(timerId);
    };
  }, [flatNo, streetArea, city, state, pincode, country, isLocating, hasLiveGpsCoords]);

  /**
   * Resolves mandatory latitude & longitude before persisting to API:
   * - If live GPS matches current street/city/state/pincode, keeps exact GPS coords.
   * - Otherwise verifies/fetches forward-geocoded coordinates for the entered address;
   *   never substitutes stale coordinates when forward-geocoding fails.
   */
  const resolveCoordinatesForSave = async (): Promise<{
    latitude?: number;
    longitude?: number;
    fromGps: boolean;
  }> => {
    const currentSignature = buildLocationSignature(streetArea, city, state, pincode);
    if (
      hasLiveGpsCoords &&
      coords &&
      isValidCoordPair(coords.latitude, coords.longitude) &&
      currentSignature === gpsCoordsSignatureRef.current
    ) {
      return {
        latitude: Number(coords.latitude.toFixed(7)),
        longitude: Number(coords.longitude.toFixed(7)),
        fromGps: gpsDetected,
      };
    }

    const manualSig = buildFullAddressSignature(flatNo, streetArea, city, state, pincode, country);
    if (
      manualSig === resolvedManualSignatureRef.current &&
      coords &&
      isValidCoordPair(coords.latitude, coords.longitude)
    ) {
      return {
        latitude: Number(coords.latitude.toFixed(7)),
        longitude: Number(coords.longitude.toFixed(7)),
        fromGps: false,
      };
    }

    const geocoded = await geocodeEnteredAddress({
      flat: flatNo,
      street: streetArea,
      cityVal: city,
      stateVal: state,
      pinVal: pincode,
      countryVal: country,
    });

    if (geocoded && isValidCoordPair(geocoded.latitude, geocoded.longitude)) {
      return {
        latitude: geocoded.latitude,
        longitude: geocoded.longitude,
        fromGps: false,
      };
    }

    return { fromGps: false };
  };

  const handleSave = async () => {
    if (!validate()) {
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }

    if (!isEditing && addresses.length >= 5) {
      showStatusModal({
        type: 'warning',
        title: 'Address Limit Reached',
        message:
          'You can save a maximum of 5 delivery addresses. Please remove an unused address before adding a new one.',
        buttonText: 'OK',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const cleanPhone = receiverPhone.replace(/\D/g, '').slice(-10);
      const resolvedGeo = await resolveCoordinatesForSave();

      if (!isValidCoordPair(resolvedGeo.latitude, resolvedGeo.longitude)) {
        const coordErrorMsg =
          'Latitude and Longitude are required for every delivery address. We could not convert this address into valid coordinates—please verify street, city, state & pincode or tap Use Current GPS.';
        setErrors(prev => ({
          ...prev,
          coordinates:
            'Valid Latitude & Longitude required. Verify address details or tap Use Current GPS.',
        }));
        scrollViewRef.current?.scrollTo({ y: 0, animated: true });
        showStatusModal({
          type: 'warning',
          title: 'Location Coordinates Required',
          message: coordErrorMsg,
          buttonText: 'OK',
        });
        return;
      }

      const matchedCountryObj = countriesList.find(
        c => c.name.toLowerCase() === country.trim().toLowerCase(),
      );
      const effectiveCountryId = countryId ?? matchedCountryObj?.id;

      const commonAddressFields = {
        name: receiverName.trim(),
        phone: cleanPhone,
        pincode: pincode.trim(),
        flatNo: flatNo.trim(),
        streetArea: streetArea.trim(),
        city: city.trim(),
        state: state.trim(),
        stateId,
        country: country.trim(),
        countryId: effectiveCountryId,
        type: addressType,
        isDefault,
        latitude: resolvedGeo.latitude,
        longitude: resolvedGeo.longitude,
      };

      if (isEditing && addressToEdit) {
        await updateAddress(addressToEdit.id, commonAddressFields);
        if (isDefault) {
          await setDefaultAddress(addressToEdit.id, {
            ...commonAddressFields,
            id: addressToEdit.id,
          });
        }
        selectAddress(addressToEdit.id);
      } else {
        const saved = await addAddress(commonAddressFields);
        selectAddress(saved.id);
        if (isDefault) {
          await setDefaultAddress(saved.id, saved);
        }
      }

      // Sync active global location state with saved address + accurate coords
      const shortAddr = `${flatNo.trim()}, ${streetArea.trim()}`;
      const fullAddr = `${flatNo.trim()}, ${streetArea.trim()}, ${city.trim()}, ${state.trim()} - ${pincode.trim()}`;
      setManualLocation(shortAddr, fullAddr, {
        locality: streetArea.trim(),
        city: city.trim(),
        state: state.trim(),
        postalCode: pincode.trim(),
        country: country.trim(),
        isLiveGps: resolvedGeo.fromGps,
        ...(resolvedGeo.latitude !== undefined && resolvedGeo.longitude !== undefined
          ? { coordinates: { latitude: resolvedGeo.latitude, longitude: resolvedGeo.longitude } }
          : {}),
      });

      showStatusModal({
        type: 'success',
        title: isEditing ? 'Address Updated' : 'Address Saved',
        message: 'Your delivery address has been saved successfully.',
        buttonText: 'OK',
        onConfirm: onAddressSaved,
      });
    } catch (err: any) {
      console.warn('Save address error:', err);
      showStatusModal({
        type: 'error',
        title: 'Save Failed',
        message: err?.message || 'Could not save address. Please try again.',
        buttonText: 'OK',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const currentAddressMatchesGps =
    hasLiveGpsCoords &&
    gpsDetected &&
    buildLocationSignature(streetArea, city, state, pincode) === gpsCoordsSignatureRef.current;

  const hasVerifiedManualCoords =
    coords !== null &&
    isValidCoordPair(coords.latitude, coords.longitude) &&
    buildFullAddressSignature(flatNo, streetArea, city, state, pincode, country) ===
      resolvedManualSignatureRef.current;

  const accuracySuffix =
    currentAddressMatchesGps && typeof gpsAccuracyMeters === 'number'
      ? ` (±${Math.round(gpsAccuracyMeters)}m)`
      : '';

  const statusText = isLocating
    ? 'DETECTING CURRENT GPS...'
    : isResolvingCoords
    ? 'FETCHING LATITUDE & LONGITUDE...'
    : currentAddressMatchesGps && geocodeFailed
    ? 'COORDINATES CAPTURED'
    : currentAddressMatchesGps && isGpsApproximate
    ? `APPROXIMATE GPS${accuracySuffix}`
    : currentAddressMatchesGps
    ? `CURRENT GPS DETECTED${accuracySuffix}`
    : hasVerifiedManualCoords
    ? 'COORDINATES VERIFIED'
    : 'ADDRESS LOCATION';

  const statusDotStyle =
    isLocating || isResolvingCoords
      ? { backgroundColor: colors.primary }
      : errors.coordinates
      ? { backgroundColor: colors.error }
      : currentAddressMatchesGps && (isGpsApproximate || geocodeFailed)
      ? styles.statusDotAmber
      : currentAddressMatchesGps || hasVerifiedManualCoords
      ? styles.statusDotGreen
      : { backgroundColor: colors.textTertiary };

  const coordsLabel =
    coords && isValidCoordPair(coords.latitude, coords.longitude)
      ? `${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}`
      : null;

  // Update map preview coordinates cleanly when user types a complete pincode/city manually
  const handleManualLocationBlur = async () => {
    setFocusedField(null);
    const sig = buildLocationSignature(streetArea, city, state, pincode);
    if (hasLiveGpsCoords && sig === gpsCoordsSignatureRef.current) return;
    const manualSig = buildFullAddressSignature(flatNo, streetArea, city, state, pincode, country);
    if (
      manualSig === resolvedManualSignatureRef.current &&
      coords &&
      isValidCoordPair(coords.latitude, coords.longitude)
    ) {
      return;
    }
    if (pincode.trim().length < 5 && !city.trim()) return;

    await geocodeEnteredAddress({
      flat: flatNo,
      street: streetArea,
      cityVal: city,
      stateVal: state,
      pinVal: pincode,
      countryVal: country,
    });
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader
        title={isEditing ? 'Edit Delivery Address' : 'Add Delivery Address'}
        onBack={onBack}
      />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flexOne}
      >
        <ScrollView
          ref={scrollViewRef}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom + 100, 130) },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Map Preview Card with Use Current GPS Only (No Pinpoint / Map Picker) */}
          <View
            style={[
              styles.mapCard,
              {
                backgroundColor: colors.surface,
                borderColor: errors.coordinates
                  ? colors.error
                  : currentAddressMatchesGps || hasVerifiedManualCoords
                  ? colors.primary
                  : colors.border,
              },
            ]}
          >
            {/* Clickable Map Preview Canvas -> opens Full-Screen Interactive Map */}
            <View style={[styles.mapCanvas, { backgroundColor: colors.surfaceVariant }]}>
              <TouchableOpacity
                activeOpacity={0.92}
                onPress={() => setShowFullScreenMap(true)}
                accessibilityRole="button"
                accessibilityLabel="Open full-screen interactive map to pick delivery location"
                style={StyleSheet.absoluteFill}
              >
                <Image
                  key={`${googleMapUri}#${mapRetryNonce}`}
                  source={{ uri: googleMapUri }}
                  style={StyleSheet.absoluteFill}
                  resizeMode="cover"
                  onLoadStart={() => {
                    setMapImageLoading(true);
                    setMapImageError(false);
                  }}
                  onLoad={() => {
                    setMapImageLoading(false);
                    setMapImageError(false);
                  }}
                  onError={() => {
                    setMapImageLoading(false);
                    setMapImageError(true);
                  }}
                />

                {/* Top Map Status Bar */}
                <View style={styles.mapTopBar}>
                  <View style={[styles.mapBadge, styles.mapBadgeOverlay]}>
                    <View style={[styles.statusDot, statusDotStyle]} />
                    <Text style={styles.mapBadgeText}>{statusText}</Text>
                  </View>

                  {coordsLabel ? (
                    <View style={[styles.mapBadge, styles.mapBadgeOverlay]}>
                      <Ionicons
                        name={isGpsApproximate || geocodeFailed ? 'alert-circle' : 'checkmark-circle'}
                        size={11}
                        color={isGpsApproximate || geocodeFailed ? '#F59E0B' : '#10B981'}
                        style={styles.gap4}
                      />
                      <Text style={styles.mapBadgeText}>{coordsLabel}</Text>
                    </View>
                  ) : null}
                </View>

                {!mapImageError ? (
                  <View pointerEvents="none" style={styles.centerPinWrapper}>
                    <View style={[styles.pinPulseRing, { backgroundColor: `${colors.primary}30` }]} />
                    <View style={[styles.pinCircle, { backgroundColor: colors.primary }]}>
                      <Ionicons name="location" size={20} color={colors.onPrimary} />
                    </View>
                    <View style={styles.pinShadow} />
                  </View>
                ) : null}
              </TouchableOpacity>

              {mapImageLoading && !mapImageError ? (
                <View pointerEvents="none" style={styles.mapLoadingBadge}>
                  <ActivityIndicator size="small" color={colors.primary} />
                </View>
              ) : null}

              {mapImageError ? (
                <View style={styles.mapFallbackOverlay}>
                  <Ionicons name="map-outline" size={26} color={colors.textSecondary} />
                  <Text style={[styles.mapFallbackText, { color: colors.textSecondary }]}>
                    Map preview unavailable
                  </Text>
                  <View style={styles.fallbackBtnsRow}>
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => setMapRetryNonce(n => n + 1)}
                      style={[styles.mapRetryBtn, { backgroundColor: colors.surfaceVariant }]}
                    >
                      <Ionicons name="refresh" size={13} color={colors.textPrimary} style={styles.gap4} />
                      <Text style={[styles.mapRetryBtnText, { color: colors.textPrimary }]}>Retry</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => setShowFullScreenMap(true)}
                      style={[styles.mapRetryBtn, { backgroundColor: colors.primary }]}
                    >
                      <Ionicons name="expand-outline" size={13} color={colors.onPrimary} style={styles.gap4} />
                      <Text style={[styles.mapRetryBtnText, { color: colors.onPrimary }]}>Open Map</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : null}

              {/* Floating Zoom Controls */}
              <View style={styles.zoomControlsCol}>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={handleZoomIn}
                  style={[styles.zoomBtn, { backgroundColor: colors.surface }]}
                >
                  <Ionicons name="add" size={18} color={colors.textPrimary} />
                </TouchableOpacity>
                <View style={[styles.zoomDivider, { backgroundColor: colors.border }]} />
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={handleZoomOut}
                  style={[styles.zoomBtn, { backgroundColor: colors.surface }]}
                >
                  <Ionicons name="remove" size={18} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>

              {/* Floating Locate Me GPS Button */}
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => handleUseCurrentLocation(false)}
                disabled={isLocating}
                style={[styles.locateFloatingBtn, { backgroundColor: colors.primary }]}
              >
                {isLocating ? (
                  <ActivityIndicator size="small" color={colors.onPrimary} />
                ) : (
                  <Ionicons name="navigate" size={18} color={colors.onPrimary} />
                )}
              </TouchableOpacity>
            </View>

            {/* Address Summary & Single Use Current GPS Action */}
            <View style={styles.mapAddressInfoBox}>
              <View style={styles.gpsSummaryRow}>
                <View style={[styles.locationIconBadge, { backgroundColor: `${colors.primary}14` }]}>
                  {isLocating || isResolvingCoords ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Ionicons
                      name={currentAddressMatchesGps ? 'navigate' : 'location'}
                      size={20}
                      color={colors.primary}
                    />
                  )}
                </View>

                <View style={styles.locationHeroTextCol}>
                  <View style={styles.detectedPill}>
                    <View style={[styles.statusDot, statusDotStyle]} />
                    <Text style={[styles.detectedPillText, { color: colors.primary }]}>
                      {statusText}
                    </Text>
                  </View>

                  <Text style={[styles.locationTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                    {isLocating
                      ? 'Acquiring GPS position...'
                      : streetArea || location.locality || 'Auto-detect delivery address'}
                  </Text>

                  <Text style={[styles.locationSubtitle, { color: colors.textSecondary }]} numberOfLines={2}>
                    {city
                      ? `${city}${state ? `, ${state}` : ''}${pincode ? ` - ${pincode}` : ''}`
                      : currentAddressMatchesGps && geocodeFailed
                      ? 'GPS coordinates captured. Enter street, city & pincode below.'
                      : 'Tap Use Current GPS to fill street, city, state & pincode'}
                  </Text>

                  <View style={styles.autoCoordsRow}>
                    <Ionicons
                      name={coords && isValidCoordPair(coords.latitude, coords.longitude) ? 'compass-outline' : 'locate-outline'}
                      size={12}
                      color={
                        errors.coordinates
                          ? colors.error
                          : coords && isValidCoordPair(coords.latitude, coords.longitude)
                          ? colors.primary
                          : colors.textTertiary
                      }
                      style={styles.gap4}
                    />
                    <Text
                      style={[
                        styles.autoCoordsText,
                        {
                          color: errors.coordinates
                            ? colors.error
                            : coords && isValidCoordPair(coords.latitude, coords.longitude)
                            ? colors.textPrimary
                            : colors.textTertiary,
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {isResolvingCoords
                        ? 'Resolving Latitude & Longitude...'
                        : coords && isValidCoordPair(coords.latitude, coords.longitude)
                        ? `Lat: ${coords.latitude.toFixed(6)}  •  Lng: ${coords.longitude.toFixed(6)}`
                        : 'Lat / Lng * (Auto-detected from address)'}
                    </Text>
                  </View>

                  {errors.coordinates ? (
                    <Text style={[styles.errorText, { color: colors.error }]}>
                      {errors.coordinates}
                    </Text>
                  ) : null}

                  {currentAddressMatchesGps && (geocodeFailed || isGpsApproximate) ? (
                    <View style={styles.approxBanner}>
                      <Ionicons name="warning-outline" size={13} color="#B45309" style={styles.gap4} />
                      <Text style={styles.approxBannerText}>
                        {geocodeFailed
                          ? 'Address lookup unavailable — coordinates saved. Please verify fields below.'
                          : `Approximate fix${accuracySuffix}. Please confirm your exact street & pincode.`}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>

              <View style={styles.mapActionRow}>
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => setShowFullScreenMap(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Pick delivery location on full-screen map"
                  style={[
                    styles.pickOnMapBtn,
                    {
                      backgroundColor: `${colors.primary}12`,
                      borderColor: colors.primary,
                    },
                  ]}
                >
                  <Ionicons name="map-outline" size={16} color={colors.primary} style={styles.gap6} />
                  <Text numberOfLines={1} style={[styles.pickOnMapBtnText, { color: colors.primary }]}>
                    Pick on Map
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => handleUseCurrentLocation(false)}
                  disabled={isLocating}
                  accessibilityRole="button"
                  accessibilityLabel="Use current GPS location"
                  style={[
                    styles.useGpsPrimaryBtn,
                    isLocating ? styles.useGpsBtnDisabled : styles.opacityFull,
                    { backgroundColor: colors.primary },
                  ]}
                >
                  {isLocating ? (
                    <ActivityIndicator size="small" color={colors.onPrimary} style={styles.gap6} />
                  ) : (
                    <Ionicons name="locate" size={16} color={colors.onPrimary} style={styles.gap6} />
                  )}
                  <Text numberOfLines={1} style={[styles.useGpsPrimaryBtnText, { color: colors.onPrimary }]}>
                    {isLocating ? 'Detecting...' : 'Use Current GPS'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* Section 1: Contact Details */}
          <View style={[styles.formCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.sectionHeaderRow}>
              <View style={[styles.sectionIconCircle, { backgroundColor: `${colors.primary}12` }]}>
                <Ionicons name="person" size={15} color={colors.primary} />
              </View>
              <Text style={[styles.sectionHeading, { color: colors.textPrimary }]}>
                Contact Information
              </Text>
            </View>

            {/* Full Name */}
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
                Full Name <Text style={{ color: colors.error }}>*</Text>
              </Text>
              <View
                style={[
                  styles.inputContainer,
                  {
                    backgroundColor: colors.surfaceVariant,
                    borderColor: errors.receiverName
                      ? colors.error
                      : focusedField === 'name'
                      ? colors.primary
                      : colors.border,
                  },
                ]}
              >
                <Ionicons
                  name="person-outline"
                  size={18}
                  color={focusedField === 'name' ? colors.primary : colors.textTertiary}
                  style={styles.fieldLeadingIcon}
                />
                <TextInput
                  style={[styles.inputField, { color: colors.textPrimary }]}
                  placeholder="Enter full name"
                  placeholderTextColor={colors.inputPlaceholder}
                  value={receiverName}
                  returnKeyType="next"
                  blurOnSubmit={false}
                  onSubmitEditing={() => phoneInputRef.current?.focus()}
                  onFocus={() => setFocusedField('name')}
                  onBlur={() => setFocusedField(null)}
                  onChangeText={text => {
                    setReceiverName(text);
                    if (errors.receiverName) setErrors(prev => ({ ...prev, receiverName: '' }));
                  }}
                />
              </View>
              {errors.receiverName ? (
                <Text style={[styles.errorText, { color: colors.error }]}>
                  {errors.receiverName}
                </Text>
              ) : null}
            </View>

            {/* 10-Digit Mobile Number with Country Code */}
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
                10-Digit Mobile Number <Text style={{ color: colors.error }}>*</Text>
              </Text>
              <View
                style={[
                  styles.inputContainer,
                  {
                    backgroundColor: colors.surfaceVariant,
                    borderColor: errors.receiverPhone
                      ? colors.error
                      : focusedField === 'phone'
                      ? colors.primary
                      : colors.border,
                  },
                ]}
              >
                <View style={[styles.countryCodeBadge, { borderRightColor: colors.border }]}>
                  <Text style={[styles.countryCodeText, { color: colors.textPrimary }]}>+91</Text>
                </View>
                <TextInput
                  ref={phoneInputRef}
                  style={[styles.inputField, styles.phoneInputField, { color: colors.textPrimary }]}
                  placeholder="Enter 10-digit mobile number"
                  placeholderTextColor={colors.inputPlaceholder}
                  keyboardType="number-pad"
                  maxLength={10}
                  returnKeyType="next"
                  blurOnSubmit={false}
                  onSubmitEditing={() => flatNoInputRef.current?.focus()}
                  value={receiverPhone}
                  onFocus={() => setFocusedField('phone')}
                  onBlur={() => setFocusedField(null)}
                  onChangeText={text => {
                    const digits = text.replace(/\D/g, '');
                    setReceiverPhone(digits);
                    if (errors.receiverPhone) setErrors(prev => ({ ...prev, receiverPhone: '' }));
                  }}
                />
              </View>
              {errors.receiverPhone ? (
                <Text style={[styles.errorText, { color: colors.error }]}>
                  {errors.receiverPhone}
                </Text>
              ) : null}
            </View>
          </View>

          {/* Section 2: Address Details */}
          <View style={[styles.formCard, styles.formCardSpaced, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.sectionHeaderRow}>
              <View style={[styles.sectionIconCircle, { backgroundColor: `${colors.primary}12` }]}>
                <Ionicons name="home" size={15} color={colors.primary} />
              </View>
              <View style={styles.flexOne}>
                <Text style={[styles.sectionHeading, { color: colors.textPrimary }]}>
                  Address Details
                </Text>
                <Text style={[styles.sectionSubheading, { color: colors.textTertiary }]}>
                  Add door number & verify street location
                </Text>
              </View>
            </View>

            {/* 1. House / Flat / Building No. */}
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
                House / Flat / Building No. <Text style={{ color: colors.error }}>*</Text>
              </Text>
              <View
                style={[
                  styles.inputContainer,
                  focusedField === 'flatNo' && styles.inputContainerFocused,
                  {
                    backgroundColor: focusedField === 'flatNo' ? colors.surface : colors.surfaceVariant,
                    borderColor: errors.flatNo
                      ? colors.error
                      : focusedField === 'flatNo'
                      ? colors.primary
                      : colors.border,
                  },
                ]}
              >
                <Ionicons
                  name="home-outline"
                  size={17}
                  color={focusedField === 'flatNo' ? colors.primary : colors.textTertiary}
                  style={styles.fieldLeadingIcon}
                />
                <TextInput
                  ref={flatNoInputRef}
                  style={[styles.inputField, { color: colors.textPrimary }]}
                  placeholder="Enter house, flat or building no."
                  placeholderTextColor={colors.inputPlaceholder}
                  value={flatNo}
                  returnKeyType="next"
                  blurOnSubmit={false}
                  onSubmitEditing={() => streetAreaInputRef.current?.focus()}
                  onFocus={() => setFocusedField('flatNo')}
                  onBlur={handleManualLocationBlur}
                  onChangeText={text => {
                    manualEditDirtyRef.current = true;
                    forwardGeocodeSeqRef.current += 1;
                    setGeocodeFailed(false);
                    setFlatNo(text);
                    clearAddressFieldErrors('flatNo');
                  }}
                />
              </View>
              {errors.flatNo ? (
                <Text style={[styles.errorText, { color: colors.error }]}>
                  {errors.flatNo}
                </Text>
              ) : null}
            </View>

            {/* 2. Road Name, Area, Street */}
            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
                Road Name, Area, Street <Text style={{ color: colors.error }}>*</Text>
              </Text>
              <View
                style={[
                  styles.inputContainer,
                  styles.multilineInputContainer,
                  focusedField === 'streetArea' && styles.inputContainerFocused,
                  {
                    backgroundColor: focusedField === 'streetArea' ? colors.surface : colors.surfaceVariant,
                    borderColor: errors.streetArea
                      ? colors.error
                      : focusedField === 'streetArea'
                      ? colors.primary
                      : colors.border,
                  },
                ]}
              >
                <Ionicons
                  name="navigate-outline"
                  size={17}
                  color={focusedField === 'streetArea' ? colors.primary : colors.textTertiary}
                  style={[styles.fieldLeadingIcon, styles.multilineLeadingIcon]}
                />
                <TextInput
                  ref={streetAreaInputRef}
                  style={[styles.inputField, styles.multilineInputField, { color: colors.textPrimary }]}
                  placeholder="Enter road name, area, street"
                  placeholderTextColor={colors.inputPlaceholder}
                  value={streetArea}
                  multiline
                  numberOfLines={2}
                  returnKeyType="next"
                  blurOnSubmit
                  onSubmitEditing={() => cityInputRef.current?.focus()}
                  onFocus={() => setFocusedField('streetArea')}
                  onBlur={handleManualLocationBlur}
                  onChangeText={text => {
                    manualEditDirtyRef.current = true;
                    forwardGeocodeSeqRef.current += 1;
                    setGeocodeFailed(false);
                    setStreetArea(text);
                    clearAddressFieldErrors('streetArea');
                  }}
                />
              </View>
              {errors.streetArea ? (
                <Text style={[styles.errorText, { color: colors.error }]}>
                  {errors.streetArea}
                </Text>
              ) : null}
            </View>

            {/* 3. City / District & Pincode (Stacked full-width on mobile, 2-column on tablet) */}
            <View style={isTablet ? [styles.twoColRow, styles.addressTwoColRow] : styles.stackedCol}>
              <View style={[styles.inputGroup, isTablet && styles.cityCol]}>
                <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
                  City / District <Text style={{ color: colors.error }}>*</Text>
                </Text>
                <View
                  style={[
                    styles.inputContainer,
                    focusedField === 'city' && styles.inputContainerFocused,
                    {
                      backgroundColor: focusedField === 'city' ? colors.surface : colors.surfaceVariant,
                      borderColor: errors.city
                        ? colors.error
                        : focusedField === 'city'
                        ? colors.primary
                        : colors.border,
                    },
                  ]}
                >
                  <Ionicons
                    name="business-outline"
                    size={17}
                    color={focusedField === 'city' ? colors.primary : colors.textTertiary}
                    style={styles.fieldLeadingIcon}
                  />
                  <TextInput
                    ref={cityInputRef}
                    style={[styles.inputField, { color: colors.textPrimary }]}
                    placeholder="Enter city / district"
                    placeholderTextColor={colors.inputPlaceholder}
                    value={city}
                    returnKeyType="next"
                    blurOnSubmit={false}
                    onSubmitEditing={() => pincodeInputRef.current?.focus()}
                    onFocus={() => setFocusedField('city')}
                    onBlur={handleManualLocationBlur}
                    onChangeText={text => {
                      manualEditDirtyRef.current = true;
                      forwardGeocodeSeqRef.current += 1;
                      setGeocodeFailed(false);
                      setCity(text);
                      clearAddressFieldErrors('city');
                    }}
                  />
                </View>
                {errors.city ? (
                  <Text style={[styles.errorText, { color: colors.error }]}>
                    {errors.city}
                  </Text>
                ) : null}
              </View>

              <View style={[styles.inputGroup, isTablet && styles.pincodeCol]}>
                <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
                  Pincode <Text style={{ color: colors.error }}>*</Text>
                </Text>
                <View
                  style={[
                    styles.inputContainer,
                    focusedField === 'pincode' && styles.inputContainerFocused,
                    {
                      backgroundColor: focusedField === 'pincode' ? colors.surface : colors.surfaceVariant,
                      borderColor: errors.pincode
                        ? colors.error
                        : focusedField === 'pincode'
                        ? colors.primary
                        : colors.border,
                    },
                  ]}
                >
                  <Ionicons
                    name="mail-outline"
                    size={17}
                    color={focusedField === 'pincode' ? colors.primary : colors.textTertiary}
                    style={styles.fieldLeadingIcon}
                  />
                  <TextInput
                    ref={pincodeInputRef}
                    style={[styles.inputField, { color: colors.textPrimary }]}
                    placeholder="Enter pincode"
                    placeholderTextColor={colors.inputPlaceholder}
                    keyboardType="number-pad"
                    maxLength={6}
                    returnKeyType="done"
                    value={pincode}
                    onFocus={() => setFocusedField('pincode')}
                    onBlur={handleManualLocationBlur}
                    onChangeText={text => {
                      const clean = text.replace(/\D/g, '');
                      manualEditDirtyRef.current = true;
                      forwardGeocodeSeqRef.current += 1;
                      setGeocodeFailed(false);
                      setPincode(clean);
                      clearAddressFieldErrors('pincode');
                    }}
                  />
                </View>
                {errors.pincode ? (
                  <Text style={[styles.errorText, { color: colors.error }]}>
                    {errors.pincode}
                  </Text>
                ) : null}
              </View>
            </View>

            {/* 4. State & Country (Stacked full-width on mobile, 2-column on tablet) */}
            <View style={isTablet ? [styles.twoColRow, styles.addressTwoColRow] : styles.stackedCol}>
              <View
                style={[
                  styles.inputGroup,
                  isTablet && styles.flexOne,
                  isTablet && styles.lastRowInputGroup,
                ]}
              >
                <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
                  State <Text style={{ color: colors.error }}>*</Text>
                </Text>
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => setShowStatePicker(true)}
                  style={[
                    styles.inputContainer,
                    styles.pickerInputContainer,
                    {
                      backgroundColor: colors.surfaceVariant,
                      borderColor: errors.state ? colors.error : colors.border,
                    },
                  ]}
                >
                  <View style={styles.pickerContentRow}>
                    <Ionicons
                      name="map-outline"
                      size={17}
                      color={colors.primary}
                      style={styles.fieldLeadingIcon}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.pickerValueText,
                        {
                          color: state ? colors.textPrimary : colors.inputPlaceholder,
                        },
                      ]}
                    >
                      {state || 'Select state'}
                    </Text>
                  </View>
                  <Ionicons name="chevron-down" size={16} color={colors.textTertiary} />
                </TouchableOpacity>
                {errors.state ? (
                  <Text style={[styles.errorText, { color: colors.error }]}>
                    {errors.state}
                  </Text>
                ) : null}
              </View>

              <View
                style={[
                  styles.inputGroup,
                  isTablet && styles.flexOne,
                  styles.lastRowInputGroup,
                ]}
              >
                <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
                  Country <Text style={{ color: colors.error }}>*</Text>
                </Text>
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => setShowCountryPicker(true)}
                  style={[
                    styles.inputContainer,
                    styles.pickerInputContainer,
                    {
                      backgroundColor: colors.surfaceVariant,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.pickerContentRow}>
                    <Ionicons
                      name="globe-outline"
                      size={17}
                      color={colors.primary}
                      style={styles.fieldLeadingIcon}
                    />
                    <Text
                      numberOfLines={1}
                      style={[styles.pickerValueText, { color: colors.textPrimary }]}
                    >
                      {country || 'India'}
                    </Text>
                  </View>
                  <Ionicons name="chevron-down" size={16} color={colors.textTertiary} />
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* Section 3: Type of Address */}
          <View style={[styles.formCard, styles.formCardSpaced, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.sectionHeaderRow}>
              <View style={[styles.sectionIconCircle, { backgroundColor: `${colors.primary}12` }]}>
                <Ionicons name="pricetag" size={15} color={colors.primary} />
              </View>
              <Text style={[styles.sectionHeading, { color: colors.textPrimary }]}>
                Type of Address
              </Text>
            </View>

            <View style={styles.typeChipsRow}>
              {(
                [
                  { type: 'HOME', label: 'Home', subtitle: 'All-day delivery', icon: 'home' },
                  { type: 'WORK', label: 'Work', subtitle: '10 AM - 6 PM', icon: 'briefcase' },
                  { type: 'OTHER', label: 'Other', subtitle: 'Standard delivery', icon: 'location' },
                ] as const
              ).map(item => {
                const isSelected = addressType === item.type;
                return (
                  <TouchableOpacity
                    key={item.type}
                    onPress={() => setAddressType(item.type)}
                    activeOpacity={0.8}
                    style={[
                      styles.typeChip,
                      {
                        backgroundColor: isSelected ? `${colors.primary}12` : colors.surfaceVariant,
                        borderColor: isSelected ? colors.primary : colors.border,
                        borderRadius: borderRadius.md,
                      },
                    ]}
                  >
                    <View style={styles.typeChipTopRow}>
                      <Ionicons
                        name={item.icon}
                        size={16}
                        color={isSelected ? colors.primary : colors.textSecondary}
                        style={styles.gap6}
                      />
                      <Text
                        style={[
                          styles.typeChipLabel,
                          isSelected ? styles.typeChipLabelSelected : styles.typeChipLabelUnselected,
                          {
                            color: isSelected ? colors.primary : colors.textPrimary,
                          },
                        ]}
                      >
                        {item.label}
                      </Text>
                    </View>
                    <Text style={[styles.typeChipSubtitle, { color: colors.textSecondary }]}>
                      {item.subtitle}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Set as Default Address Toggle */}
            <View style={[styles.switchRow, { borderTopColor: colors.border }]}>
              <View style={styles.halfFieldRightWide}>
                <Text style={[styles.switchTitle, { color: colors.textPrimary }]}>
                  Make this my default address
                </Text>
                <Text style={[styles.switchSubtitle, { color: colors.textSecondary }]}>
                  Automatically selected for fast 1-click checkout
                </Text>
              </View>
              <Switch
                value={isDefault}
                onValueChange={setIsDefault}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.onPrimary}
              />
            </View>
          </View>
        </ScrollView>

        {/* Sticky Bottom Primary Action Button */}
        <View
          style={[
            styles.bottomStickyBar,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.border,
              paddingBottom: Math.max(insets.bottom + 10, 16),
            },
          ]}
        >
          <TouchableOpacity
            activeOpacity={0.85}
            disabled={isSubmitting || (!isEditing && addresses.length >= 5)}
            onPress={handleSave}
            style={[
              styles.saveButton,
              isSubmitting ? styles.saveButtonSubmitting : styles.saveButtonIdle,
              {
                backgroundColor: !isEditing && addresses.length >= 5 ? colors.surfaceVariant : colors.primary,
                borderRadius: borderRadius.lg,
              },
            ]}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color={colors.onPrimary} style={styles.gap8} />
            ) : (
              <Ionicons
                name={!isEditing && addresses.length >= 5 ? 'lock-closed' : 'checkmark-circle'}
                size={18}
                color={!isEditing && addresses.length >= 5 ? colors.textSecondary : colors.onPrimary}
                style={styles.gap8}
              />
            )}
            <Text
              style={[
                styles.saveButtonText,
                { color: !isEditing && addresses.length >= 5 ? colors.textSecondary : colors.onPrimary },
              ]}
            >
              {isSubmitting
                ? 'Saving Address...'
                : !isEditing && addresses.length >= 5
                ? 'Address Limit Reached (Max 5)'
                : isEditing
                ? 'Update Delivery Address'
                : 'Save Address & Deliver Here'}
            </Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      {/* Country Picker Modal */}
      <Modal
        visible={showCountryPicker}
        transparent
        animationType="slide"
        onRequestClose={() => setShowCountryPicker(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.pickerModalOverlay}
        >
          <View style={[styles.pickerModalCard, { backgroundColor: colors.surface }]}>
            <View style={[styles.pickerModalHeader, { borderBottomColor: colors.border }]}>
              <View style={styles.flexRowCenter}>
                <Ionicons name="globe-outline" size={20} color={colors.primary} style={styles.gap8} />
                <Text style={[styles.pickerModalTitle, { color: colors.textPrimary }]}>Select Country</Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setShowCountryPicker(false);
                  setCountrySearch('');
                }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={[styles.pickerSearchContainer, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}>
              <Ionicons name="search" size={17} color={colors.textTertiary} style={styles.gap8} />
              <TextInput
                style={[styles.pickerSearchInput, { color: colors.textPrimary }]}
                placeholder="Search country..."
                placeholderTextColor={colors.inputPlaceholder}
                value={countrySearch}
                onChangeText={setCountrySearch}
                autoCorrect={false}
              />
              {countrySearch ? (
                <TouchableOpacity onPress={() => setCountrySearch('')}>
                  <Ionicons name="close-circle" size={17} color={colors.textTertiary} />
                </TouchableOpacity>
              ) : null}
            </View>

            {loadingLocations && countriesList.length === 0 ? (
              <View style={styles.pickerLoadingBox}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.pickerLoadingText, { color: colors.textSecondary }]}>Loading countries...</Text>
              </View>
            ) : (
              <FlatList
                data={filteredCountries}
                keyExtractor={item => String(item.id)}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.pickerListContent}
                renderItem={({ item }) => {
                  const isSelected = item.id === countryId;
                  return (
                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() => handleSelectCountry(item)}
                      style={[
                        styles.pickerItem,
                        !isSelected && styles.pickerItemTransparent,
                        {
                          borderBottomColor: colors.border,
                        },
                        isSelected && { backgroundColor: `${colors.primary}10` },
                      ]}
                    >
                      <View style={styles.flexOne}>
                        <Text
                          style={[
                            styles.pickerItemName,
                            isSelected
                              ? styles.pickerItemNameSelected
                              : styles.pickerItemNameUnselected,
                            { color: isSelected ? colors.primary : colors.textPrimary },
                          ]}
                        >
                          {item.name}
                        </Text>
                        {item.code ? (
                          <Text style={[styles.pickerItemCode, { color: colors.textTertiary }]}>{item.code}</Text>
                        ) : null}
                      </View>
                      {isSelected ? <Ionicons name="checkmark-circle" size={20} color={colors.primary} /> : null}
                    </TouchableOpacity>
                  );
                }}
              />
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* State Picker Modal */}
      <Modal
        visible={showStatePicker}
        transparent
        animationType="slide"
        onRequestClose={() => setShowStatePicker(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.pickerModalOverlay}
        >
          <View style={[styles.pickerModalCard, { backgroundColor: colors.surface }]}>
            <View style={[styles.pickerModalHeader, { borderBottomColor: colors.border }]}>
              <View style={styles.flexRowCenter}>
                <Ionicons name="map-outline" size={20} color={colors.primary} style={styles.gap8} />
                <Text style={[styles.pickerModalTitle, { color: colors.textPrimary }]}>Select State</Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setShowStatePicker(false);
                  setStateSearch('');
                }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={[styles.pickerSearchContainer, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}>
              <Ionicons name="search" size={17} color={colors.textTertiary} style={styles.gap8} />
              <TextInput
                style={[styles.pickerSearchInput, { color: colors.textPrimary }]}
                placeholder="Search state..."
                placeholderTextColor={colors.inputPlaceholder}
                value={stateSearch}
                onChangeText={setStateSearch}
                autoCorrect={false}
              />
              {stateSearch ? (
                <TouchableOpacity onPress={() => setStateSearch('')}>
                  <Ionicons name="close-circle" size={17} color={colors.textTertiary} />
                </TouchableOpacity>
              ) : null}
            </View>

            {loadingStates && statesList.length === 0 ? (
              <View style={styles.pickerLoadingBox}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.pickerLoadingText, { color: colors.textSecondary }]}>Loading states...</Text>
              </View>
            ) : (
              <FlatList
                data={filteredStates}
                keyExtractor={item => String(item.id)}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.pickerListContent}
                renderItem={({ item }) => {
                  const isSelected = item.id === stateId || item.name.toLowerCase() === state.toLowerCase();
                  return (
                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() => handleSelectState(item)}
                      style={[
                        styles.pickerItem,
                        !isSelected && styles.pickerItemTransparent,
                        {
                          borderBottomColor: colors.border,
                        },
                        isSelected && { backgroundColor: `${colors.primary}10` },
                      ]}
                    >
                      <View style={styles.flexOne}>
                        <Text
                          style={[
                            styles.pickerItemName,
                            isSelected
                              ? styles.pickerItemNameSelected
                              : styles.pickerItemNameUnselected,
                            { color: isSelected ? colors.primary : colors.textPrimary },
                          ]}
                        >
                          {item.name}
                        </Text>
                        {item.code ? (
                          <Text style={[styles.pickerItemCode, { color: colors.textTertiary }]}>{item.code}</Text>
                        ) : null}
                      </View>
                      {isSelected ? <Ionicons name="checkmark-circle" size={20} color={colors.primary} /> : null}
                    </TouchableOpacity>
                  );
                }}
              />
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Full-Screen Interactive Google Map Picker */}
      <InteractiveMapPickerModal
        visible={showFullScreenMap}
        initialLocation={
          coords && isValidCoordPair(coords.latitude, coords.longitude) ? coords : undefined
        }
        initialAddressText={[flatNo.trim(), streetArea.trim(), city.trim(), state.trim(), pincode.trim()]
          .filter(Boolean)
          .join(', ')}
        onClose={() => setShowFullScreenMap(false)}
        onSelectLocation={handleMapLocationSelected}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  mapCard: {
    borderRadius: 16,
    borderWidth: 1.2,
    marginBottom: 14,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3.5,
  },
  mapCanvas: {
    height: 195,
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  mapTopBar: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    zIndex: 10,
  },
  mapBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4.5,
    borderRadius: 12,
  },
  mapBadgeOverlay: {
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
  },
  mapBadgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  centerPinWrapper: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5,
  },
  expandMapPill: {
    position: 'absolute',
    left: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 12,
    zIndex: 10,
  },
  fallbackBtnsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  centerPinContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5,
  },
  pinPulseRing: {
    position: 'absolute',
    width: 46,
    height: 46,
    borderRadius: 23,
  },
  pinCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 4,
    elevation: 6,
  },
  pinShadow: {
    width: 10,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(0,0,0,0.3)',
    marginTop: 2,
  },
  zoomControlsCol: {
    position: 'absolute',
    right: 10,
    top: 10,
    borderRadius: 8,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 4,
    zIndex: 10,
  },
  zoomBtn: {
    width: 32,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  zoomDivider: {
    height: 1,
    width: '100%',
  },
  locateFloatingBtn: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
    zIndex: 10,
  },
  mapAddressInfoBox: {
    padding: 14,
  },
  detectedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 3,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    marginRight: 6,
  },
  statusDotGreen: {
    backgroundColor: '#10B981',
  },
  statusDotAmber: {
    backgroundColor: '#F59E0B',
  },
  mapLoadingBadge: {
    position: 'absolute',
    left: 10,
    top: 44,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    padding: 6,
    borderRadius: 16,
    zIndex: 8,
  },
  mapFallbackOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 6,
    zIndex: 4,
  },
  mapFallbackText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  mapRetryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    marginTop: 2,
  },
  mapRetryBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  approxBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginTop: 6,
  },
  approxBannerText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '600',
    color: '#92400E',
    lineHeight: 15,
  },
  detectedPillText: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  gpsSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  locationIconBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  locationHeroTextCol: {
    flex: 1,
  },
  locationTitle: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  locationSubtitle: {
    fontSize: 12.5,
    fontWeight: '500',
    marginTop: 2,
    lineHeight: 17,
  },
  autoCoordsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 5,
  },
  autoCoordsText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
  },
  mapActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pickOnMapBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1.2,
  },
  pickOnMapBtnText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  useGpsPrimaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11.5,
    paddingHorizontal: 10,
    borderRadius: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 4,
    elevation: 2,
  },
  useGpsBtnDisabled: {
    opacity: 0.72,
  },
  opacityFull: {
    opacity: 1,
  },
  useGpsPrimaryBtnText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  formCard: {
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1.5,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  sectionIconCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  sectionHeading: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  sectionSubheading: {
    fontSize: 11.5,
    fontWeight: '500',
    marginTop: 1,
  },
  twoColRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  stackedCol: {
    flexDirection: 'column',
  },
  addressTwoColRow: {
    gap: 12,
  },
  cityCol: {
    flex: 1.2,
  },
  pincodeCol: {
    flex: 0.85,
  },
  lastRowInputGroup: {
    marginBottom: 2,
  },
  inputGroup: {
    marginBottom: 10,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 4,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 42,
    borderWidth: 1,
    borderRadius: 10,
    overflow: 'hidden',
  },
  inputContainerFocused: {
    borderWidth: 1.5,
  },
  multilineInputContainer: {
    alignItems: 'flex-start',
    paddingVertical: 0,
  },
  fieldLeadingIcon: {
    paddingLeft: 10,
    paddingRight: 2,
  },
  multilineLeadingIcon: {
    paddingTop: 11,
  },
  inputField: {
    flex: 1,
    paddingHorizontal: 8,
    paddingVertical: Platform.OS === 'ios' ? 9 : 7,
    fontSize: 13.5,
    fontWeight: '500',
    includeFontPadding: false,
  },
  multilineInputField: {
    minHeight: 54,
    paddingTop: Platform.OS === 'ios' ? 9 : 8,
    paddingBottom: 8,
    textAlignVertical: 'top',
  },
  countryCodeBadge: {
    paddingHorizontal: 10,
    alignSelf: 'stretch',
    borderRightWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  countryCodeText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  errorText: {
    fontSize: 11,
    marginTop: 3,
    fontWeight: '600',
  },
  typeChipsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  typeChip: {
    flex: 1,
    padding: 10,
    borderWidth: 1.2,
    alignItems: 'flex-start',
  },
  typeChipTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 3,
  },
  typeChipLabel: {
    fontSize: 13,
  },
  typeChipSubtitle: {
    fontSize: 10.5,
    fontWeight: '500',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
    borderTopWidth: 1,
    marginTop: 12,
  },
  switchTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  switchSubtitle: {
    fontSize: 11,
    marginTop: 1,
  },
  bottomStickyBar: {
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 8,
  },
  saveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 42,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 4,
  },
  saveButtonText: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  pickerModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  pickerModalCard: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 16,
    maxHeight: '75%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 12,
  },
  pickerModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  pickerModalTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  pickerSearchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 42,
    marginTop: 10,
    marginBottom: 8,
  },
  pickerSearchInput: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '500',
    paddingVertical: 0,
    includeFontPadding: false,
  },
  pickerLoadingBox: {
    paddingVertical: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerLoadingText: {
    fontSize: 13,
    marginTop: 8,
    fontWeight: '600',
  },
  pickerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 13,
    paddingHorizontal: 8,
    borderBottomWidth: 0.6,
    borderRadius: 8,
  },
  pickerItemName: {
    fontSize: 14.5,
  },
  pickerItemCode: {
    fontSize: 11.5,
    marginTop: 2,
  },
  flexOne: {
    flex: 1,
  },
  gap4: {
    marginRight: 4,
  },
  gap6: {
    marginRight: 6,
  },
  gap8: {
    marginRight: 8,
  },
  gap12: {
    marginRight: 12,
  },
  halfFieldRightWide: {
    flex: 1,
    marginRight: 12,
  },
  pickerContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: 4,
  },
  flexRowCenter: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  pickerListContent: {
    paddingBottom: 20,
  },
  phoneInputField: {
    paddingLeft: 8,
  },
  formCardSpaced: {
    marginTop: 14,
  },
  halfFieldLeft: {
    flex: 1,
    marginRight: 8,
  },
  halfFieldRight: {
    flex: 1,
    marginLeft: 8,
  },
  pickerInputContainer: {
    justifyContent: 'space-between',
    paddingRight: 10,
  },
  pickerValueText: {
    flex: 1,
    paddingHorizontal: 8,
    fontSize: 13.5,
    fontWeight: '500',
  },
  typeChipLabelSelected: {
    fontWeight: '800',
  },
  typeChipLabelUnselected: {
    fontWeight: '600',
  },
  saveButtonSubmitting: {
    opacity: 0.8,
  },
  saveButtonIdle: {
    opacity: 1,
  },
  pickerItemTransparent: {
    backgroundColor: 'transparent',
  },
  pickerItemNameSelected: {
    fontWeight: '700',
  },
  pickerItemNameUnselected: {
    fontWeight: '500',
  },
});

export default AddressFormScreen;
