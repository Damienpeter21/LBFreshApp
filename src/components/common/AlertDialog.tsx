// src/components/common/AlertDialog.tsx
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
  TouchableWithoutFeedback,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useTheme } from '../../theme';

export type AlertDialogType = 'success' | 'error' | 'reject' | 'warning' | 'info' | 'confirm';

export interface AlertDialogOptions {
  type?: AlertDialogType;
  title: string;
  message: string;
  badgeText?: string;
  buttonText?: string;
  confirmText?: string;
  cancelText?: string;
  isDestructive?: boolean;
  onConfirm?: () => void | Promise<void>;
  onCancel?: () => void;
  iconName?: string;
  closeOnBackdrop?: boolean;
  showCloseButton?: boolean;
}

interface AlertDialogProps {
  visible: boolean;
  options: AlertDialogOptions | null;
  onClose: () => void;
  dialogKey?: number;
}

export const AlertDialog: React.FC<AlertDialogProps> = ({
  visible,
  options,
  onClose,
  dialogKey = 0,
}) => {
  const { colors, borderRadius, isDark } = useTheme();
  const { width, height } = useWindowDimensions();

  const backdropAnim = useRef(new Animated.Value(0)).current;
  const cardScaleAnim = useRef(new Animated.Value(0.9)).current;
  const cardTranslateAnim = useRef(new Animated.Value(16)).current;
  const iconScaleAnim = useRef(new Animated.Value(0.75)).current;
  const actionLockRef = useRef(false);

  useEffect(() => {
    if (visible && options) {
      actionLockRef.current = false;
      backdropAnim.setValue(0);
      cardScaleAnim.setValue(0.9);
      cardTranslateAnim.setValue(16);
      iconScaleAnim.setValue(0.75);

      Animated.parallel([
        Animated.timing(backdropAnim, {
          toValue: 1,
          duration: 180,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.spring(cardScaleAnim, {
          toValue: 1,
          friction: 8,
          tension: 115,
          useNativeDriver: true,
        }),
        Animated.spring(cardTranslateAnim, {
          toValue: 0,
          friction: 8,
          tension: 115,
          useNativeDriver: true,
        }),
        Animated.sequence([
          Animated.delay(50),
          Animated.spring(iconScaleAnim, {
            toValue: 1,
            friction: 6,
            tension: 140,
            useNativeDriver: true,
          }),
        ]),
      ]).start();
    }
  }, [visible, options, dialogKey, backdropAnim, cardScaleAnim, cardTranslateAnim, iconScaleAnim]);

  if (!visible || !options) return null;

  const rawType = options.type || 'info';
  const type: 'success' | 'error' | 'warning' | 'info' | 'confirm' =
    rawType === 'reject' ? 'error' : rawType;
  const isConfirm = type === 'confirm' || Boolean(options.cancelText);
  const allowBackdropClose = options.closeOnBackdrop !== false;

  const getVisualMeta = () => {
    switch (type) {
      case 'success':
        return {
          icon: 'checkmark-circle' as const,
          iconColor: isDark ? '#4ADE80' : '#16A34A',
          ringBg: isDark ? 'rgba(74, 222, 128, 0.14)' : '#ECFDF5',
          ringBorder: isDark ? 'rgba(74, 222, 128, 0.28)' : '#BBF7D0',
          innerBg: isDark ? 'rgba(34, 197, 94, 0.22)' : '#DCFCE7',
          accentColor: isDark ? '#4ADE80' : '#16A34A',
          btnColor: colors.primary,
          btnTextColor: colors.onPrimary,
          badgeBg: isDark ? 'rgba(34, 197, 94, 0.18)' : '#DCFCE7',
          badgeColor: isDark ? '#86EFAC' : '#15803D',
        };
      case 'error':
        return {
          icon: 'close-circle' as const,
          iconColor: isDark ? '#F87171' : '#DC2626',
          ringBg: isDark ? 'rgba(248, 113, 113, 0.14)' : '#FEF2F2',
          ringBorder: isDark ? 'rgba(248, 113, 113, 0.28)' : '#FECACA',
          innerBg: isDark ? 'rgba(239, 68, 68, 0.22)' : '#FEE2E2',
          accentColor: isDark ? '#F87171' : '#DC2626',
          btnColor: '#DC2626',
          btnTextColor: '#FFFFFF',
          badgeBg: isDark ? 'rgba(239, 68, 68, 0.18)' : '#FEE2E2',
          badgeColor: isDark ? '#FCA5A5' : '#B91C1C',
        };
      case 'warning':
        return {
          icon: 'warning' as const,
          iconColor: isDark ? '#FBBF24' : '#D97706',
          ringBg: isDark ? 'rgba(251, 191, 36, 0.14)' : '#FFFBEB',
          ringBorder: isDark ? 'rgba(251, 191, 36, 0.28)' : '#FDE68A',
          innerBg: isDark ? 'rgba(245, 158, 11, 0.22)' : '#FEF3C7',
          accentColor: isDark ? '#FBBF24' : '#D97706',
          btnColor: colors.primary,
          btnTextColor: colors.onPrimary,
          badgeBg: isDark ? 'rgba(245, 158, 11, 0.18)' : '#FEF3C7',
          badgeColor: isDark ? '#FDE68A' : '#B45309',
        };
      case 'confirm':
        if (options.isDestructive) {
          return {
            icon: 'trash-outline' as const,
            iconColor: isDark ? '#F87171' : '#DC2626',
            ringBg: isDark ? 'rgba(248, 113, 113, 0.14)' : '#FEF2F2',
            ringBorder: isDark ? 'rgba(248, 113, 113, 0.28)' : '#FECACA',
            innerBg: isDark ? 'rgba(239, 68, 68, 0.22)' : '#FEE2E2',
            accentColor: isDark ? '#F87171' : '#DC2626',
            btnColor: '#DC2626',
            btnTextColor: '#FFFFFF',
            badgeBg: isDark ? 'rgba(239, 68, 68, 0.18)' : '#FEE2E2',
            badgeColor: isDark ? '#FCA5A5' : '#B91C1C',
          };
        }
        return {
          icon: 'help-circle' as const,
          iconColor: colors.primary,
          ringBg: isDark ? `${colors.primary}20` : `${colors.primary}12`,
          ringBorder: isDark ? `${colors.primary}40` : `${colors.primary}28`,
          innerBg: isDark ? `${colors.primary}30` : `${colors.primary}1D`,
          accentColor: colors.primary,
          btnColor: colors.primary,
          btnTextColor: colors.onPrimary,
          badgeBg: isDark ? `${colors.primary}24` : `${colors.primary}16`,
          badgeColor: colors.primary,
        };
      case 'info':
      default:
        return {
          icon: 'information-circle' as const,
          iconColor: isDark ? '#60A5FA' : '#2563EB',
          ringBg: isDark ? 'rgba(96, 165, 250, 0.14)' : '#EFF6FF',
          ringBorder: isDark ? 'rgba(96, 165, 250, 0.28)' : '#BFDBFE',
          innerBg: isDark ? 'rgba(59, 130, 246, 0.22)' : '#DBEAFE',
          accentColor: isDark ? '#60A5FA' : '#2563EB',
          btnColor: colors.primary,
          btnTextColor: colors.onPrimary,
          badgeBg: isDark ? 'rgba(59, 130, 246, 0.18)' : '#DBEAFE',
          badgeColor: isDark ? '#93C5FD' : '#1D4ED8',
        };
    }
  };

  const meta = getVisualMeta();

  const handleConfirm = () => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    const cb = options.onConfirm;
    onClose();
    if (cb) {
      Promise.resolve(cb()).catch(err => {
        console.warn('[AlertDialog] onConfirm callback error:', err);
      });
    }
  };

  const handleCancel = () => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    const cb = options.onCancel;
    onClose();
    if (cb) {
      cb();
    }
  };

  const handleBackdropPress = () => {
    if (!allowBackdropClose) return;
    if (isConfirm) {
      handleCancel();
    } else {
      handleConfirm();
    }
  };

  const confirmLabel = options.confirmText || 'Confirm';
  const cancelLabel = options.cancelText || 'Cancel';
  const singleLabel = options.buttonText || 'OK';
  const shouldStackButtons = confirmLabel.length > 14 || cancelLabel.length > 14;

  const cardWidth = Math.min(width - 40, 392);
  const maxMessageHeight = Math.max(height * 0.36, 160);
  const cardRadius = Math.max(borderRadius.xl || 24, 24);
  const surfaceBorderColor = isDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(15, 23, 42, 0.07)';
  const backdropTint = isDark ? 'rgba(2, 6, 23, 0.78)' : 'rgba(15, 23, 42, 0.56)';
  const cancelBg = isDark ? colors.surfaceVariant : '#F8FAFC';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      hardwareAccelerated
      onRequestClose={isConfirm ? handleCancel : handleConfirm}
    >
      <TouchableWithoutFeedback onPress={handleBackdropPress}>
        <Animated.View
          style={[
            styles.backdrop,
            { backgroundColor: backdropTint, opacity: backdropAnim },
          ]}
        >
          <TouchableWithoutFeedback>
            <Animated.View
              accessibilityViewIsModal
              style={[
                styles.modalCard,
                {
                  width: cardWidth,
                  backgroundColor: colors.surface,
                  borderColor: surfaceBorderColor,
                  borderRadius: cardRadius,
                  transform: [
                    { scale: cardScaleAnim },
                    { translateY: cardTranslateAnim },
                  ],
                },
              ]}
            >
              {/* Sleek Semantic Top Accent Pill */}
              <View style={[styles.topAccentPill, { backgroundColor: meta.accentColor }]} />

              {/* Optional Close Button */}
              {options.showCloseButton ? (
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={isConfirm ? handleCancel : handleConfirm}
                  accessibilityRole="button"
                  accessibilityLabel="Close dialog"
                  hitSlop={{ top: 10, right: 10, bottom: 10, left: 10 }}
                  style={[styles.closeIconBtn, { backgroundColor: colors.surfaceVariant }]}
                >
                  <Ionicons name="close" size={16} color={colors.textSecondary} />
                </TouchableOpacity>
              ) : null}

              {/* Double-Ring Glowing Icon Halo */}
              <Animated.View
                style={[
                  styles.iconOuterRing,
                  {
                    backgroundColor: meta.ringBg,
                    borderColor: meta.ringBorder,
                    transform: [{ scale: iconScaleAnim }],
                  },
                ]}
              >
                <View style={[styles.iconInnerCircle, { backgroundColor: meta.innerBg }]}>
                  <Ionicons
                    name={options.iconName || meta.icon}
                    size={31}
                    color={meta.iconColor}
                  />
                </View>
              </Animated.View>

              {/* Optional Context Badge */}
              {options.badgeText ? (
                <View style={[styles.badgePill, { backgroundColor: meta.badgeBg }]}>
                  <Text style={[styles.badgeText, { color: meta.badgeColor }]}>
                    {options.badgeText.toUpperCase()}
                  </Text>
                </View>
              ) : null}

              {/* Title */}
              <Text
                accessibilityRole="header"
                style={[styles.title, { color: colors.textPrimary }]}
              >
                {options.title}
              </Text>

              {/* Scroll-Safe Message Container */}
              <ScrollView
                bounces={false}
                showsVerticalScrollIndicator={false}
                style={[styles.messageScroll, { maxHeight: maxMessageHeight }]}
                contentContainerStyle={styles.messageScrollContent}
              >
                <Text
                  accessibilityRole="alert"
                  style={[styles.message, { color: colors.textSecondary }]}
                >
                  {options.message}
                </Text>
              </ScrollView>

              {/* Action Buttons */}
              {isConfirm ? (
                <View
                  style={shouldStackButtons ? styles.buttonColumn : styles.buttonRow}
                >
                  {shouldStackButtons ? (
                    <>
                      <TouchableOpacity
                        activeOpacity={0.85}
                        onPress={handleConfirm}
                        accessibilityRole="button"
                        accessibilityLabel={confirmLabel}
                        style={[
                          styles.stackedPrimaryBtn,
                          { backgroundColor: meta.btnColor },
                        ]}
                      >
                        <Text style={[styles.confirmBtnText, { color: meta.btnTextColor }]}>
                          {confirmLabel}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        activeOpacity={0.75}
                        onPress={handleCancel}
                        accessibilityRole="button"
                        accessibilityLabel={cancelLabel}
                        style={[
                          styles.stackedCancelBtn,
                          {
                            backgroundColor: cancelBg,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <Text style={[styles.cancelBtnText, { color: colors.textPrimary }]}>
                          {cancelLabel}
                        </Text>
                      </TouchableOpacity>
                    </>
                  ) : (
                    <>
                      <TouchableOpacity
                        activeOpacity={0.75}
                        onPress={handleCancel}
                        accessibilityRole="button"
                        accessibilityLabel={cancelLabel}
                        style={[
                          styles.cancelBtn,
                          {
                            backgroundColor: cancelBg,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <Text
                          numberOfLines={1}
                          style={[styles.cancelBtnText, { color: colors.textPrimary }]}
                        >
                          {cancelLabel}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        activeOpacity={0.85}
                        onPress={handleConfirm}
                        accessibilityRole="button"
                        accessibilityLabel={confirmLabel}
                        style={[
                          styles.confirmBtn,
                          { backgroundColor: meta.btnColor },
                        ]}
                      >
                        <Text
                          numberOfLines={1}
                          style={[styles.confirmBtnText, { color: meta.btnTextColor }]}
                        >
                          {confirmLabel}
                        </Text>
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              ) : (
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={handleConfirm}
                  accessibilityRole="button"
                  accessibilityLabel={singleLabel}
                  style={[styles.singleBtn, { backgroundColor: meta.btnColor }]}
                >
                  <Text style={[styles.singleBtnText, { color: meta.btnTextColor }]}>
                    {singleLabel}
                  </Text>
                </TouchableOpacity>
              )}
            </Animated.View>
          </TouchableWithoutFeedback>
        </Animated.View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  modalCard: {
    paddingTop: 14,
    paddingBottom: 22,
    paddingHorizontal: 22,
    alignItems: 'center',
    borderWidth: 1,
    ...Platform.select({
      ios: {
        shadowColor: '#020617',
        shadowOffset: { width: 0, height: 16 },
        shadowOpacity: 0.24,
        shadowRadius: 28,
      },
      android: {
        elevation: 16,
      },
    }),
  },
  topAccentPill: {
    width: 40,
    height: 4,
    borderRadius: 2,
    opacity: 0.85,
    marginBottom: 18,
  },
  closeIconBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 5,
  },
  iconOuterRing: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  iconInnerCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    marginBottom: 8,
  },
  badgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  title: {
    fontSize: 19,
    lineHeight: 25,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.3,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  messageScroll: {
    width: '100%',
    marginBottom: 24,
  },
  messageScrollContent: {
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  message: {
    fontSize: 14.5,
    lineHeight: 21.5,
    fontWeight: '500',
    textAlign: 'center',
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    gap: 10,
  },
  buttonColumn: {
    width: '100%',
    gap: 10,
  },
  cancelBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  cancelBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  confirmBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 4,
  },
  confirmBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.15,
  },
  stackedPrimaryBtn: {
    width: '100%',
    height: 48,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 4,
  },
  stackedCancelBtn: {
    width: '100%',
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  singleBtn: {
    width: '100%',
    height: 50,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 4,
  },
  singleBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.25,
  },
});
