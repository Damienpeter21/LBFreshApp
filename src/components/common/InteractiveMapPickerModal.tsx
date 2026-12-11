import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { API_SETTINGS } from '../../app/config';
import { useLocation } from '../../modules/location/hooks/useLocation';
import {
  reverseGeocodeCoordinates,
  searchAddressResults,
} from '../../modules/location/services/geocodingService';
import { UserLocation } from '../../modules/location/types';
import { useTheme } from '../../theme';
import {
  InteractiveGoogleMap,
  InteractiveGoogleMapRef,
} from './InteractiveGoogleMap';

export interface SelectedLocationData {
  latitude: number;
  longitude: number;
  address?: string;
  street?: string;
  locality?: string;
  subLocality?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  houseNumber?: string;
  country?: string;
  countryCode?: string;
  shortAddress?: string;
  geocodeFailed?: boolean;
}

export interface InteractiveMapPickerModalProps {
  visible: boolean;
  initialLocation?: { latitude: number; longitude: number };
  initialAddressText?: string;
  onClose: () => void;
  onSelectLocation: (location: SelectedLocationData) => void;
}

const isValidCoord = (lat?: number | null, lon?: number | null): boolean =>
  typeof lat === 'number' &&
  typeof lon === 'number' &&
  Number.isFinite(lat) &&
  Number.isFinite(lon) &&
  !(lat === 0 && lon === 0) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lon) <= 180;

