import React from 'react';
import { ActivityIndicator, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useTheme } from '../../../theme';

interface SearchBarProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  onSubmitEditing?: () => void;
  loading?: boolean;
}

export const SearchBar: React.FC<SearchBarProps> = ({
  value,
  onChangeText,
  placeholder = 'Search for products, brands and more...',
  onSubmitEditing,
  loading = false,
}) => {
  const { colors, spacing, borderRadius } = useTheme();
  const hasQuery = value.trim().length > 0;

  return (
    <View
      style={[
        styles.container,
        hasQuery ? styles.shadowActive : styles.shadowIdle,
        {
          backgroundColor: colors.surface,
          borderColor: hasQuery ? colors.primary : colors.border,
          borderRadius: borderRadius.lg + 2,
          marginHorizontal: spacing.md,
          marginVertical: spacing.xs + 2,
          shadowColor: colors.primary,
        },
      ]}
    >
      <View style={styles.contentRow}>
        <View
          style={[
            styles.searchIconBox,
            { backgroundColor: value.trim().length > 0 ? `${colors.primary}18` : colors.surfaceVariant },
          ]}
        >
          <Ionicons
            name="search"
            size={16}
            color={value.trim().length > 0 ? colors.primary : colors.textSecondary}
          />
        </View>

        <TextInput
          style={[styles.input, { color: colors.textPrimary }]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.inputPlaceholder}
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={onSubmitEditing}
        />

        {loading && (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="small" color={colors.primary} />
          </View>
        )}

        {value.length > 0 && !loading && (
          <TouchableOpacity
            onPress={() => onChangeText('')}
            style={styles.clearBtn}
            activeOpacity={0.7}
          >
            <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    height: 44,
    borderWidth: 1.3,
    paddingHorizontal: 7,
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 3,
  },
  shadowActive: {
    shadowOpacity: 0.08,
  },
  shadowIdle: {
    shadowOpacity: 0.03,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  searchIconBox: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 7,
  },
  input: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
    paddingVertical: 0,
    includeFontPadding: false,
  },
  clearBtn: {
    padding: 6,
    marginRight: 2,
  },
  loadingBox: {
    padding: 6,
    marginRight: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
