import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useTheme } from '../../../theme';

interface OtpVerificationModalProps {
  visible: boolean;
  email: string;
  phone: string;
  isLoading?: boolean;
  onClose: () => void;
  onVerify: (otpData: { emailOtp: string; whatsappOtp: string }) => Promise<void>;
  onResendOtp: () => Promise<void>;
}

const OTP_LENGTH = 6;
const RESEND_SECONDS = 60;
const OTP_SLOTS = [0, 1, 2, 3, 4, 5];
type TextInputInstance = React.ComponentRef<typeof TextInput>;

export const OtpVerificationModal: React.FC<OtpVerificationModalProps> = ({
  visible,
  email,
  phone,
  isLoading = false,
  onClose,
  onVerify,
  onResendOtp,
}) => {
  const { colors, borderRadius, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const [emailOtp, setEmailOtp] = useState('');
  const [whatsappOtp, setWhatsappOtp] = useState('');
  const [focusedField, setFocusedField] = useState<'email' | 'whatsapp' | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resendSuccessMsg, setResendSuccessMsg] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);
  const [resendCountdown, setResendCountdown] = useState(RESEND_SECONDS);

  const emailInputRef = useRef<TextInputInstance | null>(null);
  const whatsappInputRef = useRef<TextInputInstance | null>(null);
  const submitLockRef = useRef(false);
  const isMountedRef = useRef(true);

  const backdropAnim = useRef(new Animated.Value(0)).current;
  const cardScaleAnim = useRef(new Animated.Value(0.92)).current;
  const cardTranslateAnim = useRef(new Animated.Value(18)).current;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Smooth countdown timer without recreating an interval on every tick
  useEffect(() => {
    if (!visible || resendCountdown <= 0) return;
    const timer = setTimeout(() => {
      setResendCountdown(prev => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearTimeout(timer);
  }, [visible, resendCountdown]);

  // Reset form state & play entrance animation cleanly whenever modal opens
  useEffect(() => {
    if (!visible) return;
    submitLockRef.current = false;
    setEmailOtp('');
    setWhatsappOtp('');
    setFocusedField(null);
    setErrorMessage(null);
    setResendSuccessMsg(null);
    setResendCountdown(RESEND_SECONDS);

    backdropAnim.setValue(0);
    cardScaleAnim.setValue(0.92);
    cardTranslateAnim.setValue(18);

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
        tension: 110,
        useNativeDriver: true,
      }),
      Animated.spring(cardTranslateAnim, {
        toValue: 0,
        friction: 8,
        tension: 110,
        useNativeDriver: true,
      }),
    ]).start();
  }, [visible, backdropAnim, cardScaleAnim, cardTranslateAnim]);

  const handleEmailOtpChange = (text: string) => {
    const clean = text.replace(/\D/g, '').slice(0, OTP_LENGTH);
    setEmailOtp(clean);
    if (errorMessage) setErrorMessage(null);
    if (resendSuccessMsg) setResendSuccessMsg(null);
    if (clean.length === OTP_LENGTH && whatsappOtp.length < OTP_LENGTH) {
      whatsappInputRef.current?.focus();
    }
  };

  const handleWhatsappOtpChange = (text: string) => {
    const clean = text.replace(/\D/g, '').slice(0, OTP_LENGTH);
    setWhatsappOtp(clean);
    if (errorMessage) setErrorMessage(null);
    if (resendSuccessMsg) setResendSuccessMsg(null);
    if (clean.length === OTP_LENGTH && emailOtp.length === OTP_LENGTH) {
      Keyboard.dismiss();
    }
  };

  const handleVerifyPress = async () => {
    if (isLoading || submitLockRef.current) return;
    setErrorMessage(null);

    if (emailOtp.length !== OTP_LENGTH) {
      setErrorMessage('Please enter the complete 6-digit OTP sent to your Email.');
      emailInputRef.current?.focus();
      return;
    }
    if (whatsappOtp.length !== OTP_LENGTH) {
      setErrorMessage('Please enter the complete 6-digit OTP sent to your WhatsApp.');
      whatsappInputRef.current?.focus();
      return;
    }

    Keyboard.dismiss();
    submitLockRef.current = true;
    try {
      await onVerify({
        emailOtp,
        whatsappOtp,
      });
    } catch (err: any) {
      if (isMountedRef.current) {
        setErrorMessage(err?.message || 'Verification failed. Please check the OTP codes.');
      }
    } finally {
      submitLockRef.current = false;
    }
  };

  const handleResendPress = async () => {
    if (resendCountdown > 0 || isResending || isLoading) return;
    setIsResending(true);
    setErrorMessage(null);
    setResendSuccessMsg(null);
    try {
      await onResendOtp();
      if (isMountedRef.current) {
        setResendCountdown(RESEND_SECONDS);
        setResendSuccessMsg('Fresh OTP codes sent to your Email & WhatsApp.');
      }
    } catch (err: any) {
      if (isMountedRef.current) {
        setErrorMessage(err?.message || 'Failed to resend OTP. Please try again.');
      }
    } finally {
      if (isMountedRef.current) {
        setIsResending(false);
      }
    }
  };

  const renderOtpCells = (
    value: string,
    fieldKey: 'email' | 'whatsapp',
    inputRef: React.RefObject<TextInputInstance | null>,
    onChangeText: (text: string) => void,
    returnKeyType: 'next' | 'done',
    onSubmitEditing: () => void,
    accessibilityLabel: string,
  ) => {
    const isFieldFocused = focusedField === fieldKey;
    const isComplete = value.length === OTP_LENGTH;
    const activeIndex = Math.min(value.length, OTP_LENGTH - 1);

    const idleCellBg = isDark ? colors.surfaceVariant : '#F8FAFC';
    const completeCellBg = isDark ? `${colors.primary}18` : '#F0FDF4';
    const activeCellBg = isDark ? `${colors.primary}22` : '#FFFFFF';

    return (
      <Pressable
        onPress={() => inputRef.current?.focus()}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        style={styles.otpBoxesWrapper}
      >
        <View style={styles.otpBoxesRow} pointerEvents="none">
          {OTP_SLOTS.map(idx => {
            const digit = value[idx] || '';
            const isActiveSlot = isFieldFocused && idx === activeIndex;
            const hasDigit = digit.length > 0;
            const slotBg = isActiveSlot
              ? activeCellBg
              : hasDigit || isComplete
              ? completeCellBg
              : idleCellBg;
            const slotBorder = isActiveSlot
              ? colors.primary
              : hasDigit
              ? `${colors.primary}85`
              : colors.border;

            return (
              <View
                key={idx}
                style={[
                  styles.otpDigitCell,
                  isActiveSlot ? styles.otpDigitCellActive : styles.otpDigitCellIdle,
                  {
                    backgroundColor: slotBg,
                    borderColor: slotBorder,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.otpDigitText,
                    { color: hasDigit ? colors.textPrimary : colors.textTertiary },
                  ]}
                >
                  {digit || '•'}
                </Text>
              </View>
            );
          })}
        </View>

        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={onChangeText}
          onFocus={() => setFocusedField(fieldKey)}
          onBlur={() => setFocusedField(prev => (prev === fieldKey ? null : prev))}
          keyboardType="number-pad"
          maxLength={OTP_LENGTH}
          textContentType="oneTimeCode"
          autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing}
          caretHidden
          selectTextOnFocus={false}
          style={styles.hiddenOtpInput}
        />
      </Pressable>
    );
  };

  const isVerifyDisabled =
    isLoading || emailOtp.length !== OTP_LENGTH || whatsappOtp.length !== OTP_LENGTH;

  const cardWidth = Math.min(width - 32, 430);
  const maxCardHeight = Math.min(height * 0.88, 680);
  const backdropColor = isDark ? 'rgba(2, 6, 23, 0.78)' : 'rgba(15, 23, 42, 0.58)';
  const chipBg = isDark ? colors.surfaceVariant : '#F8FAFC';
  const successNoticeBg = isDark ? 'rgba(34, 197, 94, 0.14)' : '#DCFCE7';
  const successNoticeColor = isDark ? '#86EFAC' : '#15803D';
  const validateBtnBg = isVerifyDisabled ? colors.surfaceVariant : colors.primary;
  const validateBtnFg = isVerifyDisabled ? colors.textTertiary : colors.onPrimary;
  const emailCountColor = emailOtp.length === OTP_LENGTH ? '#16A34A' : colors.textTertiary;
  const whatsappCountColor = whatsappOtp.length === OTP_LENGTH ? '#16A34A' : colors.textTertiary;
  const cardRadius = Math.max(borderRadius.xl || 24, 24);
  const modalPaddingBottom = Math.max(insets.bottom > 0 ? 18 : 20, 18);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      hardwareAccelerated
      onRequestClose={isLoading ? undefined : onClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Animated.View
          style={[styles.backdrop, { backgroundColor: backdropColor, opacity: backdropAnim }]}
        />

        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.modalCard,
            {
              width: cardWidth,
              maxHeight: maxCardHeight,
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderRadius: cardRadius,
              paddingBottom: modalPaddingBottom,
              transform: [
                { scale: cardScaleAnim },
                { translateY: cardTranslateAnim },
              ],
            },
          ]}
        >
          {/* Sleek Top Accent Pill */}
          <View style={[styles.topAccentPill, { backgroundColor: colors.primary }]} />

          {/* Header Bar with Shield Icon & Close */}
          <View style={styles.topBar}>
            <View style={styles.headerIconContainer}>
              <View
                style={[
                  styles.iconOuterRing,
                  { backgroundColor: `${colors.primary}12`, borderColor: `${colors.primary}26` },
                ]}
              >
                <View style={[styles.iconCircle, { backgroundColor: `${colors.primary}22` }]}>
                  <Ionicons name="shield-checkmark" size={22} color={colors.primary} />
                </View>
              </View>

              <View style={styles.headerTexts}>
                <Text style={[styles.title, { color: colors.textPrimary }]}>
                  Verify Your Account
                </Text>
                <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                  Enter both 6-digit OTP codes sent below
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={onClose}
              disabled={isLoading}
              accessibilityRole="button"
              accessibilityLabel="Close verification modal"
              style={[styles.closeBtn, { backgroundColor: colors.surfaceVariant }]}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="close" size={18} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* Destination Summary Chips */}
            <View style={styles.destinationRow}>
              <View
                style={[
                  styles.destinationBadge,
                  { backgroundColor: chipBg, borderColor: colors.border },
                ]}
              >
                <Ionicons name="mail" size={14} color={colors.primary} style={styles.badgeIcon} />
                <Text
                  style={[styles.destinationText, { color: colors.textPrimary }]}
                  numberOfLines={1}
                >
                  {email}
                </Text>
              </View>

              <View
                style={[
                  styles.destinationBadge,
                  { backgroundColor: chipBg, borderColor: colors.border },
                ]}
              >
                <Ionicons
                  name="logo-whatsapp"
                  size={14}
                  color="#25D366"
                  style={styles.badgeIcon}
                />
                <Text
                  style={[styles.destinationText, { color: colors.textPrimary }]}
                  numberOfLines={1}
                >
                  {phone}
                </Text>
              </View>
            </View>

            {/* Email 6-Digit OTP Section */}
            <View style={styles.inputGroup}>
              <View style={styles.labelHeaderRow}>
                <View style={styles.labelRow}>
                  <Ionicons
                    name="mail-outline"
                    size={15}
                    color={colors.primary}
                    style={styles.badgeIcon}
                  />
                  <Text style={[styles.inputLabel, { color: colors.textPrimary }]}>
                    Email OTP Code
                  </Text>
                </View>

                <View style={styles.counterStatusRow}>
                  {emailOtp.length === OTP_LENGTH ? (
                    <Ionicons
                      name="checkmark-circle"
                      size={15}
                      color="#16A34A"
                      style={styles.statusCheckIcon}
                    />
                  ) : null}
                  <Text style={[styles.digitCountText, { color: emailCountColor }]}>
                    {emailOtp.length}/6
                  </Text>
                </View>
              </View>

              {renderOtpCells(
                emailOtp,
                'email',
                emailInputRef,
                handleEmailOtpChange,
                'next',
                () => whatsappInputRef.current?.focus(),
                'Enter 6-digit Email OTP code',
              )}
            </View>

            {/* WhatsApp 6-Digit OTP Section */}
            <View style={styles.inputGroup}>
              <View style={styles.labelHeaderRow}>
                <View style={styles.labelRow}>
                  <Ionicons
                    name="logo-whatsapp"
                    size={15}
                    color="#25D366"
                    style={styles.badgeIcon}
                  />
                  <Text style={[styles.inputLabel, { color: colors.textPrimary }]}>
                    WhatsApp OTP Code
                  </Text>
                </View>

                <View style={styles.counterStatusRow}>
                  {whatsappOtp.length === OTP_LENGTH ? (
                    <Ionicons
                      name="checkmark-circle"
                      size={15}
                      color="#16A34A"
                      style={styles.statusCheckIcon}
                    />
                  ) : null}
                  <Text style={[styles.digitCountText, { color: whatsappCountColor }]}>
                    {whatsappOtp.length}/6
                  </Text>
                </View>
              </View>

              {renderOtpCells(
                whatsappOtp,
                'whatsapp',
                whatsappInputRef,
                handleWhatsappOtpChange,
                'done',
                handleVerifyPress,
                'Enter 6-digit WhatsApp OTP code',
              )}
            </View>

            {/* Inline Resend Confirmation Notice */}
            {resendSuccessMsg ? (
              <View style={[styles.noticeContainer, { backgroundColor: successNoticeBg }]}>
                <Ionicons
                  name="checkmark-circle"
                  size={16}
                  color={successNoticeColor}
                  style={styles.badgeIcon}
                />
                <Text style={[styles.noticeText, { color: successNoticeColor }]}>
                  {resendSuccessMsg}
                </Text>
              </View>
            ) : null}

            {/* Error Message */}
            {errorMessage ? (
              <View style={[styles.noticeContainer, { backgroundColor: `${colors.error}14` }]}>
                <Ionicons
                  name="alert-circle"
                  size={16}
                  color={colors.error}
                  style={styles.badgeIcon}
                />
                <Text style={[styles.noticeText, { color: colors.error }]}>
                  {errorMessage}
                </Text>
              </View>
            ) : null}

            {/* Resend OTP Row */}
            <View style={styles.resendRow}>
              <Text style={[styles.resendLabel, { color: colors.textSecondary }]}>
                Didn't receive the codes?
              </Text>
              <TouchableOpacity
                onPress={handleResendPress}
                disabled={resendCountdown > 0 || isResending || isLoading}
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                {isResending ? (
                  <ActivityIndicator
                    size="small"
                    color={colors.primary}
                    style={styles.resendSpinner}
                  />
                ) : (
                  <Text
                    style={[
                      styles.resendAction,
                      resendCountdown > 0 ? styles.resendActionWaiting : styles.resendActionReady,
                      {
                        color: resendCountdown > 0 ? colors.textTertiary : colors.primary,
                      },
                    ]}
                  >
                    {resendCountdown > 0 ? `Resend in ${resendCountdown}s` : 'Resend OTP'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>

            {/* Primary Verify Button */}
            <TouchableOpacity
              style={[
                styles.validateButton,
                {
                  backgroundColor: validateBtnBg,
                  borderRadius: borderRadius.lg || 14,
                },
              ]}
              onPress={handleVerifyPress}
              disabled={isVerifyDisabled}
              accessibilityRole="button"
              accessibilityLabel="Verify and Continue"
              activeOpacity={0.85}
            >
              {isLoading ? (
                <View style={styles.btnContent}>
                  <ActivityIndicator size="small" color={colors.onPrimary} style={styles.validateIcon} />
                  <Text style={[styles.validateButtonText, { color: colors.onPrimary }]}>
                    Verifying Codes...
                  </Text>
                </View>
              ) : (
                <View style={styles.btnContent}>
                  <Ionicons
                    name="shield-checkmark-outline"
                    size={19}
                    color={validateBtnFg}
                    style={styles.validateIcon}
                  />
                  <Text style={[styles.validateButtonText, { color: validateBtnFg }]}>
                    Verify & Continue
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  modalCard: {
    paddingTop: 12,
    paddingHorizontal: 20,
    borderWidth: 1,
    ...Platform.select({
      ios: {
        shadowColor: '#020617',
        shadowOffset: { width: 0, height: 14 },
        shadowOpacity: 0.22,
        shadowRadius: 24,
      },
      android: {
        elevation: 14,
      },
    }),
  },
  topAccentPill: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    opacity: 0.85,
    marginBottom: 14,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerIconContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  iconOuterRing: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTexts: {
    flex: 1,
  },
  title: {
    fontSize: 18.5,
    fontWeight: '800',
    letterSpacing: -0.25,
    marginBottom: 2,
  },
  subtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
  },
  destinationRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 18,
  },
  destinationBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    flex: 1,
    minWidth: 135,
  },
  destinationText: {
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  inputGroup: {
    marginBottom: 16,
  },
  labelHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  counterStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusCheckIcon: {
    marginRight: 3,
  },
  digitCountText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  otpBoxesWrapper: {
    position: 'relative',
    height: 50,
    justifyContent: 'center',
  },
  otpBoxesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 7,
  },
  otpDigitCell: {
    flex: 1,
    height: 50,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  otpDigitCellActive: {
    borderWidth: 1.8,
  },
  otpDigitCellIdle: {
    borderWidth: 1.2,
  },
  otpDigitText: {
    fontSize: 19,
    fontWeight: '800',
  },
  hiddenOtpInput: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0.02,
    color: 'transparent',
    backgroundColor: 'transparent',
  },
  noticeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    marginBottom: 8,
  },
  noticeText: {
    fontSize: 12.5,
    fontWeight: '600',
    flex: 1,
    lineHeight: 17,
  },
  resendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    marginBottom: 14,
  },
  resendLabel: {
    fontSize: 13,
    fontWeight: '500',
  },
  resendAction: {
    fontSize: 13,
    marginLeft: 6,
  },
  validateButton: {
    height: 50,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
    elevation: 3,
  },
  btnContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  validateButtonText: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.25,
  },
  badgeIcon: {
    marginRight: 6,
  },
  resendSpinner: {
    marginLeft: 8,
  },
  resendActionWaiting: {
    fontWeight: '600',
  },
  resendActionReady: {
    fontWeight: '800',
  },
  validateIcon: {
    marginRight: 8,
  },
});