export const InteractiveMapPickerModal: React.FC<InteractiveMapPickerModalProps> = ({
  visible,
  initialLocation,
  initialAddressText,
  onClose,
  onSelectLocation,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const { location: ctxLocation, fetchLiveGpsDetailed } = useLocation();
  const mapRef = useRef<InteractiveGoogleMapRef>(null);

  const fallbackLat = API_SETTINGS.defaultCoordinates?.latitude || 13.0827;
  const fallbackLon = API_SETTINGS.defaultCoordinates?.longitude || 80.2707;

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<Partial<UserLocation>>>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selectedCoords, setSelectedCoords] = useState<{
    latitude: number;
    longitude: number;
  }>(() => ({
    latitude: isValidCoord(initialLocation?.latitude, initialLocation?.longitude)
      ? initialLocation!.latitude
      : fallbackLat,
    longitude: isValidCoord(initialLocation?.latitude, initialLocation?.longitude)
      ? initialLocation!.longitude
      : fallbackLon,
  }));

  const [resolvedDetails, setResolvedDetails] = useState<SelectedLocationData>(() => ({
    latitude: isValidCoord(initialLocation?.latitude, initialLocation?.longitude)
      ? initialLocation!.latitude
      : fallbackLat,
    longitude: isValidCoord(initialLocation?.latitude, initialLocation?.longitude)
      ? initialLocation!.longitude
      : fallbackLon,
    address: initialAddressText || 'Move map or search to set delivery location',
  }));

  const [isGeocoding, setIsGeocoding] = useState<boolean>(false);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [gpsBanner, setGpsBanner] = useState<{
    message: string;
    actionType?: 'settings' | 'gps_settings';
  } | null>(null);
  const [mapType, setMapType] = useState<'roadmap' | 'satellite'>('roadmap');

  const isMountedRef = useRef(true);
  const geocodeSeqRef = useRef(0);
  const searchSeqRef = useRef(0);
  const geocodeDebounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchDebounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (geocodeDebounceTimer.current) clearTimeout(geocodeDebounceTimer.current);
      if (searchDebounceTimer.current) clearTimeout(searchDebounceTimer.current);
    };
  }, []);

  // Reverse geocoding with sequence cancellation to ignore stale network responses
  const reverseGeocode = useCallback(async (lat: number, lon: number) => {
    if (!isValidCoord(lat, lon)) return;
    const seq = ++geocodeSeqRef.current;
    setIsGeocoding(true);
    try {
      const geo = await reverseGeocodeCoordinates({ latitude: lat, longitude: lon });
      if (!isMountedRef.current || !visibleRef.current || seq !== geocodeSeqRef.current) {
        return;
      }

      const hasAddressData = Boolean(
        geo?.formattedAddress || geo?.street || geo?.locality || geo?.city || geo?.postalCode,
      );

      if (hasAddressData) {
        setResolvedDetails({
          latitude: Number(lat.toFixed(7)),
          longitude: Number(lon.toFixed(7)),
          address:
            geo.formattedAddress ||
            [geo.street, geo.locality, geo.city, geo.state, geo.postalCode]
              .filter(Boolean)
              .join(', '),
          street: geo.street,
          locality: geo.locality,
          subLocality: geo.subLocality,
          city: geo.city,
          state: geo.state,
          postalCode: geo.postalCode,
          houseNumber: geo.houseNumber,
          country: geo.country,
          countryCode: geo.countryCode,
          shortAddress: geo.shortAddress,
          geocodeFailed: false,
        });
      } else {
        // Retain exact selected coordinates cleanly without keeping stale old street text
        setResolvedDetails({
          latitude: Number(lat.toFixed(7)),
          longitude: Number(lon.toFixed(7)),
          address: `Pinned coordinates (${lat.toFixed(5)}, ${lon.toFixed(5)}) — enter street details manually if needed.`,
          geocodeFailed: true,
        });
      }
    } catch (e) {
      if (!isMountedRef.current || !visibleRef.current || seq !== geocodeSeqRef.current) {
        return;
      }
      console.warn('Modal reverse geocode error:', e);
      setResolvedDetails({
        latitude: Number(lat.toFixed(7)),
        longitude: Number(lon.toFixed(7)),
        address: `Pinned coordinates (${lat.toFixed(5)}, ${lon.toFixed(5)}) — address lookup unavailable.`,
        geocodeFailed: true,
      });
    } finally {
      if (isMountedRef.current && seq === geocodeSeqRef.current) {
        setIsGeocoding(false);
      }
    }
  }, []);

  const initialLat = initialLocation?.latitude;
  const initialLng = initialLocation?.longitude;
  const ctxLat = ctxLocation?.coordinates?.latitude;
  const ctxLng = ctxLocation?.coordinates?.longitude;
  const ctxIsLiveGps = Boolean(ctxLocation?.isLiveGps);
  const fetchGpsRef = useRef(fetchLiveGpsDetailed);
  fetchGpsRef.current = fetchLiveGpsDetailed;

  // Reset & initialize map position cleanly whenever modal opens
  useEffect(() => {
    if (!visible) {
      if (geocodeDebounceTimer.current) clearTimeout(geocodeDebounceTimer.current);
      if (searchDebounceTimer.current) clearTimeout(searchDebounceTimer.current);
      geocodeSeqRef.current += 1;
      searchSeqRef.current += 1;
      return;
    }

    setSearchQuery('');
    setSearchResults([]);
    setSearchError(null);
    setGpsBanner(null);

    if (isValidCoord(initialLat, initialLng)) {
      const targetLat = initialLat as number;
      const targetLon = initialLng as number;
      setSelectedCoords({ latitude: targetLat, longitude: targetLon });
      setResolvedDetails({
        latitude: Number(targetLat.toFixed(7)),
        longitude: Number(targetLon.toFixed(7)),
        address: initialAddressText || 'Resolving selected location...',
      });
      mapRef.current?.setCenter(targetLat, targetLon, 17);
      reverseGeocode(targetLat, targetLon);
      return;
    }

    if (ctxIsLiveGps && isValidCoord(ctxLat, ctxLng)) {
      const targetLat = ctxLat as number;
      const targetLon = ctxLng as number;
      setSelectedCoords({ latitude: targetLat, longitude: targetLon });
      mapRef.current?.setCenter(targetLat, targetLon, 17);
      reverseGeocode(targetLat, targetLon);
      return;
    }

    // Attempt silent GPS detection if no coordinates existed yet
    setIsLocating(true);
    fetchGpsRef
      .current()
      .then(result => {
        if (!isMountedRef.current || !visibleRef.current) return;
        const coords = result.location?.coordinates;
        if (coords && isValidCoord(coords.latitude, coords.longitude)) {
          setSelectedCoords({ latitude: coords.latitude, longitude: coords.longitude });
          mapRef.current?.recenter(coords.latitude, coords.longitude, 17);
          reverseGeocode(coords.latitude, coords.longitude);
        } else {
          reverseGeocode(fallbackLat, fallbackLon);
        }
      })
      .catch(() => {
        if (isMountedRef.current && visibleRef.current) {
          reverseGeocode(fallbackLat, fallbackLon);
        }
      })
      .finally(() => {
        if (isMountedRef.current) {
          setIsLocating(false);
        }
      });
  }, [
    visible,
    initialLat,
    initialLng,
    initialAddressText,
    ctxIsLiveGps,
    ctxLat,
    ctxLng,
    fallbackLat,
    fallbackLon,
    reverseGeocode,
  ]);

  // Triggered when user pans, drags, or taps on map
  const handleLocationChange = useCallback(
    (loc: { latitude: number; longitude: number; address?: string }) => {
      if (!isValidCoord(loc.latitude, loc.longitude)) return;
      setSelectedCoords({ latitude: loc.latitude, longitude: loc.longitude });
      setSearchResults([]);
      setSearchError(null);

      if (geocodeDebounceTimer.current) {
        clearTimeout(geocodeDebounceTimer.current);
      }
      setIsGeocoding(true);
      geocodeDebounceTimer.current = setTimeout(() => {
        reverseGeocode(loc.latitude, loc.longitude);
      }, 420);
    },
    [reverseGeocode],
  );

  const applySelectedSearchCandidate = useCallback((candidate: Partial<UserLocation>) => {
    const coords = candidate.coordinates;
    if (!coords || !isValidCoord(coords.latitude, coords.longitude)) return;

    if (geocodeDebounceTimer.current) clearTimeout(geocodeDebounceTimer.current);
    geocodeSeqRef.current += 1;
    Keyboard.dismiss();

    const lat = Number(coords.latitude.toFixed(7));
    const lon = Number(coords.longitude.toFixed(7));

    setSelectedCoords({ latitude: lat, longitude: lon });
    setSearchResults([]);
    setSearchError(null);
    setIsGeocoding(false);

    if (candidate.formattedAddress) {
      setSearchQuery(candidate.formattedAddress);
    }

    mapRef.current?.setCenter(lat, lon, 17);

    setResolvedDetails({
      latitude: lat,
      longitude: lon,
      address:
        candidate.formattedAddress ||
        [candidate.street, candidate.locality, candidate.city, candidate.state, candidate.postalCode]
          .filter(Boolean)
          .join(', '),
      street: candidate.street,
      locality: candidate.locality,
      subLocality: candidate.subLocality,
      city: candidate.city,
      state: candidate.state,
      postalCode: candidate.postalCode,
      houseNumber: candidate.houseNumber,
      country: candidate.country,
      countryCode: candidate.countryCode,
      shortAddress: candidate.shortAddress,
      geocodeFailed: false,
    });
  }, []);

  const executeSearch = useCallback(
    async (queryText: string, autoSelectFirst: boolean) => {
      const trimmed = queryText.trim();
      if (!trimmed) {
        setSearchResults([]);
        setSearchError(null);
        return;
      }

      const seq = ++searchSeqRef.current;
      setIsSearching(true);
      setSearchError(null);

      try {
        const candidates = await searchAddressResults(trimmed, 5);
        if (!isMountedRef.current || !visibleRef.current || seq !== searchSeqRef.current) {
          return;
        }

        if (candidates.length === 0) {
          setSearchResults([]);
          if (autoSelectFirst) {
            setSearchError(
              `No places found for "${trimmed}". Try a nearby street, landmark, area, or drag the pin.`,
            );
          }
          return;
        }

        if (autoSelectFirst) {
          applySelectedSearchCandidate(candidates[0]);
        } else {
          setSearchResults(candidates);
        }
      } catch {
        if (isMountedRef.current && visibleRef.current && seq === searchSeqRef.current) {
          setSearchResults([]);
          if (autoSelectFirst) {
            setSearchError('Search service temporarily unavailable. Try dragging the map pin.');
          }
        }
      } finally {
        if (isMountedRef.current && seq === searchSeqRef.current) {
          setIsSearching(false);
        }
      }
    },
    [applySelectedSearchCandidate],
  );

  const handleSearchTextChange = (text: string) => {
    setSearchQuery(text);
    setSearchError(null);

    if (searchDebounceTimer.current) {
      clearTimeout(searchDebounceTimer.current);
    }

    if (text.trim().length < 3) {
      searchSeqRef.current += 1;
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    searchDebounceTimer.current = setTimeout(() => {
      executeSearch(text, false);
    }, 450);
  };

  const handleSearchSubmit = () => {
    Keyboard.dismiss();
    if (searchDebounceTimer.current) {
      clearTimeout(searchDebounceTimer.current);
    }
    executeSearch(searchQuery, true);
  };

  const handleClearSearch = () => {
    searchSeqRef.current += 1;
    if (searchDebounceTimer.current) clearTimeout(searchDebounceTimer.current);
    setSearchQuery('');
    setSearchResults([]);
    setSearchError(null);
    setIsSearching(false);
  };

  // Recenter to device live GPS using shared permission & accuracy pipeline
  const handleRecenterToGps = async () => {
    if (isLocating) return;
    Keyboard.dismiss();
    setGpsBanner(null);
    setSearchResults([]);
    setSearchError(null);
    setIsLocating(true);

    try {
      const result = await fetchLiveGpsDetailed();
      if (!isMountedRef.current || !visibleRef.current) return;

      const coords = result.location?.coordinates;
      if (coords && isValidCoord(coords.latitude, coords.longitude)) {
        setSelectedCoords({ latitude: coords.latitude, longitude: coords.longitude });
        mapRef.current?.recenter(coords.latitude, coords.longitude, 17);
        reverseGeocode(coords.latitude, coords.longitude);
        if (result.location?.isApproximate && result.location?.accuracyMeters) {
          setGpsBanner({
            message: `Approximate GPS (±${Math.round(result.location.accuracyMeters)}m). Drag the pin to fine-tune.`,
          });
        }
        return;
      }

      switch (result.errorCode) {
        case 'PERMISSION_BLOCKED':
        case 'PERMISSION_DENIED':
          setGpsBanner({
            message: 'Location permission is required to jump to your current position.',
            actionType: 'settings',
          });
          break;
        case 'GPS_DISABLED':
          setGpsBanner({
            message: 'Device GPS / Location is turned off.',
            actionType: 'gps_settings',
          });
          break;
        case 'POOR_ACCURACY':
          setGpsBanner({
            message: 'Weak GPS signal indoors. Drag the map pin or search your address above.',
          });
          break;
        default:
          setGpsBanner({
            message: 'Could not detect current GPS location. Search above or move the map pin.',
          });
          break;
      }
    } catch {
      if (isMountedRef.current && visibleRef.current) {
        setGpsBanner({
          message: 'Unable to access GPS right now. Please search or pan the map manually.',
        });
      }
    } finally {
      if (isMountedRef.current) {
        setIsLocating(false);
      }
    }
  };

  const handleOpenSettingsAction = (actionType: 'settings' | 'gps_settings') => {
    if (actionType === 'gps_settings' && Platform.OS === 'android') {
      Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS').catch(() => {
        Linking.openSettings().catch(() => {});
      });
      return;
    }
    Linking.openSettings().catch(() => {});
  };

  const toggleMapType = () => {
    const next = mapType === 'roadmap' ? 'satellite' : 'roadmap';
    setMapType(next);
    mapRef.current?.setMapType(next);
  };

  const handleConfirm = () => {
    if (!isValidCoord(selectedCoords.latitude, selectedCoords.longitude) || isGeocoding) {
      return;
    }
    onSelectLocation({
      ...resolvedDetails,
      latitude: Number(selectedCoords.latitude.toFixed(7)),
      longitude: Number(selectedCoords.longitude.toFixed(7)),
    });
    onClose();
  };

  if (!visible) return null;

  const canConfirm =
    !isGeocoding &&
    !isSearching &&
    isValidCoord(selectedCoords.latitude, selectedCoords.longitude);

  const topHeaderOffset = Math.max(insets.top + 8, 20);
  const confirmBg = canConfirm ? colors.primary : colors.surfaceVariant;
  const confirmTextColor = canConfirm ? colors.onPrimary : colors.textTertiary;
  const coordsChipBg = isDark ? colors.surfaceVariant : '#F1F5F9';

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        {/* Full-Screen Interactive Google Map */}
        <View style={StyleSheet.absoluteFill}>
          <InteractiveGoogleMap
            ref={mapRef}
            mode="picker"
            initialLocation={{
              latitude: selectedCoords.latitude,
              longitude: selectedCoords.longitude,
            }}
            initialZoom={17}
            interactive={true}
            showPin={true}
            showControls={false}
            onLocationSelect={handleLocationChange}
            height="100%"
          />
        </View>

        {/* Top Floating Search Bar + Suggestions Dropdown */}
        <View style={[styles.topHeaderContainer, { paddingTop: topHeaderOffset }]}>
          <View
            style={[
              styles.searchBarBox,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          >
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close full-screen map"
              style={styles.backButton}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
            </TouchableOpacity>

            <TextInput
              style={[styles.searchInput, { color: colors.textPrimary }]}
              placeholder="Search area, street, building, landmark..."
              placeholderTextColor={colors.inputPlaceholder}
              value={searchQuery}
              onChangeText={handleSearchTextChange}
              onSubmitEditing={handleSearchSubmit}
              returnKeyType="search"
            />

            {searchQuery.length > 0 ? (
              <TouchableOpacity
                onPress={handleClearSearch}
                accessibilityRole="button"
                accessibilityLabel="Clear search query"
                style={styles.clearBtn}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={handleSearchSubmit}
              accessibilityRole="button"
              accessibilityLabel="Search location"
              style={[styles.searchSubmitBtn, { backgroundColor: colors.primary }]}
              disabled={isSearching}
            >
              {isSearching ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <Ionicons name="search" size={18} color={colors.onPrimary} />
              )}
            </TouchableOpacity>
          </View>

          {/* Search Candidate Suggestions Dropdown */}
          {searchResults.length > 0 ? (
            <View
              style={[
                styles.suggestionsCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
                {searchResults.map((item, index) => {
                  const titleText =
                    item.street || item.locality || item.subLocality || item.city || 'Selected Place';
                  const subText = item.formattedAddress || item.shortAddress || '';
                  const isLast = index === searchResults.length - 1;
                  return (
                    <TouchableOpacity
                      key={`${item.coordinates?.latitude}_${item.coordinates?.longitude}_${index}`}
                      activeOpacity={0.75}
                      onPress={() => applySelectedSearchCandidate(item)}
                      style={[
                        styles.suggestionRow,
                        !isLast ? styles.suggestionRowBorder : undefined,
                        { borderBottomColor: colors.divider },
                      ]}
                    >
                      <View
                        style={[
                          styles.suggestionIconBox,
                          { backgroundColor: `${colors.primary}14` },
                        ]}
                      >
                        <Ionicons name="location-outline" size={16} color={colors.primary} />
                      </View>
                      <View style={styles.suggestionTextCol}>
                        <Text
                          numberOfLines={1}
                          style={[styles.suggestionTitle, { color: colors.textPrimary }]}
                        >
                          {titleText}
                        </Text>
                        {subText ? (
                          <Text
                            numberOfLines={2}
                            style={[styles.suggestionSubtitle, { color: colors.textSecondary }]}
                          >
                            {subText}
                          </Text>
                        ) : null}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          {/* Search Error Feedback */}
          {searchError ? (
            <View style={[styles.inlineAlertCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Ionicons name="alert-circle-outline" size={16} color="#D97706" style={styles.inlineAlertIcon} />
              <Text style={[styles.inlineAlertText, { color: colors.textSecondary }]}>
                {searchError}
              </Text>
              <TouchableOpacity onPress={() => setSearchError(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Ionicons name="close" size={16} color={colors.textTertiary} />
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Permission / GPS Recovery Banner */}
          {gpsBanner ? (
            <View style={[styles.inlineAlertCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Ionicons name="locate-outline" size={16} color={colors.primary} style={styles.inlineAlertIcon} />
              <Text style={[styles.inlineAlertText, { color: colors.textSecondary }]}>
                {gpsBanner.message}
              </Text>
              {gpsBanner.actionType ? (
                <TouchableOpacity
                  onPress={() => handleOpenSettingsAction(gpsBanner.actionType!)}
                  style={[styles.settingsActionChip, { backgroundColor: `${colors.primary}18` }]}
                >
                  <Text style={[styles.settingsActionText, { color: colors.primary }]}>
                    Settings
                  </Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                onPress={() => setGpsBanner(null)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={styles.dismissNoticeBtn}
              >
                <Ionicons name="close" size={16} color={colors.textTertiary} />
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        {/* Floating Right-Side Map Controls */}
        <View style={[styles.floatingActionCol, { top: topHeaderOffset + 66 }]}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={toggleMapType}
            accessibilityRole="button"
            accessibilityLabel="Toggle map view mode"
            style={[
              styles.floatingCircleBtn,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Ionicons
              name={mapType === 'satellite' ? 'map-outline' : 'layers-outline'}
              size={20}
              color={colors.primary}
            />
          </TouchableOpacity>

          <View
            style={[
              styles.zoomControlGroup,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => mapRef.current?.zoomIn()}
              accessibilityRole="button"
              accessibilityLabel="Zoom in"
              style={styles.zoomBtn}
            >
              <Ionicons name="add" size={19} color={colors.textPrimary} />
            </TouchableOpacity>
            <View style={[styles.zoomDivider, { backgroundColor: colors.border }]} />
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => mapRef.current?.zoomOut()}
              accessibilityRole="button"
              accessibilityLabel="Zoom out"
              style={styles.zoomBtn}
            >
              <Ionicons name="remove" size={19} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={handleRecenterToGps}
            disabled={isLocating}
            accessibilityRole="button"
            accessibilityLabel="Use current location"
            style={[
              styles.floatingCircleBtn,
              styles.recenterBtn,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {isLocating ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Ionicons name="locate" size={22} color={colors.primary} />
            )}
          </TouchableOpacity>
        </View>

        {/* Bottom Floating Address Confirmation Sheet */}
        <View
          style={[
            styles.bottomDock,
            {
              backgroundColor: colors.surface,
              paddingBottom: Math.max(insets.bottom + 14, 20),
              borderTopColor: colors.border,
            },
          ]}
        >
          <View style={styles.dockHeaderRow}>
            <View style={[styles.badgePill, { backgroundColor: `${colors.primary}15` }]}>
              <View style={styles.statusDot} />
              <Text style={[styles.badgePillText, { color: colors.primary }]}>
                DELIVERY PIN LOCATION
              </Text>
            </View>

            {isGeocoding ? (
              <View style={styles.geocodingIndicator}>
                <ActivityIndicator
                  size="small"
                  color={colors.primary}
                  style={styles.geocodingSpinner}
                />
                <Text style={[styles.geocodingText, { color: colors.textSecondary }]}>
                  Fetching address...
                </Text>
              </View>
            ) : (
              <View style={[styles.coordsPill, { backgroundColor: coordsChipBg }]}>
                <Text style={[styles.coordsPillText, { color: colors.textSecondary }]}>
                  {`${selectedCoords.latitude.toFixed(5)}, ${selectedCoords.longitude.toFixed(5)}`}
                </Text>
              </View>
            )}
          </View>

          <View style={styles.addressInfoRow}>
            <View style={[styles.pinIconCircle, { backgroundColor: `${colors.primary}16` }]}>
              <Ionicons name="location" size={23} color={colors.primary} />
            </View>

            <View style={styles.addressTextCol}>
              <Text style={[styles.addressTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                {isGeocoding
                  ? 'Detecting street & area...'
                  : resolvedDetails.street ||
                    resolvedDetails.locality ||
                    resolvedDetails.subLocality ||
                    resolvedDetails.city ||
                    'Pinned Location'}
              </Text>
              <Text style={[styles.addressSubtitle, { color: colors.textSecondary }]} numberOfLines={2}>
                {resolvedDetails.address ||
                  'Drag the map or tap to place the pin at your exact doorstep'}
              </Text>
            </View>
          </View>

          <Text style={[styles.hintText, { color: colors.textTertiary }]}>
            Move the map or search above to position the pin precisely. Missing flat/house details can be edited next.
          </Text>

          <TouchableOpacity
            activeOpacity={0.88}
            onPress={handleConfirm}
            disabled={!canConfirm}
            accessibilityRole="button"
            accessibilityLabel="Confirm Location"
            style={[styles.confirmBtn, { backgroundColor: confirmBg }]}
          >
            <Ionicons
              name={isGeocoding ? 'hourglass-outline' : 'checkmark-circle'}
              size={20}
              color={confirmTextColor}
              style={styles.confirmBtnIcon}
            />
            <Text style={[styles.confirmBtnText, { color: confirmTextColor }]}>
              {isGeocoding ? 'Resolving Location...' : 'Confirm Location'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: 'relative',
  },
  topHeaderContainer: {
    position: 'absolute',
    top: 0,
    left: 14,
    right: 14,
    zIndex: 60,
  },
  searchBarBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 8,
    height: 44,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
  },
  backButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 4,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '500',
    paddingVertical: 0,
    paddingHorizontal: 6,
    includeFontPadding: false,
  },
  clearBtn: {
    padding: 6,
    marginRight: 4,
  },
  searchSubmitBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionsCard: {
    marginTop: 8,
    borderRadius: 14,
    borderWidth: 1,
    maxHeight: 230,
    overflow: 'hidden',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  suggestionRowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  suggestionIconBox: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  suggestionTextCol: {
    flex: 1,
  },
  suggestionTitle: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  suggestionSubtitle: {
    fontSize: 12,
    marginTop: 2,
    lineHeight: 16,
  },
  inlineAlertCard: {
    marginTop: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
  },
  inlineAlertIcon: {
    marginRight: 8,
  },
  inlineAlertText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
  },
  settingsActionChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    marginLeft: 8,
  },
  settingsActionText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  dismissNoticeBtn: {
    marginLeft: 8,
    padding: 2,
  },
  floatingActionCol: {
    position: 'absolute',
    right: 14,
    alignItems: 'center',
    zIndex: 40,
  },
  floatingCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 5,
  },
  zoomControlGroup: {
    marginTop: 10,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 5,
  },
  zoomBtn: {
    width: 44,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomDivider: {
    height: StyleSheet.hairlineWidth,
    width: '100%',
  },
  recenterBtn: {
    marginTop: 10,
  },
  geocodingSpinner: {
    marginRight: 6,
  },
  confirmBtnIcon: {
    marginRight: 8,
  },
  bottomDock: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    paddingTop: 16,
    paddingHorizontal: 18,
    zIndex: 50,
    elevation: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
  },
  dockHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#10B981',
    marginRight: 6,
  },
  badgePillText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  geocodingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  geocodingText: {
    fontSize: 12,
    fontWeight: '600',
  },
  coordsPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  coordsPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  addressInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  pinIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  addressTextCol: {
    flex: 1,
  },
  addressTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 3,
  },
  addressSubtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  hintText: {
    fontSize: 11.5,
    marginTop: 4,
    marginBottom: 14,
    lineHeight: 16,
  },
  confirmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 50,
    borderRadius: 14,
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 4,
  },
  confirmBtnText: {
    fontSize: 15,
    fontWeight: '800',
  },
});
