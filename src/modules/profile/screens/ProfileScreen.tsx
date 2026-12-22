import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import DeviceInfo from 'react-native-device-info';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { AppHeader, Skeleton, useStatusModal } from '../../../components';
import { useLocation } from '../../location';
import { IMAGES } from '../../../assets';
import { useTheme } from '../../../theme';
import { useAuth } from '../../auth';
import { useOrders } from '../../orders';
import { useWishlist } from '../../products/context/WishlistContext';
import { useAddress } from '../context/AddressContext';
import { CustomerService } from '../services/customerService';

interface ProfileScreenProps {
  onBack: () => void;
  onNavigateToLogin: () => void;
  onNavigateToOrders: () => void;
  onNavigateToSavedAddresses: () => void;
  onNavigateToWishlist: () => void;
  onNavigateToEditProfile?: () => void;
  onNavigateToNotifications?: () => void;
  onNavigateToHelpAndLegal?: (initialTab?: 'support' | 'terms' | 'privacy') => void;
}

interface AccountMenuRowProps {
  icon: string;
  iconColor: string;
  iconBgColor: string;
  title: string;
  subtitle: string;
  badgeCount?: number;
  badgeColor?: string;
  onPress?: () => void;
  rightElement?: React.ReactNode;
  isLast?: boolean;
  dividerColor: string;
  titleColor: string;
  subtitleColor: string;
  badgeBgColor: string;
  chevronColor: string;
  iconContainerRadius: number;
}

