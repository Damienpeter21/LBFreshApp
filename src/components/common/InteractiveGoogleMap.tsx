import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  PanResponder,
  Platform,
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  UIManager,
  View,
  ViewStyle,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { API_SETTINGS, GOOGLE_SETTINGS } from '../../app/config';
import { useTheme } from '../../theme';

let WebViewComponent: any = null;
try {
  const webviewModule = require('react-native-webview');
  WebViewComponent = webviewModule.WebView;
} catch {
  WebViewComponent = null;
}

const isWebViewNativeReady = (): boolean => {
  if (!WebViewComponent) return false;
  try {
    if (Platform.OS === 'android' || Platform.OS === 'ios') {
      const hasConfig =
        UIManager.hasViewManagerConfig &&
        (UIManager.hasViewManagerConfig('RNCWebView') ||
          UIManager.hasViewManagerConfig('RTCWebView'));
      const getConfig =
        UIManager.getViewManagerConfig &&
        (UIManager.getViewManagerConfig('RNCWebView') ||
          UIManager.getViewManagerConfig('RTCWebView'));
      return Boolean(hasConfig || getConfig);
    }
    return true;
  } catch {
    return false;
  }
};

export interface MapCoordinates {
  latitude: number;
  longitude: number;
  address?: string;
  title?: string;
  subtitle?: string;
}

