import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useTheme } from '../../../theme';
import { AuthButton } from '../components/AuthButton';
import { AuthLogo } from '../components/AuthLogo';
import {
  OTP_CODE_LENGTH,
  OtpCodeInput,
  OtpTextInputInstance,
} from '../components/OtpCodeInput';
import { RecoveryEmailCard } from '../components/RecoveryEmailCard';
import { useForgotPasswordFlow } from '../context/ForgotPasswordContext';
import { AuthService } from '../services/authService';

interface ForgotPasswordOtpScreenProps {
  onRequireEmailStep: () => void;
  onChangeEmail: () => void;
  onNavigateToResetPassword: () => void;
}

const RESEND_COOLDOWN_SECONDS = 10 * 60; // 10 minutes

const formatCooldown = (totalSeconds: number): string => {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

export const ForgotPasswordOtpScreen: React.FC<ForgotPasswordOtpScreenProps> = ({
  onRequireEmailStep,
  onChangeEmail,
  onNavigateToResetPassword,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, borderRadius, isDark } = useTheme();
  const {
    email,
    canAccessOtpStep,
    otpRequestedAt,
    markOtpSent,
    markOtpVerified,
    returnToEmailStep,
  } = useForgotPasswordFlow();

  const computeRemainingCooldown = useCallback(() => {
    if (!otpRequestedAt) return RESEND_COOLDOWN_SECONDS;
    const elapsedSec = Math.floor((Date.now() - otpRequestedAt) / 1000);
    return Math.max(0, RESEND_COOLDOWN_SECONDS - elapsedSec);
  }, [otpRequestedAt]);

  const [otp, setOtp] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [resendCountdown, setResendCountdown] = useState<number>(computeRemainingCooldown);

  const otpInputRef = useRef<OtpTextInputInstance | null>(null);
  const submitLockRef = useRef(false);
  const resendLockRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    if (!canAccessOtpStep) {
      onRequireEmailStep();
    }
  }, [canAccessOtpStep, onRequireEmailStep]);

  useEffect(() => {
    setResendCountdown(computeRemainingCooldown());
  }, [computeRemainingCooldown]);

  useEffect(() => {
    if (resendCountdown <= 0) return;
    const timer = setTimeout(() => {
      setResendCountdown(computeRemainingCooldown());
    }, 1000);
    return () => clearTimeout(timer);
  }, [resendCountdown, computeRemainingCooldown]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      setErrorMessage(null);
      setResendMessage(null);
      if (!canAccessOtpStep || !email) {
        return;
      }
      const focusTimer = setTimeout(() => {
        otpInputRef.current?.focus();
      }, 180);
      return () => {
        clearTimeout(focusTimer);
        setErrorMessage(null);
        setResendMessage(null);
      };
    }, [canAccessOtpStep, email]),
  );

  if (!canAccessOtpStep || !email) {
    return null;
  }

  const handleOtpChange = (cleanOtp: string) => {
    setOtp(cleanOtp);
    if (errorMessage) setErrorMessage(null);
    if (resendMessage) setResendMessage(null);
    if (cleanOtp.length === OTP_CODE_LENGTH) {
      Keyboard.dismiss();
    }
  };

  const handleChangeEmailPress = () => {
    if (isVerifying || isResending) return;
    setOtp('');
    setErrorMessage(null);
    setResendMessage(null);
    returnToEmailStep();
    onChangeEmail();
  };

  const handleVerifyOtp = async () => {
    if (isVerifying || isResending || submitLockRef.current) return;

    setErrorMessage(null);
    setResendMessage(null);

    if (!otp.trim()) {
      setErrorMessage('Please enter the 6-digit verification code sent to your email.');
      otpInputRef.current?.focus();
      return;
    }

    if (otp.length !== OTP_CODE_LENGTH) {
      setErrorMessage('Please enter all 6 digits of your verification code.');
      otpInputRef.current?.focus();
      return;
    }

    Keyboard.dismiss();
    setIsVerifying(true);
    submitLockRef.current = true;

    try {
      const result = await AuthService.verifyForgotPasswordEmailOtp(email, otp);
      if (!isMountedRef.current) return;

      markOtpVerified(result.resetToken);
      setOtp('');
      onNavigateToResetPassword();
    } catch (err: any) {
      if (isMountedRef.current) {
        setErrorMessage(err?.message || 'Invalid or expired OTP. Please try again.');
      }
    } finally {
      submitLockRef.current = false;
      if (isMountedRef.current) {
        setIsVerifying(false);
      }
    }
  };

  const handleResendOtp = async () => {
    if (resendCountdown > 0 || isResending || isVerifying || resendLockRef.current) return;

    setErrorMessage(null);
    setResendMessage(null);
    setIsResending(true);
    resendLockRef.current = true;

    try {
      const result = await AuthService.sendForgotPasswordEmailOtp(email);
      if (!isMountedRef.current) return;

      markOtpSent(email);
      setOtp('');
      setResendCountdown(RESEND_COOLDOWN_SECONDS);
      setResendMessage(result.message || 'A fresh verification code has been sent to your email.');
      setTimeout(() => {
        otpInputRef.current?.focus();
      }, 100);
    } catch (err: any) {
      if (isMountedRef.current) {
        setErrorMessage(err?.message || 'Unable to resend verification code. Please try again.');
      }
    } finally {
      resendLockRef.current = false;
      if (isMountedRef.current) {
        setIsResending(false);
      }
    }
  };

  const successNoticeBg = isDark ? 'rgba(34, 197, 94, 0.14)' : '#DCFCE7';
  const successNoticeColor = isDark ? '#86EFAC' : '#15803D';
  const countColor = otp.length === OTP_CODE_LENGTH ? '#16A34A' : colors.textTertiary;
  const isVerifyDisabled = isVerifying || isResending || otp.length !== OTP_CODE_LENGTH;

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: Math.max(insets.top + 12, 20),
            paddingBottom: Math.max(insets.bottom + 24, 28),
          },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.responsiveWrapper}>
          {/* Top Navigation Row */}
          <View style={styles.topNavRow}>
            <TouchableOpacity
              onPress={handleChangeEmailPress}
              disabled={isVerifying || isResending}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Back to Email Entry"
              style={[
                styles.backBtn,
                { backgroundColor: colors.surfaceVariant, borderColor: colors.border },
              ]}
            >
              <Ionicons name="chevron-back" size={20} color={colors.textPrimary} />
            </TouchableOpacity>

            <View style={[styles.badgePill, { backgroundColor: colors.surfaceVariant }]}>
              <Text style={[styles.badgePillText, { color: colors.primary }]}>STEP 2 OF 3</Text>
            </View>
          </View>

          {/* Brand Logo Header */}
          <AuthLogo size="medium" tagline="Verify your email ownership" />

          {/* Heading */}
          <View style={styles.headerSection}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>Verify Your Email</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              A 6-digit verification code has been sent to your registered email address. Enter the code below to continue.
            </Text>
          </View>

          {/* Verification Card */}
          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: borderRadius.xl,
              },
            ]}
          >
            {/* Read-Only Email Card with Change Option */}
            <RecoveryEmailCard
              label="Code sent to"
              email={email}
              onChangeEmail={handleChangeEmailPress}
              disabled={isVerifying || isResending}
            />

            {/* 6-Digit OTP Input Header */}
            <View style={styles.labelHeaderRow}>
              <View style={styles.labelRow}>
                <Ionicons
                  name="keypad-outline"
                  size={15}
                  color={colors.primary}
                  style={styles.labelIcon}
                />
                <Text style={[styles.inputLabel, { color: colors.textPrimary }]}>
                  Verification Code
                </Text>
              </View>

              <View style={styles.counterStatusRow}>
                {otp.length === OTP_CODE_LENGTH ? (
                  <Ionicons
                    name="checkmark-circle"
                    size={15}
                    color="#16A34A"
                    style={styles.statusCheckIcon}
                  />
                ) : null}
                <Text style={[styles.digitCountText, { color: countColor }]}>
                  {otp.length}/{OTP_CODE_LENGTH}
                </Text>
              </View>
            </View>

            {/* Reusable OTP Box Input from Verify Account */}
            <OtpCodeInput
              value={otp}
              inputRef={otpInputRef}
              onChangeText={handleOtpChange}
              returnKeyType="done"
              onSubmitEditing={handleVerifyOtp}
              autoFocus
              disabled={isVerifying || isResending}
              hasError={Boolean(errorMessage)}
              accessibilityLabel="Enter 6-digit email verification code"
            />

            {/* Resend Success Notice */}
            {resendMessage ? (
              <View style={[styles.noticeContainer, { backgroundColor: successNoticeBg }]}>
                <Ionicons
                  name="checkmark-circle"
                  size={16}
                  color={successNoticeColor}
                  style={styles.labelIcon}
                />
                <Text style={[styles.noticeText, { color: successNoticeColor }]}>
                  {resendMessage}
                </Text>
              </View>
            ) : null}

            {/* Error Notice */}
            {errorMessage ? (
              <View style={[styles.noticeContainer, { backgroundColor: `${colors.error}14` }]}>
                <Ionicons
                  name="alert-circle"
                  size={16}
                  color={colors.error}
                  style={styles.labelIcon}
                />
                <Text style={[styles.noticeText, { color: colors.error }]}>{errorMessage}</Text>
              </View>
            ) : null}

            {/* Resend OTP Row */}
            <View style={styles.resendRow}>
              <Text style={[styles.resendLabel, { color: colors.textSecondary }]}>
                Didn't receive the code?
              </Text>
              <TouchableOpacity
                onPress={handleResendOtp}
                disabled={resendCountdown > 0 || isResending || isVerifying}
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
                    {resendCountdown > 0
                      ? `Resend in ${formatCooldown(resendCountdown)}`
                      : 'Resend OTP'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>

            {/* Primary Verify Button */}
            <AuthButton
              title="Verify"
              loading={isVerifying}
              disabled={isVerifyDisabled}
              onPress={handleVerifyOtp}
            />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    flexGrow: 1,
  },
  responsiveWrapper: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
  },
  topNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
  },
  badgePill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  badgePillText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  headerSection: {
    marginBottom: 20,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
  },
  card: {
    padding: 20,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 3,
  },
  labelHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  labelIcon: {
    marginRight: 6,
  },
  inputLabel: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  counterStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusCheckIcon: {
    marginRight: 4,
  },
  digitCountText: {
    fontSize: 12,
    fontWeight: '700',
  },
  noticeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    marginTop: 14,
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
    marginTop: 18,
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
  resendSpinner: {
    marginLeft: 8,
  },
  resendActionWaiting: {
    fontWeight: '600',
  },
  resendActionReady: {
    fontWeight: '800',
  },
});
