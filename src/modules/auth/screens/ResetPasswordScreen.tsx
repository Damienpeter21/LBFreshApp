import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { showSuccessToast } from '../../../components/common/toast';
import { useTheme } from '../../../theme';
import { AuthButton } from '../components/AuthButton';
import { AuthInput } from '../components/AuthInput';
import { AuthLogo } from '../components/AuthLogo';
import { RecoveryEmailCard } from '../components/RecoveryEmailCard';
import { useForgotPasswordFlow } from '../context/ForgotPasswordContext';
import { AuthService } from '../services/authService';

interface ResetPasswordScreenProps {
  onRequireEmailStep: () => void;
  onNavigateBackToOtp: () => void;
  onGoToLogin: () => void;
}

const PASSWORD_RULES = [
  {
    key: 'length',
    label: 'At least 8 characters',
    test: (val: string) => val.length >= 8,
  },
  {
    key: 'upper',
    label: 'At least 1 uppercase letter (A-Z)',
    test: (val: string) => /[A-Z]/.test(val),
  },
  {
    key: 'lower',
    label: 'At least 1 lowercase letter (a-z)',
    test: (val: string) => /[a-z]/.test(val),
  },
  {
    key: 'number',
    label: 'At least 1 number (0-9)',
    test: (val: string) => /[0-9]/.test(val),
  },
  {
    key: 'special',
    label: 'At least 1 special character (@$!%*?&#^()_-+=)',
    test: (val: string) => /[^A-Za-z0-9\s]/.test(val),
  },
];

