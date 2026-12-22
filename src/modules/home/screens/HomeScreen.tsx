import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Dimensions,
  FlatList,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { Skeleton, SmartImage } from '../../../components';
import { useTheme } from '../../../theme';
import { Category, Product } from '../../products/types/product';
import { ProductCard } from '../../products/components';
import { mapOdooProductToProduct, resolveProductImageUrls } from '../../products/utils/productMapper';
import { useCart } from '../../products/context/CartContext';
import { getAllProducts, searchProducts } from '../../products/services/ProductActions';
import {
  BannerSlider,
  CategoryList,
  HomeHeader,
  HomeSkeleton,
  SearchBar,
} from '../components';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { storage } from '../../../storage';
//API Calls
import {
  DEFAULT_ACTIVE_CATEGORIES,
  getCachedBannerImages,
  getDealoftheDay,
  getNewArrival,
  getPopularProducts,
  getProductCategoriesData,
  homeBannerImagesBatch,
  homeBannerMetadata,
} from '../services/HomeActions';

const HOME_PAGE_CACHE_KEY = '@lb_fresh_home_page_data_v2';
const LEGACY_HOME_PAGE_CACHE_KEY = '@lb_fresh_home_page_data_cache';

const { width } = Dimensions.get('window');
const GRID_CARD_WIDTH = (width - 36) / 2;
const HORIZONTAL_CARD_WIDTH = 165;

