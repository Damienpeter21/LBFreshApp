import React, { useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useTheme } from '../../../theme';

export const OTP_CODE_LENGTH = 6;
const OTP_SLOTS = [0, 1, 2, 3, 4, 5];

export type OtpTextInputInstance = React.ComponentRef<typeof TextInput>;

interface OtpCodeInputProps {
  value: string;
  onChangeText: (cleanOtp: string) => void;
  inputRef?: React.RefObject<OtpTextInputInstance | null>;
  returnKeyType?: 'next' | 'done';
  onSubmitEditing?: () => void;
  accessibilityLabel?: string;
  disabled?: boolean;
  hasError?: boolean;
  autoFocus?: boolean;
}

/**
 * Reusable 6-digit OTP box input shared between Verify Account and Forgot Password flows.
 * Uses a transparent full-width TextInput overlaid on digit cells so typing,
 * backspace navigation, SMS autofill, and pasting complete codes behave reliably.
 */
export const OtpCodeInput: React.FC<OtpCodeInputProps> = ({
  value,
  onChangeText,
  inputRef,
  returnKeyType = 'done',
  onSubmitEditing,
  accessibilityLabel = 'Enter 6-digit verification code',
  disabled = false,
  hasError = false,
  autoFocus = false,
}) => {
  const { colors, isDark } = useTheme();
  const [isFocused, setIsFocused] = useState(false);

  const cleanValue = value.replace(/\D/g, '').slice(0, OTP_CODE_LENGTH);
  const isComplete = cleanValue.length === OTP_CODE_LENGTH;
  const activeIndex = Math.min(cleanValue.length, OTP_CODE_LENGTH - 1);

  const idleCellBg = isDark ? colors.surfaceVariant : '#F8FAFC';
  const completeCellBg = isDark ? `${colors.primary}18` : '#F0FDF4';
  const activeCellBg = isDark ? `${colors.primary}22` : '#FFFFFF';
  const errorCellBg = isDark ? `${colors.error}18` : '#FEF2F2';

  const handleChange = (raw: string) => {
    const digitsOnly = raw.replace(/\D/g, '').slice(0, OTP_CODE_LENGTH);
    onChangeText(digitsOnly);
  };

  return (
    <Pressable
      onPress={() => {
        if (!disabled) {
          inputRef?.current?.focus();
        }
      }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={[styles.otpBoxesWrapper, disabled && styles.disabledOpacity]}
    >
      <View style={styles.otpBoxesRow} pointerEvents="none">
        {OTP_SLOTS.map(idx => {
          const digit = cleanValue[idx] || '';
          const isActiveSlot = isFocused && idx === activeIndex && !disabled;
          const hasDigit = digit.length > 0;
          const slotBg = hasError
            ? errorCellBg
            : isActiveSlot
            ? activeCellBg
            : hasDigit || isComplete
            ? completeCellBg
            : idleCellBg;
          const slotBorder = hasError
            ? colors.error
            : isActiveSlot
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
        value={cleanValue}
        onChangeText={handleChange}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        editable={!disabled}
        autoFocus={autoFocus && !disabled}
        keyboardType="number-pad"
        maxLength={OTP_CODE_LENGTH}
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

const styles = StyleSheet.create({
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
  disabledOpacity: {
    opacity: 0.65,
  },
});