export const ResetPasswordScreen: React.FC<ResetPasswordScreenProps> = ({
  onRequireEmailStep,
  onNavigateBackToOtp,
  onGoToLogin,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, borderRadius } = useTheme();
  const {
    email,
    resetToken,
    canAccessResetStep,
    resetFlow,
  } = useForgotPasswordFlow();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submitLockRef = useRef(false);
  const isMountedRef = useRef(true);
  const navigatedToLoginRef = useRef(false);
  const newPasswordInputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);
  const confirmPasswordInputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);

  useEffect(() => {
    if (!navigatedToLoginRef.current && !canAccessResetStep) {
      onRequireEmailStep();
    }
  }, [canAccessResetStep, onRequireEmailStep]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      setValidationError(null);
      setApiError(null);
      if (navigatedToLoginRef.current || !canAccessResetStep) {
        return;
      }
      const focusTimer = setTimeout(() => {
        newPasswordInputRef.current?.focus();
      }, 180);
      return () => {
        clearTimeout(focusTimer);
        setValidationError(null);
        setApiError(null);
      };
    }, [canAccessResetStep]),
  );

  if (!navigatedToLoginRef.current && (!canAccessResetStep || !email || !resetToken)) {
    return null;
  }

  const validatePasswordForm = (): string | null => {
    if (!newPassword) {
      return 'Please enter a new password.';
    }
    const failedRule = PASSWORD_RULES.find(rule => !rule.test(newPassword));
    if (failedRule) {
      return `Password requirement not met: ${failedRule.label}.`;
    }
    if (!confirmPassword) {
      return 'Please confirm your new password.';
    }
    if (newPassword !== confirmPassword) {
      return 'Passwords do not match. Please check and try again.';
    }
    return null;
  };

  const handleResetPassword = async () => {
    if (isSubmitting || submitLockRef.current) return;

    const formErr = validatePasswordForm();
    if (formErr) {
      setValidationError(formErr);
      return;
    }

    if (!email || !resetToken) {
      onRequireEmailStep();
      return;
    }

    Keyboard.dismiss();
    setValidationError(null);
    setApiError(null);
    setIsSubmitting(true);
    submitLockRef.current = true;

    try {
      const res = await AuthService.resetForgotPassword({
        login: email,
        resetToken,
        newPassword,
      });

      if (!isMountedRef.current) return;

      // Immediately clear sensitive credentials, notify user, and move directly to Login
      navigatedToLoginRef.current = true;
      setNewPassword('');
      setConfirmPassword('');
      showSuccessToast(
        res.message || 'Password reset successful. Please sign in with your new password.',
      );
      onGoToLogin();
      resetFlow();
    } catch (err: any) {
      if (isMountedRef.current) {
        setApiError(err?.message || 'Could not reset password. Please try again.');
      }
    } finally {
      submitLockRef.current = false;
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const handleGoToLogin = () => {
    setNewPassword('');
    setConfirmPassword('');
    resetFlow();
    onGoToLogin();
  };

  const handleRestartVerification = () => {
    setNewPassword('');
    setConfirmPassword('');
    resetFlow();
    onRequireEmailStep();
  };

  const activeError = validationError || apiError;
  const isTokenExpiredError = Boolean(
    apiError &&
      (apiError.toLowerCase().includes('token') || apiError.toLowerCase().includes('expired')),
  );
  const allRulesSatisfied = PASSWORD_RULES.every(rule => rule.test(newPassword));
  const isFormSubmittable =
    allRulesSatisfied &&
    confirmPassword.length > 0 &&
    newPassword === confirmPassword &&
    !isSubmitting;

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
              onPress={onNavigateBackToOtp}
              disabled={isSubmitting}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Back to Verify Email"
              style={[
                styles.backBtn,
                { backgroundColor: colors.surfaceVariant, borderColor: colors.border },
              ]}
            >
              <Ionicons name="chevron-back" size={20} color={colors.textPrimary} />
            </TouchableOpacity>

            <View style={[styles.badgePill, { backgroundColor: colors.surfaceVariant }]}>
              <Text style={[styles.badgePillText, { color: colors.primary }]}>STEP 3 OF 3</Text>
            </View>
          </View>

          {/* Brand Logo Header */}
          <AuthLogo size="medium" tagline="Create a strong new password" />

          {/* Heading */}
          <View style={styles.headerSection}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              Create New Password
            </Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              Your email has been verified. Please create a new password.
            </Text>
          </View>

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
              {/* Verified Read-Only Email Display */}
              <RecoveryEmailCard label="Verified email" email={email} isVerified />

              <AuthInput
                label="New Password"
                iconName="lock-closed-outline"
                placeholder="Enter new password"
                inputRef={newPasswordInputRef}
                value={newPassword}
                onChangeText={text => {
                  setNewPassword(text);
                  if (validationError) setValidationError(null);
                  if (apiError) setApiError(null);
                }}
                editable={!isSubmitting}
                autoFocus
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="next"
                onSubmitEditing={() => confirmPasswordInputRef.current?.focus()}
              />

              <AuthInput
                label="Confirm Password"
                iconName="shield-checkmark-outline"
                placeholder="Enter confirm password"
                inputRef={confirmPasswordInputRef}
                value={confirmPassword}
                onChangeText={text => {
                  setConfirmPassword(text);
                  if (validationError) setValidationError(null);
                  if (apiError) setApiError(null);
                }}
                editable={!isSubmitting}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={handleResetPassword}
                hasError={Boolean(
                  confirmPassword.length > 0 && newPassword !== confirmPassword,
                )}
              />

              {/* Password Requirements Checklist */}
              <View
                style={[
                  styles.rulesBox,
                  {
                    backgroundColor: colors.surfaceVariant,
                    borderColor: colors.border,
                    borderRadius: borderRadius.md,
                  },
                ]}
              >
                <Text style={[styles.rulesHeader, { color: colors.textPrimary }]}>
                  Password Requirements
                </Text>
                {PASSWORD_RULES.map(rule => {
                  const passed = rule.test(newPassword);
                  return (
                    <View key={rule.key} style={styles.ruleRow}>
                      <Ionicons
                        name={passed ? 'checkmark-circle' : 'ellipse-outline'}
                        size={14}
                        color={passed ? '#16A34A' : colors.textTertiary}
                        style={styles.ruleIcon}
                      />
                      <Text
                        style={[
                          styles.ruleText,
                          { color: passed ? colors.textPrimary : colors.textSecondary },
                        ]}
                      >
                        {rule.label}
                      </Text>
                    </View>
                  );
                })}
                {confirmPassword.length > 0 && (
                  <View style={styles.ruleRow}>
                    <Ionicons
                      name={
                        newPassword === confirmPassword ? 'checkmark-circle' : 'close-circle'
                      }
                      size={14}
                      color={newPassword === confirmPassword ? '#16A34A' : colors.error}
                      style={styles.ruleIcon}
                    />
                    <Text
                      style={[
                        styles.ruleText,
                        {
                          color:
                            newPassword === confirmPassword
                              ? colors.textPrimary
                              : colors.error,
                        },
                      ]}
                    >
                      {newPassword === confirmPassword
                        ? 'Passwords match'
                        : 'Passwords must match'}
                    </Text>
                  </View>
                )}
              </View>

              {/* Inline Validation or API Error */}
              {activeError ? (
                <View style={[styles.errorBanner, { backgroundColor: `${colors.error}14` }]}>
                  <Ionicons
                    name="alert-circle"
                    size={16}
                    color={colors.error}
                    style={styles.errorIcon}
                  />
                  <View style={styles.errorTextCol}>
                    <Text style={[styles.errorBannerText, { color: colors.error }]}>
                      {activeError}
                    </Text>
                    {isTokenExpiredError && (
                      <TouchableOpacity
                        onPress={handleRestartVerification}
                        activeOpacity={0.7}
                        style={styles.restartLinkBtn}
                      >
                        <Text style={[styles.restartLinkText, { color: colors.primary }]}>
                          Request a new verification code ›
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ) : null}

              <AuthButton
                title="Reset Password"
                loading={isSubmitting}
                disabled={!isFormSubmittable}
                onPress={handleResetPassword}
              />
            </View>

          <View style={styles.footerContainer}>
            <Text style={[styles.footerText, { color: colors.textSecondary }]}>
              Remembered your password?
            </Text>
            <TouchableOpacity
              onPress={handleGoToLogin}
              disabled={isSubmitting}
              activeOpacity={0.7}
            >
              <Text style={[styles.footerLink, { color: colors.primary }]}>Sign In</Text>
            </TouchableOpacity>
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
  rulesBox: {
    padding: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  rulesHeader: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 8,
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 5,
  },
  ruleIcon: {
    marginRight: 7,
  },
  ruleText: {
    fontSize: 12,
    fontWeight: '500',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    marginBottom: 10,
  },
  errorIcon: {
    marginRight: 7,
    marginTop: 1,
  },
  errorTextCol: {
    flex: 1,
  },
  errorBannerText: {
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 17,
  },
  restartLinkBtn: {
    marginTop: 6,
  },
  restartLinkText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  footerContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 28,
    gap: 6,
  },
  footerText: {
    fontSize: 14,
  },
  footerLink: {
    fontSize: 14,
    fontWeight: '800',
  },
});
