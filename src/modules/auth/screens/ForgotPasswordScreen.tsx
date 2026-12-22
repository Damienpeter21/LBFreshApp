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
import { useTheme } from '../../../theme';
import { AuthButton } from '../components/AuthButton';
import { AuthInput } from '../components/AuthInput';
import { AuthLogo } from '../components/AuthLogo';
import { useForgotPasswordFlow } from '../context/ForgotPasswordContext';
import { AuthService } from '../services/authService';

interface ForgotPasswordScreenProps {
  onNavigateToLogin: () => void;
  onNavigateToVerifyOtp: () => void;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const ForgotPasswordScreen: React.FC<ForgotPasswordScreenProps> = ({
  onNavigateToLogin,
  onNavigateToVerifyOtp,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, borderRadius } = useTheme();
  const { email: flowEmail, markOtpSent, returnToEmailStep, resetFlow } = useForgotPasswordFlow();

  const [email, setEmail] = useState(flowEmail);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submitLockRef = useRef(false);
  const isMountedRef = useRef(true);
  const emailInputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      resetFlow();
    };
  }, [resetFlow]);

  useFocusEffect(
    useCallback(() => {
      setFieldError(null);
      returnToEmailStep();
      const focusTimer = setTimeout(() => {
        emailInputRef.current?.focus();
      }, 180);
      return () => {
        clearTimeout(focusTimer);
        setFieldError(null);
      };
    }, [returnToEmailStep]),
  );

  useEffect(() => {
    if (flowEmail) {
      setEmail(flowEmail);
    }
  }, [flowEmail]);

  const handleBackToLogin = () => {
    resetFlow();
    onNavigateToLogin();
  };

  const handleSendVerificationCode = async () => {
    if (isSubmitting || submitLockRef.current) return;

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setFieldError('Please enter your email address.');
      return;
    }
    if (!EMAIL_REGEX.test(cleanEmail)) {
      setFieldError('Please enter a valid email address.');
      return;
    }

    Keyboard.dismiss();
    setFieldError(null);
    setIsSubmitting(true);
    submitLockRef.current = true;

    try {
      await AuthService.sendForgotPasswordEmailOtp(cleanEmail);
      if (!isMountedRef.current) return;
      markOtpSent(cleanEmail);
      onNavigateToVerifyOtp();
    } catch (err: any) {
      if (isMountedRef.current) {
        setFieldError(err?.message || 'Unable to send verification code. Please try again.');
      }
    } finally {
      submitLockRef.current = false;
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const isDisabled = !email.trim() || isSubmitting;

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
              onPress={handleBackToLogin}
              disabled={isSubmitting}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Back to Sign In"
              style={[
                styles.backBtn,
                { backgroundColor: colors.surfaceVariant, borderColor: colors.border },
              ]}
            >
              <Ionicons name="chevron-back" size={20} color={colors.textPrimary} />
            </TouchableOpacity>

            <View style={[styles.badgePill, { backgroundColor: colors.surfaceVariant }]}>
              <Text style={[styles.badgePillText, { color: colors.primary }]}>STEP 1 OF 3</Text>
            </View>
          </View>

          {/* Brand Logo Header */}
          <AuthLogo size="medium" tagline="Account recovery via email verification" />

          {/* Header */}
          <View style={styles.headerSection}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>Forgot Password?</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              Enter the email address registered with your LBFresh account and we will send you a 6-digit verification code to reset your password.
            </Text>
          </View>

          {/* Email Entry Card */}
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
            <AuthInput
              label="Email Address"
              iconName="mail-outline"
              placeholder="Enter email address"
              inputRef={emailInputRef}
              value={email}
              onChangeText={text => {
                setEmail(text);
                if (fieldError) setFieldError(null);
              }}
              editable={!isSubmitting}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              keyboardType="email-address"
              returnKeyType="done"
              onSubmitEditing={handleSendVerificationCode}
              error={fieldError || undefined}
            />

            <AuthButton
              title="Send Verification Code"
              loading={isSubmitting}
              disabled={isDisabled}
              onPress={handleSendVerificationCode}
            />
          </View>

          {/* Footer Link */}
          <View style={styles.footerContainer}>
            <Text style={[styles.footerText, { color: colors.textSecondary }]}>
              Remember your password?
            </Text>
            <TouchableOpacity
              onPress={handleBackToLogin}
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