interface HomeScreenProps {
  onNavigateToProductDetails: (product: Product) => void;
  onNavigateToProductList: (params?: {
    categoryId?: string;
    categoryName?: string;
    searchQuery?: string;
    products?: Product[];
    productIds?: (number | string)[];
    categories?: Category[];
  }) => void;
  onNavigateToCategories?: (categories?: Category[]) => void;
  onNavigateToCart: () => void;
  onNavigateToProfile: () => void;
  onRequireAuth: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  onNavigateToProductDetails,
  onNavigateToProductList,
  onNavigateToCategories,
  onNavigateToCart,
  onNavigateToProfile,
  onRequireAuth,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, spacing, borderRadius } = useTheme();
  const { totalQuantity, totalAmount } = useCart();

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchLoading, setSearchLoading] = useState<boolean>(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const isFocused = useIsFocused();
  const [pageLoading, setPageLoading] = useState<boolean>(true);
  const [bannersLoading, setBannersLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [selectedCategoryTab, setSelectedCategoryTab] = useState<string>('');

  //#region get data
  const lastFetchTimeRef = React.useRef<number>(0);
  const isFetchingRef = React.useRef<boolean>(false);
  const bannerStreamIdRef = React.useRef<number>(0);
  const bannersCountRef = React.useRef<number>(0);
  const homePageDataRef = React.useRef<any[]>([]);

  const [homePageData, setHomePageData] = useState<{
    productCategories: any[];
    dealoftheday: any[];
    newarrivals: any[];
    popularProducts: any[];
    allProducts: any[];
    banners: any[];
  }>({
    productCategories: DEFAULT_ACTIVE_CATEGORIES,
    dealoftheday: [],
    newarrivals: [],
    popularProducts: [],
    allProducts: [],
    banners: [],
  });

  // Helper to safely serialize lightweight data for AsyncStorage without oversized base64 memory spikes
  const sanitizeDataForStorage = useCallback((data: any) => {
    if (!data || typeof data !== 'object') return data;
    const stripLargeBase64 = (url?: string) => {
      if (!url || typeof url !== 'string') return undefined;
      if (url.startsWith('http://') || url.startsWith('https://')) return url;
      if (url.length < 2048) return url;
      return undefined;
    };
    const sanitizeProduct = (p: any) => {
      if (!p || typeof p !== 'object') return p;
      const clean = { ...p };
      delete clean.image_512;
      delete clean.image_1920;
      delete clean.image_1024;
      delete clean.image_256;
      delete clean.image_128;
      return clean;
    };
    try {
      return {
        productCategories: Array.isArray(data.productCategories)
          ? data.productCategories.slice(0, 50).map((c: any) => ({
              id: c.id,
              name: c.name,
              complete_name: c.complete_name,
              product_count: c.product_count,
              imageUrl: stripLargeBase64(c.imageUrl),
            }))
          : [],
        banners: Array.isArray(data.banners)
          ? data.banners.slice(0, 20).map((b: any) => ({
              id: b.id,
              name: b.name,
              program_type: b.program_type,
              date_from: b.date_from,
              date_to: b.date_to,
              write_date: b.write_date,
              trigger_product_ids: Array.isArray(b.trigger_product_ids)
                ? b.trigger_product_ids
                : undefined,
              imageUrl: stripLargeBase64(b.imageUrl),
            }))
          : [],
        dealoftheday: Array.isArray(data.dealoftheday)
          ? data.dealoftheday.slice(0, 20).map(sanitizeProduct)
          : [],
        newarrivals: Array.isArray(data.newarrivals)
          ? data.newarrivals.slice(0, 20).map(sanitizeProduct)
          : [],
        popularProducts: Array.isArray(data.popularProducts)
          ? data.popularProducts.slice(0, 20).map(sanitizeProduct)
          : [],
        allProducts: Array.isArray(data.allProducts)
          ? data.allProducts.slice(0, 30).map(sanitizeProduct)
          : [],
      };
    } catch {
      return data;
    }
  }, []);

  const streamMissingBannerImages = useCallback(async (items: any[], streamId: number) => {
    const missingIds = items
      .filter(item => !item?.imageUrl && !item?.image_1920 && item?.id != null)
      .map(item => item.id);
    if (missingIds.length === 0) return;

    const applyBatch = (batchMap: Record<string, string>) => {
      if (streamId !== bannerStreamIdRef.current) return;
      if (Object.keys(batchMap).length === 0) return;

      homePageDataRef.current = homePageDataRef.current.map(banner => {
        const loadedUrl = batchMap[String(banner.id)];
        return loadedUrl && !banner.imageUrl ? { ...banner, imageUrl: loadedUrl } : banner;
      });

      setHomePageData(prev => ({
        ...prev,
        banners: prev.banners.map(banner => {
          const loadedUrl = batchMap[String(banner.id)];
          return loadedUrl && !banner.imageUrl ? { ...banner, imageUrl: loadedUrl } : banner;
        }),
      }));
    };

    const BATCH_SIZE = 2;
    const chunks: Array<Array<number | string>> = [];
    for (let i = 0; i < missingIds.length; i += BATCH_SIZE) {
      chunks.push(missingIds.slice(i, i + BATCH_SIZE));
    }

    // Load first 2 hero banners immediately for fast time-to-first-image
    if (chunks.length > 0) {
      const heroMap = await homeBannerImagesBatch(chunks[0]);
      applyBatch(heroMap);
    }

    // Load remaining banner batches concurrently so all slides hydrate fast without blocking
    if (chunks.length > 1 && streamId === bannerStreamIdRef.current) {
      await Promise.allSettled(
        chunks.slice(1).map(async chunk => {
          const map = await homeBannerImagesBatch(chunk);
          applyBatch(map);
        }),
      );
    }
  }, []);

  const getHomePageData = useCallback(async (isRefresh = false) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;

    if (isRefresh) {
      setRefreshing(true);
    } else {
      // Only show full skeleton if we have zero loaded content yet
      setHomePageData(curr => {
        const hasExistingData =
          (curr.productCategories?.length ?? 0) > 0 ||
          (curr.dealoftheday?.length ?? 0) > 0 ||
          (curr.newarrivals?.length ?? 0) > 0 ||
          (curr.popularProducts?.length ?? 0) > 0 ||
          (curr.allProducts?.length ?? 0) > 0;
        if (!hasExistingData) {
          setPageLoading(true);
        }
        return curr;
      });
    }

    try {
      const [
        categoriesRes,
        dealsRes,
        newArrivalsRes,
        popularRes,
        bannersRes,
        allProductsRes,
      ] = await Promise.allSettled([
        getProductCategoriesData(),
        getDealoftheDay(),
        getNewArrival(),
        getPopularProducts(),
        homeBannerMetadata(),
        getAllProducts(50),
      ]);

      const rawCategories =
        categoriesRes.status === 'fulfilled' ? categoriesRes.value : null;
      const categoriesData = Array.isArray(rawCategories?.result)
        ? rawCategories.result
        : Array.isArray(rawCategories)
        ? rawCategories
        : [];
      if (categoriesRes.status === 'rejected') {
        console.warn('[HomeScreen] Categories fetch rejected:', categoriesRes.reason);
      }
      const dealsData =
        dealsRes.status === 'fulfilled' ? dealsRes.value?.result : [];
      const newArrivalsData =
        newArrivalsRes.status === 'fulfilled' ? newArrivalsRes.value?.result : [];
      const popularRaw =
        popularRes.status === 'fulfilled' ? popularRes.value?.result : [];
      const popularData = Array.isArray(popularRaw)
        ? popularRaw
        : Array.isArray(popularRaw?.products)
        ? popularRaw.products
        : [];
      const bannersData =
        bannersRes.status === 'fulfilled' ? bannersRes.value?.result : [];
      const allProductsRaw =
        allProductsRes.status === 'fulfilled' ? allProductsRes.value?.result : [];
      const allProductsData = Array.isArray(allProductsRaw)
        ? allProductsRaw
        : Array.isArray(allProductsRaw?.products)
        ? allProductsRaw.products
        : [];

      // Compute resolved banners synchronously outside setState updater (React 19 defers updater execution)
      const prevImageById = new Map<string, string>();
      for (const oldBanner of homePageDataRef.current || []) {
        if (oldBanner?.id != null && (oldBanner.imageUrl || oldBanner.image_1920)) {
          prevImageById.set(String(oldBanner.id), oldBanner.imageUrl || oldBanner.image_1920);
        }
      }

      const resolvedBanners =
        Array.isArray(bannersData) && bannersData.length > 0
          ? bannersData.map((b: any) => {
              const preservedImg = prevImageById.get(String(b.id));
              return !b.imageUrl && preservedImg ? { ...b, imageUrl: preservedImg } : b;
            })
          : homePageDataRef.current;

      homePageDataRef.current = resolvedBanners;
      bannersCountRef.current = resolvedBanners?.length ?? 0;

      setHomePageData(prev => {
        const updated = {
          productCategories:
            Array.isArray(categoriesData) && categoriesData.length > 0
              ? categoriesData
              : prev.productCategories,
          dealoftheday:
            Array.isArray(dealsData) && dealsData.length > 0
              ? dealsData
              : prev.dealoftheday,
          newarrivals:
            Array.isArray(newArrivalsData) && newArrivalsData.length > 0
              ? newArrivalsData
              : prev.newarrivals,
          popularProducts:
            Array.isArray(popularData) && popularData.length > 0
              ? popularData
              : prev.popularProducts,
          allProducts:
            Array.isArray(allProductsData) && allProductsData.length > 0
              ? allProductsData
              : prev.allProducts,
          banners:
            resolvedBanners.length > 0
              ? resolvedBanners
              : prev.banners,
        };
        // Persist lightweight sanitized data to local cache asynchronously
        const sanitized = sanitizeDataForStorage(updated);
        storage.setJson(HOME_PAGE_CACHE_KEY, sanitized).catch(() => {});
        return updated;
      });

      setBannersLoading(false);
      if (resolvedBanners.length > 0) {
        const streamId = ++bannerStreamIdRef.current;
        streamMissingBannerImages(resolvedBanners, streamId).catch(() => {});
      }
      lastFetchTimeRef.current = Date.now();
    } catch (error) {
      console.warn('Error fetching home data:', error);
    } finally {
      isFetchingRef.current = false;
      setBannersLoading(false);
      setPageLoading(false);
      setRefreshing(false);
    }
  }, [sanitizeDataForStorage, streamMissingBannerImages]);

  // 1. Instant Cache Restoration: loads immediately on startup without network delay
  useEffect(() => {
    let isMounted = true;
    const restoreCachedHomeData = async () => {
      // Proactively clear legacy bloated cache key so SQLite CursorWindow is clean
      storage.delete(LEGACY_HOME_PAGE_CACHE_KEY).catch(() => {});
      try {
        const cached = await storage.getJson<any>(HOME_PAGE_CACHE_KEY);
        if (cached && isMounted) {
          let hydratedBanners = Array.isArray(cached.banners) ? cached.banners : [];
          if (hydratedBanners.length > 0) {
            const cachedBannerImgs = await getCachedBannerImages(hydratedBanners);
            if (!isMounted) return;
            hydratedBanners = hydratedBanners.map((b: any) => {
              const imgUrl = b.imageUrl || cachedBannerImgs[String(b.id)];
              return imgUrl ? { ...b, imageUrl: imgUrl } : b;
            });
            homePageDataRef.current = hydratedBanners;
            bannersCountRef.current = hydratedBanners.length;
            setBannersLoading(false);
          }

          setHomePageData(prev => ({
            productCategories:
              Array.isArray(cached.productCategories) && cached.productCategories.length > 0
                ? cached.productCategories
                : prev.productCategories,
            dealoftheday:
              Array.isArray(cached.dealoftheday) && cached.dealoftheday.length > 0
                ? cached.dealoftheday
                : prev.dealoftheday,
            newarrivals:
              Array.isArray(cached.newarrivals) && cached.newarrivals.length > 0
                ? cached.newarrivals
                : prev.newarrivals,
            popularProducts:
              Array.isArray(cached.popularProducts) && cached.popularProducts.length > 0
                ? cached.popularProducts
                : prev.popularProducts,
            allProducts:
              Array.isArray(cached.allProducts) && cached.allProducts.length > 0
                ? cached.allProducts
                : prev.allProducts,
            banners:
              hydratedBanners.length > 0
                ? hydratedBanners
                : prev.banners,
          }));

          const hasAnyData =
            (cached.productCategories?.length ?? 0) > 0 ||
            (cached.dealoftheday?.length ?? 0) > 0 ||
            (cached.newarrivals?.length ?? 0) > 0 ||
            (cached.popularProducts?.length ?? 0) > 0 ||
            (cached.allProducts?.length ?? 0) > 0;
          if (hasAnyData) {
            setPageLoading(false);
          }
        }
      } catch (err) {
        console.warn('Could not restore cached home data:', err);
      } finally {
        // Fetch fresh data immediately on startup
        if (isMounted) {
          getHomePageData(false);
        }
      }
    };

    restoreCachedHomeData();
    return () => {
      isMounted = false;
      bannerStreamIdRef.current += 1;
    };
  }, [getHomePageData]);

  useFocusEffect(
    useCallback(() => {
      setSelectedCategoryTab('all');
      // Refresh in background if cache is older than 45 seconds or banners never loaded
      if (Date.now() - lastFetchTimeRef.current > 45000 || bannersCountRef.current === 0) {
        getHomePageData(false);
      }
    }, [getHomePageData])
  );

  const onRefresh = () => {
    getHomePageData(true);
  };

  // Fallback: Ensure categories load even if initial multi-request had partial network failure
  useEffect(() => {
    if (!pageLoading && (homePageData.productCategories?.length ?? 0) === 0) {
      getProductCategoriesData()
        .then(res => {
          const list = Array.isArray(res?.result) ? res.result : Array.isArray(res) ? res : [];
          if (list.length > 0) {
            setHomePageData(prev => ({
              ...prev,
              productCategories: list,
            }));
          }
        })
        .catch(err => {
          console.warn('[HomeScreen] Category fallback fetch error:', err);
        });
    }
  }, [pageLoading, homePageData.productCategories?.length]);
  //#endregion

  // 1. Deals of the Day (Live Odoo API)
  const dealsOfTheDay = useMemo(() => {
    if (homePageData?.dealoftheday && homePageData.dealoftheday.length > 0) {
      return homePageData.dealoftheday.map(mapOdooProductToProduct);
    }
    return [] as Product[];
  }, [homePageData?.dealoftheday]);

  // 2. New Arrivals (Live Odoo API)
  const newArrivals = useMemo(() => {
    if (homePageData?.newarrivals && homePageData.newarrivals.length > 0) {
      return homePageData.newarrivals.map(mapOdooProductToProduct);
    }
    return [] as Product[];
  }, [homePageData?.newarrivals]);

  // 3. Popular Products (Live Odoo API)
  const popularProducts = useMemo(() => {
    if (homePageData?.popularProducts && homePageData.popularProducts.length > 0) {
      return homePageData.popularProducts.map(mapOdooProductToProduct);
    }
    return [] as Product[];
  }, [homePageData?.popularProducts]);

  // 4. All Products (Live Odoo API)
  const allProducts = useMemo(() => {
    if (homePageData?.allProducts && homePageData.allProducts.length > 0) {
      return homePageData.allProducts.map(mapOdooProductToProduct);
    }
    return [] as Product[];
  }, [homePageData?.allProducts]);

  const [searchResults, setSearchResults] = useState<Product[]>([]);

  // Debounced Live Search as user types (standard e-commerce search behavior)
  useEffect(() => {
    const trimmed = (searchQuery ?? '').trim();
    if (trimmed.length === 0) {
      setSearchResults([]);
      setSearchLoading(false);
      setSearchError(null);
      return;
    }

    const timer = setTimeout(async () => {
      setSearchLoading(true);
      setSearchError(null);
      try {
        const response = await searchProducts(trimmed);
        const products = (response?.result ?? []).map(mapOdooProductToProduct);
        setSearchResults(products);
      } catch (err) {
        console.error('Live search error:', err);
        setSearchError('Failed to load search results.');
      } finally {
        setSearchLoading(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleSearchSubmit = async (customQuery?: string) => {
    const query = (customQuery ?? searchQuery ?? '').trim();
    if (!query) return;
    if (customQuery) {
      setSearchQuery(customQuery);
    }
    setSearchLoading(true);
    setSearchError(null);
    try {
      const response = await searchProducts(query);
      const products = (response?.result ?? []).map(mapOdooProductToProduct);
      setSearchResults(products);
      onNavigateToProductList({ products, searchQuery: query });
    } catch (e) {
      console.error('Search error:', e);
      setSearchError('Failed to search products. Please try again.');
    } finally {
      setSearchLoading(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Top Safe Header */}
      <HomeHeader
        onPressCart={onNavigateToCart}
        onPressProfile={onNavigateToProfile}
        onRequireAuth={onRequireAuth}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 90, 110) },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
      >
        {/* Amazon/Flipkart Styled Elevated Search Bar */}
        <SearchBar
          value={searchQuery}
          onChangeText={text => setSearchQuery(text)}
          placeholder="Search for products, brands and more..."
          onSubmitEditing={() => handleSearchSubmit()}
          loading={searchLoading}
        />

        {searchError && (
          <Text style={[styles.searchErrorText, { color: colors.error }]}>{searchError}</Text>
        )}

        {/* ActionSheet / Live Search Suggestion Dropdown List */}
        {(searchQuery ?? '').trim().length > 0 && (
          <View
            style={[
              styles.searchDropdownCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: borderRadius.lg,
                marginHorizontal: spacing.md,
                shadowColor: colors.primary,
              },
            ]}
          >
            {/* Header */}
            <View style={[styles.searchDropdownHeader, { borderBottomColor: colors.border }]}>
              <View style={styles.dropdownHeaderLeft}>
                <Ionicons name="search" size={15} color={colors.primary} style={styles.sectionIcon} />
                <Text style={[styles.dropdownHeaderTitle, { color: colors.textPrimary }]}>
                  {searchLoading
                    ? 'Searching products...'
                    : `Search Results (${searchResults.length})`}
                </Text>
              </View>

              <TouchableOpacity
                onPress={() => setSearchQuery('')}
                style={styles.dropdownCloseBtn}
                activeOpacity={0.7}
              >
                <Ionicons name="close" size={16} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Content List */}
            {searchLoading ? (
              <View style={styles.searchSkeletonList}>
                {[1, 2, 3].map(i => (
                  <View key={`skel_search_${i}`} style={styles.searchSkeletonRow}>
                    <Skeleton width={44} height={44} borderRadius={borderRadius.sm} style={styles.searchSkelThumb} />
                    <View style={styles.searchSkelLines}>
                      <Skeleton width="80%" height={14} borderRadius={4} style={styles.searchSkelTopLine} />
                      <Skeleton width="40%" height={12} borderRadius={4} />
                    </View>
                  </View>
                ))}
              </View>
            ) : searchResults.length === 0 ? (
              <View style={styles.searchEmptyBox}>
                <Ionicons name="cube-outline" size={30} color={colors.textSecondary} style={styles.searchEmptyIcon} />
                <Text style={[styles.searchEmptyTitle, { color: colors.textPrimary }]}>
                  No products found
                </Text>
                <Text style={[styles.searchEmptySub, { color: colors.textSecondary }]}>
                  We couldn't find anything matching "{searchQuery.trim()}". Try another keyword.
                </Text>
              </View>
            ) : (
              <View>
                {searchResults.slice(0, 5).map((product, index) => {
                  const price = product.price ?? 0;
                  const unit = product.unit || (product as any).uom_name || '1 unit';
                  const categoryName = product.category || 'Grocery';

                  const isLastSearchResult = index === Math.min(searchResults.length, 5) - 1;

                  return (
                    <TouchableOpacity
                      key={`search_item_${product.id}_${index}`}
                      onPress={() => onNavigateToProductDetails(product)}
                      activeOpacity={0.75}
                      style={[
                        styles.searchResultRow,
                        !isLastSearchResult && styles.searchResultBorder,
                        {
                          borderBottomColor: colors.border,
                        },
                      ]}
                    >
                      {/* Product Thumbnail */}
                      <View style={[styles.itemThumbBox, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}>
                        {(() => {
                          const { primary, fallback } = resolveProductImageUrls(product);
                          return (
                            <SmartImage
                              uri={primary}
                              fallbackUri={fallback}
                              style={styles.itemThumbImage}
                              containerStyle={styles.itemThumbImage}
                              resizeMode="contain"
                              fallbackComponent={
                                <Ionicons name="basket-outline" size={20} color={colors.primary} />
                              }
                            />
                          );
                        })()}
                      </View>

                      {/* Product Details */}
                      <View style={styles.itemInfoCol}>
                        <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                          {product.name}
                        </Text>
                        <View style={styles.itemMetaRow}>
                          <View style={[styles.itemCatBadge, { backgroundColor: `${colors.primary}14` }]}>
                            <Text style={[styles.itemCatText, { color: colors.primary }]}>
                              {categoryName}
                            </Text>
                          </View>
                          <Text style={[styles.itemUnitText, { color: colors.textSecondary }]}>
                            • {unit}
                          </Text>
                        </View>
                      </View>

                      {/* Price & Forward Icon */}
                      <View style={styles.itemPriceCol}>
                        <Text style={[styles.itemPriceText, { color: colors.primary }]}>
                          ₹{price}
                        </Text>
                        <Ionicons name="chevron-forward" size={14} color={colors.textSecondary} style={styles.resultChevronIcon} />
                      </View>
                    </TouchableOpacity>
                  );
                })}

                {/* View All Results Button */}
                <TouchableOpacity
                  onPress={() =>
                    onNavigateToProductList({
                      products: searchResults,
                      searchQuery: searchQuery.trim(),
                    })
                  }
                  activeOpacity={0.8}
                  style={[
                    styles.viewAllResultsBtn,
                    {
                      backgroundColor: colors.surfaceVariant,
                      borderTopColor: colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.viewAllResultsText, { color: colors.primary }]}>
                    View all {searchResults.length} results for "{searchQuery.trim()}"
                  </Text>
                  <Ionicons name="arrow-forward" size={15} color={colors.primary} style={styles.viewAllArrowIcon} />
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        {/* Page Content: Skeleton or Live Data */}
        {pageLoading ? (
          <HomeSkeleton />
        ) : (
          <>
            {/* Promotional Banner Slider */}
            <BannerSlider
              banners={homePageData?.banners}
              loading={bannersLoading}
              isAutoPlayPaused={!isFocused}
              onPressBanner={banner => {
                const rawBanner = banner?.rawItem || banner;
                const bannerTitle =
                  rawBanner?.name ||
                  rawBanner?.title ||
                  banner?.name ||
                  banner?.title ||
                  'Promotional Products';
                const triggerIds = Array.isArray(rawBanner?.trigger_product_ids)
                  ? rawBanner.trigger_product_ids
                  : Array.isArray(banner?.trigger_product_ids)
                  ? banner.trigger_product_ids
                  : [];

                if (triggerIds.length > 0) {
                  onNavigateToProductList({
                    categoryName: bannerTitle,
                    productIds: triggerIds,
                  });
                } else {
                  onNavigateToProductList({
                    categoryName: bannerTitle,
                    ...(dealsOfTheDay.length > 0 ? { products: dealsOfTheDay } : {}),
                  });
                }
              }}
            />

            {/* Categories Bar - Navigates to dedicated Category Product Listing */}
            {(homePageData?.productCategories?.length ?? 0) > 0 && (
              <CategoryList
                categories={homePageData.productCategories}
                selectedCategoryId={selectedCategoryTab}
                onSelectCategory={(categoryId, categoryName) => {
                  setSelectedCategoryTab(categoryId);
                  onNavigateToProductList({
                    categoryId,
                    categoryName,
                    ...(categoryId === 'all' && allProducts.length > 0
                      ? { products: allProducts }
                      : {}),
                  });
                }}
                onViewAllCategories={() => {
                  if (onNavigateToCategories) {
                    onNavigateToCategories(homePageData.productCategories);
                  } else {
                    onNavigateToProductList({
                      categoryId: 'all',
                      categoryName: 'Categories',
                      ...(allProducts.length > 0 ? { products: allProducts } : {}),
                    });
                  }
                }}
              />
            )}

            {/* 🔥 Section 1: Deals of the Day (20%+ OFF) */}
            {dealsOfTheDay.length > 0 && (
              <View style={styles.sectionContainer}>
                <View style={[styles.sectionHeaderRow, { paddingHorizontal: spacing.md }]}>
                  <View style={styles.sectionTitleWithIcon}>
                    <Ionicons name="flame" size={19} color={colors.warning} style={styles.sectionIcon} />
                    <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
                      Deals of the Day
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={() =>
                      onNavigateToProductList({
                        categoryId: 'all',
                        categoryName: 'Deals of the Day',
                        products: dealsOfTheDay,
                      })
                    }
                    style={styles.seeAllBtn}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.seeAllText, { color: colors.primary }]}>See All</Text>
                    <Ionicons name="chevron-forward" size={14} color={colors.primary} />
                  </TouchableOpacity>
                </View>

                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={dealsOfTheDay}
                  keyExtractor={item => `deal_${item.id}`}
                  initialNumToRender={4}
                  maxToRenderPerBatch={4}
                  windowSize={3}
                  removeClippedSubviews={Platform.OS === 'android'}
                  contentContainerStyle={[styles.horizontalProductsList, { paddingHorizontal: spacing.md }]}
                  renderItem={({ item }) => (
                    <View style={styles.horizontalCardItem}>
                      <ProductCard
                        product={item}
                        cardWidth={HORIZONTAL_CARD_WIDTH}
                        onPress={onNavigateToProductDetails}
                        onRequireAuth={onRequireAuth}
                      />
                    </View>
                  )}
                />
              </View>
            )}

            {/* 🌟 Section 2: New Arrivals */}
            {newArrivals.length > 0 && (
              <View style={styles.sectionContainer}>
                <View style={[styles.sectionHeaderRow, { paddingHorizontal: spacing.md }]}>
                  <View style={styles.sectionTitleWithIcon}>
                    <Ionicons name="sparkles" size={17} color={colors.secondary} style={styles.sectionIcon} />
                    <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
                      New Arrivals
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={() =>
                      onNavigateToProductList({
                        categoryId: 'all',
                        categoryName: 'New Arrivals',
                        products: newArrivals,
                      })
                    }
                    style={styles.seeAllBtn}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.seeAllText, { color: colors.primary }]}>See All</Text>
                    <Ionicons name="chevron-forward" size={14} color={colors.primary} />
                  </TouchableOpacity>
                </View>

                <View style={styles.productGrid}>
                  {newArrivals.slice(0, 8).map(item => (
                    <ProductCard
                      key={`new_${item.id}`}
                      product={item}
                      cardWidth={GRID_CARD_WIDTH}
                      onPress={onNavigateToProductDetails}
                      onRequireAuth={onRequireAuth}
                    />
                  ))}
                </View>
              </View>
            )}

            {/* 🏆 Section 3: Popular Products (Top Rated) */}
            {popularProducts.length > 0 && (
              <View style={styles.sectionContainer}>
                <View style={[styles.sectionHeaderRow, { paddingHorizontal: spacing.md }]}>
                  <View style={styles.sectionTitleWithIcon}>
                    <Ionicons name="trending-up" size={18} color={colors.primary} style={styles.sectionIcon} />
                    <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
                      Popular Products
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={() =>
                      onNavigateToProductList({
                        categoryId: 'all',
                        categoryName: 'Popular Products',
                        products: popularProducts,
                      })
                    }
                    style={styles.seeAllBtn}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.seeAllText, { color: colors.primary }]}>See All</Text>
                    <Ionicons name="chevron-forward" size={14} color={colors.primary} />
                  </TouchableOpacity>
                </View>

                <View style={styles.productGrid}>
                  {popularProducts.slice(0, 8).map(item => (
                    <ProductCard
                      key={`pop_${item.id}`}
                      product={item}
                      cardWidth={GRID_CARD_WIDTH}
                      onPress={onNavigateToProductDetails}
                      onRequireAuth={onRequireAuth}
                    />
                  ))}
                </View>
              </View>
            )}

            {/* 🛒 Section 4: All Products */}
            {allProducts.length > 0 && (
              <View style={styles.sectionContainer}>
                <View style={[styles.sectionHeaderRow, { paddingHorizontal: spacing.md }]}>
                  <View style={styles.sectionTitleWithIcon}>
                    <Ionicons name="grid" size={17} color={colors.primary} style={styles.sectionIcon} />
                    <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
                      All Products
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={() =>
                      onNavigateToProductList({
                        categoryId: 'all',
                        categoryName: 'All Products',
                        products: allProducts,
                      })
                    }
                    style={styles.seeAllBtn}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.seeAllText, { color: colors.primary }]}>See All</Text>
                    <Ionicons name="chevron-forward" size={14} color={colors.primary} />
                  </TouchableOpacity>
                </View>

                <View style={styles.productGrid}>
                  {allProducts.map(item => (
                    <ProductCard
                      key={`all_${item.id}`}
                      product={item}
                      cardWidth={GRID_CARD_WIDTH}
                      onPress={onNavigateToProductDetails}
                      onRequireAuth={onRequireAuth}
                    />
                  ))}
                </View>
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* Floating Cart Bar with Safe Insets */}
      {totalQuantity > 0 && (
        <View
          style={[
            styles.floatingCart,
            {
              backgroundColor: colors.primary,
              borderRadius: borderRadius.lg,
              bottom: Math.max(insets.bottom + 8, 16),
            },
          ]}
        >
          <View>
            <Text style={[styles.floatingCartCount, { color: colors.onPrimary }]}>
              {totalQuantity} {totalQuantity === 1 ? 'ITEM' : 'ITEMS'} • ₹{totalAmount}
            </Text>
            <Text style={[styles.floatingCartSub, { color: colors.onPrimary }]}>
              Extra savings applied at checkout!
            </Text>
          </View>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={onNavigateToCart}
            style={styles.viewCartButton}
          >
            <Text style={[styles.viewCartText, { color: colors.onPrimary }]}>View Cart</Text>
            <Ionicons name="cart" size={16} color={colors.onPrimary} style={styles.floatingCartIcon} />
            <Ionicons name="chevron-forward" size={14} color={colors.onPrimary} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: 4,
  },
  searchErrorText: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    marginHorizontal: 16,
    marginVertical: 6,
  },
  searchDropdownCard: {
    borderWidth: 1,
    marginTop: 4,
    marginBottom: 12,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 6,
  },
  searchDropdownHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  dropdownHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dropdownHeaderTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  dropdownCloseBtn: {
    padding: 4,
  },
  searchSkeletonList: {
    padding: 12,
  },
  searchSkeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  searchEmptyBox: {
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchEmptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 4,
  },
  searchEmptySub: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 16,
    paddingHorizontal: 12,
  },
  searchResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  itemThumbBox: {
    width: 44,
    height: 44,
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
    overflow: 'hidden',
  },
  itemThumbImage: {
    width: '100%',
    height: '100%',
    // resizeMode is set inline as "contain"
  },
  itemInfoCol: {
    flex: 1,
    justifyContent: 'center',
  },
  itemTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 3,
  },
  itemMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  itemCatBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    marginRight: 4,
  },
  itemCatText: {
    fontSize: 9.5,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  itemUnitText: {
    fontSize: 11,
    fontWeight: '500',
  },
  itemPriceCol: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 8,
  },
  itemPriceText: {
    fontSize: 14,
    fontWeight: '800',
  },
  viewAllResultsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  viewAllResultsText: {
    fontSize: 13,
    fontWeight: '800',
  },
  sectionContainer: {
    marginTop: 14,
    marginBottom: 6,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionTitleWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  seeAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  seeAllText: {
    fontSize: 12.5,
    fontWeight: '800',
    marginRight: 2,
  },
  productGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 12,
    justifyContent: 'space-between',
  },
  horizontalProductsList: {
    paddingVertical: 4,
  },
  floatingCart: {
    position: 'absolute',
    left: 14,
    right: 14,
    paddingVertical: 14,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 10,
  },
  floatingCartCount: {
    fontSize: 14,
    fontWeight: '800',
  },
  floatingCartSub: {
    fontSize: 11,
    marginTop: 2,
    fontWeight: '600',
    opacity: 0.9,
  },
  viewCartButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  viewCartText: {
    fontSize: 14,
    fontWeight: '800',
  },
  sectionIcon: {
    marginRight: 6,
  },
  searchSkelThumb: {
    marginRight: 10,
  },
  searchSkelLines: {
    flex: 1,
  },
  searchSkelTopLine: {
    marginBottom: 6,
  },
  searchEmptyIcon: {
    marginBottom: 6,
  },
  searchResultBorder: {
    borderBottomWidth: 0.5,
  },
  resultChevronIcon: {
    marginLeft: 4,
  },
  viewAllArrowIcon: {
    marginLeft: 6,
  },
  horizontalCardItem: {
    marginRight: 10,
  },
  floatingCartIcon: {
    marginLeft: 6,
  },
});
