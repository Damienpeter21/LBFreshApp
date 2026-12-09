import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  Image,
  ImageLoadEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { Skeleton } from '../../../components';
import { useTheme } from '../../../theme';
import { formatOdooImage } from '../services/HomeActions';

const CARD_GAP = 10;
const AUTO_SCROLL_INTERVAL_MS = 4500;
const MANUAL_PAUSE_DURATION_MS = 3500;

export const getBannerDimensions = (windowWidth: number, count = 2) => {
  const isSingle = count <= 1;
  const horizontalMargin = isSingle ? 32 : 48;
  const cardWidth = Math.max(260, Math.round(windowWidth - horizontalMargin));
  const cardHeight = Math.min(Math.max(Math.round(cardWidth * 0.56), 182), 224);
  return { cardWidth, cardHeight, cardGap: CARD_GAP };
};

export interface BannerSliderProps {
  banners?: any[];
  loading?: boolean;
  isAutoPlayPaused?: boolean;
  onPressBanner?: (banner: any) => void;
}

export interface BannerPalette {
  bgStart: string;
  bgEnd: string;
  badgeBg: string;
  badgeColor: string;
  accent: string;
}

export interface BannerItem {
  id: string | number;
  name: string;
  imageUrl?: string;
  hasImage: boolean;
  dateFrom?: string | boolean;
  dateTo?: string | boolean;
  programType?: string;
  typeLabel: string;
  palette: BannerPalette;
  trigger_product_ids?: number[];
  rawItem: any;
}

const hslToHex = (hue: number, saturation: number, lightness: number): string => {
  const h = ((hue % 360) + 360) % 360;
  const s = saturation / 100;
  const l = lightness / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) =>
    Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  const toHex = (v: number) => v.toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
};

const buildRandomPalette = (hue: number): BannerPalette => ({
  bgStart: hslToHex(hue, 66, 24),
  bgEnd: hslToHex(hue + 24, 72, 14),
  badgeBg: hslToHex(hue + 14, 82, 42),
  badgeColor: '#FFFFFF',
  accent: hslToHex(hue, 86, 68),
});

const formatProgramType = (type?: string): string => {
  if (!type) return 'SPECIAL OFFER';
  const clean = String(type).replace(/_/g, ' ').toUpperCase();
  if (clean === 'BUY X GET Y') return 'BUY 1 GET 1';
  if (clean === 'PROMO CODE') return 'COUPON DEAL';
  if (clean === 'PROMOTION') return 'FEATURED OFFER';
  if (clean === 'GIFT CARD') return 'GIFT REWARD';
  return clean;
};

