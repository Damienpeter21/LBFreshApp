import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { SmartImage } from '../../../components';
import { useTheme } from '../../../theme';
import { Category } from '../../products/types/product';
import { formatOdooImage } from '../services/HomeActions';
import { API_SETTINGS } from '../../../app/config';

interface CategoryListProps {
  categories: Category[];
  selectedCategoryId?: string;
  onSelectCategory: (categoryId: string, categoryName: string) => void;
  onViewAllCategories?: () => void;
}

interface CategoryTileProps {
  category: {
    id: string;
    name: string;
    imageUrl?: string;
    initials: string;
  };
  isSelected: boolean;
  onPress: () => void;
}

const CategoryTile: React.FC<CategoryTileProps> = ({
  category,
  isSelected,
  onPress,
}) => {
  const { colors, isDark } = useTheme();

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.75}
      style={styles.categoryItem}
    >
      {/* Prominent Squircle Image Tile */}
      <View
        style={[
          styles.imagePod,
          isSelected ? styles.imagePodSelected : styles.imagePodDefault,
          {
            backgroundColor: isSelected
              ? isDark
                ? `${colors.primary}25`
                : `${colors.primary}12`
              : colors.surface,
            borderColor: isSelected ? colors.primary : colors.border,
          },
          isSelected ? { shadowColor: colors.primary } : styles.shadowNeutral,
        ]}
      >
        <SmartImage
          uri={category.imageUrl}
          style={styles.categoryImage}
          containerStyle={styles.categoryImage}
          resizeMode="contain"
          fallbackComponent={
            <View
              style={[
                styles.initialsPod,
                {
                  backgroundColor: isDark
                    ? `${colors.primary}20`
                    : `${colors.primary}10`,
                },
              ]}
            >
              <Text style={[styles.initialsText, { color: colors.primary }]}>
                {category.initials}
              </Text>
            </View>
          }
        />
      </View>

      {/* Category Name Label (fixed 2-line slot for uniform tile alignment) */}
      <Text
        style={[
          styles.categoryNameText,
          isSelected ? styles.categoryNameSelected : styles.categoryNameDefault,
          {
            color: isSelected ? colors.primary : colors.textPrimary,
          },
        ]}
        numberOfLines={2}
        ellipsizeMode="tail"
        maxFontSizeMultiplier={1.15}
      >
        {category.name}
      </Text>
    </TouchableOpacity>
  );
};

export const CategoryList: React.FC<CategoryListProps> = ({
  categories,
  selectedCategoryId = '',
  onSelectCategory,
  onViewAllCategories,
}) => {
  const { colors } = useTheme();

  const displayCategories = React.useMemo(() => {
    return (categories ?? [])
      .filter(c => {
        const name = (c?.name || '').trim().toLowerCase();
        const id = String(c?.id || '').trim().toLowerCase();
        return (
          id !== 'all' &&
          name !== 'all' &&
          name !== 'all category' &&
          name !== 'all categories' &&
          name !== 'zall'
        );
      })
      .map(category => {
        const catId = String(category.id);
        const hasExplicitImageKey = 'imageUrl' in (category as any);
        const rawResolved = formatOdooImage(category.image_1920 || (category as any).imageUrl);
        const upgradedUrl = rawResolved
          ? rawResolved.replace('width=256&height=256', 'width=512&height=512')
          : undefined;
        const fallbackWebUrl =
          !hasExplicitImageKey && catId && catId !== 'all'
            ? `${API_SETTINGS.baseUrl}/web/image/product.category/${catId}/image_1920?width=512&height=512`
            : undefined;
        const imageUri = upgradedUrl || fallbackWebUrl;

        return {
          id: catId,
          name: category.name,
          imageUrl: imageUri,
          initials: (category.name || 'C').slice(0, 2).toUpperCase(),
        };
      });
  }, [categories]);

  if (displayCategories.length === 0) {
    return null;
  }

  return (
    <View style={styles.wrapper}>
      {/* Section Header */}
      <View style={styles.headerRow}>
        <TouchableOpacity
          onPress={onViewAllCategories}
          disabled={!onViewAllCategories}
          activeOpacity={0.7}
          style={styles.headingLeft}
        >
          <Text style={[styles.sectionHeading, { color: colors.textPrimary }]}>
            Categories
          </Text>
          <View style={[styles.countPill, { backgroundColor: colors.surfaceVariant }]}>
            <Text style={[styles.countPillText, { color: colors.primary }]}>
              {displayCategories.length}
            </Text>
          </View>
        </TouchableOpacity>

        {onViewAllCategories && (
          <TouchableOpacity
            onPress={onViewAllCategories}
            style={[styles.viewAllBtn, { backgroundColor: colors.surfaceVariant }]}
            activeOpacity={0.7}
          >
            <Text style={[styles.viewAllText, { color: colors.primary }]}>See All</Text>
            <Ionicons name="chevron-forward" size={13} color={colors.primary} />
          </TouchableOpacity>
        )}
      </View>

      {/* Premium Squircle Category Tiles Row */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.container}
      >
        {displayCategories.map(category => {
          const isSelected =
            !!selectedCategoryId && String(selectedCategoryId) === String(category.id);

          return (
            <CategoryTile
              key={category.id}
              category={category}
              isSelected={isSelected}
              onPress={() => onSelectCategory(category.id, category.name)}
            />
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    marginVertical: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  headingLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sectionHeading: {
    fontSize: 17,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  countPill: {
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 8,
    marginLeft: 8,
  },
  countPillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  viewAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: 12,
  },
  viewAllText: {
    fontSize: 12,
    fontWeight: '800',
    marginRight: 2,
  },
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: 16,
    gap: 12,
  },
  categoryItem: {
    alignItems: 'center',
    width: 92,
    height: 130,
  },
  imagePod: {
    width: 84,
    height: 84,
    borderRadius: 18,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 5,
    elevation: 2.5,
    padding: 3,
    marginBottom: 7,
  },
  imagePodSelected: {
    borderWidth: 2,
    shadowOpacity: 0.22,
  },
  imagePodDefault: {
    borderWidth: 1,
    shadowOpacity: 0.05,
  },
  shadowNeutral: {
    shadowColor: '#000',
  },
  categoryImage: {
    width: '100%',
    height: '100%',
  },
  initialsPod: {
    width: '100%',
    height: '100%',
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  initialsText: {
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  categoryNameText: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 15.5,
    height: 31,
    marginTop: 1,
  },
  categoryNameSelected: {
    fontWeight: '800',
  },
  categoryNameDefault: {
    fontWeight: '600',
  },
});

export default CategoryList;
