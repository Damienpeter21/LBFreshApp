import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { AppHeader, SmartImage, useStatusModal } from '../../../components';
import { useTheme } from '../../../theme';
import { useAuth } from '../../auth';
import { CustomerService, useAddress, SavedAddress } from '../../profile';
import { useCart } from '../context/CartContext';
import { CartService } from '../services/cartService';
import { LoyaltyService, LoyaltyCoupon } from '../services/loyaltyService';
import { resolveProductImageUrls } from '../utils/productMapper';

export interface ShippingCarrier {
  id: number;
  name: string;
  fixed_price?: number;
  delivery_type?: string;
  free_over?: number;
}

interface CheckoutScreenProps {
  onBack: () => void;
  onNavigateToAddresses: () => void;
  onNavigateToAddAddress?: () => void;
  onNavigateToEditAddress?: (address: SavedAddress) => void;
  onNavigateToPayment: (params: {
    totalAmount: number;
    subtotal: number;
    shippingFee: number;
    carrierId?: number;
    discount: number;
    couponCode?: string;
    orderId?: number;
  }) => void;
}

export const CheckoutScreen: React.FC<CheckoutScreenProps> = ({
  onBack,
  onNavigateToAddresses,
  onNavigateToAddAddress,
  onNavigateToEditAddress,
  onNavigateToPayment,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, spacing, borderRadius } = useTheme();
  const { user } = useAuth();
  const { selectedAddress, addresses, selectAndVerifyAddress, refreshAddresses } = useAddress();
  const { items, totalAmount, totalQuantity, cartOrderId, ensureActiveDraftOrder } = useCart();
  const { showStatusModal } = useStatusModal();

  // Refresh delivery address list with cart order ID on mount
  useEffect(() => {
    if (cartOrderId) {
      refreshAddresses(cartOrderId);
    }
  }, [cartOrderId, refreshAddresses]);

  const [showAddressModal, setShowAddressModal] = useState<boolean>(false);
  const [selectedCarrier, setSelectedCarrier] = useState<ShippingCarrier | null>(null);
  const [orderDeliveryFee, setOrderDeliveryFee] = useState<number | null>(null);
  const [loadingDeliveryFee, setLoadingDeliveryFee] = useState<boolean>(true);
  const [deliveryFeeError, setDeliveryFeeError] = useState<boolean>(false);
  const [feeRefreshTrigger, setFeeRefreshTrigger] = useState<number>(0);
  const [loadingCarriers, setLoadingCarriers] = useState<boolean>(true);
  const [validating, setValidating] = useState<boolean>(false);

  const ensureDraftRef = useRef(ensureActiveDraftOrder);
  ensureDraftRef.current = ensureActiveDraftOrder;
  const cartOrderIdRef = useRef(cartOrderId);
  cartOrderIdRef.current = cartOrderId;

  // Sequentially sync draft order + address + carrier, then read Odoo computed_delivery_charge.
  // Never clear loading state or fall back to "FREE" until server confirms exact charge.
  useEffect(() => {
    let isCancelled = false;

    if (loadingCarriers) {
      setLoadingDeliveryFee(true);
      return () => {
        isCancelled = true;
      };
    }

    if (!selectedAddress?.id || items.length === 0) {
      setOrderDeliveryFee(null);
      setDeliveryFeeError(false);
      setLoadingDeliveryFee(false);
      return () => {
        isCancelled = true;
      };
    }

    const syncAndFetchDeliveryFee = async () => {
      setLoadingDeliveryFee(true);
      setOrderDeliveryFee(null);
      setDeliveryFeeError(false);

      const shippingId = Number(selectedAddress.id);
      const carrierId = selectedCarrier?.id ? Number(selectedCarrier.id) : undefined;

      try {
        let activeId = cartOrderIdRef.current ? Number(cartOrderIdRef.current) : null;
        if (ensureDraftRef.current) {
          const ensuredId = await ensureDraftRef.current({
            shippingId,
            carrierId,
          });
          if (isCancelled) return;
          if (ensuredId) {
            activeId = ensuredId;
          }
        }

        if (!activeId) {
          if (!isCancelled) {
            setDeliveryFeeError(true);
          }
          return;
        }

        // Sync selected delivery address & carrier sequentially so Odoo recomputes delivery charge
        try {
          await CustomerService.selectAndVerifyDeliveryAddress(activeId, shippingId);
        } catch {}
        if (isCancelled) return;

        if (carrierId) {
          try {
            await CartService.calculateShipping(activeId, carrierId);
          } catch {}
          if (isCancelled) return;
        }

        let charge = await CartService.getOrderComputedDeliveryCharge(activeId);
        if (isCancelled) return;

        // If stale/missing order prevented reading charge, recreate draft once and re-read
        if (charge === null && ensureDraftRef.current) {
          const recreatedId = await ensureDraftRef.current({
            shippingId,
            carrierId,
            forceNew: true,
          });
          if (isCancelled) return;
          if (recreatedId) {
            try {
              await CustomerService.selectAndVerifyDeliveryAddress(recreatedId, shippingId);
              if (carrierId) {
                await CartService.calculateShipping(recreatedId, carrierId);
              }
            } catch {}
            if (isCancelled) return;
            charge = await CartService.getOrderComputedDeliveryCharge(recreatedId);
            if (isCancelled) return;
          }
        }

        if (charge !== null && !isNaN(charge)) {
          setOrderDeliveryFee(charge);
          setDeliveryFeeError(false);
        } else {
          setOrderDeliveryFee(null);
          setDeliveryFeeError(true);
        }
      } catch (err) {
        console.warn('Checkout order delivery charge note:', err);
        if (!isCancelled) {
          setOrderDeliveryFee(null);
          setDeliveryFeeError(true);
        }
      } finally {
        if (!isCancelled) {
          setLoadingDeliveryFee(false);
        }
      }
    };

    syncAndFetchDeliveryFee();

    return () => {
      isCancelled = true;
    };
  }, [
    selectedAddress?.id,
    selectedCarrier?.id,
    loadingCarriers,
    items.length,
    totalAmount,
    feeRefreshTrigger,
  ]);

  // Loyalty Coupon state (Postman: "loyalty.card" search_read)
  const [couponCodeInput, setCouponCodeInput] = useState<string>('');
  const [appliedCoupon, setAppliedCoupon] = useState<LoyaltyCoupon | null>(null);
  const [availableCoupons, setAvailableCoupons] = useState<LoyaltyCoupon[]>([]);
  const [validatingCoupon, setValidatingCoupon] = useState<boolean>(false);

  const rawUser = user as any;
  const rawPartner = rawUser?.partner_id;
  const couponPartnerIdRaw =
    user?.partnerId ?? (Array.isArray(rawPartner) ? rawPartner[0] : rawPartner) ?? user?.id;
  const couponPartnerId = couponPartnerIdRaw ? Number(couponPartnerIdRaw) : undefined;

  // Load available coupons for customer (Postman: "loyalty.card" partner_id = X)
  useEffect(() => {
    let isMounted = true;
    const partnerId = couponPartnerId;

    if (!partnerId) {
      setAvailableCoupons([]);
      return;
    }

    LoyaltyService.getCustomerCoupons(partnerId)
      .then(coupons => {
        if (isMounted) {
          setAvailableCoupons(coupons);
        }
      })
      .catch(err => console.warn('Coupons load note:', err));

    return () => {
      isMounted = false;
    };
  }, [couponPartnerId]);

  const handleApplyCoupon = async (codeToApply?: string) => {
    const code = (codeToApply || couponCodeInput).trim();
    if (!code) {
      showStatusModal({
        type: 'warning',
        title: 'Coupon Code Required',
        message: 'Please enter a coupon code before applying.',
      });
      return;
    }

    setValidatingCoupon(true);
    const res = await LoyaltyService.validateCouponCode(code, couponPartnerId);
    setValidatingCoupon(false);

    if (res.success && res.coupon) {
      setAppliedCoupon(res.coupon);
      setCouponCodeInput(res.coupon.code);
      showStatusModal({
        type: 'success',
        title: 'Coupon Applied',
        message: `Coupon ${res.coupon.code} applied! You saved ₹${res.coupon.points}.`,
      });
    } else {
      showStatusModal({
        type: 'reject',
        title: 'Invalid Coupon',
        message: res.message || 'Could not apply coupon.',
      });
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponCodeInput('');
  };

  // Fetch Shipping Methods directly from backend API (Postman: "GET Shipping Methods")
  useEffect(() => {
    let isMounted = true;
    const loadShippingCarriers = async () => {
      try {
        setLoadingCarriers(true);
        const res = await CartService.getShippingMethods();
        const list = Array.isArray(res?.result) ? res.result : [];
        if (isMounted) {
          if (list.length > 0) {
            // Deduplicate shipping methods by clean name
            const uniqueList = list.filter(
              (carrier: ShippingCarrier, idx: number, arr: ShippingCarrier[]) =>
                idx ===
                arr.findIndex(
                  (c: ShippingCarrier) =>
                    (c.name || '').trim().toLowerCase() === (carrier.name || '').trim().toLowerCase(),
                ),
            );
            const defaultCarrier =
              uniqueList.find(
                (c: ShippingCarrier) =>
                  c.delivery_type === 'fixed' ||
                  (c.name || '').toLowerCase().includes('standard'),
              ) || uniqueList[0];
            setSelectedCarrier(defaultCarrier);
          } else {
            setSelectedCarrier(null);
          }
        }
      } catch (err) {
        console.warn('Error loading shipping methods from API:', err);
        if (isMounted) {
          setSelectedCarrier(null);
        }
      } finally {
        if (isMounted) {
          setLoadingCarriers(false);
        }
      }
    };

    loadShippingCarriers();

    return () => {
      isMounted = false;
    };
  }, []);

  const discountAmount = appliedCoupon?.points ? Math.min(appliedCoupon.points, totalAmount) : 0;
  const isDeliveryFeeCalculating = Boolean(
    selectedAddress && items.length > 0 && (loadingCarriers || loadingDeliveryFee),
  );
  const hasConfirmedDeliveryFee = orderDeliveryFee !== null && !isNaN(orderDeliveryFee);
  const shippingPrice = hasConfirmedDeliveryFee ? orderDeliveryFee : 0;
  const handlingFee = items.length > 0 ? 5 : 0;
  const baseOrderTotal = Math.max(
    0,
    Math.round((totalAmount - discountAmount + handlingFee) * 100) / 100,
  );
  const grandTotal = Math.max(
    0,
    Math.round((baseOrderTotal + shippingPrice) * 100) / 100,
  );

  // Helper to format currency values cleanly with at most 2 digits after the decimal point
  const formatAmount = (val: number | string): string => {
    const num = Number(val);
    if (isNaN(num)) return '0';
    return num.toFixed(2).replace(/\.00$/, '');
  };

  const handleProceedToPayment = async () => {
    if (!selectedAddress) {
      showStatusModal({
        type: 'warning',
        title: 'Delivery Address Required',
        message: 'Please select or add a delivery address before proceeding to payment.',
        confirmText: 'Select Address',
        cancelText: 'Cancel',
        onConfirm: () => setShowAddressModal(true),
      });
      return;
    }

    if (items.length === 0) {
      showStatusModal({
        type: 'warning',
        title: 'Cart is Empty',
        message: 'Please add items before proceeding to checkout.',
      });
      return;
    }

    setValidating(true);
    try {
      const shippingId = selectedAddress?.id ? Number(selectedAddress.id) : undefined;
      const carrierId = selectedCarrier?.id ? Number(selectedCarrier.id) : undefined;
      let activeOrderId: number | null = cartOrderId ? Number(cartOrderId) : null;

      if (ensureActiveDraftOrder) {
        const ensuredId = await ensureActiveDraftOrder({
          shippingId,
          carrierId,
        });
        if (ensuredId) {
          activeOrderId = ensuredId;
        }
      }

      // Validate minimum order on server API (Postman: /api/delivery/order/validate_minimum)
      if (activeOrderId) {
        try {
          let valRes = await CartService.validateMinimumOrder(activeOrderId);
          if (valRes.orderNotFound && ensureActiveDraftOrder) {
            const recreatedId = await ensureActiveDraftOrder({
              shippingId,
              carrierId,
              forceNew: true,
            });
            if (recreatedId) {
              activeOrderId = recreatedId;
              valRes = await CartService.validateMinimumOrder(recreatedId);
            }
          }

          if (valRes.valid === false && !valRes.orderNotFound) {
            const serverMin = valRes.minAmount;
            showStatusModal({
              type: 'warning',
              title: serverMin ? `Minimum Order ₹${formatAmount(serverMin)} Required` : 'Minimum Order Amount Required',
              message:
                valRes.message ||
                (serverMin
                  ? `Your current items total is ₹${formatAmount(totalAmount)}. Please add more items to meet the minimum order requirement of ₹${formatAmount(serverMin)}.`
                  : 'Your current items total does not meet the minimum order requirement.'),
              confirmText: 'Add More Items',
              cancelText: 'Cancel',
              onConfirm: onBack,
            });
            return;
          }
        } catch (vErr) {
          console.warn('Checkout validateMinimumOrder note:', vErr);
        }
      }

      let resolvedShipping: number | null = hasConfirmedDeliveryFee ? shippingPrice : null;
      if (activeOrderId) {
        try {
          if (shippingId) {
            await CustomerService.selectAndVerifyDeliveryAddress(activeOrderId, shippingId);
          }
          if (carrierId) {
            await CartService.calculateShipping(activeOrderId, carrierId);
          }
          const freshFee = await CartService.getOrderComputedDeliveryCharge(activeOrderId);
          if (freshFee !== null && !isNaN(freshFee)) {
            resolvedShipping = freshFee;
            setOrderDeliveryFee(freshFee);
            setDeliveryFeeError(false);
          }
        } catch {}
      }
      if (resolvedShipping === null) {
        showStatusModal({
          type: 'warning',
          title: 'Delivery Fee Unavailable',
          message: 'We could not calculate the delivery fee for your selected address. Please retry before proceeding.',
          confirmText: 'Retry',
          cancelText: 'Cancel',
          onConfirm: () => setFeeRefreshTrigger(t => t + 1),
        });
        return;
      }
      const finalGrandTotal = Math.max(
        0,
        Math.round((totalAmount - discountAmount + resolvedShipping + handlingFee) * 100) / 100,
      );

      // Validate checkout prerequisites (Postman: "POST Validate Checkout")
      onNavigateToPayment({
        totalAmount: finalGrandTotal,
        subtotal: totalAmount,
        shippingFee: resolvedShipping,
        carrierId: selectedCarrier?.id,
        discount: discountAmount,
        couponCode: appliedCoupon?.code,
        orderId: activeOrderId ? Number(activeOrderId) : undefined,
      });
    } finally {
      setValidating(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title="Checkout Summary" onBack={onBack} />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 90, 110) },
        ]}
        showsVerticalScrollIndicator={false}
      >

        {/* 1. Delivery Address Card */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: borderRadius.lg,
            },
          ]}
        >
          <View style={styles.cardHeaderRow}>
            <View style={styles.iconHeadingRow}>
              <View style={[styles.iconBox, { backgroundColor: colors.surfaceVariant }]}>
                <Ionicons name="location" size={18} color={colors.primary} />
              </View>
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                Delivery Address
              </Text>
            </View>

            <TouchableOpacity
              onPress={() => setShowAddressModal(true)}
              activeOpacity={0.7}
              style={styles.actionLinkBtn}
            >
              <Text style={[styles.actionLinkText, { color: colors.primary }]}>
                {selectedAddress ? 'CHANGE' : '+ ADD'}
              </Text>
            </TouchableOpacity>
          </View>

          {selectedAddress ? (
            <View style={styles.addressDetails}>
              <View style={styles.addressBadgeRow}>
                <View style={[styles.typeBadge, { backgroundColor: colors.surfaceVariant }]}>
                  <Text style={[styles.typeBadgeText, { color: colors.primary }]}>
                    {selectedAddress.type?.toUpperCase() || 'DELIVERY'}
                  </Text>
                </View>
                <Text style={[styles.recipientName, { color: colors.textPrimary }]}>
                  {selectedAddress.name}
                </Text>
              </View>
              <Text style={[styles.addressText, { color: colors.textSecondary }]}>
                {selectedAddress.flatNo ? `${selectedAddress.flatNo}, ` : ''}
                {selectedAddress.streetArea}, {selectedAddress.city} - {selectedAddress.pincode}
              </Text>
              {selectedAddress.phone && (
                <Text style={[styles.phoneText, { color: colors.textSecondary }]}>
                  📞 {selectedAddress.phone}
                </Text>
              )}
            </View>
          ) : (
            <TouchableOpacity
              onPress={() => setShowAddressModal(true)}
              style={[styles.noAddressBox, { borderColor: colors.primary }]}
              activeOpacity={0.8}
            >
              <Ionicons name="add-circle-outline" size={24} color={colors.primary} />
              <Text style={[styles.noAddressText, { color: colors.primary }]}>
                Add or Select Delivery Address
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* 2. Items Summary */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: borderRadius.lg,
            },
          ]}
        >
          <View style={styles.cardHeaderRow}>
            <View style={styles.iconHeadingRow}>
              <View style={[styles.iconBox, { backgroundColor: colors.surfaceVariant }]}>
                <Ionicons name="basket" size={18} color={colors.primary} />
              </View>
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                Items in Basket ({totalQuantity})
              </Text>
            </View>
            <Text style={[styles.subtotalHint, { color: colors.textSecondary }]}>
              ₹{formatAmount(totalAmount)}
            </Text>
          </View>

          {items.map((item, idx) => {
            const rawName = item.product.name || 'Fresh Product';
            const cleanName = rawName.replace(/^\[.*?\]\s*/, '').trim() || rawName;
            const { primary: imageUrl, fallback: fallbackImageUrl } = resolveProductImageUrls(item.product);

            return (
              <View
                key={`${item.product.id}_${idx}`}
                style={[
                  styles.itemRow,
                  idx !== items.length - 1 && styles.itemRowDivider,
                  {
                    borderBottomColor: colors.divider,
                  },
                ]}
              >
                {/* Product Thumbnail */}
                <View
                  style={[
                    styles.itemImageBox,
                    {
                      backgroundColor: colors.surfaceVariant,
                      borderColor: colors.border,
                      borderRadius: borderRadius.md,
                    },
                  ]}
                >
                  <SmartImage
                    uri={imageUrl}
                    fallbackUri={fallbackImageUrl}
                    style={styles.itemImage}
                    containerStyle={styles.itemImage}
                    resizeMode="contain"
                    fallbackComponent={
                      <Ionicons name="basket-outline" size={22} color={colors.primary} />
                    }
                  />
                </View>

                {/* Info Column */}
                <View style={styles.itemInfoCol}>
                  <Text
                    style={[styles.itemNameText, { color: colors.textPrimary }]}
                    numberOfLines={2}
                  >
                    {cleanName}
                  </Text>
                  <View style={styles.itemMetaRow}>
                    <Text
                      style={[
                        styles.itemQtyPill,
                        { color: colors.primary, backgroundColor: `${colors.primary}15` },
                      ]}
                    >
                      {item.quantity}x
                    </Text>
                    <Text style={[styles.itemUnitText, { color: colors.textSecondary }]}>
                      ₹{item.product.price} {item.product.unit ? `• ${item.product.unit}` : ''}
                    </Text>
                  </View>
                </View>

                {/* Price Column */}
                <View style={styles.itemPriceCol}>
                  <Text style={[styles.itemPriceText, { color: colors.textPrimary }]}>
                    ₹{formatAmount(item.product.price * item.quantity)}
                  </Text>
                  {item.product.originalPrice > item.product.price && (
                    <Text style={[styles.itemOriginalPriceText, { color: colors.textTertiary }]}>
                      ₹{formatAmount(item.product.originalPrice * item.quantity)}
                    </Text>
                  )}
                </View>
              </View>
            );
          })}
        </View>

        {/* 4. Bill Details Breakdown */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: borderRadius.lg,
            },
          ]}
        >
          <Text style={[styles.cardTitle, styles.mb12, { color: colors.textPrimary }]}>
            Bill Details
          </Text>

          <View style={styles.billRow}>
            <Text style={[styles.billLabel, { color: colors.textSecondary }]}>Item Subtotal</Text>
            <Text style={[styles.billVal, { color: colors.textPrimary }]}>₹{formatAmount(totalAmount)}</Text>
          </View>

          {discountAmount > 0 && (
            <View style={styles.billRow}>
              <Text style={[styles.billLabel, styles.bold700, { color: colors.secondary }]}>
                Coupon Savings ({appliedCoupon?.code})
              </Text>
              <Text style={[styles.billVal, styles.bold800, { color: colors.secondary }]}>
                - ₹{formatAmount(discountAmount)}
              </Text>
            </View>
          )}

          <View style={styles.billRow}>
            <Text style={[styles.billLabel, { color: colors.textSecondary }]}>
              Delivery Fee
            </Text>
            {!selectedAddress ? (
              <Text style={[styles.billVal, { color: colors.textTertiary }]}>
                Select address
              </Text>
            ) : isDeliveryFeeCalculating ? (
              <View style={styles.feeCalculatingRow}>
                <ActivityIndicator size="small" color={colors.primary} style={styles.mr6} />
                <Text style={[styles.feeCalculatingText, { color: colors.textSecondary }]}>
                  Calculating...
                </Text>
              </View>
            ) : deliveryFeeError || !hasConfirmedDeliveryFee ? (
              <TouchableOpacity
                onPress={() => setFeeRefreshTrigger(t => t + 1)}
                activeOpacity={0.7}
                style={styles.feeRetryBtn}
              >
                <Ionicons name="refresh" size={13} color={colors.primary} style={styles.mr4} />
                <Text style={[styles.feeRetryText, { color: colors.primary }]}>
                  Tap to retry
                </Text>
              </TouchableOpacity>
            ) : (
              <Text
                style={[
                  styles.billVal,
                  styles.bold800,
                  { color: shippingPrice > 0 ? colors.textPrimary : colors.secondary },
                ]}
              >
                {shippingPrice > 0 ? `₹${formatAmount(shippingPrice)}` : 'FREE'}
              </Text>
            )}
          </View>

          <View style={styles.billRow}>
            <Text style={[styles.billLabel, { color: colors.textSecondary }]}>
              Platform & Packaging Fee
            </Text>
            <Text style={[styles.billVal, { color: colors.textPrimary }]}>₹{formatAmount(handlingFee)}</Text>
          </View>

          <View style={[styles.billDivider, { backgroundColor: colors.divider }]} />

          <View style={styles.billRow}>
            <Text style={[styles.totalToPayLabel, { color: colors.textPrimary }]}>Total to Pay</Text>
            {isDeliveryFeeCalculating ? (
              <View style={styles.totalCalculatingCol}>
                <Text style={[styles.totalToPayValue, { color: colors.primary }]}>
                  ₹{formatAmount(baseOrderTotal)}
                </Text>
                <Text style={[styles.shippingHintText, { color: colors.textSecondary }]}>
                  + Calculating delivery fee...
                </Text>
              </View>
            ) : !selectedAddress || !hasConfirmedDeliveryFee ? (
              <View style={styles.totalCalculatingCol}>
                <Text style={[styles.totalToPayValue, { color: colors.primary }]}>
                  ₹{formatAmount(baseOrderTotal)}
                </Text>
                <Text style={[styles.shippingHintText, { color: colors.textSecondary }]}>
                  + Delivery fee
                </Text>
              </View>
            ) : (
              <Text style={[styles.totalToPayValue, { color: colors.primary }]}>₹{formatAmount(grandTotal)}</Text>
            )}
          </View>
        </View>

        {/* 5. Coupons & Offers (Postman: loyalty.card search_read) */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: appliedCoupon ? colors.primary : colors.border,
              borderRadius: borderRadius.lg,
            },
          ]}
        >
          <View style={styles.cardHeaderRow}>
            <View style={styles.iconHeadingRow}>
              <View style={[styles.iconBox, { backgroundColor: `${colors.primary}15` }]}>
                <Ionicons name="pricetag" size={17} color={colors.primary} />
              </View>
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                {appliedCoupon ? 'Coupon Applied' : 'Coupons & Offers'}
              </Text>
            </View>
            {appliedCoupon && (
              <TouchableOpacity onPress={handleRemoveCoupon} activeOpacity={0.7}>
                <Text style={[styles.removeCouponText, { color: colors.error }]}>REMOVE</Text>
              </TouchableOpacity>
            )}
          </View>

          {appliedCoupon ? (
            <View
              style={[
                styles.appliedCouponBanner,
                {
                  backgroundColor: `${colors.secondary}15`,
                  borderColor: colors.secondary,
                },
              ]}
            >
              <Ionicons name="checkmark-circle" size={18} color={colors.secondary} style={styles.mr8} />
              <View style={styles.flexOne}>
                <Text style={[styles.appliedCouponCode, { color: colors.textPrimary }]}>
                  {appliedCoupon.code}
                </Text>
                <Text style={[styles.appliedCouponSub, { color: colors.secondary }]}>
                  ₹{appliedCoupon.points} discount applied from loyalty points!
                </Text>
              </View>
            </View>
          ) : (
            <>
              {/* Coupon Input Box */}
              <View style={[styles.couponInputWrapper, { borderColor: colors.border, backgroundColor: colors.surfaceVariant }]}>
                <TextInput
                  style={[styles.couponTextInput, { color: colors.textPrimary }]}
                  placeholder="Enter coupon code"
                  placeholderTextColor={colors.textTertiary}
                  value={couponCodeInput}
                  onChangeText={setCouponCodeInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                  multiline={false}
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                  returnKeyType="done"
                  onSubmitEditing={() => handleApplyCoupon()}
                />
                <TouchableOpacity
                  onPress={() => handleApplyCoupon()}
                  disabled={validatingCoupon}
                  style={[styles.applyCouponBtn, { backgroundColor: colors.primary }]}
                  activeOpacity={0.8}
                >
                  {validatingCoupon ? (
                    <ActivityIndicator size="small" color={colors.onPrimary} />
                  ) : (
                    <Text style={[styles.applyCouponBtnText, { color: colors.onPrimary }]}>APPLY</Text>
                  )}
                </TouchableOpacity>
              </View>

              {/* Quick Select Available Coupons */}
              {availableCoupons.length > 0 && (
                <View style={styles.mt10}>
                  <Text style={[styles.availableCouponsTitle, { color: colors.textSecondary }]}>
                    AVAILABLE COUPONS
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.mt6}>
                    {availableCoupons.map(coupon => (
                      <TouchableOpacity
                        key={`coupon_${coupon.id}`}
                        onPress={() => handleApplyCoupon(coupon.code)}
                        style={[
                          styles.couponChip,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.primary,
                          },
                        ]}
                        activeOpacity={0.7}
                      >
                        <Ionicons name="sparkles" size={12} color={colors.primary} style={styles.mr4} />
                        <Text style={[styles.couponChipText, { color: colors.primary }]}>
                          {coupon.code} (₹{coupon.points} OFF)
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              )}
            </>
          )}
        </View>
      </ScrollView>

      {/* Sticky Bottom Bar */}
      <View
        style={[
          styles.bottomBar,
          styles.bottomBarPadTop,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            paddingHorizontal: spacing.md,
            paddingBottom: Math.max(insets.bottom, 14),
          },
        ]}
      >
        <View>
          <Text style={[styles.bottomBarTotalLabel, { color: colors.textSecondary }]}>
            TOTAL TO PAY
          </Text>
          <Text style={[styles.bottomBarTotal, { color: colors.textPrimary }]}>
            ₹{formatAmount(hasConfirmedDeliveryFee ? grandTotal : baseOrderTotal)}
          </Text>
          {isDeliveryFeeCalculating ? (
            <Text style={[styles.shippingHintText, { color: colors.textSecondary }]}>
              Calculating delivery fee...
            </Text>
          ) : !selectedAddress || !hasConfirmedDeliveryFee ? (
            <Text style={[styles.shippingHintText, { color: colors.textSecondary }]}>
              {selectedAddress ? 'Delivery fee pending' : '+ Delivery fee'}
            </Text>
          ) : (
            <Text style={[styles.shippingHintText, { color: colors.textSecondary }]}>
              {shippingPrice > 0
                ? `Incl. ₹${formatAmount(shippingPrice)} delivery fee`
                : 'Incl. FREE delivery'}
            </Text>
          )}
        </View>

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => {
            if (!selectedAddress) {
              setShowAddressModal(true);
            } else {
              handleProceedToPayment();
            }
          }}
          disabled={validating || isDeliveryFeeCalculating}
          style={[
            styles.proceedBtn,
            (validating || isDeliveryFeeCalculating) && styles.opacityValidating,
            {
              backgroundColor: colors.primary,
              borderRadius: borderRadius.md,
            },
          ]}
        >
          {validating || isDeliveryFeeCalculating ? (
            <View style={styles.proceedBtnLoadingRow}>
              <ActivityIndicator size="small" color="#FFFFFF" style={styles.mr6} />
              <Text style={[styles.proceedBtnText, styles.whiteText]}>
                {isDeliveryFeeCalculating ? 'CALCULATING...' : 'CHECKING...'}
              </Text>
            </View>
          ) : (
            <Text style={[styles.proceedBtnText, styles.whiteText]}>
              {!selectedAddress ? 'SELECT ADDRESS ›' : 'SELECT PAYMENT ›'}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {/* 📍 Delivery Address Selection Action Sheet Modal */}
      <Modal
        visible={showAddressModal}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setShowAddressModal(false)}
      >
        <View style={styles.actionSheetOverlay}>
          <TouchableOpacity
            style={styles.actionSheetBackdrop}
            activeOpacity={1}
            onPress={() => setShowAddressModal(false)}
          />

          <View
            style={[
              styles.actionSheetContent,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom + 16, 24),
              },
            ]}
          >
            {/* Drag Handle */}
            <View style={styles.sheetHandleBox}>
              <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
            </View>

            {/* Header */}
            <View style={styles.sheetHeader}>
              <View>
                <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>
                  Select Delivery Address
                </Text>
                <Text style={[styles.sheetSubtitle, { color: colors.textSecondary }]}>
                  Choose where you want your order delivered
                </Text>
              </View>
              <View style={styles.sheetHeaderActions}>
                {onNavigateToAddAddress && addresses.length < 5 && (
                  <TouchableOpacity
                    onPress={() => {
                      setShowAddressModal(false);
                      onNavigateToAddAddress();
                    }}
                    style={[styles.sheetHeaderAddBtn, { backgroundColor: `${colors.primary}15` }]}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="add" size={14} color={colors.primary} style={styles.mr2} />
                    <Text style={[styles.sheetHeaderAddBtnText, { color: colors.primary }]}>NEW</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  onPress={() => setShowAddressModal(false)}
                  style={[styles.sheetCloseBtn, styles.ml8, { backgroundColor: colors.surfaceVariant }]}
                  activeOpacity={0.7}
                >
                  <Ionicons name="close" size={18} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.sheetDividerRow}>
              <View style={[styles.sheetDividerLine, { backgroundColor: colors.border }]} />
              <Text style={[styles.sheetDividerText, { color: colors.textTertiary }]}>
                SAVED ADDRESSES ({addresses.length}/5)
              </Text>
              <View style={[styles.sheetDividerLine, { backgroundColor: colors.border }]} />
            </View>

            {/* Scrollable Addresses List */}
            <ScrollView
              style={styles.sheetScroll}
              contentContainerStyle={styles.sheetScrollContent}
              showsVerticalScrollIndicator={true}
            >
              {addresses.length > 0 ? (
                addresses.map(addr => {
                  const isSelected = Boolean(selectedAddress?.id && String(selectedAddress.id) === String(addr.id));
                  const addrType = addr.type?.toUpperCase() || 'HOME';

                  return (
                    <TouchableOpacity
                      key={addr.id}
                      activeOpacity={0.75}
                      onPress={() => {
                        selectAndVerifyAddress(addr.id);
                        setShowAddressModal(false);
                      }}
                      style={[
                        styles.sheetAddressCard,
                        isSelected ? styles.sheetCardSelected : styles.sheetCardDefault,
                        {
                          backgroundColor: isSelected ? `${colors.primary}0D` : colors.surfaceVariant,
                          borderColor: isSelected ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <View style={styles.sheetCardHeader}>
                        <View style={styles.sheetCardTypeRow}>
                          <View
                            style={[
                              styles.sheetTypeBadge,
                              {
                                backgroundColor: isSelected ? colors.primary : colors.surface,
                              },
                            ]}
                          >
                            <Ionicons
                              name={
                                addrType === 'HOME'
                                  ? 'home-outline'
                                  : addrType === 'WORK'
                                  ? 'business-outline'
                                  : 'location-outline'
                              }
                              size={12}
                              color={isSelected ? '#FFFFFF' : colors.primary}
                              style={styles.mr3}
                            />
                            <Text
                              style={[
                                styles.sheetTypeBadgeText,
                                isSelected ? styles.whiteText : { color: colors.primary },
                              ]}
                            >
                              {addrType}
                            </Text>
                          </View>

                          {addr.isVerified && (
                            <View style={styles.sheetVerifiedBadge}>
                              <Ionicons name="checkmark-circle" size={10} color="#10B981" style={styles.mr2} />
                              <Text style={styles.sheetVerifiedBadgeText}>VERIFIED</Text>
                            </View>
                          )}

                          <Text style={[styles.sheetRecipientName, { color: colors.textPrimary }]} numberOfLines={1}>
                            {addr.name}
                          </Text>
                        </View>

                        <View style={styles.sheetRightActionsRow}>
                          <TouchableOpacity
                            activeOpacity={0.7}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            onPress={() => {
                              setShowAddressModal(false);
                              if (onNavigateToEditAddress) {
                                onNavigateToEditAddress(addr);
                              } else {
                                onNavigateToAddresses();
                              }
                            }}
                            style={[
                              styles.sheetEditBtn,
                              {
                                backgroundColor: isSelected ? `${colors.primary}18` : colors.surface,
                                borderColor: isSelected ? colors.primary : colors.border,
                              },
                            ]}
                          >
                            <Ionicons
                              name="pencil-outline"
                              size={12}
                              color={colors.primary}
                              style={styles.mr3}
                            />
                            <Text style={[styles.sheetEditBtnText, { color: colors.primary }]}>
                              EDIT
                            </Text>
                          </TouchableOpacity>

                          <Ionicons
                            name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                            size={20}
                            color={isSelected ? colors.primary : colors.textTertiary}
                          />
                        </View>
                      </View>

                      <Text style={[styles.sheetAddressText, { color: colors.textSecondary }]}>
                        {addr.flatNo ? `${addr.flatNo}, ` : ''}
                        {addr.landmark ? `${addr.landmark}, ` : ''}
                        {addr.streetArea}, {addr.city} - {addr.pincode}
                      </Text>

                      {addr.phone ? (
                        <Text style={[styles.sheetPhoneText, { color: colors.textTertiary }]}>
                          📞 {addr.phone}
                        </Text>
                      ) : null}
                    </TouchableOpacity>
                  );
                })
              ) : (
                <View style={styles.emptyAddressBox}>
                  <Ionicons name="location-outline" size={40} color={colors.textTertiary} />
                  <Text style={[styles.emptyAddressText, { color: colors.textSecondary }]}>
                    No saved addresses found.
                  </Text>
                </View>
              )}
            </ScrollView>

            {/* + Add New Address Action Button */}
            <View style={styles.sheetFooter}>
              <TouchableOpacity
                activeOpacity={0.8}
                disabled={addresses.length >= 5}
                onPress={() => {
                  setShowAddressModal(false);
                  if (onNavigateToAddAddress) {
                    onNavigateToAddAddress();
                  } else {
                    onNavigateToAddresses();
                  }
                }}
                style={[
                  styles.sheetAddBtn,
                  addresses.length >= 5 && styles.opacityLimitReached,
                  {
                    borderColor: addresses.length >= 5 ? colors.border : colors.primary,
                    backgroundColor: addresses.length >= 5 ? colors.surfaceVariant : `${colors.primary}12`,
                  },
                ]}
              >
                <Ionicons
                  name={addresses.length >= 5 ? 'lock-closed' : 'add-circle-outline'}
                  size={18}
                  color={addresses.length >= 5 ? colors.textSecondary : colors.primary}
                  style={styles.mr6}
                />
                <Text
                  style={[
                    styles.sheetAddBtnText,
                    { color: addresses.length >= 5 ? colors.textSecondary : colors.primary },
                  ]}
                >
                  {addresses.length >= 5 ? 'Address Limit Reached (Max 5 Saved)' : '+ Enter Address Manually'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};


const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 14,
    gap: 12,
  },
  card: {
    padding: 16,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  iconHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBox: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  actionLinkBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  actionLinkText: {
    fontSize: 12,
    fontWeight: '800',
  },
  addressDetails: {
    marginTop: 4,
  },
  addressBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  typeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  typeBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  recipientName: {
    fontSize: 14,
    fontWeight: '700',
  },
  addressText: {
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 2,
  },
  phoneText: {
    fontSize: 12,
    marginTop: 4,
    fontWeight: '600',
  },
  noAddressBox: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 8,
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  noAddressText: {
    fontSize: 13,
    fontWeight: '700',
  },
  pillBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  pillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  carriersList: {
    gap: 8,
    marginTop: 4,
  },
  carrierOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderWidth: 1.5,
  },
  carrierName: {
    fontSize: 13.5,
  },
  carrierSub: {
    fontSize: 11,
    marginTop: 2,
  },
  carrierPrice: {
    fontSize: 13,
    fontWeight: '800',
    marginLeft: 8,
  },
  subtotalHint: {
    fontSize: 13,
    fontWeight: '700',
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  itemImageBox: {
    width: 48,
    height: 48,
    borderWidth: 1,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  itemImage: {
    width: '100%',
    height: '100%',
  },
  itemInfoCol: {
    flex: 1,
    marginRight: 10,
  },
  itemNameText: {
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 17,
  },
  itemMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  itemQtyPill: {
    fontSize: 11,
    fontWeight: '800',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  itemUnitText: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  itemPriceCol: {
    alignItems: 'flex-end',
  },
  itemPriceText: {
    fontSize: 14,
    fontWeight: '800',
  },
  itemOriginalPriceText: {
    fontSize: 11,
    textDecorationLine: 'line-through',
    marginTop: 1,
  },
  appliedCouponBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 8,
  },
  appliedCouponCode: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  appliedCouponSub: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  couponInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 4,
    minHeight: 46,
    marginTop: 8,
  },
  couponTextInput: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
    paddingVertical: 8,
    paddingHorizontal: 0,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  applyCouponBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 6,
    marginLeft: 8,
  },
  applyCouponBtnText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  availableCouponsTitle: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginTop: 4,
  },
  couponChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    marginRight: 8,
  },
  couponChipText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  couponCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  couponLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  couponTitle: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  couponSub: {
    fontSize: 11,
    marginTop: 2,
  },
  couponAction: {
    fontSize: 12,
    fontWeight: '800',
    marginLeft: 10,
  },
  billRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
  },
  billLabel: {
    fontSize: 13,
    fontWeight: '500',
  },
  billVal: {
    fontSize: 13,
    fontWeight: '700',
  },
  billDivider: {
    height: 1,
    marginVertical: 8,
  },
  totalToPayLabel: {
    fontSize: 15,
    fontWeight: '800',
  },
  totalToPayValue: {
    fontSize: 18,
    fontWeight: '900',
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 8,
  },
  bottomBarTotalLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  bottomBarTotal: {
    fontSize: 20,
    fontWeight: '800',
  },
  proceedBtn: {
    paddingHorizontal: 22,
    paddingVertical: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 4,
  },
  proceedBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  actionSheetOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  actionSheetBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  actionSheetContent: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    maxHeight: '80%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 12,
  },
  sheetHandleBox: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  sheetHandle: {
    width: 44,
    height: 5,
    borderRadius: 3,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  sheetSubtitle: {
    fontSize: 12.5,
    fontWeight: '500',
    marginTop: 2,
  },
  sheetCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sheetScroll: {
    maxHeight: 360,
  },
  sheetScrollContent: {
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  sheetAddressCard: {
    padding: 14,
    borderRadius: 14,
    marginBottom: 10,
  },
  sheetCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  sheetCardTypeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sheetTypeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  sheetTypeBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  sheetHeaderAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4.5,
    borderRadius: 8,
  },
  sheetHeaderAddBtnText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  sheetVerifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderWidth: 0.5,
    borderColor: '#10B981',
  },
  sheetVerifiedBadgeText: {
    fontSize: 8.5,
    fontWeight: '900',
    color: '#10B981',
    letterSpacing: 0.3,
  },
  sheetRecipientName: {
    fontSize: 14,
    fontWeight: '700',
  },
  sheetAddressText: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '500',
    marginBottom: 4,
  },
  sheetPhoneText: {
    fontSize: 12,
    fontWeight: '600',
  },
  emptyAddressBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
  },
  emptyAddressText: {
    fontSize: 13.5,
    fontWeight: '600',
    marginTop: 8,
  },
  sheetFooter: {
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  sheetAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 48,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  sheetAddBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  sheetRightActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sheetEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 6,
    borderWidth: 1,
  },
  sheetEditBtnText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  minOrderBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderWidth: 1,
  },
  minOrderTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  minOrderSub: {
    fontSize: 11.5,
    marginTop: 2,
    fontWeight: '500',
  },
  minOrderBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    marginLeft: 8,
  },
  minOrderBtnText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  quickLocationBox: {
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 8,
  },
  useCurrentLocBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  gpsIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  useCurrentLocTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  useCurrentLocSub: {
    fontSize: 11,
    fontWeight: '500',
    marginTop: 2,
  },
  sheetDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    marginVertical: 6,
  },
  sheetDividerLine: {
    flex: 1,
    height: 1,
  },
  sheetDividerText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    paddingHorizontal: 10,
  },
  carrierSkeletonList: {
    gap: 8,
    marginVertical: 6,
  },
  flexOne: {
    flex: 1,
  },
  mr2: {
    marginRight: 2,
  },
  mr3: {
    marginRight: 3,
  },
  mr4: {
    marginRight: 4,
  },
  mr6: {
    marginRight: 6,
  },
  mr8: {
    marginRight: 8,
  },
  mr10: {
    marginRight: 10,
  },
  mb6: {
    marginBottom: 6,
  },
  mb12: {
    marginBottom: 12,
  },
  ml8: {
    marginLeft: 8,
  },
  mt6: {
    marginTop: 6,
  },
  mt10: {
    marginTop: 10,
  },
  weight600: {
    fontWeight: '600',
  },
  bold700: {
    fontWeight: '700',
  },
  bold800: {
    fontWeight: '800',
  },
  itemRowDivider: {
    borderBottomWidth: 1,
  },
  removeCouponText: {
    fontSize: 12,
    fontWeight: '800',
  },
  bottomBarPadTop: {
    paddingTop: 12,
  },
  shippingHintText: {
    fontSize: 10,
    fontWeight: '600',
    marginTop: 1,
  },
  opacityValidating: {
    opacity: 0.7,
  },
  sheetHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sheetCardSelected: {
    borderWidth: 1.5,
  },
  sheetCardDefault: {
    borderWidth: 1,
  },
  whiteText: {
    color: '#FFFFFF',
  },
  opacityLimitReached: {
    opacity: 0.65,
  },
  feeCalculatingRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  feeCalculatingText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  feeRetryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 2,
  },
  feeRetryText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  totalCalculatingCol: {
    alignItems: 'flex-end',
  },
  proceedBtnLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  carrierCalculatingText: {
    fontSize: 12,
    fontWeight: '600',
  },
  carrierRateHintText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
});
