import React from 'react';
import { Dimensions, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { SmartImage } from '../../../components';
import { useTheme } from '../../../theme';
import { useAuth } from '../../auth/hooks/useAuth';
import { useCart } from '../context/CartContext';
import { useWishlist } from '../context/WishlistContext';
import { Product } from '../types/product';
import { resolveProductImageUrls } from '../utils/productMapper';

const { width } = Dimensions.get('window');
const DEFAULT_CARD_WIDTH = (width - 36) / 2;

interface ProductCardProps {
  product: Product;
  cardWidth?: number;
  onPress: (product: Product) => void;
  onRequireAuth?: () => void;
}

const getCategoryIcon = (category?: string): string => {
  switch ((category ?? '').toLowerCase()) {
    case 'vegetables':
      return 'leaf-outline';
    case 'fruits':
      return 'nutrition-outline';
    case 'grocery':
      return 'basket-outline';
    case 'electronics':
      return 'headset-outline';
    case 'dairy':
      return 'cafe-outline';
    case 'snacks':
      return 'fast-food-outline';
    default:
      return 'cube-outline';
  }
};

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  cardWidth,
  onPress,
  onRequireAuth,
}) => {
  const { colors, spacing, borderRadius } = useTheme();
  const { isAuthenticated } = useAuth();
  const { items, addToCart, updateQuantity } = useCart();
  const { isInWishlist, toggleWishlist } = useWishlist();

  const productId = String(product?.id ?? '');
  const isFavorite = productId ? isInWishlist(productId) : false;

  const cartItem = productId ? items.find(item => String(item?.product?.id) === productId) : undefined;
  const quantity = cartItem ? cartItem.quantity : 0;

  const handleAdd = (e: any) => {
    e?.stopPropagation?.();
    if (!isAuthenticated) {
      onRequireAuth?.();
      return;
    }
    addToCart(product, 1);
  };

  const handleIncrement = (e: any) => {
    e?.stopPropagation?.();
    if (!isAuthenticated) {
      onRequireAuth?.();
      return;
    }
    updateQuantity(product.id, quantity + 1);
  };

  const handleDecrement = (e: any) => {
    e?.stopPropagation?.();
    if (!isAuthenticated) {
      onRequireAuth?.();
      return;
    }
    updateQuantity(product.id, quantity - 1);
  };

  const rawItem = (product ?? {}) as any;
  const category =
    Array.isArray(rawItem?.categ_id) && rawItem.categ_id[1]
      ? String(rawItem.categ_id[1]).split('/').pop()?.trim()
      : product?.category ?? 'Grocery';

  const categoryIcon = getCategoryIcon(category);

  const price =
    product?.price !== undefined
      ? product.price
      : rawItem.discounted_price !== undefined && rawItem.discounted_price > 0
      ? rawItem.discounted_price
      : rawItem.list_price ?? 0;

  const rawOriginalPrice =
    product?.originalPrice !== undefined && product.originalPrice > 0
      ? product.originalPrice
      : rawItem.mrp_price && rawItem.mrp_price > 0
      ? rawItem.mrp_price
      : rawItem.list_price ?? price;

  const originalPrice = rawOriginalPrice > price ? rawOriginalPrice : price;

  const discount =
    product?.discountPercentage !== undefined && product.discountPercentage > 0
      ? product.discountPercentage
      : rawItem.discount_percentage !== undefined && rawItem.discount_percentage > 0
      ? rawItem.discount_percentage
      : originalPrice > price && originalPrice > 0
      ? Math.round(((originalPrice - price) / originalPrice) * 100)
      : 0;

  const rating =
    product?.rating !== undefined && product.rating > 0
      ? product.rating
      : rawItem.lb_rating_avg && rawItem.lb_rating_avg > 0
      ? rawItem.lb_rating_avg
      : 0;

  let unit =
    product?.unit ??
    rawItem.uom_name ??
    (Array.isArray(rawItem.uom_id) ? rawItem.uom_id[1] : '1 unit');

  const weightMatch = (product?.name ?? '').match(
    /(\d+(\.\d+)?\s*(kg|g|gm|l|ml|ltr|pack|pcs|units|kg|g|g\b|kg\b))/i,
  );
  if (weightMatch && (!unit || unit === 'Units' || unit === 'Unit' || unit === '1 unit')) {
    unit = weightMatch[0].toUpperCase();
  }

  const deliveryTime =
    product?.deliveryTime ??
    (rawItem.delivery_time_days !== undefined
      ? rawItem.delivery_time_days === 0
        ? '15 mins'
        : rawItem.delivery_time_days === 1
        ? '1 day'
        : `${rawItem.delivery_time_days} days`
      : '15 mins');

  // Image resolution: prefers product.product variant URL, falls back to template URL
  const { primary: primaryImageUrl, fallback: fallbackImageUrl } = React.useMemo(
    () => resolveProductImageUrls(product),
    [product],
  );

  if (!product) return null;

  return (
    <TouchableOpacity
      activeOpacity={0.88}
      onPress={() => onPress(product)}
      style={[
        styles.card,
        {
          width: cardWidth ?? DEFAULT_CARD_WIDTH,
          backgroundColor: colors.card,
          borderColor: colors.border,
          borderRadius: borderRadius.lg,
          padding: spacing.sm + 2,
        },
      ]}
    >
      {/* Discount Badge */}
      {discount > 0 && (
        <View style={styles.discountBadge}>
          <Text style={styles.discountText}>
            {discount}% OFF
          </Text>
        </View>
      )}

      {/* Product Image / Modern Placeholder */}
      <View
        style={[
          styles.imageContainer,
          {
            backgroundColor: colors.surfaceVariant,
            borderRadius: borderRadius.md,
          },
        ]}
      >
        <SmartImage
          uri={primaryImageUrl}
          fallbackUri={fallbackImageUrl}
          style={styles.productImage}
          containerStyle={styles.productImage}
          resizeMode="contain"
          fadeDuration={200}
          fallbackComponent={
            <View style={styles.placeholderBox}>
              <View
                style={[
                  styles.iconCircle,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Ionicons name={categoryIcon} size={28} color={colors.primary} />
              </View>
              <Text style={[styles.placeholderLabel, { color: colors.textSecondary }]}>
                {(category ?? 'ESSENTIAL').toUpperCase()}
              </Text>
            </View>
          }
        />

        {/* Floating Wishlist Heart Button */}
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={(e: any) => {
            e?.stopPropagation?.();
            toggleWishlist(product);
          }}
          style={[
            styles.wishlistHeartBtn,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          <Ionicons
            name={isFavorite ? 'heart' : 'heart-outline'}
            size={16}
            color={isFavorite ? colors.error : colors.textTertiary}
          />
        </TouchableOpacity>
      </View>

      {/* Delivery Time & Rating */}
      <View style={styles.metaRow}>
        <View style={[styles.timerBadge, { backgroundColor: colors.surfaceVariant }]}>
          <Ionicons name="time-outline" size={11} color={colors.textSecondary} style={styles.timerIcon} />
          <Text style={[styles.deliveryTime, { color: colors.textSecondary }]}>
            {deliveryTime}
          </Text>
        </View>
        {Number(rating) > 0 ? (
          <View
            style={[
              styles.ratingBadge,
              {
                backgroundColor: colors.surfaceVariant,
                borderColor: colors.warning,
              },
            ]}
          >
            <Ionicons name="star" size={10} color={colors.warning} style={styles.ratingStarIcon} />
            <Text style={[styles.ratingText, { color: colors.textPrimary }]}>
              {Number(rating).toFixed(1)}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Title (fixed 2-line slot so 1-line and 2-line titles stay aligned) */}
      <Text
        style={[styles.title, { color: colors.textPrimary }]}
        numberOfLines={2}
        ellipsizeMode="tail"
        maxFontSizeMultiplier={1.15}
      >
        {product.name ?? 'Product'}
      </Text>

      {/* Unit Row */}
      <Text
        style={[styles.unit, { color: colors.textSecondary }]}
        numberOfLines={1}
        ellipsizeMode="tail"
        maxFontSizeMultiplier={1.15}
      >
        {unit}
      </Text>

      {/* Category Row (reserved slot height for uniform card sizing) */}
      <View style={styles.categorySlot}>
        {category ? (
          <View style={[styles.categoryPill, { backgroundColor: colors.surfaceVariant }]}>
            <Text
              style={[styles.categoryText, { color: colors.primary }]}
              numberOfLines={1}
              ellipsizeMode="tail"
              maxFontSizeMultiplier={1.15}
            >
              {category}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Price & Action Row */}
      <View style={styles.bottomRow}>
        <View style={styles.priceContainer}>
          <Text
            style={[styles.price, { color: colors.textPrimary }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            maxFontSizeMultiplier={1.15}
          >
            ₹{price}
          </Text>
          {originalPrice > price && (
            <Text
              style={[styles.originalPrice, { color: colors.textTertiary }]}
              numberOfLines={1}
              maxFontSizeMultiplier={1.15}
            >
              ₹{originalPrice}
            </Text>
          )}
        </View>

        {quantity === 0 ? (
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={handleAdd}
            hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
            style={[
              styles.addButton,
              {
                borderColor: colors.primary,
                backgroundColor: `${colors.primary}0D`,
                borderRadius: borderRadius.sm,
              },
            ]}
          >
            <Text style={[styles.addButtonText, { color: colors.primary }]}>ADD</Text>
          </TouchableOpacity>
        ) : (
          <View
            style={[
              styles.stepperContainer,
              {
                backgroundColor: colors.primary,
                borderRadius: borderRadius.sm,
              },
            ]}
          >
            <TouchableOpacity
              onPress={handleDecrement}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 4 }}
              style={styles.stepperBtn}
              activeOpacity={0.7}
            >
              <Ionicons name="remove" size={14} color={colors.onPrimary} />
            </TouchableOpacity>
            <Text style={[styles.quantityText, { color: colors.onPrimary }]}>{quantity}</Text>
            <TouchableOpacity
              onPress={handleIncrement}
              hitSlop={{ top: 6, bottom: 6, left: 4, right: 6 }}
              style={styles.stepperBtn}
              activeOpacity={0.7}
            >
              <Ionicons name="add" size={14} color={colors.onPrimary} />
            </TouchableOpacity>
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    height: 294,
    borderWidth: 1,
    marginVertical: 4,
    position: 'relative',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  discountBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: '#DC2626',
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    borderRadius: 5,
    zIndex: 2,
  },
  discountText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  imageContainer: {
    height: 112,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
    overflow: 'hidden',
    position: 'relative',
    padding: 6,
  },
  wishlistHeartBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    zIndex: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  productImage: {
    width: '100%',
    height: '100%',
  },
  placeholderBox: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 6,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    marginBottom: 4,
  },
  placeholderLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 20,
    marginBottom: 5,
  },
  timerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  deliveryTime: {
    fontSize: 9.5,
    fontWeight: '700',
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  ratingText: {
    fontSize: 9.5,
    fontWeight: '800',
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 17,
    height: 34,
    marginBottom: 3,
  },
  unit: {
    fontSize: 11.5,
    fontWeight: '600',
    lineHeight: 15,
    height: 15,
    marginBottom: 4,
  },
  categorySlot: {
    height: 18,
    justifyContent: 'center',
    marginBottom: 8,
  },
  categoryPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 4,
    maxWidth: '100%',
  },
  categoryText: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.2,
    textTransform: 'uppercase',
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 'auto',
    paddingTop: 4,
    minHeight: 38,
  },
  priceContainer: {
    flex: 1,
    flexDirection: 'column',
    justifyContent: 'center',
    marginRight: 8,
  },
  price: {
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 19,
  },
  originalPrice: {
    fontSize: 11,
    lineHeight: 14,
    textDecorationLine: 'line-through',
    marginTop: 1,
  },
  addButton: {
    height: 32,
    minWidth: 66,
    paddingHorizontal: 14,
    borderWidth: 1.4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addButtonText: {
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  stepperContainer: {
    height: 32,
    minWidth: 68,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  stepperBtn: {
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  quantityText: {
    fontSize: 12.5,
    fontWeight: '800',
    minWidth: 16,
    textAlign: 'center',
  },
  timerIcon: {
    marginRight: 3,
  },
  ratingStarIcon: {
    marginRight: 2,
  },
});
