import React, { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { AppHeader, EmptyState, Skeleton, useStatusModal } from '../../../components';
import { useLocation } from '../../location';
import { useTheme } from '../../../theme';
import { useAddress } from '../context/AddressContext';
import { SavedAddress } from '../types/address';

interface AddressListScreenProps {
  onBack: () => void;
  onNavigateToAddAddress: () => void;
  onNavigateToEditAddress: (address: SavedAddress) => void;
  onSelectAndReturn?: (address: SavedAddress) => void;
}

export const AddressListScreen: React.FC<AddressListScreenProps> = ({
  onBack,
  onNavigateToAddAddress,
  onNavigateToEditAddress,
  onSelectAndReturn,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, borderRadius, isDark } = useTheme();
  const {
    addresses,
    selectedAddress,
    loading,
    deleteAddress,
    selectAddress,
    refreshAddresses,
  } = useAddress();
  const { setManualLocation } = useLocation();
  const { showStatusModal } = useStatusModal();
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const syncLocationWithAddress = (address: SavedAddress | null) => {
    if (!address) {
      setManualLocation('', '', {
        houseNumber: '',
        street: '',
        locality: '',
        city: '',
        state: '',
        postalCode: '',
        country: '',
        isLiveGps: false,
      });
      return;
    }

    const shortAddr = `${address.flatNo ? address.flatNo + ', ' : ''}${address.streetArea}`;
    const fullAddr = `${address.flatNo ? address.flatNo + ', ' : ''}${address.streetArea}, ${address.city}, ${address.state} - ${address.pincode}`;
    const hasCoords =
      typeof address.latitude === 'number' &&
      typeof address.longitude === 'number' &&
      Number.isFinite(address.latitude) &&
      Number.isFinite(address.longitude) &&
      !(address.latitude === 0 && address.longitude === 0);

    setManualLocation(shortAddr, fullAddr, {
      houseNumber: address.flatNo || '',
      street: address.streetArea || '',
      locality: address.streetArea || address.city || '',
      city: address.city || '',
      state: address.state || '',
      postalCode: address.pincode || '',
      country: address.country || '',
      isLiveGps: false,
      ...(hasCoords
        ? {
            coordinates: {
              latitude: address.latitude as number,
              longitude: address.longitude as number,
            },
          }
        : {}),
    });
  };

  const handleSelectAddress = (address: SavedAddress) => {
    selectAddress(address.id);
    syncLocationWithAddress(address);

    if (onSelectAndReturn) {
      onSelectAndReturn(address);
    }
  };

  const handleDeletePrompt = (address: SavedAddress) => {
    if (deletingId) return;
    showStatusModal({
      type: 'confirm',
      title: 'Remove Address',
      message: `Are you sure you want to delete the address for "${address.name}"?`,
      confirmText: 'Remove',
      cancelText: 'Cancel',
      isDestructive: true,
      onConfirm: async () => {
        if (deletingId) return;
        setDeletingId(address.id);
        try {
          const remainingAfter = addresses.filter(a => String(a.id) !== String(address.id));
          const wasSelected = String(selectedAddress?.id) === String(address.id);
          await deleteAddress(address.id);

          if (wasSelected) {
            const nextAddr = remainingAfter.find(a => a.isDefault) || remainingAfter[0] || null;
            syncLocationWithAddress(nextAddr);
          }
        } catch (err: any) {
          showStatusModal({
            type: 'error',
            title: 'Could Not Delete Address',
            message:
              err?.message || 'Failed to delete this delivery address. Please try again.',
            buttonText: 'OK',
          });
        } finally {
          setDeletingId(null);
        }
      },
    });
  };

  const renderAddressCard = ({ item }: { item: SavedAddress }) => {
    const isSelected = selectedAddress?.id === item.id;
    const isDeleting = deletingId === item.id;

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
            bg: isDark ? `${colors.primary}22` : `${colors.primary}12`,
          };

    const editBtnBg = isDark ? `${colors.primary}20` : '#F0FDF4';
    const editBtnBorder = isDark ? `${colors.primary}38` : '#BBF7D0';
    const deleteColor = isDark ? '#F87171' : '#DC2626';
    const deleteBtnBg = isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEF2F2';
    const deleteBtnBorder = isDark ? 'rgba(239, 68, 68, 0.32)' : '#FECACA';
    const addressBoxBg = isDark ? colors.surfaceVariant : '#F8FAFC';

    const streetLine = [item.flatNo, item.streetArea].filter(Boolean).join(', ');
    const regionLine = [item.city, item.state].filter(Boolean).join(', ');
    const formattedRegion = item.pincode
      ? `${regionLine}${regionLine ? ' - ' : ''}${item.pincode}`
      : regionLine;

    return (
      <TouchableOpacity
        activeOpacity={0.86}
        onPress={() => handleSelectAddress(item)}
        style={[
          styles.addressCard,
          isSelected ? styles.addressCardSelected : styles.addressCardUnselected,
          {
            backgroundColor: colors.surface,
            borderColor: isSelected ? colors.primary : colors.border,
            borderRadius: borderRadius.xl || 18,
          },
        ]}
      >
        {/* Card Header: Category Icon Tile + Personal Name/Phone + Type/Default Chips */}
        <View style={styles.cardHeaderRow}>
          <View style={styles.cardHeaderLeft}>
            <View style={[styles.categoryIconTile, { backgroundColor: categoryMeta.bg }]}>
              <Ionicons name={categoryMeta.icon} size={19} color={categoryMeta.tint} />
            </View>

            <View style={styles.namePhoneCol}>
              <View style={styles.nameBadgeRow}>
                <Text
                  numberOfLines={1}
                  style={[styles.receiverName, { color: colors.textPrimary }]}
                >
                  {item.name}
                </Text>

                <View style={[styles.typeChip, { backgroundColor: categoryMeta.bg }]}>
                  <Text style={[styles.typeChipText, { color: categoryMeta.tint }]}>
                    {item.type}
                  </Text>
                </View>

                {item.isDefault ? (
                  <View style={[styles.defaultPill, { backgroundColor: colors.secondary }]}>
                    <Text style={[styles.defaultPillText, { color: colors.onSecondary }]}>
                      DEFAULT
                    </Text>
                  </View>
                ) : null}
              </View>

              {item.phone ? (
                <View style={styles.phoneRow}>
                  <Ionicons
                    name="call-outline"
                    size={12}
                    color={colors.textTertiary}
                    style={styles.smallIconGap}
                  />
                  <Text style={[styles.receiverPhone, { color: colors.textSecondary }]}>
                    {item.phone}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {/* Personal Address Text Body */}
        <View style={[styles.addressBodyBox, { backgroundColor: addressBoxBg }]}>
          {streetLine ? (
            <Text style={[styles.addressPrimaryLine, { color: colors.textPrimary }]}>
              {streetLine}
              {item.landmark ? `, Landmark: ${item.landmark}` : ''}
            </Text>
          ) : null}
          {formattedRegion ? (
            <Text style={[styles.addressSecondaryLine, { color: colors.textSecondary }]}>
              {formattedRegion}
            </Text>
          ) : null}
        </View>

        {/* Footer Actions: Sleek Edit & Delete Pill Buttons */}
        <View style={[styles.cardFooterRow, { borderTopColor: colors.divider }]}>
          <View style={styles.footerSpacer}>
            {isSelected ? (
              <View style={styles.activeDotRow}>
                <View style={[styles.activeDot, { backgroundColor: colors.primary }]} />
                <Text style={[styles.activeLabel, { color: colors.primary }]}>
                  Selected
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.actionButtonsBox}>
            <TouchableOpacity
              onPress={() => onNavigateToEditAddress(item)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${item.name} address`}
              style={[
                styles.modernActionBtn,
                { backgroundColor: editBtnBg, borderColor: editBtnBorder },
              ]}
            >
              <Ionicons
                name="create-outline"
                size={15}
                color={colors.primary}
                style={styles.actionBtnIcon}
              />
              <Text style={[styles.modernActionText, { color: colors.primary }]}>
                Edit
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => handleDeletePrompt(item)}
              disabled={isDeleting}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Delete ${item.name} address`}
              style={[
                styles.modernActionBtn,
                isDeleting ? styles.opacityMuted : styles.opacityFull,
                { backgroundColor: deleteBtnBg, borderColor: deleteBtnBorder },
              ]}
            >
              {isDeleting ? (
                <ActivityIndicator
                  size="small"
                  color={deleteColor}
                  style={styles.actionBtnIcon}
                />
              ) : (
                <Ionicons
                  name="trash-outline"
                  size={15}
                  color={deleteColor}
                  style={styles.actionBtnIcon}
                />
              )}
              <Text style={[styles.modernActionText, { color: deleteColor }]}>
                {isDeleting ? 'Deleting' : 'Delete'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  const isMaxLimitReached = addresses.length >= 5;
  const addBarBg = isMaxLimitReached
    ? colors.surfaceVariant
    : isDark
    ? `${colors.primary}18`
    : '#F0FDF4';
  const addBarBorder = isMaxLimitReached ? colors.border : `${colors.primary}45`;
  const addChevronBg = isDark ? `${colors.primary}25` : '#DCFCE7';

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title="My Addresses" onBack={onBack} />

      {/* Top Add New Delivery Address Card (Single crisp icon, zero duplicate '+') */}
      <View
        style={[
          styles.topAddContainer,
          { backgroundColor: colors.surface, borderBottomColor: colors.divider },
        ]}
      >
        <TouchableOpacity
          activeOpacity={0.85}
          disabled={isMaxLimitReached}
          onPress={onNavigateToAddAddress}
          style={[
            styles.addNewAddressBar,
            isMaxLimitReached ? styles.opacityMuted : styles.opacityFull,
            {
              backgroundColor: addBarBg,
              borderColor: addBarBorder,
              borderRadius: borderRadius.xl || 16,
            },
          ]}
        >
          <View
            style={[
              styles.plusCircle,
              {
                backgroundColor: isMaxLimitReached ? colors.textTertiary : colors.primary,
              },
            ]}
          >
            <Ionicons
              name={isMaxLimitReached ? 'lock-closed-outline' : 'add'}
              size={20}
              color={colors.onPrimary}
            />
          </View>

          <View style={styles.flexOne}>
            <Text
              style={[
                styles.addNewAddressTitle,
                { color: isMaxLimitReached ? colors.textSecondary : colors.primary },
              ]}
            >
              {isMaxLimitReached ? 'Maximum Addresses Reached' : 'Add New Delivery Address'}
            </Text>
            <Text style={[styles.addNewAddressSubtitle, { color: colors.textSecondary }]}>
              {isMaxLimitReached
                ? 'Limit 5 of 5 saved • Delete an address to add another'
                : `Save home, work or family addresses (${addresses.length}/5)`}
            </Text>
          </View>

          {!isMaxLimitReached ? (
            <View style={[styles.addChevronWrap, { backgroundColor: addChevronBg }]}>
              <Ionicons name="chevron-forward" size={16} color={colors.primary} />
            </View>
          ) : null}
        </TouchableOpacity>
      </View>

      {/* Loading Skeleton / Addresses List / Empty State */}
      {loading ? (
        <View style={styles.skeletonList}>
          {[1, 2, 3].map(i => (
            <View
              key={i}
              style={[
                styles.addressCard,
                styles.skeletonCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  borderRadius: borderRadius.xl,
                },
              ]}
            >
              <View style={styles.skeletonCardHeader}>
                <Skeleton width={120} height={18} borderRadius={6} />
                <Skeleton width={60} height={18} borderRadius={10} />
              </View>
              <Skeleton width="85%" height={14} borderRadius={4} style={styles.skeletonLine1} />
              <Skeleton width="60%" height={14} borderRadius={4} style={styles.skeletonLine2} />
              <Skeleton width="100%" height={38} borderRadius={8} />
            </View>
          ))}
        </View>
      ) : addresses.length === 0 ? (
        <EmptyState
          iconName="location-outline"
          badgeIcon="add"
          title="No Saved Addresses"
          description="You haven't added any delivery addresses yet. Add your home or work address for quick 1-tap checkout."
          actionLabel="Add New Address"
          onAction={onNavigateToAddAddress}
        />
      ) : (
        <FlatList
          data={addresses}
          keyExtractor={item => item.id}
          onRefresh={refreshAddresses}
          refreshing={loading}
          ListHeaderComponent={
            <View style={styles.listHeaderRow}>
              <Text style={[styles.listHeaderTitle, { color: colors.textTertiary }]}>
                SAVED ADDRESSES ({addresses.length}/5)
              </Text>
            </View>
          }
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(insets.bottom + 30, 40) },
          ]}
          showsVerticalScrollIndicator={false}
          renderItem={renderAddressCard}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topAddContainer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  addNewAddressBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    gap: 12,
  },
  plusCircle: {
    width: 38,
    height: 38,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  addNewAddressTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: -0.1,
  },
  addNewAddressSubtitle: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  addChevronWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  listHeaderRow: {
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  listHeaderTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  addressCard: {
    padding: 15,
    marginBottom: 14,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.06,
        shadowRadius: 10,
      },
      android: {
        elevation: 2.5,
      },
    }),
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 12,
  },
  categoryIconTile: {
    width: 42,
    height: 42,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  namePhoneCol: {
    flex: 1,
  },
  nameBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  receiverName: {
    fontSize: 15.5,
    fontWeight: '800',
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
  },
  receiverPhone: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  typeChip: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  typeChipText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  defaultPill: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  defaultPillText: {
    fontSize: 9.5,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  addressBodyBox: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  addressPrimaryLine: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '600',
  },
  addressSecondaryLine: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '500',
    marginTop: 2,
  },
  cardFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 11,
    borderTopWidth: 1,
  },
  footerSpacer: {
    flex: 1,
    justifyContent: 'center',
  },
  activeDotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  activeDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  activeLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  actionButtonsBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modernActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 36,
    paddingHorizontal: 13,
    borderRadius: 10,
    borderWidth: 1,
  },
  actionBtnIcon: {
    marginRight: 5,
  },
  modernActionText: {
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  addressCardSelected: {
    borderWidth: 1.5,
  },
  addressCardUnselected: {
    borderWidth: 1,
  },
  smallIconGap: {
    marginRight: 4,
  },
  opacityMuted: {
    opacity: 0.65,
  },
  opacityFull: {
    opacity: 1,
  },
  flexOne: {
    flex: 1,
  },
  skeletonList: {
    padding: 16,
  },
  skeletonCard: {
    padding: 16,
    marginBottom: 14,
  },
  skeletonCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  skeletonLine1: {
    marginBottom: 6,
  },
  skeletonLine2: {
    marginBottom: 14,
  },
});