const AccountMenuRow: React.FC<AccountMenuRowProps> = ({
  icon,
  iconColor,
  iconBgColor,
  title,
  subtitle,
  badgeCount,
  badgeColor,
  onPress,
  rightElement,
  isLast = false,
  dividerColor,
  titleColor,
  subtitleColor,
  badgeBgColor,
  chevronColor,
  iconContainerRadius,
}) => {
  const rowContent = (
    <>
      <View style={styles.menuLeft}>
        <View
          style={[
            styles.iconBox,
            {
              backgroundColor: iconBgColor,
              borderRadius: iconContainerRadius,
            },
          ]}
        >
          <Ionicons name={icon} size={19} color={iconColor} />
        </View>
        <View style={styles.menuTextContainer}>
          <Text style={[styles.menuTitle, { color: titleColor }]} numberOfLines={1}>
            {title}
          </Text>
          <Text style={[styles.menuSub, { color: subtitleColor }]} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
      </View>

      {rightElement ?? (
        <View style={styles.menuRight}>
          {typeof badgeCount === 'number' && (
            <View style={[styles.countBadge, { backgroundColor: badgeBgColor }]}>
              <Text style={[styles.countBadgeText, { color: badgeColor || iconColor }]}>
                {badgeCount}
              </Text>
            </View>
          )}
          <Ionicons name="chevron-forward" size={17} color={chevronColor} />
        </View>
      )}
    </>
  );

  const rowStyle = [
    styles.menuItem,
    !isLast && [styles.menuItemDivider, { borderBottomColor: dividerColor }],
  ];

  if (!onPress) {
    return <View style={rowStyle}>{rowContent}</View>;
  }

  return (
    <TouchableOpacity
      style={rowStyle}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${subtitle}`}
    >
      {rowContent}
    </TouchableOpacity>
  );
};

function getInitials(name?: string): string {
  if (!name?.trim()) return '';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  onBack,
  onNavigateToLogin,
  onNavigateToOrders,
  onNavigateToSavedAddresses,
  onNavigateToWishlist,
  onNavigateToEditProfile,
  onNavigateToNotifications,
  onNavigateToHelpAndLegal,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, borderRadius, isDark, toggleTheme } = useTheme();
  const { user, isAuthenticated, logout, updateUser } = useAuth();
  const { location } = useLocation();
  const { addresses, refreshAddresses } = useAddress();
  const { wishlistCount } = useWishlist();
  const { orders, refreshOrders, loading: ordersLoading } = useOrders();
  const { showStatusModal } = useStatusModal();

  const [refreshing, setRefreshing] = useState(false);
  const updateUserRef = useRef(updateUser);
  updateUserRef.current = updateUser;

  const appVersionLabel = useMemo(() => {
    try {
      const version = DeviceInfo.getVersion() || '1.0.0';
      const build = DeviceInfo.getBuildNumber();
      return build ? `Version ${version} (Build ${build})` : `Version ${version}`;
    } catch {
      return 'Version 1.0.0';
    }
  }, []);

  const syncUserProfile = useCallback(async () => {
    if (!isAuthenticated || !user?.id) return;
    try {
      const res = await CustomerService.getUserProfile(user.id);
      const profile = Array.isArray(res?.result)
        ? res.result[0]
        : Array.isArray(res)
        ? res[0]
        : res?.result;

      if (profile) {
        const pId = Array.isArray(profile.partner_id)
          ? profile.partner_id[0]
          : profile.partner_id || undefined;

        updateUserRef.current({
          ...(profile.name ? { name: profile.name } : {}),
          ...(profile.phone ? { phone: String(profile.phone) } : {}),
          ...(profile.email ? { email: profile.email } : {}),
          ...(pId ? { partnerId: pId } : {}),
        });
      }
    } catch (err) {
      console.warn('Profile live sync warning:', err);
    }
  }, [isAuthenticated, user?.id]);

  // Refresh live order count and saved addresses whenever screen gains focus
  useFocusEffect(
    useCallback(() => {
      if (isAuthenticated && (user?.partnerId || user?.id)) {
        refreshOrders();
        refreshAddresses();
      }
    }, [isAuthenticated, user?.partnerId, user?.id, refreshOrders, refreshAddresses])
  );

  // Synchronize live user profile from Odoo on mount / user switch
  useEffect(() => {
    syncUserProfile();
  }, [syncUserProfile]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      if (isAuthenticated) {
        await Promise.allSettled([
          syncUserProfile(),
          refreshOrders(),
          refreshAddresses(),
        ]);
      }
    } finally {
      setRefreshing(false);
    }
  }, [isAuthenticated, syncUserProfile, refreshOrders, refreshAddresses]);

  const navigateAuthenticated = (action: () => void) => {
    if (isAuthenticated) {
      action();
    } else {
      onNavigateToLogin();
    }
  };

  const handleLogout = () => {
    showStatusModal({
      type: 'confirm',
      title: 'Log Out',
      message: 'Are you sure you want to log out of your LBFresh account?',
      confirmText: 'Log Out',
      cancelText: 'Cancel',
      isDestructive: true,
      onConfirm: logout,
    });
  };

  const handleFeatureNotice = (title: string) => {
    showStatusModal({
      type: 'info',
      title,
      message: 'Please review our official Terms & Conditions for full details and policies.',
      buttonText: 'OK',
    });
  };

  const addressSubtitle = useMemo(() => {
    if (!isAuthenticated) return 'Sign in to view saved delivery addresses';
    if (addresses.length === 0) return 'No saved address • Tap to add one';
    const def = addresses.find(a => a.isDefault) || addresses[0];
    const summary = def
      ? [def.flatNo, def.streetArea, def.city].filter(Boolean).join(', ')
      : location.shortAddress;
    return `${addresses.length} saved • ${summary}`;
  }, [isAuthenticated, addresses, location.shortAddress]);

  const statCards = [
    {
      key: 'orders',
      label: 'Orders',
      icon: 'bag-handle',
      iconColor: colors.primary,
      iconBg: colors.surfaceVariant,
      value: isAuthenticated ? orders.length : 0,
      loading: isAuthenticated && ordersLoading && orders.length === 0,
      onPress: () => navigateAuthenticated(onNavigateToOrders),
    },
    {
      key: 'wishlist',
      label: 'Wishlist',
      icon: 'heart',
      iconColor: colors.error,
      iconBg: colors.errorContainer,
      value: isAuthenticated ? wishlistCount : 0,
      loading: false,
      onPress: () => navigateAuthenticated(onNavigateToWishlist),
    },
    {
      key: 'addresses',
      label: 'Addresses',
      icon: 'location',
      iconColor: colors.primary,
      iconBg: colors.surfaceVariant,
      value: isAuthenticated ? addresses.length : 0,
      loading: false,
      onPress: () => navigateAuthenticated(onNavigateToSavedAddresses),
    },
  ];

  const userInitials = getInitials(user?.name);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppHeader title="My Account" onBack={onBack} />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 32, 40) },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
      >
        {/* Profile Hero Card */}
        <View
          style={[
            styles.heroCard,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: borderRadius.xl,
            },
          ]}
        >
          {isAuthenticated ? (
            <View style={styles.heroTopRow}>
              <View style={[styles.avatarHalo, { borderColor: colors.surfaceVariant }]}>
                <View style={[styles.avatarCircle, { backgroundColor: colors.primary }]}>
                  {userInitials ? (
                    <Text style={[styles.avatarInitial, { color: colors.onPrimary }]}>
                      {userInitials}
                    </Text>
                  ) : (
                    <Ionicons name="person" size={26} color={colors.onPrimary} />
                  )}
                </View>
              </View>

              <View style={styles.heroTextContainer}>
                <View style={styles.heroNameRow}>
                  <Text style={[styles.userName, { color: colors.textPrimary }]} numberOfLines={1}>
                    {user?.name || 'LBFresh Customer'}
                  </Text>
                  {onNavigateToEditProfile && (
                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={onNavigateToEditProfile}
                      accessibilityRole="button"
                      accessibilityLabel="Edit profile"
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                      style={[
                        styles.editBadgeBtn,
                        {
                          backgroundColor: colors.surfaceVariant,
                          borderColor: colors.border,
                          borderRadius: borderRadius.full,
                        },
                      ]}
                    >
                      <Ionicons name="create-outline" size={13} color={colors.primary} style={styles.inlineIcon} />
                      <Text style={[styles.editBadgeText, { color: colors.primary }]}>Edit</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {!!user?.email && (
                  <View style={styles.metaRow}>
                    <Ionicons name="mail-outline" size={13} color={colors.textSecondary} style={styles.inlineIcon} />
                    <Text style={[styles.userMetaText, { color: colors.textSecondary }]} numberOfLines={1}>
                      {user.email}
                    </Text>
                  </View>
                )}

                {!!user?.phone && (
                  <View style={styles.metaRow}>
                    <Ionicons name="call-outline" size={13} color={colors.textSecondary} style={styles.inlineIcon} />
                    <Text style={[styles.userMetaText, { color: colors.textSecondary }]} numberOfLines={1}>
                      {user.phone}
                    </Text>
                  </View>
                )}

                <View
                  style={[
                    styles.clubBadge,
                    {
                      backgroundColor: colors.surfaceVariant,
                      borderColor: colors.secondary,
                    },
                  ]}
                >
                  <Ionicons name="shield-checkmark" size={12} color={colors.primary} style={styles.inlineIcon} />
                  <Text style={[styles.clubBadgeText, { color: colors.primary }]}>
                    Verified LBFresh Member
                  </Text>
                </View>
              </View>
            </View>
          ) : (
            <View>
              <View style={styles.heroTopRow}>
                <View style={[styles.avatarHalo, { borderColor: colors.border }]}>
                  <View style={[styles.avatarCircle, { backgroundColor: colors.surfaceVariant }]}>
                    <Ionicons name="person-outline" size={26} color={colors.primary} />
                  </View>
                </View>

                <View style={styles.heroTextContainer}>
                  <Text style={[styles.userName, { color: colors.textPrimary }]}>
                    Welcome to LBFresh
                  </Text>
                  <Text style={[styles.guestSubtitle, { color: colors.textSecondary }]}>
                    Sign in to track live deliveries, save addresses, manage wishlist & get alerts
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                activeOpacity={0.85}
                onPress={onNavigateToLogin}
                accessibilityRole="button"
                accessibilityLabel="Sign in or create an account"
                style={[
                  styles.signInPrimaryBtn,
                  {
                    backgroundColor: colors.primary,
                    borderRadius: borderRadius.lg,
                  },
                ]}
              >
                <Text style={[styles.signInPrimaryBtnText, { color: colors.onPrimary }]}>
                  Sign In or Create Account
                </Text>
                <Ionicons name="arrow-forward" size={17} color={colors.onPrimary} />
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* 3-Tile Bento Quick Actions (Orders, Wishlist, Addresses) */}
        <View style={styles.statsRow}>
          {statCards.map(stat => (
            <TouchableOpacity
              key={stat.key}
              style={[
                styles.statCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  borderRadius: borderRadius.xl,
                },
              ]}
              onPress={stat.onPress}
              activeOpacity={0.78}
              accessibilityRole="button"
              accessibilityLabel={`${stat.label}, ${stat.value}`}
            >
              <View
                style={[
                  styles.statIconBox,
                  {
                    backgroundColor: stat.iconBg,
                    borderRadius: borderRadius.md,
                  },
                ]}
              >
                <Ionicons name={stat.icon} size={19} color={stat.iconColor} />
              </View>
              {stat.loading ? (
                <Skeleton width={32} height={22} borderRadius={6} style={styles.statSkeleton} />
              ) : (
                <Text style={[styles.statValue, { color: colors.textPrimary }]}>
                  {stat.value}
                </Text>
              )}
              <Text style={[styles.statLabel, { color: colors.textSecondary }]} numberOfLines={1}>
                {stat.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Section 1: Account & Activity */}
        <Text style={[styles.groupHeader, { color: colors.textSecondary }]}>
          ACCOUNT & ACTIVITY
        </Text>
        <View
          style={[
            styles.menuGroup,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: borderRadius.xl,
            },
          ]}
        >
          <AccountMenuRow
            icon="receipt-outline"
            iconColor={colors.primary}
            iconBgColor={colors.surfaceVariant}
            title="My Orders"
            subtitle={
              !isAuthenticated
                ? 'Sign in to view your orders'
                : 'Track live orders, deliveries & invoices'
            }
            badgeCount={isAuthenticated ? orders.length : 0}
            badgeColor={colors.primary}
            onPress={() => navigateAuthenticated(onNavigateToOrders)}
            dividerColor={colors.divider}
            titleColor={colors.textPrimary}
            subtitleColor={colors.textSecondary}
            badgeBgColor={colors.surfaceVariant}
            chevronColor={colors.textTertiary}
            iconContainerRadius={borderRadius.md}
          />

          <AccountMenuRow
            icon="heart-outline"
            iconColor={colors.error}
            iconBgColor={colors.errorContainer}
            title="My Wishlist"
            subtitle={
              !isAuthenticated
                ? 'Sign in to view your wishlist'
                : 'Saved favorite fresh items'
            }
            badgeCount={isAuthenticated ? wishlistCount : 0}
            badgeColor={colors.error}
            onPress={() => navigateAuthenticated(onNavigateToWishlist)}
            dividerColor={colors.divider}
            titleColor={colors.textPrimary}
            subtitleColor={colors.textSecondary}
            badgeBgColor={colors.errorContainer}
            chevronColor={colors.textTertiary}
            iconContainerRadius={borderRadius.md}
          />

          <AccountMenuRow
            icon="navigate-outline"
            iconColor={colors.primary}
            iconBgColor={colors.surfaceVariant}
            title="Delivery Addresses"
            subtitle={addressSubtitle}
            badgeCount={isAuthenticated ? addresses.length : 0}
            badgeColor={colors.primary}
            onPress={() => navigateAuthenticated(onNavigateToSavedAddresses)}
            isLast
            dividerColor={colors.divider}
            titleColor={colors.textPrimary}
            subtitleColor={colors.textSecondary}
            badgeBgColor={colors.surfaceVariant}
            chevronColor={colors.textTertiary}
            iconContainerRadius={borderRadius.md}
          />
        </View>

        {/* Section 2: Preferences & Support */}
        <Text style={[styles.groupHeader, { color: colors.textSecondary }]}>
          PREFERENCES & SUPPORT
        </Text>
        <View
          style={[
            styles.menuGroup,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: borderRadius.xl,
            },
          ]}
        >
          {onNavigateToNotifications && (
            <AccountMenuRow
              icon="notifications-outline"
              iconColor={colors.info}
              iconBgColor={colors.infoContainer}
              title="Notifications"
              subtitle={
                !isAuthenticated
                  ? 'Sign in to view notifications & alerts'
                  : 'Order alerts, delivery updates & offers'
              }
              onPress={() => navigateAuthenticated(onNavigateToNotifications)}
              dividerColor={colors.divider}
              titleColor={colors.textPrimary}
              subtitleColor={colors.textSecondary}
              badgeBgColor={colors.surfaceVariant}
              chevronColor={colors.textTertiary}
              iconContainerRadius={borderRadius.md}
            />
          )}

          <AccountMenuRow
            icon={isDark ? 'moon' : 'sunny'}
            iconColor={colors.primary}
            iconBgColor={colors.surfaceVariant}
            title="Appearance"
            subtitle={isDark ? 'Dark mode enabled' : 'Light mode enabled'}
            dividerColor={colors.divider}
            titleColor={colors.textPrimary}
            subtitleColor={colors.textSecondary}
            badgeBgColor={colors.surfaceVariant}
            chevronColor={colors.textTertiary}
            iconContainerRadius={borderRadius.md}
            rightElement={
              <Switch
                value={isDark}
                onValueChange={toggleTheme}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.surface}
                accessibilityRole="switch"
                accessibilityLabel="Toggle dark mode"
                accessibilityState={{ checked: isDark }}
              />
            }
          />

          <AccountMenuRow
            icon="document-text-outline"
            iconColor={colors.primary}
            iconBgColor={colors.surfaceVariant}
            title="Terms & Conditions"
            subtitle="Official service policies & customer guidelines"
            onPress={() => {
              if (onNavigateToHelpAndLegal) {
                onNavigateToHelpAndLegal('terms');
              } else {
                handleFeatureNotice('Terms & Conditions');
              }
            }}
            isLast
            dividerColor={colors.divider}
            titleColor={colors.textPrimary}
            subtitleColor={colors.textSecondary}
            badgeBgColor={colors.surfaceVariant}
            chevronColor={colors.textTertiary}
            iconContainerRadius={borderRadius.md}
          />
        </View>

        {/* Log Out Action */}
        {isAuthenticated && (
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={handleLogout}
            accessibilityRole="button"
            accessibilityLabel="Log out of your account"
            style={[
              styles.logoutButton,
              {
                borderColor: colors.error,
                backgroundColor: colors.card,
                borderRadius: borderRadius.xl,
              },
            ]}
          >
            <Ionicons name="log-out-outline" size={20} color={colors.error} style={styles.logoutIcon} />
            <Text style={[styles.logoutText, { color: colors.error }]}>Log Out</Text>
          </TouchableOpacity>
        )}

        {/* App Footer Info */}
        <View style={styles.appFooter}>
          <View style={[styles.footerLogoBadge, { backgroundColor: colors.primaryVariant }]}>
            <Image
              source={IMAGES.LOGO}
              style={styles.footerLogo}
              resizeMode="contain"
            />
          </View>
          <Text style={[styles.footerBrand, { color: colors.primary }]}>LBFresh</Text>
          <Text style={[styles.footerVersion, { color: colors.textTertiary }]}>
            {appVersionLabel}
          </Text>
          <Text style={[styles.footerSub, { color: colors.textTertiary }]}>
            Fresh Groceries & Daily Essentials Delivered Fast
          </Text>
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  heroCard: {
    padding: 16,
    borderWidth: 1,
    marginBottom: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarHalo: {
    width: 66,
    height: 66,
    borderRadius: 33,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  avatarCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarInitial: {
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  heroTextContainer: {
    flex: 1,
  },
  heroNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 3,
  },
  userName: {
    flex: 1,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  inlineIcon: {
    marginRight: 4,
  },
  userMetaText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '500',
  },
  guestSubtitle: {
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 4,
  },
  clubBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 8,
  },
  clubBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  signInPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 46,
    marginTop: 14,
  },
  signInPrimaryBtnText: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  editBadgeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    marginLeft: 8,
  },
  editBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 18,
  },
  statCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 8,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
    elevation: 2,
  },
  statIconBox: {
    width: 38,
    height: 38,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  statSkeleton: {
    marginVertical: 2,
  },
  statValue: {
    fontSize: 18,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    lineHeight: 22,
  },
  statLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  groupHeader: {
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.9,
    marginBottom: 8,
    marginLeft: 4,
  },
  menuGroup: {
    borderWidth: 1,
    marginBottom: 18,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
    elevation: 2,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 62,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  menuItemDivider: {
    borderBottomWidth: 1,
  },
  menuLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  menuTextContainer: {
    flex: 1,
    marginRight: 10,
  },
  iconBox: {
    width: 38,
    height: 38,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  menuTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  menuSub: {
    fontSize: 12,
    marginTop: 2,
  },
  menuRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  countBadge: {
    minWidth: 24,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    alignItems: 'center',
  },
  countBadgeText: {
    fontSize: 11.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  logoutButton: {
    flexDirection: 'row',
    height: 48,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    marginBottom: 22,
  },
  logoutIcon: {
    marginRight: 8,
  },
  logoutText: {
    fontSize: 14.5,
    fontWeight: '800',
  },
  appFooter: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  footerLogoBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 4,
    marginBottom: 6,
  },
  footerLogo: {
    width: '100%',
    height: '100%',
  },
  footerBrand: {
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  footerVersion: {
    fontSize: 11.5,
    marginTop: 3,
    textAlign: 'center',
  },
  footerSub: {
    fontSize: 11,
    marginTop: 2,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
});
