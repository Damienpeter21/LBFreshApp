import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { StackNavigationProp } from '@react-navigation/stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { RootStackParamList } from '../../../navigation/types';
import { useAddress } from '../../profile/context/AddressContext';
import { SavedAddress } from '../../profile/types/address';
import { useTheme } from '../../../theme';
import { useLocation } from '../hooks/useLocation';

export const LocationPickerModal: React.FC = () => {
  const { colors, borderRadius, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>();
  const {
    isPickerVisible,
    closeLocationPicker,
    setManualLocation,
  } = useLocation();
  const { addresses, selectedAddress, selectAddress } = useAddress();

  const backdropAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(320)).current;

  useEffect(() => {
    if (isPickerVisible) {
      backdropAnim.setValue(0);
      slideAnim.setValue(320);
      Animated.parallel([
        Animated.timing(backdropAnim, {
          toValue: 1,
          duration: 200,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.spring(slideAnim, {
          toValue: 0,
          friction: 9,
          tension: 95,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [isPickerVisible, backdropAnim, slideAnim]);

  const handleAddNewAddress = () => {
    closeLocationPicker();
    navigation.navigate('AddressForm');
  };

  const handleEditAddress = (address: SavedAddress) => {
    closeLocationPicker();
    navigation.navigate('AddressForm', { addressToEdit: address });
  };

  const handleSelectSavedAddress = (item: SavedAddress) => {
    selectAddress(item.id);
    const shortAddr = `${item.flatNo ? item.flatNo + ', ' : ''}${item.streetArea}`;
    const fullAddr = `${item.flatNo ? item.flatNo + ', ' : ''}${item.streetArea}, ${item.city}, ${item.state} - ${item.pincode}`;
    const hasCoords =
      typeof item.latitude === 'number' &&
      typeof item.longitude === 'number' &&
      Number.isFinite(item.latitude) &&
      Number.isFinite(item.longitude) &&
      !(item.latitude === 0 && item.longitude === 0);

    setManualLocation(shortAddr, fullAddr, {
      houseNumber: item.flatNo || '',
      street: item.streetArea || '',
      locality: item.streetArea || item.city || '',
      city: item.city || '',
      state: item.state || '',
      postalCode: item.pincode || '',
      country: item.country || '',
      isLiveGps: false,
      ...(hasCoords
        ? {
            coordinates: {
              latitude: item.latitude as number,
              longitude: item.longitude as number,
            },
          }
        : {}),
    });
    closeLocationPicker();
  };

  const isMaxLimitReached = Boolean(addresses && addresses.length >= 5);
  const backdropColor = isDark ? 'rgba(2, 6, 23, 0.76)' : 'rgba(15, 23, 42, 0.54)';
  const sheetBottomPad = Math.max(insets.bottom + 14, 24);
  const maxListHeight = Math.min(windowHeight * 0.5, 420);
  const addActionBg = isMaxLimitReached
    ? colors.surfaceVariant
    : isDark
    ? `${colors.primary}16`
    : '#F0FDF4';
  const addActionBorder = isMaxLimitReached ? colors.border : `${colors.primary}38`;
  const sheetRadius = Math.max(borderRadius.xl || 24, 24);

  return (
    <Modal
      visible={isPickerVisible}
      transparent
      animationType="none"
      statusBarTranslucent
      hardwareAccelerated
      onRequestClose={closeLocationPicker}
    >
      <View style={styles.overlay}>
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={closeLocationPicker}
          accessibilityRole="button"
          accessibilityLabel="Close delivery location sheet"
        >
          <Animated.View
            style={[
              styles.backdrop,
              { backgroundColor: backdropColor, opacity: backdropAnim },
            ]}
          />
        </TouchableOpacity>

        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.sheetContainer,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderTopLeftRadius: sheetRadius,
              borderTopRightRadius: sheetRadius,
              paddingBottom: sheetBottomPad,
              transform: [{ translateY: slideAnim }],
            },
          ]}
        >
          {/* Drag Handle */}
          <View style={styles.handleContainer}>
            <View style={[styles.handleBar, { backgroundColor: colors.border }]} />
          </View>

          {/* Sheet Header */}
          <View style={styles.headerRow}>
            <View style={styles.headerTitleCol}>
              <View style={styles.titleWithIconRow}>
                <View style={[styles.titleIconBadge, { backgroundColor: `${colors.primary}18` }]}>
                  <Ionicons name="location" size={18} color={colors.primary} />
                </View>
                <View style={styles.flexOne}>
                  <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>
                    Delivery Location
                  </Text>
                  <Text style={[styles.sheetSubtitle, { color: colors.textSecondary }]}>
                    Select a saved address or add a new one
                  </Text>
                </View>
              </View>
            </View>

            <TouchableOpacity
              onPress={closeLocationPicker}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={[styles.closeBtn, { backgroundColor: colors.surfaceVariant }]}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="close" size={18} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          {/* Add New Address Quick Action */}
          <View style={styles.quickActionsSection}>
            <TouchableOpacity
              activeOpacity={0.82}
              disabled={isMaxLimitReached}
              onPress={handleAddNewAddress}
              accessibilityRole="button"
              accessibilityLabel="Add new delivery address"
              style={[
                styles.quickActionCard,
                isMaxLimitReached ? styles.opacityMuted : styles.opacityFull,
                {
                  backgroundColor: addActionBg,
                  borderColor: addActionBorder,
                  borderRadius: borderRadius.lg || 14,
                },
              ]}
            >
              <View
                style={[
                  styles.quickActionIconBox,
                  {
                    backgroundColor: isMaxLimitReached ? colors.textTertiary : colors.primary,
                  },
                ]}
              >
                <Ionicons
                  name={isMaxLimitReached ? 'lock-closed-outline' : 'add'}
                  size={19}
                  color={colors.onPrimary}
                />
              </View>
              <View style={styles.quickActionTextCol}>
                <Text
                  style={[
                    styles.quickActionTitle,
                    { color: isMaxLimitReached ? colors.textSecondary : colors.primary },
                  ]}
                >
                  {isMaxLimitReached ? 'Maximum Addresses Reached' : 'Add New Address'}
                </Text>
                <Text style={[styles.quickActionSubtitle, { color: colors.textSecondary }]}>
                  {isMaxLimitReached
                    ? '5 of 5 saved • Manage in My Addresses'
                    : `Save home, work or family address (${addresses?.length || 0}/5)`}
                </Text>
              </View>
              {!isMaxLimitReached ? (
                <Ionicons name="chevron-forward" size={17} color={colors.primary} />
              ) : null}
            </TouchableOpacity>
          </View>

          {/* Section Divider */}
          <View style={styles.sectionDividerRow}>
            <View style={[styles.dividerLine, { backgroundColor: colors.divider }]} />
            <Text style={[styles.dividerText, { color: colors.textTertiary }]}>
              SAVED ADDRESSES ({addresses?.length || 0}/5)
            </Text>
            <View style={[styles.dividerLine, { backgroundColor: colors.divider }]} />
          </View>

          {/* Saved Addresses List */}
          {addresses && addresses.length > 0 ? (
            <ScrollView
              showsVerticalScrollIndicator={false}
              style={{ maxHeight: maxListHeight }}
              contentContainerStyle={styles.locationsListContent}
            >
              {addresses.map((item, index) => {
                const isSelected = Boolean(
                  selectedAddress?.id && String(selectedAddress.id) === String(item.id),
                );
                const categoryMeta =
                  item.type === 'WORK'
                    ? {
                        icon: 'briefcase-outline' as const,
                        tint: isDark ? '#60A5FA' : '#2563EB',
                        bg: isDark ? 'rgba(59, 130, 246, 0.16)' : '#EFF6FF',
                      }
                    : item.type === 'OTHER'
                    ? {
                        icon: 'location-outline' as const,
                        tint: isDark ? '#FBBF24' : '#D97706',
                        bg: isDark ? 'rgba(245, 158, 11, 0.16)' : '#FFFBEB',
                      }
                    : {
                        icon: 'home-outline' as const,
                        tint: colors.primary,
                        bg: isDark ? `${colors.primary}20` : `${colors.primary}12`,
                      };

                const cardBg = isSelected
                  ? isDark
                    ? `${colors.primary}18`
                    : '#F0FDF4'
                  : colors.surfaceVariant;
                const addressLine = [item.flatNo, item.streetArea].filter(Boolean).join(', ');
                const regionLine = [item.city, item.state].filter(Boolean).join(', ');
                const fullRegion = item.pincode
                  ? `${regionLine}${regionLine ? ' - ' : ''}${item.pincode}`
                  : regionLine;

                const editBtnBg = isDark ? `${colors.primary}20` : '#F0FDF4';
                const editBtnBorder = isDark ? `${colors.primary}38` : '#BBF7D0';

                return (
                  <TouchableOpacity
                    key={item.id || `addr_${index}`}
                    activeOpacity={0.78}
                    onPress={() => handleSelectSavedAddress(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`Deliver to ${item.name}`}
                    style={[
                      styles.addressCard,
                      isSelected ? styles.addressCardSelected : styles.addressCardDefault,
                      {
                        backgroundColor: cardBg,
                        borderColor: isSelected ? colors.primary : colors.border,
                        borderRadius: borderRadius.lg || 14,
                      },
                    ]}
                  >
                    {/* Card Top: Category Tile, Name/Badges & Selection Radio */}
                    <View style={styles.cardHeaderRow}>
                      <View style={[styles.categoryTile, { backgroundColor: categoryMeta.bg }]}>
                        <Ionicons name={categoryMeta.icon} size={18} color={categoryMeta.tint} />
                      </View>

                      <View style={styles.cardMetaCol}>
                        <View style={styles.cardTopLine}>
                          <View style={styles.nameChipsRow}>
                            <Text
                              style={[styles.recipientNameText, { color: colors.textPrimary }]}
                              numberOfLines={1}
                            >
                              {item.name}
                            </Text>

                            <View style={[styles.typeChip, { backgroundColor: categoryMeta.bg }]}>
                              <Text style={[styles.typeChipText, { color: categoryMeta.tint }]}>
                                {item.type}
                              </Text>
                            </View>

                            {item.isDefault ? (
                              <View style={[styles.defaultBadge, { backgroundColor: colors.secondary }]}>
                                <Text style={[styles.defaultBadgeText, { color: colors.onSecondary }]}>
                                  DEFAULT
                                </Text>
                              </View>
                            ) : null}

                            {item.isVerified ? (
                              <View style={styles.verifiedBadge}>
                                <Ionicons
                                  name="checkmark-circle"
                                  size={10}
                                  color="#10B981"
                                  style={styles.verifiedIcon}
                                />
                                <Text style={styles.verifiedBadgeText}>VERIFIED</Text>
                              </View>
                            ) : null}
                          </View>

                          <Ionicons
                            name={isSelected ? 'checkmark-circle' : 'ellipse-outline'}
                            size={22}
                            color={isSelected ? colors.primary : colors.textTertiary}
                            style={styles.selectionCheckIcon}
                          />
                        </View>

                        <Text
                          style={[styles.addressLineText, { color: colors.textSecondary }]}
                          numberOfLines={2}
                        >
                          {[addressLine, item.landmark ? `Landmark: ${item.landmark}` : '', fullRegion]
                            .filter(Boolean)
                            .join(', ')}
                        </Text>

                        {/* Card Bottom Row: Phone Info + Crisp Edit Pill */}
                        <View style={[styles.cardFooterRow, { borderTopColor: colors.divider }]}>
                          <View style={styles.phoneRow}>
                            {item.phone ? (
                              <>
                                <Ionicons
                                  name="call-outline"
                                  size={12}
                                  color={colors.textTertiary}
                                  style={styles.phoneIcon}
                                />
                                <Text style={[styles.phoneText, { color: colors.textSecondary }]}>
                                  {item.phone}
                                </Text>
                              </>
                            ) : (
                              <Text style={[styles.phoneText, { color: colors.textTertiary }]}>
                                {isSelected ? 'Selected address' : 'Tap to deliver here'}
                              </Text>
                            )}
                          </View>

                          <TouchableOpacity
                            activeOpacity={0.75}
                            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                            onPress={e => {
                              e?.stopPropagation?.();
                              handleEditAddress(item);
                            }}
                            accessibilityRole="button"
                            accessibilityLabel={`Edit ${item.name} address`}
                            style={[
                              styles.editPillBtn,
                              {
                                backgroundColor: editBtnBg,
                                borderColor: editBtnBorder,
                              },
                            ]}
                          >
                            <Ionicons
                              name="create-outline"
                              size={13}
                              color={colors.primary}
                              style={styles.editPillIcon}
                            />
                            <Text style={[styles.editPillText, { color: colors.primary }]}>
                              Edit
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : (
            <View style={styles.emptyAddressBox}>
              <View style={[styles.emptyIconCircle, { backgroundColor: `${colors.primary}14` }]}>
                <Ionicons name="location-outline" size={30} color={colors.primary} />
              </View>
              <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                No Saved Addresses Yet
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>
                Add your home or work delivery address for fast checkout and accurate delivery.
              </Text>
            </View>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    flex: 1,
  },
  sheetContainer: {
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    maxHeight: '88%',
    paddingHorizontal: 18,
    paddingTop: 10,
    ...Platform.select({
      ios: {
        shadowColor: '#020617',
        shadowOffset: { width: 0, height: -8 },
        shadowOpacity: 0.18,
        shadowRadius: 18,
      },
      android: {
        elevation: 16,
      },
    }),
  },
  handleContainer: {
    alignItems: 'center',
    paddingVertical: 4,
    marginBottom: 4,
  },
  handleBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerTitleCol: {
    flex: 1,
  },
  titleWithIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  titleIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  flexOne: {
    flex: 1,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.25,
  },
  sheetSubtitle: {
    fontSize: 12,
    marginTop: 2,
    fontWeight: '500',
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 10,
  },
  quickActionsSection: {
    gap: 9,
    marginBottom: 6,
  },
  quickActionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderWidth: 1,
  },
  quickActionIconBox: {
    width: 36,
    height: 36,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 11,
  },
  quickActionTextCol: {
    flex: 1,
  },
  quickActionTitle: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  quickActionSubtitle: {
    fontSize: 11.5,
    fontWeight: '500',
    marginTop: 2,
  },
  opacityMuted: {
    opacity: 0.65,
  },
  opacityFull: {
    opacity: 1,
  },
  sectionDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 10,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  dividerText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.7,
    paddingHorizontal: 10,
  },
  locationsListContent: {
    paddingBottom: 6,
  },
  addressCard: {
    padding: 12,
    marginBottom: 10,
  },
  addressCardSelected: {
    borderWidth: 1.5,
  },
  addressCardDefault: {
    borderWidth: 1,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  categoryTile: {
    width: 38,
    height: 38,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 11,
    marginTop: 2,
  },
  cardMetaCol: {
    flex: 1,
  },
  cardTopLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  nameChipsRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
    marginBottom: 4,
  },
  selectionCheckIcon: {
    marginTop: 1,
  },
  recipientNameText: {
    fontSize: 14.5,
    fontWeight: '800',
    flexShrink: 1,
  },
  typeChip: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  typeChipText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  defaultBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  defaultBadgeText: {
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  verifiedIcon: {
    marginRight: 2,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 5,
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderWidth: 0.5,
    borderColor: '#10B981',
  },
  verifiedBadgeText: {
    fontSize: 8.5,
    fontWeight: '900',
    color: '#10B981',
    letterSpacing: 0.3,
  },
  addressLineText: {
    fontSize: 12.5,
    lineHeight: 17.5,
    fontWeight: '500',
  },
  cardFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  phoneIcon: {
    marginRight: 4,
  },
  phoneText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  editPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 8,
    borderWidth: 1,
  },
  editPillIcon: {
    marginRight: 4,
  },
  editPillText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  emptyAddressBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
  },
  emptyIconCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 12.5,
    textAlign: 'center',
    lineHeight: 18,
  },
});

export default LocationPickerModal;
