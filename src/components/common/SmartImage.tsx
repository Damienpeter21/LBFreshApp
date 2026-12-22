import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ImageResizeMode,
  ImageStyle,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../theme';

export interface SmartImageProps {
  /** Primary image URI (HTTPS/HTTP/data URI). */
  uri?: string;
  /** Optional secondary URI tried automatically once if the primary URI errors. */
  fallbackUri?: string;
  /** Style applied to the rendered Image element. */
  style?: StyleProp<ImageStyle>;
  /** Container style wrapping the image, loader, and fallback. */
  containerStyle?: StyleProp<ViewStyle>;
  /** Resize mode for the image (defaults to 'contain'). */
  resizeMode?: ImageResizeMode;
  /** Fade-in duration in ms on Android. */
  fadeDuration?: number;
  /** Show a subtle centered activity indicator while loading remote images. */
  showLoader?: boolean;
  /** Custom fallback component rendered when no valid URI exists or all URIs fail. */
  fallbackComponent?: React.ReactNode;
}

/**
 * Reusable image component providing:
 * - Native cache ('force-cache') to prevent redundant downloads across screens/scrolls
 * - Automatic single-retry fallback from primary URI to fallbackUri on load error
 * - Clean state reset on recycled list item URI changes
 * - Optional subtle loading spinner and custom fallback placeholder
 */
export const SmartImage: React.FC<SmartImageProps> = ({
  uri,
  fallbackUri,
  style,
  containerStyle,
  resizeMode = 'contain',
  fadeDuration = 180,
  showLoader = false,
  fallbackComponent = null,
}) => {
  const { colors } = useTheme();
  const [activeUri, setActiveUri] = useState<string | undefined>(uri);
  const [triedFallback, setTriedFallback] = useState<boolean>(false);
  const [hasError, setHasError] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(uri && !uri.startsWith('data:')));

  useEffect(() => {
    setActiveUri(uri);
    setTriedFallback(false);
    setHasError(false);
    setIsLoading(Boolean(uri && !uri.startsWith('data:')));
  }, [uri, fallbackUri]);

  const handleError = () => {
    if (!triedFallback && fallbackUri && fallbackUri !== activeUri) {
      setTriedFallback(true);
      setActiveUri(fallbackUri);
      setIsLoading(!fallbackUri.startsWith('data:'));
      return;
    }
    setIsLoading(false);
    setHasError(true);
  };

  if (!activeUri || hasError) {
    return (
      <View style={[styles.container, containerStyle]}>
        {fallbackComponent}
      </View>
    );
  }

  return (
    <View style={[styles.container, containerStyle]}>
      <Image
        source={{
          uri: activeUri,
          cache: 'force-cache',
        }}
        style={style}
        resizeMode={resizeMode}
        fadeDuration={fadeDuration}
        onLoadStart={() => {
          if (!activeUri.startsWith('data:')) {
            setIsLoading(true);
          }
        }}
        onLoadEnd={() => setIsLoading(false)}
        onError={handleError}
      />
      {showLoader && isLoading && (
        <View style={styles.loaderOverlay} pointerEvents="none">
          <ActivityIndicator size="small" color={colors.primary} />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  loaderOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

export default SmartImage;