export const formatToDDMMYYYY = (dateVal?: string | boolean | null): string | null => {
  if (!dateVal || typeof dateVal !== 'string') return null;
  const trimmed = dateVal.trim();
  if (!trimmed || trimmed === 'false') return null;

  const datePart = trimmed.split(/[ T]/)[0];
  if (datePart) {
    const parts = datePart.split('-');
    if (parts.length === 3) {
      const [year, month, day] = parts;
      if (year && month && day && year.length === 4) {
        return `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`;
      }
    }
  }

  const parsed = new Date(trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T'));
  if (!isNaN(parsed.getTime())) {
    const d = String(parsed.getDate()).padStart(2, '0');
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const y = parsed.getFullYear();
    return `${d}/${m}/${y}`;
  }

  return trimmed;
};

const formatDateRange = (from?: string | boolean, to?: string | boolean): string | null => {
  const f = formatToDDMMYYYY(from);
  const t = formatToDDMMYYYY(to);
  if (f && t) return `${f} – ${t}`;
  if (t) return `Valid till ${t}`;
  if (f) return `From ${f}`;
  return null;
};

interface BannerSlideCardProps {
  banner: BannerItem;
  index: number;
  totalCount: number;
  isSelected: boolean;
  cardWidth: number;
  cardHeight: number;
  isLast: boolean;
  onPress: () => void;
}

const BannerSlideCard: React.FC<BannerSlideCardProps> = ({
  banner,
  index,
  totalCount,
  isSelected,
  cardWidth,
  cardHeight,
  isLast,
  onPress,
}) => {
  const { colors } = useTheme();
  const [imageError, setImageError] = useState<boolean>(false);
  const [imageLoaded, setImageLoaded] = useState<boolean>(false);
  const [naturalRatio, setNaturalRatio] = useState<number | null>(null);

  useEffect(() => {
    setImageError(false);
    setImageLoaded(false);
    setNaturalRatio(null);
  }, [banner.imageUrl]);

  const handleImageLoad = useCallback((event: ImageLoadEvent) => {
    const source = event.nativeEvent?.source;
    if (source?.width && source?.height && source.height > 0) {
      setNaturalRatio(source.width / source.height);
    }
    setImageLoaded(true);
  }, []);

  const dateRange = useMemo(
    () => formatDateRange(banner.dateFrom, banner.dateTo),
    [banner.dateFrom, banner.dateTo],
  );

  const shouldRenderImage = Boolean(banner.hasImage && banner.imageUrl && !imageError);
  const isWidescreen = naturalRatio === null || naturalRatio >= 1.55;
  const cardBorderColor = isSelected ? colors.primary : colors.border;

  return (
    <TouchableOpacity
      activeOpacity={0.94}
      accessibilityRole="button"
      accessibilityLabel={banner.name || banner.typeLabel}
      accessibilityHint="Opens promotional offer products"
      onPress={onPress}
      style={[
        styles.cardContainer,
        !isLast && styles.cardGapRight,
        {
          width: cardWidth,
          height: cardHeight,
          backgroundColor: banner.palette.bgStart,
          borderColor: cardBorderColor,
        },
      ]}
    >
      {/* Dynamic Random-Color Promotional Card (shown when no image or while base64 decodes) */}
      {(!shouldRenderImage || !imageLoaded) && (
        <View style={[styles.themedCard, { backgroundColor: banner.palette.bgStart }]}>
          <View style={[styles.ambientGlow1, { backgroundColor: banner.palette.bgEnd }]} />
          <View style={styles.ambientGlow2} />

          <View style={styles.themedTopRow}>
            <View style={[styles.typeBadge, { backgroundColor: banner.palette.badgeBg }]}>
              <Text style={[styles.typeBadgeText, { color: banner.palette.badgeColor }]}>
                {banner.typeLabel}
              </Text>
            </View>
            {totalCount > 1 && (
              <View style={styles.counterPillInline}>
                <Text style={styles.counterText}>
                  {index + 1}/{totalCount}
                </Text>
              </View>
            )}
          </View>

          <View style={styles.themedCenterBox}>
            <Text style={styles.themedTitle} numberOfLines={2}>
              {banner.name || 'Special Promotional Offer'}
            </Text>
          </View>

          <View style={styles.themedBottomRow}>
            {dateRange ? (
              <View style={styles.themedDatePill}>
                <Ionicons
                  name="calendar-outline"
                  size={12}
                  color="#FFFFFF"
                  style={styles.themedDateIcon}
                />
                <Text style={styles.themedDateText}>{dateRange}</Text>
              </View>
            ) : (
              <View style={styles.themedDatePill}>
                <Ionicons
                  name="sparkles"
                  size={12}
                  color={banner.palette.accent}
                  style={styles.themedDateIcon}
                />
                <Text style={styles.themedDateText}>Active Today</Text>
              </View>
            )}

            <View style={styles.exploreCtaPill}>
              <Text style={styles.exploreCtaText}>Explore</Text>
              <Ionicons name="arrow-forward" size={12} color="#FFFFFF" style={styles.exploreArrow} />
            </View>
          </View>
        </View>
      )}

      {/* Single Hardware-Accelerated Banner Image Overlay */}
      {shouldRenderImage && banner.imageUrl && (
        <View
          style={[
            styles.imageLayer,
            imageLoaded ? styles.imageLayerVisible : styles.imageLayerHidden,
            {
              width: cardWidth,
              height: cardHeight,
            },
          ]}
        >
          <Image
            source={{ uri: banner.imageUrl }}
            style={{ width: cardWidth, height: cardHeight }}
            resizeMode={isWidescreen ? 'cover' : 'contain'}
            fadeDuration={160}
            onLoad={handleImageLoad}
            onError={() => {
              setImageError(true);
              setImageLoaded(false);
            }}
          />

          {dateRange ? <View style={styles.bottomScrim} pointerEvents="none" /> : null}

          {totalCount > 1 && (
            <View style={styles.counterPill} pointerEvents="none">
              <Text style={styles.counterText}>
                {index + 1}/{totalCount}
              </Text>
            </View>
          )}

          {dateRange ? (
            <View style={styles.floatingDateBadge} pointerEvents="none">
              <Ionicons
                name="calendar-outline"
                size={11.5}
                color="#FFFFFF"
                style={styles.floatingDateIcon}
              />
              <Text style={styles.floatingDateText}>{dateRange}</Text>
            </View>
          ) : null}
        </View>
      )}
    </TouchableOpacity>
  );
};

export const BannerSlider: React.FC<BannerSliderProps> = ({
  banners: apiBanners,
  loading = false,
  isAutoPlayPaused = false,
  onPressBanner,
}) => {
  const { colors, isDark } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [isAppActive, setIsAppActive] = useState<boolean>(AppState.currentState === 'active');
  // Randomized per-mount palette seed so fallback colors are random every load without mid-swipe flicker
  const [randomHueSeed] = useState(() => ({
    baseHue: Math.floor(Math.random() * 360),
    stride: 73 + Math.floor(Math.random() * 97),
  }));
  const activeIndexRef = useRef<number>(0);
  const isInteractingRef = useRef<boolean>(false);
  const endDragTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const displayBanners: BannerItem[] = useMemo(() => {
    if (!apiBanners || !Array.isArray(apiBanners) || apiBanners.length === 0) {
      return [];
    }

    return apiBanners.map((item, index) => {
      const name = String(item.name || '').trim();
      const img = formatOdooImage(item.image_1920 || item.imageUrl);
      const itemIdNum = Number(item.id) || index + 1;
      const randomHue =
        randomHueSeed.baseHue + index * randomHueSeed.stride + ((itemIdNum * 37) % 53);
      const palette = buildRandomPalette(randomHue);
      const typeLabel = formatProgramType(item.program_type);

      return {
        id: item.id ?? `banner_${index}`,
        name,
        imageUrl: img,
        hasImage: Boolean(img),
        dateFrom: item.date_from,
        dateTo: item.date_to,
        programType: item.program_type,
        typeLabel,
        palette,
        trigger_product_ids: item.trigger_product_ids,
        rawItem: item,
      };
    });
  }, [apiBanners, randomHueSeed]);

  const { cardWidth, cardHeight } = useMemo(
    () => getBannerDimensions(windowWidth, displayBanners.length === 0 ? 2 : displayBanners.length),
    [windowWidth, displayBanners.length],
  );
  const itemFullWidth = cardWidth + CARD_GAP;

  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      setIsAppActive(state === 'active');
    });
    return () => {
      sub.remove();
      if (endDragTimeoutRef.current) {
        clearTimeout(endDragTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (displayBanners.length > 0 && activeIndex >= displayBanners.length) {
      setActiveIndex(0);
      activeIndexRef.current = 0;
    }
  }, [displayBanners.length, activeIndex]);

  useEffect(() => {
    activeIndexRef.current = activeIndex;
  }, [activeIndex]);

  const pauseAutoScrollTemporarily = useCallback(() => {
    isInteractingRef.current = true;
    if (endDragTimeoutRef.current) {
      clearTimeout(endDragTimeoutRef.current);
    }
    endDragTimeoutRef.current = setTimeout(() => {
      isInteractingRef.current = false;
    }, MANUAL_PAUSE_DURATION_MS);
  }, []);

  useEffect(() => {
    if (displayBanners.length <= 1 || isAutoPlayPaused || !isAppActive) {
      return;
    }

    const interval = setInterval(() => {
      if (!isInteractingRef.current && scrollRef.current) {
        const nextIndex = (activeIndexRef.current + 1) % displayBanners.length;
        activeIndexRef.current = nextIndex;
        setActiveIndex(nextIndex);
        scrollRef.current.scrollTo({
          x: nextIndex * itemFullWidth,
          animated: true,
        });
      }
    }, AUTO_SCROLL_INTERVAL_MS);

    return () => clearInterval(interval);
  }, [displayBanners.length, itemFullWidth, isAutoPlayPaused, isAppActive]);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offsetX = event.nativeEvent.contentOffset.x;
      const index = Math.round(offsetX / itemFullWidth);
      if (index >= 0 && index < displayBanners.length && index !== activeIndexRef.current) {
        activeIndexRef.current = index;
        setActiveIndex(index);
      }
    },
    [displayBanners.length, itemFullWidth],
  );

  const handleScrollBeginDrag = useCallback(() => {
    if (endDragTimeoutRef.current) {
      clearTimeout(endDragTimeoutRef.current);
      endDragTimeoutRef.current = null;
    }
    isInteractingRef.current = true;
  }, []);

  const handleScrollEndDrag = useCallback(() => {
    pauseAutoScrollTemporarily();
  }, [pauseAutoScrollTemporarily]);

  const handleSelectDot = useCallback(
    (targetIndex: number) => {
      if (targetIndex < 0 || targetIndex >= displayBanners.length) return;
      pauseAutoScrollTemporarily();
      activeIndexRef.current = targetIndex;
      setActiveIndex(targetIndex);
      scrollRef.current?.scrollTo({
        x: targetIndex * itemFullWidth,
        animated: true,
      });
    },
    [displayBanners.length, itemFullWidth, pauseAutoScrollTemporarily],
  );

  if (loading && displayBanners.length === 0) {
    return (
      <View style={styles.wrapper}>
        <View style={styles.skeletonRow}>
          <Skeleton width={cardWidth} height={cardHeight} borderRadius={20} style={styles.cardGapRight} />
          <Skeleton width={cardWidth} height={cardHeight} borderRadius={20} />
        </View>
        <View style={styles.paginationRow}>
          <Skeleton width={22} height={5} borderRadius={3} />
          <Skeleton width={6} height={5} borderRadius={3} />
          <Skeleton width={6} height={5} borderRadius={3} />
        </View>
      </View>
    );
  }

  if (displayBanners.length === 0) {
    return null;
  }

  const inactiveDotColor = isDark ? 'rgba(255, 255, 255, 0.24)' : 'rgba(15, 23, 42, 0.16)';

  return (
    <View style={styles.wrapper}>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled={false}
        snapToInterval={itemFullWidth}
        snapToAlignment="start"
        disableIntervalMomentum={true}
        decelerationRate="fast"
        nestedScrollEnabled={true}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        onScroll={handleScroll}
        onScrollBeginDrag={handleScrollBeginDrag}
        onScrollEndDrag={handleScrollEndDrag}
        onMomentumScrollEnd={handleScroll}
        scrollEventThrottle={16}
      >
        {displayBanners.map((banner, index) => (
          <BannerSlideCard
            key={banner.id}
            banner={banner}
            index={index}
            totalCount={displayBanners.length}
            isSelected={activeIndex === index}
            cardWidth={cardWidth}
            cardHeight={cardHeight}
            isLast={index === displayBanners.length - 1}
            onPress={() => onPressBanner && onPressBanner(banner.rawItem || banner)}
          />
        ))}
      </ScrollView>

      {displayBanners.length > 1 && (
        <View style={styles.paginationRow}>
          {displayBanners.map((_, i) => {
            const isActiveDot = i === activeIndex;
            const dotBgColor = isActiveDot ? colors.primary : inactiveDotColor;

            return (
              <TouchableOpacity
                key={`dot_${i}`}
                activeOpacity={0.8}
                hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                accessibilityRole="button"
                accessibilityLabel={`Go to banner ${i + 1} of ${displayBanners.length}`}
                onPress={() => handleSelectDot(i)}
              >
                <View
                  style={[
                    styles.dot,
                    isActiveDot ? styles.dotActive : styles.dotInactive,
                    { backgroundColor: dotBgColor },
                  ]}
                />
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    marginVertical: 10,
  },
  skeletonRow: {
    flexDirection: 'row',
    paddingLeft: 16,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  scrollContent: {
    paddingVertical: 4,
    paddingHorizontal: 16,
  },
  cardContainer: {
    overflow: 'hidden',
    borderRadius: 20,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 4,
    position: 'relative',
  },
  cardGapRight: {
    marginRight: CARD_GAP,
  },
  imageLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  imageLayerVisible: {
    opacity: 1,
  },
  imageLayerHidden: {
    opacity: 0,
  },
  bottomScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 46,
    backgroundColor: 'rgba(15, 23, 42, 0.24)',
  },
  counterPill: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 0.8,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  counterPillInline: {
    backgroundColor: 'rgba(15, 23, 42, 0.38)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 0.8,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  counterText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  floatingDateBadge: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 3,
  },
  floatingDateText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  themedCard: {
    flex: 1,
    width: '100%',
    height: '100%',
    padding: 16,
    justifyContent: 'space-between',
    position: 'relative',
    overflow: 'hidden',
  },
  ambientGlow1: {
    position: 'absolute',
    top: -30,
    right: -30,
    width: 150,
    height: 150,
    borderRadius: 75,
    opacity: 0.65,
  },
  ambientGlow2: {
    position: 'absolute',
    bottom: -35,
    left: -25,
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  themedTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 2,
  },
  typeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },
  typeBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  themedCenterBox: {
    marginVertical: 6,
    zIndex: 2,
  },
  themedTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: -0.4,
    lineHeight: 23,
    textShadowColor: 'rgba(0, 0, 0, 0.4)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  themedBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 2,
  },
  themedDatePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.28)',
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  themedDateText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  exploreCtaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    paddingHorizontal: 12,
    paddingVertical: 5.5,
    borderRadius: 16,
    borderWidth: 0.8,
    borderColor: 'rgba(255, 255, 255, 0.35)',
  },
  exploreCtaText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  exploreArrow: {
    marginLeft: 4,
  },
  floatingDateIcon: {
    marginRight: 4.5,
  },
  themedDateIcon: {
    marginRight: 5,
  },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    gap: 5,
  },
  dot: {
    height: 5,
    borderRadius: 3,
  },
  dotActive: {
    width: 22,
  },
  dotInactive: {
    width: 6,
  },
});

export default BannerSlider;