export interface InteractiveGoogleMapRef {
  recenter: (lat?: number, lon?: number, targetZoom?: number) => void;
  setMapType: (type: 'roadmap' | 'satellite' | 'hybrid' | 'terrain') => void;
  searchAddress: (query: string) => void;
  setCenter: (lat: number, lon: number, zoom?: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

export interface InteractiveGoogleMapProps {
  mode?: 'picker' | 'preview';
  initialLocation?: MapCoordinates;
  initialZoom?: number;
  showControls?: boolean;
  showPin?: boolean;
  interactive?: boolean;
  onLocationSelect?: (location: {
    latitude: number;
    longitude: number;
    address?: string;
  }) => void;
  height?: number | string;
  style?: StyleProp<ViewStyle>;
}

const isValidCoord = (lat?: number, lon?: number): boolean =>
  typeof lat === 'number' &&
  typeof lon === 'number' &&
  Number.isFinite(lat) &&
  Number.isFinite(lon) &&
  !(lat === 0 && lon === 0) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lon) <= 180;

export const InteractiveGoogleMap = React.forwardRef<
  InteractiveGoogleMapRef,
  InteractiveGoogleMapProps
>(
  (
    {
      mode: _mode = 'picker',
      initialLocation,
      initialZoom = 16,
      showControls = true,
      showPin = true,
      interactive = true,
      onLocationSelect,
      height = '100%',
      style,
    },
    ref,
  ) => {
    const { colors, isDark } = useTheme();

    const defaultLat = API_SETTINGS.defaultCoordinates?.latitude || 13.0827;
    const defaultLon = API_SETTINGS.defaultCoordinates?.longitude || 80.2707;
    const initLat = isValidCoord(initialLocation?.latitude, initialLocation?.longitude)
      ? initialLocation!.latitude
      : defaultLat;
    const initLon = isValidCoord(initialLocation?.latitude, initialLocation?.longitude)
      ? initialLocation!.longitude
      : defaultLon;

    const [currentLat, setCurrentLat] = useState<number>(initLat);
    const [currentLon, setCurrentLon] = useState<number>(initLon);
    const [zoom, setZoom] = useState<number>(initialZoom);
    const [mapType, setMapTypeState] = useState<'roadmap' | 'satellite'>('roadmap');
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const [webViewError, setWebViewError] = useState<boolean>(false);
    const [fallbackImgError, setFallbackImgError] = useState<boolean>(false);
    const [fallbackRetryNonce, setFallbackRetryNonce] = useState<number>(0);

    // Keep static initial coordinates for HTML generation so dragging NEVER remounts the WebView
    const htmlSeedRef = useRef({
      lat: initLat,
      lon: initLon,
      zoom: initialZoom,
    });
    const webViewReadyRef = useRef<boolean>(false);
    const webViewRef = useRef<any>(null);
    const zoomRef = useRef<number>(zoom);
    zoomRef.current = zoom;
    const centerRef = useRef<{ latitude: number; longitude: number }>({
      latitude: currentLat,
      longitude: currentLon,
    });
    centerRef.current = { latitude: currentLat, longitude: currentLon };
    const onLocationSelectRef = useRef(onLocationSelect);
    onLocationSelectRef.current = onLocationSelect;

    const googleApiKey = (
      (API_SETTINGS as any).googleMap?.key ||
      GOOGLE_SETTINGS.mapsApiKey ||
      'AIzaSyDfNOU_zv2QAESamCNM8UM8M1FyAXXORZc'
    )
      .trim()
      .replace(/\.+$/, '');

    const canUseWebView = Boolean(isWebViewNativeReady() && !webViewError && WebViewComponent);

    // If WebView scripts hang or fail to initialize within 7s, fall back cleanly to pan-enabled map canvas
    useEffect(() => {
      if (!canUseWebView || !isLoading) return;
      const timerId = setTimeout(() => {
        if (!webViewReadyRef.current) {
          setIsLoading(false);
          setWebViewError(true);
        }
      }, 7000);
      return () => clearTimeout(timerId);
    }, [canUseWebView, isLoading]);

    const injectToWebView = useCallback(
      (script: string) => {
        if (webViewRef.current && isWebViewNativeReady() && !webViewError && webViewReadyRef.current) {
          webViewRef.current.injectJavaScript(`${script}\ntrue;`);
        }
      },
      [webViewError],
    );

    // Synchronize external initialLocation updates cleanly without remounting WebView
    const extLat = initialLocation?.latitude;
    const extLon = initialLocation?.longitude;
    useEffect(() => {
      if (!isValidCoord(extLat, extLon)) return;
      const nextLat = extLat as number;
      const nextLon = extLon as number;
      if (
        Math.abs(nextLat - centerRef.current.latitude) < 1e-6 &&
        Math.abs(nextLon - centerRef.current.longitude) < 1e-6
      ) {
        return;
      }
      setCurrentLat(nextLat);
      setCurrentLon(nextLon);
      injectToWebView(`
        if (window.setCenterLocationSilent) {
          window.setCenterLocationSilent(${nextLat}, ${nextLon}, ${zoomRef.current});
        }
      `);
    }, [extLat, extLon, injectToWebView]);

    const handleZoomIn = useCallback(() => {
      const nextZoom = Math.min(zoomRef.current + 1, 20);
      setZoom(nextZoom);
      injectToWebView(`
        if (window.googleMap) {
          window.googleMap.setZoom(Math.min((window.googleMap.getZoom() || ${nextZoom - 1}) + 1, 20));
        }
      `);
    }, [injectToWebView]);

    const handleZoomOut = useCallback(() => {
      const nextZoom = Math.max(zoomRef.current - 1, 10);
      setZoom(nextZoom);
      injectToWebView(`
        if (window.googleMap) {
          window.googleMap.setZoom(Math.max((window.googleMap.getZoom() || ${nextZoom + 1}) - 1, 10));
        }
      `);
    }, [injectToWebView]);

    useImperativeHandle(
      ref,
      () => ({
        recenter: (lat?: number, lon?: number, targetZoom = 17) => {
          const targetLat = isValidCoord(lat, lon)
            ? (lat as number)
            : isValidCoord(initialLocation?.latitude, initialLocation?.longitude)
            ? initialLocation!.latitude
            : defaultLat;
          const targetLon = isValidCoord(lat, lon)
            ? (lon as number)
            : isValidCoord(initialLocation?.latitude, initialLocation?.longitude)
            ? initialLocation!.longitude
            : defaultLon;
          setCurrentLat(targetLat);
          setCurrentLon(targetLon);
          setZoom(targetZoom);
          injectToWebView(`
            if (window.setCenterLocationSilent) {
              window.setCenterLocationSilent(${targetLat}, ${targetLon}, ${targetZoom});
            }
          `);
        },
        setMapType: (type: 'roadmap' | 'satellite' | 'hybrid' | 'terrain') => {
          const gType = type === 'satellite' ? 'satellite' : 'roadmap';
          setMapTypeState(gType);
          injectToWebView(`
            if (window.googleMap) {
              window.googleMap.setMapTypeId('${gType}');
            }
          `);
        },
        searchAddress: (query: string) => {
          if (!query.trim()) return;
          injectToWebView(`
            if (window.searchAndPinLocation) {
              window.searchAndPinLocation(${JSON.stringify(query)});
            }
          `);
        },
        setCenter: (lat: number, lon: number, newZoom?: number) => {
          if (!isValidCoord(lat, lon)) return;
          const z = newZoom ?? zoomRef.current;
          setCurrentLat(lat);
          setCurrentLon(lon);
          if (newZoom !== undefined) setZoom(z);
          injectToWebView(`
            if (window.setCenterLocationSilent) {
              window.setCenterLocationSilent(${lat}, ${lon}, ${z});
            }
          `);
        },
        zoomIn: handleZoomIn,
        zoomOut: handleZoomOut,
      }),
      [
        defaultLat,
        defaultLon,
        handleZoomIn,
        handleZoomOut,
        initialLocation,
        injectToWebView,
      ],
    );

    // Static WebView HTML — excludes currentLat/currentLon/zoom/mapType so drags never reload WebView
    const webViewHtml = useMemo(() => {
      const seedLat = htmlSeedRef.current.lat;
      const seedLon = htmlSeedRef.current.lon;
      const seedZoom = htmlSeedRef.current.zoom;
      const primaryColor = colors.primary || '#16a34a';

      return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Google Maps Delivery Pin</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body, #map { width: 100%; height: 100%; overflow: hidden; background-color: ${isDark ? '#0f172a' : '#f1f5f9'}; }
    .center-overlay {
      position: absolute;
      top: 0; left: 0; right: 0; bottom: 0;
      pointer-events: none;
      z-index: 999;
    }
    .custom-pin-marker {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -100%);
      display: flex;
      flex-direction: column;
      align-items: center;
      transition: transform 0.16s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .custom-pin-marker.lifted {
      transform: translate(-50%, calc(-100% - 10px)) scale(1.06);
    }
    .pin-body {
      width: 38px;
      height: 38px;
      border-radius: 50% 50% 50% 0;
      background: ${primaryColor};
      transform: rotate(-45deg);
      box-shadow: 0 6px 16px rgba(0,0,0,0.34);
      border: 3px solid #FFFFFF;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .pin-inner {
      width: 13px;
      height: 13px;
      border-radius: 50%;
      background: #FFFFFF;
      transform: rotate(45deg);
    }
    .pin-shadow {
      width: 12px;
      height: 5px;
      background: rgba(0, 0, 0, 0.32);
      border-radius: 50%;
      margin-top: 4px;
      transition: transform 0.16s ease, opacity 0.16s ease;
    }
    .custom-pin-marker.lifted .pin-shadow {
      transform: scale(0.72);
      opacity: 0.45;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  ${
    showPin
      ? `<div class="center-overlay">
          <div id="center-pin" class="custom-pin-marker">
            <div class="pin-body">
              <div class="pin-inner"></div>
            </div>
            <div class="pin-shadow"></div>
          </div>
        </div>`
      : ''
  }

  <script>
    var googleMap = null;
    var suppressNextIdle = true;
    var idleTimer = null;
    var pinEl = document.getElementById('center-pin');

    function sendRN(msg) {
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify(msg));
      }
    }

    function setPinLifted(lifted) {
      if (!pinEl) return;
      if (lifted) {
        pinEl.classList.add('lifted');
      } else {
        pinEl.classList.remove('lifted');
      }
    }

    function notifyCenter(action) {
      if (!googleMap) return;
      var c = googleMap.getCenter();
      if (!c) return;
      sendRN({
        type: 'location_changed',
        latitude: c.lat(),
        longitude: c.lng(),
        action: action || 'drag'
      });
    }

    window.setCenterLocationSilent = function(lat, lng, newZoom) {
      if (!googleMap) return;
      suppressNextIdle = true;
      googleMap.panTo({ lat: lat, lng: lng });
      if (newZoom) googleMap.setZoom(newZoom);
    };

    window.initMap = function() {
      try {
        if (!window.google || !window.google.maps) {
          sendRN({ type: 'error', message: 'Google Maps JS unavailable' });
          return;
        }
        var startLat = ${seedLat};
        var startLng = ${seedLon};
        var mapOptions = {
          center: { lat: startLat, lng: startLng },
          zoom: ${seedZoom},
          mapTypeId: 'roadmap',
          disableDefaultUI: true,
          gestureHandling: '${interactive ? 'greedy' : 'none'}',
          clickableIcons: false,
          zoomControl: false,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: false,
          styles: ${
            isDark
              ? JSON.stringify([
                  { elementType: 'geometry', stylers: [{ color: '#242f3e' }] },
                  { elementType: 'labels.text.stroke', stylers: [{ color: '#242f3e' }] },
                  { elementType: 'labels.text.fill', stylers: [{ color: '#746855' }] },
                  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#38414e' }] },
                  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#212a37' }] },
                  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#17263c' }] },
                ])
              : '[]'
          }
        };

        googleMap = new google.maps.Map(document.getElementById('map'), mapOptions);

        googleMap.addListener('dragstart', function() {
          suppressNextIdle = false;
          setPinLifted(true);
          if (idleTimer) clearTimeout(idleTimer);
        });

        googleMap.addListener('dragend', function() {
          setPinLifted(false);
        });

        googleMap.addListener('click', function(e) {
          if (e && e.latLng) {
            suppressNextIdle = false;
            googleMap.panTo(e.latLng);
          }
        });

        googleMap.addListener('idle', function() {
          setPinLifted(false);
          if (suppressNextIdle) {
            suppressNextIdle = false;
            return;
          }
          if (idleTimer) clearTimeout(idleTimer);
          idleTimer = setTimeout(function() {
            notifyCenter('idle');
          }, 120);
        });

        sendRN({ type: 'ready', latitude: startLat, longitude: startLng });
      } catch (err) {
        sendRN({ type: 'error', message: err && err.message ? err.message : String(err) });
      }
    };

    window.gm_authFailure = function() {
      sendRN({ type: 'error', message: 'Google Maps auth failure' });
    };
  </script>
  <script
    async
    defer
    src="https://maps.googleapis.com/maps/api/js?key=${googleApiKey}&callback=initMap"
    onerror="window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'error', message: 'Script load error' }))"
  ></script>
</body>
</html>`;
    }, [colors.primary, isDark, showPin, interactive, googleApiKey]);

    const handleWebViewMessage = (event: any) => {
      try {
        const data = JSON.parse(event.nativeEvent.data);
        if (data.type === 'ready') {
          webViewReadyRef.current = true;
          setIsLoading(false);
        } else if (data.type === 'location_changed') {
          if (isValidCoord(data.latitude, data.longitude)) {
            setCurrentLat(data.latitude);
            setCurrentLon(data.longitude);
            onLocationSelectRef.current?.({
              latitude: data.latitude,
              longitude: data.longitude,
              address: data.address,
            });
          }
        } else if (data.type === 'error') {
          console.warn('Google Map WebView fallback triggered:', data.message);
          setIsLoading(false);
          setWebViewError(true);
        }
      } catch (e) {
        console.warn('Error parsing map message:', e);
      }
    };

    // ── FALLBACK CANVAS WITH PAN & PINCH GESTURES (Mercator Projection) ──
    const mapPan = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
    const isPinching = useRef<boolean>(false);
    const initialPinchDist = useRef<number | null>(null);
    const panStartCenter = useRef<{ latitude: number; longitude: number }>({
      latitude: currentLat,
      longitude: currentLon,
    });

    const panResponder = useRef(
      PanResponder.create({
        onStartShouldSetPanResponder: () => interactive,
        onMoveShouldSetPanResponder: (_evt, gestureState) => {
          return interactive && (Math.abs(gestureState.dx) > 3 || Math.abs(gestureState.dy) > 3);
        },
        onPanResponderGrant: () => {
          panStartCenter.current = {
            latitude: centerRef.current.latitude,
            longitude: centerRef.current.longitude,
          };
          mapPan.setValue({ x: 0, y: 0 });
          isPinching.current = false;
          initialPinchDist.current = null;
        },
        onPanResponderMove: (evt, gestureState) => {
          const touches = evt.nativeEvent.touches;
          if (touches && touches.length >= 2) {
            isPinching.current = true;
            const [t1, t2] = touches;
            const dist = Math.hypot(t1.pageX - t2.pageX, t1.pageY - t2.pageY);
            if (!initialPinchDist.current) {
              initialPinchDist.current = dist;
            } else {
              const diff = dist - initialPinchDist.current;
              if (diff > 35) {
                setZoom(prev => Math.min(prev + 1, 20));
                initialPinchDist.current = dist;
              } else if (diff < -35) {
                setZoom(prev => Math.max(prev - 1, 10));
                initialPinchDist.current = dist;
              }
            }
          } else if (!isPinching.current) {
            mapPan.setValue({ x: gestureState.dx, y: gestureState.dy });
          }
        },
        onPanResponderRelease: (_evt, gestureState) => {
          if (isPinching.current) {
            isPinching.current = false;
            initialPinchDist.current = null;
            Animated.spring(mapPan, {
              toValue: { x: 0, y: 0 },
              useNativeDriver: false,
              friction: 8,
            }).start();
            return;
          }

          const distMoved = Math.hypot(gestureState.dx, gestureState.dy);
          if (distMoved > 5) {
            const curZoom = zoomRef.current;
            const startLat = panStartCenter.current.latitude;
            const startLon = panStartCenter.current.longitude;

            const degLonPerPixel = (360 / (256 * Math.pow(2, curZoom))) * 0.75;
            const degLatPerPixel = degLonPerPixel * Math.cos((startLat * Math.PI) / 180);

            const deltaLon = -gestureState.dx * degLonPerPixel;
            const deltaLat = gestureState.dy * degLatPerPixel;

            const newLat = Number(Math.max(-85, Math.min(85, startLat + deltaLat)).toFixed(6));
            const newLon = Number(Math.max(-180, Math.min(180, startLon + deltaLon)).toFixed(6));

            setCurrentLat(newLat);
            setCurrentLon(newLon);
            onLocationSelectRef.current?.({
              latitude: newLat,
              longitude: newLon,
            });
          }

          mapPan.setValue({ x: 0, y: 0 });
          initialPinchDist.current = null;
          isPinching.current = false;
        },
        onPanResponderTerminate: () => {
          mapPan.setValue({ x: 0, y: 0 });
          initialPinchDist.current = null;
          isPinching.current = false;
        },
      }),
    ).current;

    const staticMapUri = useMemo(() => {
      const safeLat = isValidCoord(currentLat, currentLon) ? currentLat : defaultLat;
      const safeLon = isValidCoord(currentLat, currentLon) ? currentLon : defaultLon;
      return `https://maps.googleapis.com/maps/api/staticmap?center=${safeLat},${safeLon}&zoom=${zoom}&size=640x640&scale=2&maptype=${mapType}&format=png&visual_refresh=true&key=${googleApiKey}`;
    }, [currentLat, currentLon, zoom, mapType, googleApiKey, defaultLat, defaultLon]);

    useEffect(() => {
      setFallbackImgError(false);
    }, [staticMapUri, fallbackRetryNonce]);

    const overlayTextColor = isDark ? colors.textSecondary : '#475569';
    const overlayBg = isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(241, 245, 249, 0.94)';

    return (
      <View style={[styles.container, { height: height as any }, style]}>
        {canUseWebView ? (
          <View style={StyleSheet.absoluteFill}>
            <WebViewComponent
              ref={webViewRef}
              source={{ html: webViewHtml }}
              originWhitelist={['*']}
              javaScriptEnabled={true}
              domStorageEnabled={true}
              geolocationEnabled={true}
              scrollEnabled={false}
              bounces={false}
              overScrollMode="never"
              onMessage={handleWebViewMessage}
              onError={() => {
                setIsLoading(false);
                setWebViewError(true);
              }}
              onHttpError={() => {
                setIsLoading(false);
                setWebViewError(true);
              }}
              style={styles.webView}
            />

            {isLoading ? (
              <View
                style={[
                  styles.loadingOverlay,
                  isDark ? styles.loadingOverlayDark : styles.loadingOverlayLight,
                ]}
              >
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={[styles.loadingText, { color: colors.textPrimary }]}>
                  Loading Interactive Google Map...
                </Text>
              </View>
            ) : null}
          </View>
        ) : (
          /* Gesture-Driven Interactive Canvas Fallback */
          <View style={StyleSheet.absoluteFill} {...panResponder.panHandlers}>
            <Animated.Image
              key={`${staticMapUri}#${fallbackRetryNonce}`}
              source={{ uri: staticMapUri }}
              onError={() => setFallbackImgError(true)}
              onLoad={() => setFallbackImgError(false)}
              style={[
                StyleSheet.absoluteFill,
                {
                  transform: [
                    { translateX: mapPan.x },
                    { translateY: mapPan.y },
                  ],
                },
              ]}
              resizeMode="cover"
            />

            {fallbackImgError ? (
              <View style={[styles.fallbackErrorOverlay, { backgroundColor: overlayBg }]}>
                <Ionicons name="map-outline" size={32} color={overlayTextColor} />
                <Text style={[styles.fallbackErrorText, { color: overlayTextColor }]}>
                  Map preview unavailable — you can still search or recenter GPS
                </Text>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => setFallbackRetryNonce(n => n + 1)}
                  style={[styles.retryMapBtn, { backgroundColor: colors.primary }]}
                >
                  <Ionicons name="refresh" size={14} color={colors.onPrimary} style={styles.retryIcon} />
                  <Text style={[styles.retryMapText, { color: colors.onPrimary }]}>Retry Map</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Centered Pin Indicator */}
            {showPin && !fallbackImgError ? (
              <View pointerEvents="none" style={styles.centerPinContainer}>
                <View style={[styles.pinPulseRing, { backgroundColor: `${colors.primary}30` }]} />
                <View style={[styles.pinCircle, { backgroundColor: colors.primary }]}>
                  <Ionicons name="location" size={24} color="#FFFFFF" />
                </View>
                <View style={styles.pinShadow} />
              </View>
            ) : null}
          </View>
        )}

        {/* Floating Zoom Controls (+ / -) */}
        {showControls ? (
          <View
            style={[
              styles.floatingControls,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={handleZoomIn}
              accessibilityRole="button"
              accessibilityLabel="Zoom in map"
              style={styles.controlBtn}
            >
              <Ionicons name="add" size={18} color={colors.textPrimary} />
            </TouchableOpacity>
            <View style={[styles.controlDivider, { backgroundColor: colors.border }]} />
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={handleZoomOut}
              accessibilityRole="button"
              accessibilityLabel="Zoom out map"
              style={styles.controlBtn}
            >
              <Ionicons name="remove" size={18} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    );
  },
);

InteractiveGoogleMap.displayName = 'InteractiveGoogleMap';

const styles = StyleSheet.create({
  container: {
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
  },
  webView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  loadingOverlayDark: {
    backgroundColor: 'rgba(15,23,42,0.82)',
  },
  loadingOverlayLight: {
    backgroundColor: 'rgba(255,255,255,0.82)',
  },
  loadingText: {
    marginTop: 10,
    fontSize: 13,
    fontWeight: '600',
  },
  fallbackErrorOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 10,
    zIndex: 4,
  },
  fallbackErrorText: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 19,
  },
  retryMapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    marginTop: 4,
  },
  retryIcon: {
    marginRight: 5,
  },
  retryMapText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  centerPinContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5,
  },
  pinCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 5,
    borderWidth: 3,
    borderColor: '#FFFFFF',
    marginBottom: 10,
  },
  pinPulseRing: {
    position: 'absolute',
    width: 68,
    height: 68,
    borderRadius: 34,
    marginBottom: 10,
  },
  pinShadow: {
    width: 14,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    marginTop: -8,
  },
  floatingControls: {
    position: 'absolute',
    right: 14,
    bottom: 24,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
    zIndex: 20,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  controlBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlDivider: {
    height: 1,
    width: '100%',
  },
});
