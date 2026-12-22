import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useTheme } from '../../../theme';

interface RecoveryEmailCardProps {
  label: string;
  email: string;
  isVerified?: boolean;
  onChangeEmail?: () => void;
  disabled?: boolean;
}

/**
 * Read-only email display card shown on Step 2 (OTP verification)
 * and Step 3 (Create new password) to prevent accidental edits while
 * keeping the user oriented.
 */
export const RecoveryEmailCard: React.FC<RecoveryEmailCardProps> = ({
  label,
  email,
  isVerified = false,
  onChangeEmail,
  disabled = false,
}) => {
  const { colors, borderRadius, isDark } = useTheme();
  const cardBg = isDark ? colors.surfaceVariant : '#F8FAFC';

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: cardBg,
          borderColor: isVerified ? `${colors.secondary}55` : colors.border,
          borderRadius: borderRadius.md,
        },
      ]}
    >
      <View
        style={[
          styles.iconCircle,
          { backgroundColor: isVerified ? `${colors.secondary}1A` : `${colors.primary}15` },
        ]}
      >
        <Ionicons
          name={isVerified ? 'checkmark-circle' : 'mail'}
          size={18}
          color={isVerified ? colors.secondary : colors.primary}
        />
      </View>

      <View style={styles.textCol}>
        <Text style={[styles.labelText, { color: colors.textSecondary }]}>{label}</Text>
        <Text style={[styles.emailText, { color: colors.textPrimary }]} numberOfLines={1}>
          {email}
        </Text>
      </View>

      {onChangeEmail ? (
        <TouchableOpacity
          onPress={onChangeEmail}
          disabled={disabled}
          activeOpacity={0.7}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={[
            styles.changeBtn,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.changeBtnText, { color: colors.primary }]}>Change</Text>
        </TouchableOpacity>
      ) : (
        <Ionicons name="lock-closed-outline" size={16} color={colors.textTertiary} />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderWidth: 1,
    marginBottom: 18,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 11,
  },
  textCol: {
    flex: 1,
    marginRight: 8,
  },
  labelText: {
    fontSize: 11.5,
    fontWeight: '600',
    marginBottom: 2,
  },
  emailText: {
    fontSize: 14,
    fontWeight: '700',
  },
  changeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  changeBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
