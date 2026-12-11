import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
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
import { showErrorToast, showSuccessToast } from '../../../components/common/toast';
import { useTheme } from '../../../theme';
import { AuthButton } from '../components/AuthButton';
import { AuthInput } from '../components/AuthInput';
import { AuthLogo } from '../components/AuthLogo';
import { GoogleAccountPickerModal } from '../components/GoogleAccountPickerModal';
import { OtpVerificationModal } from '../components/OtpVerificationModal';
import { useAuth } from '../hooks/useAuth';
import { AuthService } from '../services/authService';

interface RegisterScreenProps {
  onNavigateToLogin?: () => void;
  onRegisterSuccess?: () => void;
}

export const RegisterScreen: React.FC<RegisterScreenProps> = ({
  onNavigateToLogin,
  onRegisterSuccess,
}) => {
  const insets = useSafeAreaInsets();
  const { colors, borderRadius } = useTheme();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);

  // Independent verification & automated signup states
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [isMobileVerified, setIsMobileVerified] = useState(false);
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [signupStatus, setSignupStatus] = useState<'idle' | 'creating' | 'success' | 'error'>('idle');
  const [signupError, setSignupError] = useState<string | null>(null);

  const [showGooglePicker, setShowGooglePicker] = useState(false);

  const { register, loginWithGoogle, isLoading, error, clearError } = useAuth();

  const isMountedRef = useRef(true);
  const otpRequestLockRef = useRef(false);
  const signupInFlightRef = useRef(false);
  const hasCompletedSignupRef = useRef(false);
  const verifiedTargetRef = useRef<{ email: string; phone: string } | null>(null);

  const isVerified = isEmailVerified && isMobileVerified;
  const isCreatingAccount = signupStatus === 'creating';
  const isSignupComplete = signupStatus === 'success';
  const isFlowBusy = isSendingOtp || isVerifyingOtp || isCreatingAccount;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      setValidationError(null);
      setPhoneError(null);
      setSignupError(null);
      clearError();
      return () => {
        setValidationError(null);
        setPhoneError(null);
        clearError();
      };
    }, [clearError]),
  );

  // Validate mobile number format: 10 digits starting with 6, 7, 8, or 9
  const validatePhone = (value: string): boolean => {
    const clean = value.replace(/\D/g, '');
    if (!clean) {
      setPhoneError('Mobile number is required');
      return false;
    }
    if (clean.length !== 10) {
      setPhoneError('Please enter a 10-digit mobile number');
      return false;
    }
    if (!/^[6-9]\d{9}$/.test(clean)) {
      setPhoneError('Enter a valid mobile number starting with 6, 7, 8, or 9');
      return false;
    }
    setPhoneError(null);
    return true;
  };

  // Validate email format
  const validateEmail = (value: string): boolean => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(value.trim());
  };

  // Verify all fields are valid before requesting OTP
  const validateFormBeforeOtp = (): boolean => {
    setValidationError(null);
    if (!name.trim()) {
      setValidationError('Please enter your full name');
      return false;
    }
    if (!email.trim() || !validateEmail(email)) {
      setValidationError('Please enter a valid email address');
      return false;
    }
    if (!validatePhone(phone)) {
      return false;
    }
    if (!password) {
      setValidationError('Please enter a password');
      return false;
    }
    if (password.length < 6) {
      setValidationError('Password must be at least 6 characters');
      return false;
    }
    if (!confirmPassword) {
      setValidationError('Please confirm your password');
      return false;
    }
    if (password !== confirmPassword) {
      setValidationError('Passwords do not match');
      return false;
    }
    return true;
  };

  // Trigger Send OTP API (existing /api/signup/send_otp)
  const handleInitiateVerification = async () => {
    if (otpRequestLockRef.current || isFlowBusy || isSignupComplete) return;
    if (!validateFormBeforeOtp()) return;

    Keyboard.dismiss();
    otpRequestLockRef.current = true;
    setIsSendingOtp(true);
    setValidationError(null);
    setSignupError(null);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const cleanPhone = phone.replace(/\D/g, '');
      const res = await AuthService.sendSignupOtp({
        name: name.trim(),
        email: cleanEmail,
        phone: cleanPhone,
        password: password.trim(),
      });

      if (!isMountedRef.current) return;
      showSuccessToast(res.message || 'Verification codes sent to your Email and WhatsApp.');
      setShowOtpModal(true);
    } catch (err: any) {
      if (isMountedRef.current) {
        const msg = err?.message || 'Failed to send OTP. Please check your network and details.';
        setValidationError(msg);
        showErrorToast(msg);
      }
    } finally {
      otpRequestLockRef.current = false;
      if (isMountedRef.current) {
        setIsSendingOtp(false);
      }
    }
  };

  // Automatic account registration (called immediately once both email & mobile OTPs pass, or via Retry on failure)
  const executeAutoRegistration = async (verifiedContacts?: { email: string; phone: string }) => {
    if (signupInFlightRef.current || hasCompletedSignupRef.current) {
      return;
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.replace(/\D/g, '');
    const cleanPassword = password.trim();
    const cleanConfirm = confirmPassword.trim();

    const activeTarget = verifiedContacts || verifiedTargetRef.current;
    const contactsMatchVerified =
      Boolean(activeTarget) &&
      activeTarget?.email === cleanEmail &&
      activeTarget?.phone === cleanPhone;

    if (!contactsMatchVerified || (!verifiedContacts && (!isEmailVerified || !isMobileVerified))) {
      setValidationError('Please verify both Email and Mobile Number before creating your account.');
      return;
    }

    if (!cleanName || !cleanEmail || !cleanPhone || !cleanPassword || !cleanConfirm) {
      setValidationError('All registration details are required.');
      return;
    }

    if (cleanPassword !== cleanConfirm) {
      setValidationError('Passwords do not match.');
      return;
    }

    Keyboard.dismiss();
    signupInFlightRef.current = true;
    setSignupStatus('creating');
    setSignupError(null);
    setValidationError(null);
    clearError();

    try {
      const success = await register({
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        password: cleanPassword,
      });

      if (success) {
        hasCompletedSignupRef.current = true;
        if (isMountedRef.current) {
          setSignupStatus('success');
        }
        showSuccessToast('Account created successfully! Welcome to LBFresh.');
        if (onRegisterSuccess) {
          onRegisterSuccess();
        }
      } else if (isMountedRef.current) {
        setSignupStatus('error');
        setSignupError('Account creation failed. Please review your details and retry.');
      }
    } catch (err: any) {
      if (isMountedRef.current) {
        setSignupStatus('error');
        setSignupError(err?.message || 'Unable to create your account. Please retry.');
      }
    } finally {
      signupInFlightRef.current = false;
    }
  };

  // Verify entered OTPs using existing /api/signup/verify_otp API and automatically initiate signup
  const handleVerifyOtp = async (otpData: { emailOtp: string; whatsappOtp: string }) => {
    if (isVerifyingOtp || signupInFlightRef.current || hasCompletedSignupRef.current) {
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.replace(/\D/g, '');

    setIsVerifyingOtp(true);
    try {
      const res = await AuthService.verifySignupOtp({
        email: cleanEmail,
        phone: cleanPhone,
        emailOtp: otpData.emailOtp,
        whatsappOtp: otpData.whatsappOtp,
      });

      if (!res?.success) {
        throw new Error(res?.message || 'OTP verification did not succeed.');
      }

      if (!isMountedRef.current) return;

      // Both Email and Mobile verifications confirmed by server API
      verifiedTargetRef.current = { email: cleanEmail, phone: cleanPhone };
      setIsEmailVerified(true);
      setIsMobileVerified(true);
      setShowOtpModal(false);
      showSuccessToast(res.message || 'Email and Mobile verified! Creating your account...');

      // Immediately & automatically trigger account registration without extra user click
      await executeAutoRegistration({ email: cleanEmail, phone: cleanPhone });
    } catch (err: any) {
      throw err;
    } finally {
      if (isMountedRef.current) {
        setIsVerifyingOtp(false);
      }
    }
  };

  // Resend fresh OTPs (existing /api/signup/resend_otp)
  const handleResendOtp = async () => {
    const res = await AuthService.resendSignupOtp(email.trim().toLowerCase());
    showSuccessToast(res.message || 'Fresh OTPs sent to your Email and WhatsApp');
  };

  const handleSelectGoogleAccount = async (account: {
    email: string;
    name?: string;
    password?: string;
  }) => {
    const success = await loginWithGoogle(account);
    if (success) {
      setShowGooglePicker(false);
      if (onRegisterSuccess) {
        onRegisterSuccess();
      }
    }
  };

  const isFormComplete =
    !!name.trim() &&
    !!email.trim() &&
    phone.replace(/\D/g, '').length === 10 &&
    password.length >= 6 &&
    confirmPassword.length >= 6;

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
            paddingBottom: Math.max(insets.bottom + 20, 24),
          },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Top Nav Row */}
        <View style={styles.topNavRow}>
          {onNavigateToLogin ? (
            <TouchableOpacity
              onPress={onNavigateToLogin}
              disabled={isCreatingAccount || isVerifyingOtp}
              activeOpacity={0.7}
              style={[
                styles.backBtn,
                (isCreatingAccount || isVerifyingOtp) && styles.disabledControlOpacity,
                { backgroundColor: colors.surfaceVariant, borderColor: colors.border },
              ]}
            >
              <Ionicons name="chevron-back" size={20} color={colors.textPrimary} />
            </TouchableOpacity>
          ) : (
            <View style={styles.backBtnSpacer} />
          )}

          <View style={[styles.badgePill, { backgroundColor: colors.surfaceVariant }]}>
            <Text style={[styles.badgePillText, { color: colors.primary }]}>CREATE ACCOUNT</Text>
          </View>
        </View>

        {/* Brand Logo Header */}
        <AuthLogo size="medium" tagline="Create your account for faster checkout & tracking" />

        {/* Form Card */}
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
          {/* Full Name */}
          <AuthInput
            label="Full Name"
            iconName="person-outline"
            placeholder="Enter full name"
            value={name}
            onChangeText={text => {
              setName(text);
              if (error) clearError();
              if (signupError) setSignupError(null);
              if (validationError) setValidationError(null);
            }}
            editable={!isFlowBusy && !isSignupComplete}
            autoCapitalize="words"
          />

          {/* Email Address */}
          <AuthInput
            label="Email Address"
            iconName="mail-outline"
            placeholder="Enter email address"
            value={email}
            onChangeText={text => {
              setEmail(text);
              if (text.trim().toLowerCase() !== verifiedTargetRef.current?.email) {
                if (isEmailVerified) setIsEmailVerified(false);
                if (signupStatus !== 'idle') setSignupStatus('idle');
                hasCompletedSignupRef.current = false;
                if (verifiedTargetRef.current) {
                  verifiedTargetRef.current = null;
                  if (isMobileVerified) setIsMobileVerified(false);
                }
              }
              if (error) clearError();
              if (signupError) setSignupError(null);
              if (validationError) setValidationError(null);
            }}
            editable={!isFlowBusy && !isSignupComplete}
            autoCapitalize="none"
            keyboardType="email-address"
            rightComponent={
              isEmailVerified ? (
                <View style={styles.verifiedPill}>
                  <Ionicons name="checkmark-circle" size={14} color="#2E7D32" style={styles.verifiedPillIcon} />
                  <Text style={styles.verifiedPillText}>Verified</Text>
                </View>
              ) : null
            }
          />

          {/* Mobile Number (Required Field Next to Email) */}
          <AuthInput
            label="Mobile Number"
            iconName="call-outline"
            placeholder="Enter mobile number"
            prefix="+91"
            value={phone}
            onChangeText={text => {
              const numericOnly = text.replace(/\D/g, '');
              setPhone(numericOnly);
              if (numericOnly !== verifiedTargetRef.current?.phone) {
                if (isMobileVerified) setIsMobileVerified(false);
                if (signupStatus !== 'idle') setSignupStatus('idle');
                hasCompletedSignupRef.current = false;
                if (verifiedTargetRef.current) {
                  verifiedTargetRef.current = null;
                  if (isEmailVerified) setIsEmailVerified(false);
                }
              }
              if (phoneError) setPhoneError(null);
              if (error) clearError();
              if (signupError) setSignupError(null);
              if (validationError) setValidationError(null);
            }}
            editable={!isFlowBusy && !isSignupComplete}
            keyboardType="phone-pad"
            maxLength={10}
            error={phoneError || undefined}
            rightComponent={
              isMobileVerified ? (
                <View style={styles.verifiedPill}>
                  <Ionicons name="checkmark-circle" size={14} color="#2E7D32" style={styles.verifiedPillIcon} />
                  <Text style={styles.verifiedPillText}>Verified</Text>
                </View>
              ) : null
            }
          />

          {/* Password */}
          <AuthInput
            label="Password"
            iconName="lock-closed-outline"
            placeholder="Enter password"
            value={password}
            onChangeText={text => {
              setPassword(text);
              if (error) clearError();
              if (signupError) setSignupError(null);
              if (validationError) setValidationError(null);
            }}
            editable={!isFlowBusy && !isSignupComplete}
            secureTextEntry
          />

          {/* Confirm Password */}
          <AuthInput
            label="Confirm Password"
            iconName="shield-checkmark-outline"
            placeholder="Enter confirm password"
            value={confirmPassword}
            onChangeText={text => {
              setConfirmPassword(text);
              if (error) clearError();
              if (signupError) setSignupError(null);
              if (validationError) setValidationError(null);
            }}
            editable={!isFlowBusy && !isSignupComplete}
            secureTextEntry
            error={validationError || error || signupError || undefined}
          />

          {/* Verification Progress & Automated Account Creation Section */}
          {!isVerified ? (
            <View
              style={[
                styles.verificationPromptBox,
                {
                  backgroundColor: colors.surfaceVariant + '70',
                  borderColor: colors.border,
                  borderRadius: borderRadius.md,
                },
              ]}
            >
              <View style={styles.promptLeft}>
                <Ionicons name="shield-checkmark-outline" size={20} color={colors.primary} style={styles.promptIcon} />
                <View style={styles.flexOne}>
                  <Text style={[styles.promptTitle, { color: colors.textPrimary }]}>
                    {isVerifyingOtp ? 'Verifying...' : 'Email & Mobile Verification'}
                  </Text>
                  <Text style={[styles.promptDesc, { color: colors.textSecondary }]}>
                    Verify your email and WhatsApp OTPs to create your account automatically.
                  </Text>
                </View>
              </View>

              <View style={styles.statusChipsRow}>
                <View
                  style={[
                    styles.statusChip,
                    isEmailVerified ? styles.statusChipVerified : { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Ionicons
                    name={isEmailVerified ? 'checkmark-circle' : 'mail-outline'}
                    size={13}
                    color={isEmailVerified ? '#2E7D32' : colors.textSecondary}
                    style={styles.verifiedPillIcon}
                  />
                  <Text
                    style={[
                      styles.statusChipText,
                      isEmailVerified ? styles.statusChipTextVerified : { color: colors.textSecondary },
                    ]}
                  >
                    {isEmailVerified ? 'Email Verified' : 'Email Pending'}
                  </Text>
                </View>

                <View
                  style={[
                    styles.statusChip,
                    isMobileVerified ? styles.statusChipVerified : { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Ionicons
                    name={isMobileVerified ? 'checkmark-circle' : 'logo-whatsapp'}
                    size={13}
                    color={isMobileVerified ? '#2E7D32' : '#25D366'}
                    style={styles.verifiedPillIcon}
                  />
                  <Text
                    style={[
                      styles.statusChipText,
                      isMobileVerified ? styles.statusChipTextVerified : { color: colors.textSecondary },
                    ]}
                  >
                    {isMobileVerified ? 'Mobile Verified' : 'Mobile Pending'}
                  </Text>
                </View>
              </View>
            </View>
          ) : (
            <View
              style={[
                styles.verifiedBanner,
                signupStatus === 'error' && styles.verifiedBannerError,
                {
                  borderRadius: borderRadius.md,
                },
              ]}
            >
              <Ionicons
                name={
                  signupStatus === 'error'
                    ? 'alert-circle'
                    : signupStatus === 'success'
                    ? 'checkmark-circle'
                    : 'checkmark-done-circle'
                }
                size={22}
                color={signupStatus === 'error' ? colors.error : '#2E7D32'}
                style={styles.verifiedBannerIcon}
              />
              <View style={styles.flexOne}>
                <Text
                  style={[
                    styles.verifiedBannerTitle,
                    signupStatus === 'error' && { color: colors.error },
                  ]}
                >
                  {signupStatus === 'success'
                    ? 'Account Created Successfully!'
                    : signupStatus === 'creating'
                    ? 'Both Contacts Verified — Creating Account'
                    : signupStatus === 'error'
                    ? 'Both Contacts Verified — Retry Needed'
                    : 'Both Contacts Verified'}
                </Text>
                <Text
                  style={[
                    styles.verifiedBannerDesc,
                    signupStatus === 'error' && { color: colors.textSecondary },
                  ]}
                >
                  {signupStatus === 'success'
                    ? 'Your LBFresh account is ready. Signing you in now...'
                    : signupStatus === 'creating'
                    ? 'Email & Mobile verified. Setting up your LBFresh account automatically...'
                    : signupStatus === 'error'
                    ? error || signupError || 'Could not complete registration. Tap Retry below without re-verifying OTP.'
                    : 'Email & Mobile confirmed.'}
                </Text>
              </View>
            </View>
          )}

          {/* Single Action / Automated Status Button — No extra Create Account click required */}
          <View style={styles.registerButtonContainer}>
            {!isVerified ? (
              <AuthButton
                title="Sign Up"
                loading={isSendingOtp || isVerifyingOtp}
                loadingTitle={isVerifyingOtp ? 'Verifying...' : 'Sending Verification Codes...'}
                disabled={!isFormComplete || isFlowBusy}
                onPress={handleInitiateVerification}
              />
            ) : signupStatus === 'error' ? (
              <AuthButton
                title="Retry Account Creation"
                loading={isCreatingAccount}
                loadingTitle="Creating Your Account..."
                disabled={!isFormComplete || isCreatingAccount}
                onPress={() => executeAutoRegistration()}
              />
            ) : (
              <AuthButton
                title={
                  isSignupComplete
                    ? 'Account Created Successfully!'
                    : 'Creating Your Account...'
                }
                loading={isCreatingAccount || (isVerified && !isSignupComplete)}
                loadingTitle="Creating Your Account..."
                disabled
              />
            )}
          </View>
        </View>

        {onNavigateToLogin && (
          <View style={styles.footerContainer}>
            <Text style={[styles.footerText, { color: colors.textSecondary }]}>
              Already have an account?
            </Text>
            <TouchableOpacity
              onPress={onNavigateToLogin}
              disabled={isCreatingAccount || isVerifyingOtp}
            >
              <Text
                style={[
                  styles.footerLink,
                  (isCreatingAccount || isVerifyingOtp) && styles.disabledControlOpacity,
                  { color: colors.primary },
                ]}
              >
                Sign In
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {/* OTP Verification Modal */}
      <OtpVerificationModal
        visible={showOtpModal}
        email={email}
        phone={phone}
        isLoading={isVerifyingOtp}
        onClose={() => {
          if (!isVerifyingOtp && !isCreatingAccount) {
            setShowOtpModal(false);
          }
        }}
        onVerify={handleVerifyOtp}
        onResendOtp={handleResendOtp}
      />

      {/* Google Identity Services Account Picker Modal */}
      <GoogleAccountPickerModal
        visible={showGooglePicker}
        loading={isLoading}
        onClose={() => setShowGooglePicker(false)}
        onSelectAccount={handleSelectGoogleAccount}
      />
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
    paddingVertical: 4,
    borderRadius: 6,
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
    shadowRadius: 10,
    elevation: 3,
  },
  footerContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 24,
  },
  footerText: {
    fontSize: 14,
  },
  footerLink: {
    fontSize: 14,
    fontWeight: '800',
    marginLeft: 6,
  },
  socialDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 16,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  dividerText: {
    fontSize: 11,
    fontWeight: '800',
    marginHorizontal: 12,
    letterSpacing: 0.5,
  },
  googleSignInBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 48,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  googleBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F5E9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  verifiedPillIcon: {
    marginRight: 3,
  },
  backBtnSpacer: {
    width: 38,
  },
  promptIcon: {
    marginRight: 10,
  },
  flexOne: {
    flex: 1,
  },
  whiteText: {
    color: '#FFFFFF',
  },
  verifyArrowIcon: {
    marginLeft: 4,
  },
  verifiedBannerIcon: {
    marginRight: 10,
  },
  verifiedPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#2E7D32',
  },
  verificationPromptBox: {
    borderWidth: 1,
    padding: 14,
    marginBottom: 16,
    gap: 12,
  },
  promptLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  promptTitle: {
    fontSize: 13,
    fontWeight: '800',
    marginBottom: 2,
  },
  promptDesc: {
    fontSize: 12,
    lineHeight: 16,
  },
  verifiedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F5E9',
    borderColor: '#A5D6A7',
    borderWidth: 1,
    padding: 12,
    marginBottom: 16,
  },
  verifiedBannerTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#2E7D32',
    marginBottom: 2,
  },
  verifiedBannerDesc: {
    fontSize: 11.5,
    lineHeight: 16,
    color: '#388E3C',
  },
  registerButtonContainer: {
    marginTop: 4,
  },
  statusChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  statusChipVerified: {
    backgroundColor: '#E8F5E9',
    borderColor: '#A5D6A7',
  },
  statusChipText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  statusChipTextVerified: {
    color: '#2E7D32',
  },
  verifiedBannerError: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
  },
  disabledControlOpacity: {
    opacity: 0.5,
  },
});
