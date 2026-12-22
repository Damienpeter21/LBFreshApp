import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableOpacityProps,
  View,
} from 'react-native';
import { useTheme } from '../../../theme';

interface AuthButtonProps extends TouchableOpacityProps {
  title: string;
  loading?: boolean;
  loadingTitle?: string;
  variant?: 'primary' | 'secondary' | 'outline';
}

export const AuthButton: React.FC<AuthButtonProps> = ({
  title,
  loading = false,
  loadingTitle,
  disabled = false,
  variant = 'primary',
  style,
  ...props
}) => {
  const { colors, borderRadius } = useTheme();

  const isOutline = variant === 'outline';
  const isSecondary = variant === 'secondary';

  const backgroundColor = isOutline
    ? 'transparent'
    : isSecondary
    ? colors.surfaceVariant
    : disabled
    ? colors.surfaceVariant
    : colors.primary;

  const textColor = isOutline
    ? colors.primary
    : isSecondary
    ? colors.textPrimary
    : disabled
    ? colors.textTertiary
    : colors.onPrimary;

  const borderColor = isOutline ? colors.primary : 'transparent';
  const noShadow = disabled || isOutline;

  return (
    <TouchableOpacity
      style={[
        styles.button,
        isOutline ? styles.outlineBorder : styles.noBorder,
        noShadow ? styles.noShadow : [styles.withShadow, { shadowColor: colors.primary }],
        {
          backgroundColor,
          borderColor,
          borderRadius: borderRadius.md,
        },
        style,
      ]}
      disabled={disabled || loading}
      activeOpacity={0.85}
      {...props}
    >
      {loading ? (
        loadingTitle ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator color={textColor} size="small" style={styles.loadingSpinner} />
            <Text style={[styles.buttonText, { color: textColor }]}>{loadingTitle}</Text>
          </View>
        ) : (
          <ActivityIndicator color={textColor} size="small" />
        )
      ) : (
        <Text style={[styles.buttonText, { color: textColor }]}>{title}</Text>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 6,
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 6,
  },
  buttonText: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.25,
  },
  outlineBorder: {
    borderWidth: 1.5,
  },
  noBorder: {
    borderWidth: 0,
  },
  noShadow: {
    shadowColor: 'transparent',
    shadowOpacity: 0,
    elevation: 0,
  },
  withShadow: {
    shadowOpacity: 0.25,
    elevation: 3,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingSpinner: {
    marginRight: 8,
  },
});
